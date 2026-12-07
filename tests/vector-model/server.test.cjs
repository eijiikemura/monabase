// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),net=require('node:net');
const {spawn,spawnSync}=require('node:child_process'),{randomBytes}=require('node:crypto');
const {initialize}=require('../../scripts/vector-server.cjs'),{nodeFork}=require('../../electron/vector/nodeRuntime'),{createModelHost}=require('../../electron/vector/modelHost');
const {MODEL}=require('../../electron/vector/profile'),db=require('../../electron/vector/database'),sql=require('../../electron/vector/sql');
if(process.env.MONABASE_VECTOR_DISPOSABLE!=='1'||!path.isAbsolute(process.env.MONABASE_VECTOR_MODEL_CACHE||''))throw Error('Use the dedicated vector fixtures and an explicitly prepared absolute model cache.');
const base=path.resolve(__dirname,'../..'),cache=process.env.MONABASE_VECTOR_MODEL_CACHE;
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function freePort(){const server=net.createServer();await new Promise((r,j)=>{server.once('error',j);server.listen(0,'127.0.0.1',r)});const port=server.address().port;await new Promise(r=>server.close(r));return port;}
for(const type of (process.env.MONABASE_VECTOR_DATABASES||'postgresql,oracle').split(','))test(type+': standalone Node API starts without display, uses the real cached model/DB, authenticates, stops and restarts',{timeout:180000},async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'mb-node-native-')),directory=path.join(root,'config');initialize(directory);
 const name='MBT_'+randomBytes(6).toString('hex').toUpperCase(),schema=type==='oracle'?'TEST':'test',port=await freePort();
 const Driver=require(type==='oracle'?'../../electron/oracle/oracleClient':'../../electron/postgres/postgresClient'),client=new Driver({isPackaged:()=>true,logger:{log(){},warn(){},error(){}}});
 let created=false,child,output='',errorOutput='';
 const model=createModelHost({fork:nodeFork,cacheDirectory:cache,timeoutMs:60000});
 const file=path.join(directory,'server.json'),profileFile=path.join(directory,'profile.json');
 const p={format:'monabase-vector-profile',version:1,id:'faq',label:'Demo',dbType:type,connectionName:'server-db',schema,table:name,idColumn:'id',vectorColumn:'embedding',textColumns:['content'],returnColumns:['id','content'],dimensions:384,metric:'cosine',mode:'existing',model:MODEL,maxResults:5,searchMode:'exact',chunkTokens:384,overlapTokens:48,batchSize:20};
 const config={dbType:type,name:'server-db',host:process.env[type==='oracle'?'MONABASE_VECTOR_ORACLE_HOST':'MONABASE_VECTOR_POSTGRES_HOST']||'127.0.0.1',port:Number(process.env[type==='oracle'?'MONABASE_VECTOR_ORACLE_PORT':'MONABASE_VECTOR_POSTGRES_PORT'])||(type==='oracle'?1522:15432),database:type==='oracle'?'FREEPDB1':'mb_vector_test',user:'test',password:'test',schema:'test',queryTimeout:30};
 const headers={Authorization:'Bearer '+fs.readFileSync(path.join(directory,'api-key.secret'),'utf8').trim(),'Content-Type':'application/json'};
 t.after(async()=>{model.stop();if(child&&child.exitCode===null){child.kill('SIGTERM');await Promise.race([new Promise(r=>child.once('exit',r)),delay(5000)]);if(child.exitCode===null)child.kill('SIGKILL');}try{await client.rollback();if(created){await db.execute(client,'DROP TABLE '+sql.table(p));await client.commit();}}finally{await client.disconnect();fs.rmSync(root,{recursive:true,force:true});}});
 await client.connect(config);
 await db.execute(client,'CREATE TABLE '+sql.table(p)+' ("id" '+(type==='oracle'?'NUMBER':'integer')+' PRIMARY KEY,"content" '+(type==='oracle'?'VARCHAR2(500)':'text')+',"embedding" '+(type==='oracle'?'VECTOR(384,FLOAT32)':'vector(384)')+')');created=true;
 for(const [id,content] of [[1,'パスワードを忘れた場合はログイン画面から再設定します。'],[2,'社外から接続する際はVPNを起動してください。']]){const r=await model.request('document',{text:content,chunkTokens:384,overlapTokens:48});await db.execute(client,'INSERT INTO '+sql.table(p)+' VALUES (:id,:content,'+(type==='oracle'?'TO_VECTOR(:embedding)':':embedding')+')',{id,content,embedding:JSON.stringify(r.chunks[0].vector)});}
 await client.commit();model.stop();
 const c=JSON.parse(fs.readFileSync(file));Object.assign(c,{cacheDirectory:cache});Object.assign(c.connections[0],{dbType:type,host:config.host,port:config.port,database:config.database,user:'test',pgSslMode:'disable'});c.api.port=port;
 fs.writeFileSync(file,JSON.stringify(c));fs.writeFileSync(profileFile,JSON.stringify(p));fs.writeFileSync(path.join(directory,'db-password.secret'),'test');
 const env={...process.env,DISPLAY:'',WAYLAND_DISPLAY:'',DBUS_SESSION_BUS_ADDRESS:'',ELECTRON_RUN_AS_NODE:'',NODE_OPTIONS:''};
 async function launch(){output='';errorOutput='';child=spawn(process.execPath,[path.join(base,'scripts/vector-server.cjs'),'serve','--config',file],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});child.stdout.on('data',b=>output+=b);child.stderr.on('data',b=>errorOutput+=b);const end=Date.now()+60000;while(!output.includes('"event":"ready"')){if(child.exitCode!==null)throw Error('Server exited: '+output+' '+errorOutput);if(Date.now()>end)throw Error('No ready status: '+output+' '+errorOutput);await delay(100);}}
 for(let run=0;run<2;run++){
  await launch();
  assert.equal((await fetch('http://127.0.0.1:'+port+'/health')).status,401);
  assert.equal((await fetch('http://127.0.0.1:'+port+'/health',{headers})).status,200);
  const response=await fetch('http://127.0.0.1:'+port+'/api/search',{method:'POST',headers,body:JSON.stringify({profile:'faq',query:'ログインのパスワードを忘れました',limit:2})});assert.equal(response.status,200);const result=await response.json();assert.equal(Number(result.matches[0].id),1);
  const reject=await fetch('http://127.0.0.1:'+port+'/api/search',{method:'POST',headers,body:JSON.stringify({profile:'other',query:'test'})});assert.equal(reject.status,400);
  const duplicate=spawnSync(process.execPath,[path.join(base,'scripts/vector-server.cjs'),'serve','--config',file],{env,encoding:'utf8',windowsHide:true,timeout:30000});assert.equal(duplicate.status,1);
  const stop=spawnSync(process.execPath,[path.join(base,'scripts/vector-server.cjs'),'stop','--config',file],{env,encoding:'utf8',windowsHide:true,timeout:35000});assert.equal(stop.status,0,stop.stderr);
  const end=Date.now()+10000;while(child.exitCode===null&&Date.now()<end)await delay(50);assert.equal(child.exitCode,0,errorOutput);
 }
 const log=fs.readFileSync(path.join(directory,'state/server.log'),'utf8');assert.ok(log.includes('"event":"ready"'));assert.ok(!log.includes(headers.Authorization.slice(7)));assert.ok(!log.includes('パスワード'));assert.equal(fs.existsSync(path.join(directory,'state/control.json')),false);
});
