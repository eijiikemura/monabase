// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),yaml=require('js-yaml');
const manifest=require('../package.json');
test('Desktop distribution supports Windows and Mac while Linux remains a test host',()=>{
 assert.deepEqual(manifest.build.win.target,['nsis','portable']);
 assert.equal(manifest.build.linux,undefined);assert.equal(manifest.scripts['build:linux'],undefined);
 const ci=yaml.load(fs.readFileSync('.github/workflows/ci.yml','utf8'));
 assert.deepEqual(ci.jobs.package.strategy.matrix.os,['windows-latest','macos-latest']);
 assert.match(ci.jobs.check['runs-on'],/ubuntu/);
 const integration=yaml.load(fs.readFileSync('.github/workflows/integration.yml','utf8'));
 assert.ok(Object.values(integration.jobs).some(job=>String(job['runs-on']).includes('ubuntu')));
});
test('The guarded release distributes only Windows artifacts and leaves Mac notarization separate',()=>{
 const release=yaml.load(fs.readFileSync('.github/workflows/release.yml','utf8'));
 assert.deepEqual(release.jobs.build.strategy.matrix.include.map(job=>job.platform),['win']);
 const uploads=release.jobs.build.steps.find(step=>step.uses?.startsWith('actions/upload-artifact@'));
 assert.equal(uploads.with.path.trim(),'release/*.exe');
 const check=release.jobs.attest.steps.find(step=>step.run).run;
 assert.match(check,/-eq 2/);assert.doesNotMatch(check,/AppImage|tar\.gz|vector-server-node-source/);
 assert.match(release.jobs.draft.steps.at(-1).run,/--draft/);
});
test('Retired standalone Node and Linux entry points are absent while Electron batch mode remains',()=>{
 for(const file of ['electron/vector/nodeRuntime.js','electron/vector/nodeConfig.js','electron/vector/nodeFiles.js','scripts/vector-server.cjs','scripts/build-vector-server.cjs','scripts/linux-release.cjs','build/linux/AppRun'])assert.equal(fs.existsSync(file),false,file);
 const {parseMode}=require('../electron/vector/mode');
 assert.throws(()=>parseMode(['--vector-api']),/retired/);assert.equal(parseMode(['--vector-batch','--job','example.json']).mode,'batch');
});
