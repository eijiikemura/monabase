// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createRequire } = require('node:module');
const { promisify } = require('node:util');
const { test } = require('node:test');
const { pipeline } = require('node:stream/promises');
const { Readable, Writable } = require('node:stream');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'monabase-build-compat-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const source = path.join(root, 'source');
  fs.mkdirSync(path.join(source, 'nested'), { recursive: true });
  for (const [name, content] of Object.entries({
    'main.js': 'module.exports = 1;',
    'nested/helper.js': 'module.exports = 2;',
    'nested/ignored.txt': 'ignore me',
    '.hidden.js': 'hidden',
  })) fs.writeFileSync(path.join(source, name), content);
  return { root, source };
}

test('Patched matching supports callable CommonJS, named ESM and legacy glob options', async () => {
  const match = require('minimatch');
  const esm = await import('minimatch');
  const upstream = require('minimatch-v11');
  assert.equal(match, upstream.minimatch);
  assert.equal(esm.default, match);
  assert.equal(esm.Minimatch, match.Minimatch);
  assert.equal(esm.minimatch, match);
  assert.equal(esm.GLOBSTAR, match.GLOBSTAR);
  assert.deepEqual(Object.keys(esm).filter(key => key !== 'default').sort(), Object.keys(upstream).sort());
  for (const [file, pattern, options, expected] of [
    ['nested/main.js', '**/*.{js,ts}', {}, true],
    ['nested/main.txt', '**/*.{js,ts}', {}, false],
    ['nested/main.js', '*.js', { matchBase: true }, true],
    ['.hidden.js', '*.js', {}, false],
    ['.hidden.js', '*.js', { dot: true }, true],
    ['nested/main.js', '**/!(ignored).js', {}, true],
    ['nested/ignored.js', '**/!(ignored).js', {}, false],
    ['MAIN.JS', '*.js', { nocase: true }, true],
  ]) {
    assert.equal(match(file, pattern, options), expected);
    assert.equal(new esm.Minimatch(pattern, options).match(file), expected);
  }
  assert.deepEqual(match.match(['a.js', 'b.txt'], '*.js'), ['a.js']);
  assert.deepEqual(match.braceExpand('a.{js,ts}'), ['a.js', 'a.ts']);
  assert.equal(match.defaults({ dot: true })('.hidden.js', '*.js'), true);
  for (const literal of ['[report].txt', 'file?.js', 'a*b.js', '(value).txt']) {
    assert.equal(match(literal, match.escape(literal)), true);
    assert.equal(match('other-file', match.escape(literal)), false);
  }
});

test('ESLint React rules still report forbidden prop patterns and honor allowed components', () => {
  const { Linter } = require('eslint');
  const linter = new Linter();
  const config = {
    languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },
    plugins: { react: require('eslint-plugin-react') },
    rules: { 'react/forbid-component-props': ['error', { forbid: [{ propNamePattern: 'data-*', allowedForPatterns: ['Allowed*'] }] }] },
  };
  const messages = linter.verify('const view = <Widget data-private="x" />;', config);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].ruleId, 'react/forbid-component-props');
  assert.deepEqual(linter.verify('const view = <AllowedWidget data-private="x" />;', config), []);
});

test('Legacy callback glob and patched promise glob traverse the same selected files', async t => {
  const { source } = fixture(t);
  const legacyGlob = require('glob');
  const rimrafRequire = createRequire(createRequire(require.resolve('quick-temp')).resolve('rimraf'));
  const modernGlob = rimrafRequire('glob');
  const expected = ['main.js', 'nested/helper.js'];
  // Normalize platform separators when comparing both supported API styles.
  const normalizedFiles = files => files.map(file => file.replaceAll('\\', '/')).sort();
  assert.deepEqual(normalizedFiles(await promisify(legacyGlob)('**/*.js', { cwd: source })), expected);
  assert.deepEqual(normalizedFiles(legacyGlob.sync('**/*.js', { cwd: source })), expected);
  assert.deepEqual(normalizedFiles(await modernGlob.glob('**/*.js', { cwd: source })), expected);
  assert.deepEqual(normalizedFiles(modernGlob.globSync('**/*.js', { cwd: source })), expected);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(modernGlob.glob('**/*', { cwd: source, signal: controller.signal }), { name: 'AbortError' });
});

test('Patched glob preserves absolute ignore exclusions across callback and sync APIs', async t => {
  const { source } = fixture(t);
  const glob = require('glob');
  const ignored = path.join(source, 'nested').replaceAll('\\', '/') + '/**';
  const pattern = source.replaceAll('\\', '/') + '/**/*.{js,txt}';
  const options = { nodir: true, dot: true, ignore: [ignored] };
  const expected = ['.hidden.js', 'main.js'];
  const names = files => files.map(file => path.basename(file)).sort();
  assert.deepEqual(names(await promisify(glob.glob)(pattern, options)), expected);
  assert.deepEqual(names(glob.sync(pattern, options)), expected);
  assert.deepEqual(names(await promisify(glob)(path.join(source, '**', '*.js'), { nodir: true, dot: true, ignore: [ignored] })), expected);
  assert.equal(glob.hasMagic('**/*.js'), true);
  assert.equal(glob.hasMagic('main.js'), false);
  assert.equal(glob.hasMagic('C:\\temp\\nested\\*.txt', { platform: 'win32' }), true);
  assert.equal(glob.hasMagic('C:\\temp\\nested\\file.txt', { platform: 'win32' }), false);
  await assert.rejects(promisify(glob)(null), TypeError);
});

test('Legacy rimraf callback and sync removal retain unrelated files', async t => {
  const { source } = fixture(t);
  const rimraf = require('rimraf');
  await promisify(rimraf)(path.join(source, 'nested', '*.txt'));
  assert.equal(fs.existsSync(path.join(source, 'nested', 'ignored.txt')), false);
  assert.equal(fs.existsSync(path.join(source, 'nested', 'helper.js')), true);
  rimraf.sync(path.join(source, 'nested', '*.js'));
  assert.equal(fs.existsSync(path.join(source, 'nested', 'helper.js')), false);
  assert.equal(fs.existsSync(path.join(source, 'main.js')), true);
});

test('ASAR packing and directory comparison preserve matching and unpacked files', async t => {
  const { root, source } = fixture(t);
  const asar = require('@electron/asar');
  const archive = path.join(root, 'fixture.asar');
  await asar.createPackageWithOptions(source, archive, { unpack: '**/helper.js' });
  assert.equal(asar.extractFile(archive, 'main.js').toString(), 'module.exports = 1;');
  assert.equal(asar.extractFile(archive, path.join('nested', 'helper.js')).toString(), 'module.exports = 2;');
  assert.equal(fs.readFileSync(path.join(`${archive}.unpacked`, 'nested', 'helper.js'), 'utf8'), 'module.exports = 2;');
  const copy = path.join(root, 'copy');
  fs.cpSync(source, copy, { recursive: true });
  fs.writeFileSync(path.join(copy, 'nested', 'ignored.txt'), 'different but excluded');
  const compare = require('dir-compare');
  assert.equal((await compare.compare(source, copy, { compareContent: true, includeFilter: '*.js', excludeFilter: '.hidden.js' })).same, true);
  fs.writeFileSync(path.join(copy, 'nested', 'helper.js'), 'different source');
  assert.equal((await compare.compare(source, copy, { compareContent: true, includeFilter: '*.js' })).same, false);
});

test('Patched wait-on validation accepts the existing file resource contract', async t => {
  const { source } = fixture(t);
  await require('wait-on')({ resources: [path.join(source, 'main.js')], timeout: 2000, interval: 20, window: 0 });
  const result = require('joi').string().email({ multiple: true }).validate('first@example.com,second@example.com');
  assert.equal(result.error, undefined);
});

test('Patched tar preserves builder archives and node-gyp file/stream extraction completion', async t => {
  const { root, source } = fixture(t), tar = require('tar');
  const esm = await import('tar');
  assert.equal(esm.create, tar.create); assert.equal(esm.extract, tar.extract);
  const archive = path.join(root, 'headers.tgz');
  await tar.create({ file: archive, gzip: true, cwd: source, prefix: 'headers', portable: true }, ['.']);
  for (const streaming of [false, true]) {
    const destination = path.join(root, streaming ? 'stream' : 'file'); fs.mkdirSync(destination);
    const options = { cwd: destination, strip: 1, filter: name => name.endsWith('.js'), strict: true };
    if (streaming) await pipeline(fs.createReadStream(archive, { highWaterMark: 31 }), tar.extract(options));
    else await tar.extract({ ...options, file: archive });
    assert.equal(fs.readFileSync(path.join(destination, 'main.js'), 'utf8'), 'module.exports = 1;');
    assert.equal(fs.readFileSync(path.join(destination, 'nested/helper.js'), 'utf8'), 'module.exports = 2;');
    assert.ok(!fs.existsSync(path.join(destination, 'nested/ignored.txt')));
  }
  const buffer = [];
  await pipeline(tar.create({ cwd: source }, ['main.js']), new Writable({ write(chunk, _encoding, done) { buffer.push(chunk); done(); } }));
  const syncDestination = path.join(root, 'sync'); fs.mkdirSync(syncDestination);
  tar.x({ input: Buffer.concat(buffer), cwd: syncDestination, sync: true });
  assert.equal(fs.readFileSync(path.join(syncDestination, 'main.js'), 'utf8'), 'module.exports = 1;');
  const entries = []; await tar.t({ file: archive, onReadEntry: entry => entries.push(entry.path) });
  assert.ok(entries.some(name => name.endsWith('main.js')));
});

test('Patched tar stream rejects corrupt input without hanging or reporting successful extraction', async t => {
  const { root } = fixture(t);
  await assert.rejects(pipeline(Readable.from([Buffer.alloc(1024, 120)], { objectMode: false }), require('tar').extract({ cwd: root, strict: true })));
  assert.deepEqual(fs.readdirSync(root), ['source']);
});

function archiveEntry(name, content = '', linkpath = '', type = '0') {
  const header = Buffer.alloc(512), data = Buffer.from(content);
  header.write(name, 0, 100); header.write('0000644\0', 100); header.write('0000000\0', 108); header.write('0000000\0', 116);
  header.write(data.length.toString(8).padStart(11, '0')+'\0', 124); header.write('00000000000\0', 136); header.fill(32, 148, 156);
  header.write(type, 156); header.write(linkpath, 157, 100); header.write('ustar\0', 257); header.write('00', 263);
  header.write([...header].reduce((sum, byte) => sum+byte, 0).toString(8).padStart(6, '0')+'\0 ', 148);
  return Buffer.concat([header, data, Buffer.alloc((512-data.length%512)%512)]);
}

test('Patched tar refuses traversal and symlink escapes through the compatibility stream', async t => {
  const { root } = fixture(t), destination = path.join(root, 'unpacked'); fs.mkdirSync(destination);
  const outside = path.join(root, 'outside'); fs.mkdirSync(outside);
  const attack = Buffer.concat([
    archiveEntry('../escape.txt', 'unsafe'),
    archiveEntry('link', '', '../outside', '2'),
    archiveEntry('link/injected.txt', 'unsafe'),
    Buffer.alloc(1024),
  ]);
  const warnings = [];
  await pipeline(Readable.from([attack]), require('tar').extract({ cwd: destination, onwarn: code => warnings.push(code) }));
  assert.ok(warnings.length > 0);
  assert.ok(!fs.existsSync(path.join(root, 'escape.txt')));
  assert.deepEqual(fs.readdirSync(outside), []);
});

test('Patched spawn preserves arguments without evaluating shell metacharacters', t => {
  const input = 'literal & | > " value';
  const result = require('cross-spawn').sync(process.execPath, ['-e', 'process.stdout.write(process.argv[1])', input], { encoding: 'utf8' });
  assert.equal(result.status, 0); assert.equal(result.stdout, input);
  if (process.platform === 'win32') {
    const { root } = fixture(t), script = path.join(root, 'echo argument.cjs'), batch = path.join(root, 'echo argument.cmd');
    const sentinel = path.join(root, 'must-not-exist.txt');
    fs.writeFileSync(script, 'process.stdout.write(process.argv[2]);');
    fs.writeFileSync(batch, `@echo off\r\n"${process.execPath}" "${script}" %*\r\n`);
    const argument = `value & echo unsafe > "${sentinel}"`;
    const spawned = require('cross-spawn').sync(batch, [argument], { encoding: 'utf8' });
    assert.equal(spawned.status, 0); assert.equal(spawned.stdout, argument); assert.ok(!fs.existsSync(sentinel));
  }
});
