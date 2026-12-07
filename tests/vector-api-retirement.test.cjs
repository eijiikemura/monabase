// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
test('Retired vector API startup fails closed and the HTTP server entry point is absent',()=>{
 const {parseMode}=require('../electron/vector/mode');
 assert.throws(()=>parseMode(['--vector-api']),/retired/);
 assert.throws(()=>parseMode(['--vector-api','--vector-batch','--job','demo.json']),/retired/);
 assert.equal(fs.existsSync(path.resolve(__dirname,'../electron/vector/apiServer.js')),false);
 assert.deepEqual(parseMode(['--vector-batch','--job','demo.json']),{mode:'batch',jobFile:'demo.json'});
});
test('Model settings ignore retired API state without reading or deleting old credentials',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'mb-vector-retired-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=path.join(dir,'settings.json'),secret=path.join(dir,'api-secret.json');
 fs.writeFileSync(file,JSON.stringify({cacheDirectory:dir,workerTimeoutSeconds:30,api:{enabled:true,host:'0.0.0.0'}}));
 const bytes=Buffer.from('legacy encrypted data placeholder');fs.writeFileSync(secret,bytes);
 const {createVectorStore}=require('../electron/vector/store'),store=createVectorStore(dir),settings=store.settings();
 assert.deepEqual(Object.keys(settings).sort(),['cacheDirectory','model','workerTimeoutSeconds']);
 assert.equal(JSON.parse(fs.readFileSync(file)).api.enabled,true);
 store.saveSettings({...settings,workerTimeoutSeconds:45});
 assert.deepEqual(JSON.parse(fs.readFileSync(file)).api,{enabled:true,host:'0.0.0.0'});
 assert.deepEqual(fs.readFileSync(secret),bytes);
 assert.equal(store.apiKey,undefined);assert.equal(store.rotateApiKey,undefined);
});
test('Retired vector IPC actions are rejected rather than starting or exposing a service',async()=>{
 let invoke;require('../electron/ipc/vector').registerVectorHandlers({ipcMain:{handle:(_name,handler)=>{invoke=handler;}},state:{},sqlBatches:{isReserved:()=>false},getController:()=>({store:{}}),getTransactionState:()=>({})});
 for(const action of ['start-api','stop-api','api-status','rotate-api-key']){
  const response=await invoke({sender:{id:1}},{action,input:{}});
  assert.equal(response.success,false);assert.match(response.error,/Unknown vector operation/);
 }
});
