// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawnSync}=require('node:child_process');
// ACL scripts only inspect a temporary path; their error output contains no secret file contents.
if(process.platform==='win32'){
 const childProcess=require('node:child_process');
 childProcess.spawnSync=(command,args,options)=>{
  const result=spawnSync(command,args,options);
  if(command==='powershell.exe'&&options?.env?.MONABASE_ACL_PATH&&result.status!==0)console.error('Windows ACL test diagnostic:',result.error?.code||result.status,result.stderr);
  return result;
 };
}
const {initialize,argumentsFor}=require('../scripts/vector-server.cjs');
const {loadNodeConfig,sshVerifier}=require('../electron/vector/nodeConfig');
const {secretFile,readFile}=require('../electron/vector/nodeFiles');
const {serverStore,nodeFork}=require('../electron/vector/nodeRuntime');
const {createHash}=require('node:crypto');
function fixture(t){const root=fs.mkdtempSync(path.join(os.tmpdir(),'mb-node-unit-')),directory=path.join(root,'config');initialize(directory);t.after(()=>fs.rmSync(root,{recursive:true,force:true}));const file=path.join(directory,'server.json');fs.writeFileSync(path.join(directory,'db-password.secret'),'test-secret\n');return{root,directory,file,read:()=>JSON.parse(fs.readFileSync(file)),write:value=>fs.writeFileSync(file,JSON.stringify(value))};}
test('Standalone vector CLI accepts only explicit file paths and rejects secret arguments and ambiguous options',()=>{
 assert.equal(argumentsFor(['serve','--config','server.json']).command,'serve');
 for(const args of [[],['serve'],['serve','--password','secret'],['serve','--config','a','--config','b'],['init','--directory','x','--config','y'],['serve','--config','x','--directory','y']])assert.throws(()=>argumentsFor(args));
 assert.deepEqual(argumentsFor(['help']),{command:'help'});
});
test('Standalone runtime and both drivers load under Node while Electron imports are prohibited',()=>{
 const child=spawnSync(process.execPath,['-e',`const M=require('node:module'),original=M._load;M._load=function(name,...args){if(name==='electron')throw Error('Electron forbidden');return original.call(this,name,...args)};require('./electron/vector/nodeRuntime');require('./electron/oracle/oracleClient');require('./electron/postgres/postgresClient');`],{cwd:path.resolve(__dirname,'..'),encoding:'utf8',windowsHide:true});
 assert.equal(child.status,0,child.stderr);
});
test('Windows ACL checks discard inherited PowerShell Core module paths without weakening failures',()=>{
 const vm=require('node:vm'),calls=[],sandbox={module:{exports:{}},process:{platform:'win32',env:{PSModulePath:'core-modules',PSMODULEPATH:'another-core-path',SystemRoot:'C:\\Windows'}}};
 let status=0;
 sandbox.require=name=>name==='node:child_process'?{spawnSync:(...args)=>{calls.push(args);return{status};}}:name==='./profile'?require('../electron/vector/profile'):require(name);
 vm.runInNewContext(fs.readFileSync(path.resolve(__dirname,'../electron/vector/nodeFiles.js'),'utf8'),sandbox);
 sandbox.module.exports.privateAccess('temporary.secret',{isSymbolicLink:()=>false});
 assert.equal(calls[0][0],'powershell.exe');
 const env=calls[0][2].env;
 assert.ok(!Object.keys(env).some(key=>key.toUpperCase()==='PSMODULEPATH'));
 assert.equal(env.SystemRoot,'C:\\Windows');assert.equal(env.MONABASE_ACL_PATH,'temporary.secret');
 status=1;assert.throws(()=>sandbox.module.exports.privateAccess('temporary.secret',{isSymbolicLink:()=>false}),/Private file access/);
});
test('Private server configuration resolves references without desktop credentials, preserves secret whitespace and rejects unknown fields',t=>{
 const f=fixture(t),c=loadNodeConfig(f.file);assert.equal(c.connections[0].password,'test-secret');assert.equal(c.profiles[0].id,'faq');assert.ok(c.apiKey.length>=32);
 assert.ok(!fs.readFileSync(f.file,'utf8').includes('test-secret'));
 fs.writeFileSync(path.join(f.directory,'db-password.secret'),' leading and trailing \r\n');assert.equal(secretFile(path.join(f.directory,'db-password.secret')),' leading and trailing ');
 const original=f.read();for(const mutate of [v=>v.password='secret',v=>v.connections[0].password='secret',v=>v.connections[0].dbType='mysql',v=>v.profiles.push('profile.json'),v=>v.connections.push(v.connections[0]),v=>v.api.profiles=['missing'],v=>v.workerTimeoutSeconds=1,v=>v.stateDirectory='.']){const value=structuredClone(original);mutate(value);f.write(value);assert.throws(()=>loadNodeConfig(f.file));}
});
test('Server secret readers reject unsafe permissions, links, oversize and empty secrets',t=>{
 const f=fixture(t),file=path.join(f.directory,'db-password.secret');
 fs.writeFileSync(file,'');assert.throws(()=>secretFile(file));
 fs.writeFileSync(file,'x'.repeat(65537));assert.throws(()=>secretFile(file));
 fs.writeFileSync(file,'password');assert.throws(()=>readFile(file,{max:3}));
 if(process.platform==='win32'){
  const script="$ErrorActionPreference='Stop'; $p=$env:MONABASE_ACL_TEST_PATH; $a=Get-Acl -LiteralPath $p; $sid=[System.Security.Principal.SecurityIdentifier]::new('S-1-1-0'); $r=[System.Security.AccessControl.FileSystemAccessRule]::new($sid,'Read','Allow'); $a.AddAccessRule($r); Set-Acl -LiteralPath $p -AclObject $a";
  const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{encoding:'utf8',windowsHide:true,timeout:15000,env:{...Object.fromEntries(Object.entries(process.env).filter(([key])=>key.toUpperCase()!=='PSMODULEPATH')),MONABASE_ACL_TEST_PATH:file}});
  assert.equal(result.status,0,result.stderr);
  assert.throws(()=>secretFile(file),/Private file access/);
 }
 if(process.platform!=='win32'){fs.chmodSync(file,0o644);assert.throws(()=>secretFile(file),/owner-only/);fs.chmodSync(file,0o600);const link=path.join(f.directory,'link');fs.symlinkSync(file,link);assert.throws(()=>secretFile(link));}
});
test('Server state is separate from desktop data and settings retain LAN/TLS safety',t=>{
 const f=fixture(t),config=loadNodeConfig(f.file),store=serverStore(config);store.saveSettings(config.settings);
 assert.equal(store.settings().api.host,'127.0.0.1');assert.equal(store.loadProfile('faq').id,'faq');assert.throws(()=>store.loadProfile('missing'));
 assert.throws(()=>store.saveSettings({...config.settings,api:{...config.settings.api,host:'0.0.0.0',allowLan:false}}));
 assert.throws(()=>store.saveSettings({...config.settings,api:{...config.settings.api,host:'0.0.0.0',allowLan:true}}));
 const desktop=path.join(f.directory,'desktop');fs.mkdirSync(desktop,{mode:0o700});fs.writeFileSync(path.join(desktop,'settings.json'),'{}',{mode:0o600});assert.throws(()=>serverStore({...config,stateDirectory:desktop}));assert.equal(fs.readFileSync(path.join(desktop,'settings.json'),'utf8'),'{}');
});
test('Node SSH connections require a pinned fingerprint and reject changed host keys without prompting',t=>{
 const f=fixture(t),c=f.read(),key=Buffer.from('test-key'),fingerprint='SHA256:'+createHash('sha256').update(key).digest('base64').replace(/=+$/,'');
 Object.assign(c.connections[0],{useSshTunnel:true,sshHost:'bastion.invalid',sshPort:22,sshUser:'test',sshAuthType:'password',sshPasswordFile:'db-password.secret'});f.write(c);assert.throws(()=>loadNodeConfig(f.file));
 c.connections[0].sshHostFingerprint=fingerprint;f.write(c);const config=loadNodeConfig(f.file),verify=sshVerifier(config.connections)({host:'bastion.invalid',port:22});
 verify(key,accepted=>assert.equal(accepted,true));verify(Buffer.from('changed'),accepted=>assert.equal(accepted,false));
});
test('Node model hosts use ordinary child-process IPC without display or Electron',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'mb-node-worker-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));const file=path.join(root,'worker.cjs');
 fs.writeFileSync(file,"process.on('message',m=>process.send({id:m.id,result:{runtime:process.versions.electron||'node',execArgv:process.execArgv}}));process.on('disconnect',()=>process.exit(0));");
 const {createModelHost}=require('../electron/vector/modelHost');const host=createModelHost({fork:()=>nodeFork(file),cacheDirectory:root,timeoutMs:3000});t.after(()=>host.stop());
 const result=await host.request('query',{text:'test'});assert.equal(result.runtime,'node');assert.deepEqual(result.execArgv,[]);host.stop();
});
test('Standalone source bundle contains locked code/dependencies and excludes personal state and model files',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'mb-node-bundle-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));const out=require('../scripts/build-vector-server.cjs').build(path.join(root,'bundle'));
 assert.ok(fs.existsSync(path.join(out,'scripts/vector-server.cjs')));assert.ok(fs.existsSync(path.join(out,'package-lock.json')));
 const manifest=JSON.parse(fs.readFileSync(path.join(out,'package.json')));assert.equal(manifest.main,'scripts/vector-server.cjs');assert.ok(!Object.hasOwn(manifest.dependencies,'electron'));
 for(const name of ['local','settings.json','node_modules','monabase-video','src/features'])assert.equal(fs.existsSync(path.join(out,name)),false);
 assert.throws(()=>require('../scripts/build-vector-server.cjs').build(out));
 if(process.platform!=='win32'){
  const zip=path.join(root,'server.zip');require('../scripts/build-vector-server.cjs').archive(out,zip);
  const inspect=spawnSync('python3',['-c',"import zipfile,sys; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; assert 'monabase-vector-server/scripts/vector-server.cjs' in z.namelist(); assert not any('/local/' in n or '/node_modules/' in n for n in z.namelist())",zip],{encoding:'utf8'});assert.equal(inspect.status,0,inspect.stderr);
  assert.throws(()=>require('../scripts/build-vector-server.cjs').archive(out,zip));
 }

});
test('A missing cache fails the actual Node CLI without downloading, leaking secrets or retaining its lock',t=>{
 const f=fixture(t),config=f.read();config.cacheDirectory='not-prepared';f.write(config);
 const child=spawnSync(process.execPath,[path.resolve(__dirname,'../scripts/vector-server.cjs'),'check','--config',f.file],{encoding:'utf8',windowsHide:true,timeout:60000,env:{...process.env,DISPLAY:'',WAYLAND_DISPLAY:'',DBUS_SESSION_BUS_ADDRESS:'',NODE_OPTIONS:''}});
 assert.equal(child.status,1,child.stderr);assert.ok(!(child.stdout+child.stderr).includes('test-secret'));
 assert.equal(fs.existsSync(path.join(f.directory,'state/control.json')),false);
 assert.equal(fs.existsSync(path.join(f.directory,'state/job-locks/server')),false);
 assert.ok(fs.readFileSync(path.join(f.directory,'state/server.log'),'utf8').includes('startup-failed'));
});
