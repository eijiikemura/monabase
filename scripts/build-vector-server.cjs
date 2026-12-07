#!/usr/bin/env node
// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0
'use strict';
const fs = require('node:fs'), path = require('node:path');
const { spawnSync } = require('node:child_process');
function build(destination) {
  const root = path.resolve(__dirname, '..'), pkg = require('../package.json');
  destination = path.resolve(destination || path.join(root, 'release', 'vector-server-' + pkg.version));
  if (fs.existsSync(destination)) throw new Error('Choose a new output directory; existing files are never replaced.');
  fs.mkdirSync(destination, { recursive: true });
  const copy = relative => fs.cpSync(path.join(root, relative), path.join(destination, relative), { recursive: true, errorOnExist: true });
  // Explicit source allowlist: never copy desktop settings, keys, cached models or user data.
  for (const relative of ['electron', 'src/locales', 'scripts/vector-server.cjs', 'scripts/minimatch-compat', 'scripts/glob-compat', 'scripts/tar-compat', 'LICENSE', 'package-lock.json', 'docs/VECTOR_SERVER.md']) copy(relative);
  const manifest = { name: pkg.name, version: pkg.version, private: true, type: 'commonjs', main: 'scripts/vector-server.cjs', license: pkg.license, engines: pkg.engines,
    scripts: { server: 'node scripts/vector-server.cjs' }, dependencies: pkg.dependencies, devDependencies: pkg.devDependencies, overrides: pkg.overrides };
  fs.writeFileSync(path.join(destination, 'package.json'), JSON.stringify(manifest, null, 2) + '\n');
  fs.writeFileSync(path.join(destination, 'README.md'), '# MonaBase vector server\n\nRequires Node.js 22.12+ and npm. Run `npm ci --omit=dev` on the target OS/architecture (Linux: `ONNXRUNTIME_NODE_INSTALL=skip npm ci --omit=dev`). Electron is a development dependency and is not installed. Native CPU inference libraries must match the target OS.\n\nRun `node scripts/vector-server.cjs help`. See docs/VECTOR_SERVER.md for Linux/systemd and Windows Task Scheduler deployment, configuration, credential permissions and graceful shutdown. No model or credentials are included.\n');
  return destination;
}
function archive(directory, file) {
  const script = `import pathlib,sys,zipfile
source=pathlib.Path(sys.argv[1]); target=pathlib.Path(sys.argv[2])
with zipfile.ZipFile(target,'x',compression=zipfile.ZIP_DEFLATED) as z:
 for p in sorted(source.rglob('*')):
  if p.is_symlink(): raise ValueError('Refusing links in source archive')
  if p.is_file(): z.write(p,'monabase-vector-server/'+p.relative_to(source).as_posix())
`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const result = spawnSync('python3', ['-c', script, directory, file], { encoding: 'utf8', timeout: 60000, windowsHide: true });
  if (result.status !== 0) throw Error('Could not create the source ZIP. Python 3 is required for archive creation.');
  return file;
}
if (require.main === module) {
  try {
    const args = process.argv.slice(2);
    const zipped = args.includes('--archive');
    if (zipped) args.splice(args.indexOf('--archive'), 1);
    if (args.length && (args.length !== 2 || args[0] !== '--out')) throw Error('Use --out DIRECTORY.');
    const directory = build(args[1]);
    console.log(directory);
    if (zipped) console.log(archive(directory, path.resolve(__dirname, '../release', 'MonaBase-' + require('../package.json').version + '-vector-server-node-source.zip')));
  } catch { console.error('Could not build the vector server source bundle. Use a new output directory.'); process.exitCode = 1; }
}
module.exports = { build, archive };
