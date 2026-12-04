// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0
// Opt-in only, via test:ai:live --allow-paid --suite=regression --model=gpt-6-luna.
const assert=require('node:assert/strict');
const {mysqlTestPort,mysqlTestVersion}=require('../helpers/mysqlTestConfig.cjs');
const fs=require('node:fs'),path=require('node:path');
const {randomBytes,webcrypto}=require('node:crypto');
const {loadModule}=require('../helpers/loadModule.cjs');
const {loadTypeScript}=require('../helpers/loadTypeScript.cjs');
const {safeAiError}=require('../../electron/services/aiErrors');
const globals={TextEncoder,crypto:webcrypto,Error};
const {buildRegressionAiPrompt,parseAiRegressionSuite}=loadTypeScript('src/features/quality/regressionAi.ts',{},globals);
const {storedExpectation,runRegressionSuite}=loadTypeScript('src/features/quality/regression.ts',{},globals);
const {captureResult}=loadTypeScript('src/features/quality/resultSnapshot.ts',{},globals);
const plain=value=>JSON.parse(JSON.stringify(value));
async function createFixture(db, savedName){
 assert.equal(process.env.MONABASE_DB_TEST_ALLOW_WRITE,'1');
 const configs=JSON.parse(fs.readFileSync(process.env.MONABASE_TEST_CONFIG,'utf8'));
 const config=db==='mysql'?{host:'127.0.0.1',port:mysqlTestPort,database:'mb_test',user:'test',password:'test'}:{...configs[db]};
 assert.ok(['localhost','127.0.0.1'].includes(config.host));assert.equal(config.user,'test');
 if(db==='mysql')assert.equal(process.env.MONABASE_MYSQL_DISPOSABLE,'1');else assert.equal(config.schema,'test');
 const Client=loadModule('electron/'+(db==='oracle'?'oracle/oracleClient':db==='postgresql'?'postgres/postgresClient':'mysql/mysqlClient')+'.js',{electron:{app:{isPackaged:true}}},{performance:require('node:perf_hooks').performance},{strict:false});
 const client=new Client();let owned=false,connected=false;
 const schema=db==='oracle'?'TEST':db==='mysql'?'mb_test':'test',name=savedName||'MBT_'+randomBytes(5).toString('hex').toUpperCase()+'_F';
 assert.match(name,/^MBT_[A-F0-9]{10}_F$/);
 const quote=x=>(db==='mysql'?'`':'"')+x+(db==='mysql'?'`':'"'),qualified=quote(schema)+'.'+quote(name);
 const source=db==='oracle'?`CREATE FUNCTION ${qualified}(p_total IN NUMBER) RETURN NUMBER AS BEGIN IF p_total>=100 THEN RETURN 0; ELSE RETURN 5; END IF; END;`:
 db==='postgresql'?`CREATE FUNCTION ${qualified}(p_total numeric) RETURNS numeric LANGUAGE plpgsql AS $$ BEGIN IF p_total>=100 THEN RETURN 0; ELSE RETURN 5; END IF; END $$`:
 `CREATE FUNCTION ${qualified}(p_total DECIMAL(12,2)) RETURNS DECIMAL(12,2) DETERMINISTIC NO SQL RETURN IF(p_total>=100,0,5)`;
 const dispose=async()=>{
  const failures=[];
  if(connected){try{await client.rollback();}catch{failures.push('rollback');}
   if(owned)try{if(db==='mysql')await client.main.promise().query('DROP FUNCTION '+qualified);else await client.execute('DROP FUNCTION '+qualified+(db==='postgresql'?'(numeric)':''));await client.commit();owned=false;}catch{failures.push('owned function cleanup');}
   try{await client.disconnect();}catch{failures.push('disconnect');}}
  assert.deepEqual(failures,[],db+' cleanup must succeed');
 };
 try{
  await client.connect(config);connected=true;if(db==='mysql')assert.ok(client.getDbVersion().startsWith('MySQL '+mysqlTestVersion+'.'));
  const identity=await client.execute(db==='oracle'?"SELECT SYS_CONTEXT('USERENV','CURRENT_SCHEMA') AS s FROM dual":db==='postgresql'?'SELECT current_schema() AS s':'SELECT DATABASE() AS s');
  assert.equal(String(Object.values(identity.rows[0])[0]),schema);
  if(db==='mysql')await client.main.promise().query(source);else await client.execute(source);owned=true;await client.commit();
  const arg=db==='oracle'?'P_TOTAL':'p_total';
  const request={schema,objectName:name,objectType:'FUNCTION',args:{[arg]:'99.99'},argTypes:{[arg]:db==='oracle'?'NUMBER':db==='postgresql'?'numeric':'decimal(12,2)'},argDirections:{[arg]:'IN'},inputDateFormat:'YYYY-MM-DD',...(db==='postgresql'?{signature:'numeric'}:{})};
  if(db==='mysql')request.mysqlFingerprint=(await client.getFunction({schema,name})).fingerprint;
  const result=await client.executeStored(request);assert.notEqual(result.success,false);assert.equal(Number(result.returnValues[0].value),5);
  const checkSql=db==='oracle'?`SELECT TO_CHAR(CAST(:total AS NUMBER(12,2)), 'FM999999990D00', 'NLS_NUMERIC_CHARACTERS=''.,''') AS "subtotal" FROM DUAL`:db==='postgresql'?`SELECT CAST(CAST(:total AS numeric(12,2)) AS text) AS subtotal`:'SELECT CAST(CAST(:total AS DECIMAL(12,2)) AS CHAR) AS subtotal';
  const data=await client.execute(checkSql,{total:'99.99'},schema),snapshot=captureResult(data.metaData.map(x=>x.name),data.rows);
  const baseline={format:'monabase-regression',version:1,dbType:db,cases:[{id:'below',name:'Below threshold',request,expected:storedExpectation(result),checks:[{sql:checkSql,binds:{total:'99.99'},expected:snapshot}]}]};
  const requirements=`Business rule: for a non-NULL subtotal >=100 the shipping fee is zero; below 100 it is five. Preserve the baseline exactly. Append exactly TWO cases, with ${arg}="100" and ${arg}="100.01" as string input values. Expected fee for both is zero, using the same returnValues names and JSON value types as the baseline. Each added case must include exactly one check copied from the baseline check SQL. Set binds.total equal to that case input and the expected subtotal to that value, as a JSON string with exactly two decimal places: "100.00" or "100.01". The explicit SQL text conversion makes this output type stable. No other cases, inputs, tables or checks.`;
  const prompt=buildRegressionAiPrompt(db,baseline,requirements,[{target:schema+'.'+name,definition:source}]);
  const validate=async answer=>{
   const suite=parseAiRegressionSuite(answer,baseline);assert.equal(suite.cases.length,3);
   assert.deepEqual(plain(suite.cases.slice(1).map(c=>c.request.args[arg]).sort()),['100','100.01']);
   for(const entry of suite.cases.slice(1)){
    assert.equal(entry.expected.returnValues.length,1);assert.equal(Number(entry.expected.returnValues[0].value),0);
    assert.equal(entry.checks.length,1);assert.equal(entry.checks[0].sql,checkSql);assert.equal(String(entry.checks[0].binds.total),entry.request.args[arg]);
    assert.deepEqual(plain(entry.checks[0].expected.columns),['subtotal']);assert.equal(entry.checks[0].expected.rows.length,1);assert.equal(Number(entry.checks[0].expected.rows[0][0]),Number(entry.request.args[arg]));
   }
   // Execute only known fixture requests and the exact prewritten SELECT, not free AI SQL.
   const executor={stored:async r=>({success:true,...await client.executeStored(r)}),query:async(sql,binds,scope)=>{assert.equal(sql,checkSql);assert.equal(scope,schema);return {success:true,...await client.execute(sql,binds,scope)};}};
   const outcomes=await runRegressionSuite(suite,db,executor);assert.deepEqual(plain(outcomes.map(x=>x.status)),['passed','passed','passed'],JSON.stringify(outcomes));
   const wrong=plain(suite);wrong.cases[1].expected.returnValues[0].value='deliberate mismatch';
   const failures=await runRegressionSuite(wrong,db,executor);assert.deepEqual(plain(failures.map(x=>x.status)),['passed','failed','not-run']);
  };
  return {prompt,validate,baseline,source,dispose};
 }catch(error){await dispose();throw error;}
}
async function main({from=0,model='gpt-6-luna'}){
 assert.ok(!process.env.CI||process.env.CI==='false');assert.equal(model,'gpt-6-luna');assert.ok(from>=0&&from<3);
 const {readKey,runLiveAi}=require('./runner.cjs');
 console.log(`Paid regression AI: ${3-from} requests maximum, gpt-6-luna, 4096 output tokens each. Dedicated real DB fixtures; no retries. Supply a temporary key on stdin.`);
 let key=await readKey();const report={model,observations:[],requests:0};
 const dir=path.resolve('local/ai-test-reports');fs.mkdirSync(dir,{recursive:true});const file=path.join(dir,'regression-effect-'+Date.now()+'.json');
 const save=()=>fs.writeFileSync(file,JSON.stringify(report,null,2)+'\n',{mode:0o600});
 try{
  for(const db of ['oracle','postgresql','mysql'].slice(from)){
   const fixture=await createFixture(db);report.currentDatabase=db;report.baseline=fixture.baseline;save();
   try{
    let counted=false;
    const summary=await runLiveAi({apiKey:key,model,scenarios:[{name:db+' regression JSON and real execution',type:'stored_regression',prompt:fixture.prompt,validate:fixture.validate}],onObservation:observation=>{if(!counted){report.requests+=observation.requests||0;counted=true;}report.observations.push({db,...observation});save();}});
    assert.equal(summary.requests,1);save();
   }finally{await fixture.dispose();report.cleanup=report.cleanup||[];report.cleanup.push(db);save();}
  }
  report.status='passed';save();
 }catch(error){report.status='failed';report.error=safeAiError(error.message,key);save();throw Error(report.error);}
 finally{key='';console.log('Regression AI report: '+path.relative(process.cwd(),file));}
}
async function verifySaved(filename){
 const record=JSON.parse(fs.readFileSync(filename,'utf8')),db=record.currentDatabase;
 assert.ok(['oracle','postgresql','mysql'].includes(db));
 const observation=[...record.observations].reverse().find(x=>x.db===db&&x.answer);assert.ok(observation);
 const fixture=await createFixture(db,record.baseline.cases[0].request.objectName);
 try{await fixture.validate(observation.answer);record.replayVerification={db,status:'passed',paidRequests:0};fs.writeFileSync(filename,JSON.stringify(record,null,2)+'\n');console.log('PASS saved '+db+' answer; real regression cases and deliberate failure; zero API requests.');}
 finally{await fixture.dispose();}
}
module.exports={main,createFixture,verifySaved};
