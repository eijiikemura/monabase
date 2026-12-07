// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { webcrypto } = require('node:crypto');
const { loadTypeScript } = require('./helpers/loadTypeScript.cjs');
const { componentHarness } = require('./helpers/componentHarness.cjs');
const { MODEL, profile: validateProfile } = require('../electron/vector/profile');
const globals = { TextEncoder, structuredClone, crypto: webcrypto, Error };
const { vectorAiBaseline, validateVectorAi, parseVectorAi, buildVectorAiPrompt, applyVectorAiProfile } = loadTypeScript('src/features/vector/vectorAi.ts', {}, globals);
const clone = v => JSON.parse(JSON.stringify(v));
function fixture(dbType = 'postgresql', mode = 'existing') {
  const profile = { format: 'monabase-vector-profile', version: 1, id: 'demo', label: 'Demo', dbType, connectionName: 'Test', schema: 'test', table: 'documents', idColumn: 'id', vectorColumn: 'embedding', textColumns: ['body'], returnColumns: ['id','body'], dimensions: 384, metric: 'cosine', mode, model: MODEL, maxResults: 10, searchMode: 'exact', chunkTokens: 384, overlapTokens: 48, batchSize: 20 };
  if (mode === 'collection') Object.assign(profile, { idColumn: 'ID', vectorColumn: 'EMBEDDING', textColumns: ['CONTENT'], returnColumns: ['SOURCE_ID','CONTENT'], source: { kind: 'table', schema: 'test', table: 'articles', idColumn: 'id', textColumns: ['body'] } });
  const columns = [{ name: 'id', type: 'INTEGER', uniqueKey: true, nullable: false }, { name: 'body', type: 'TEXT', nullable: true }, { name: 'title', type: 'VARCHAR', nullable: true }, { name: 'embedding', type: 'vector(384)', nullable: true }];
  const baseline = vectorAiBaseline(profile, { query: 'database help', filters: [] }, { name: '', m: 16, efConstruction: 64, accuracy: 95 }, 'request-a');
  return { requestId: 'request-a', profile, columns, sourceColumns: columns, baseline };
}
test('Vector AI uses one JSON contract for Oracle/PostgreSQL existing and managed profiles and applies only draft settings', () => {
  for (const db of ['oracle','postgresql']) for (const mode of ['existing','collection']) {
    const context=fixture(db,mode), value=clone(context.baseline);
    value.settings.maxResults=25; value.settings.chunkTokens=256; value.index.m=24; value.index.efConstruction=96;
    value.search.filters=[{column:mode==='collection'?'CONTENT':'body',operator:'contains',value:'database'}];
    const parsed=parseVectorAi('```json\n'+JSON.stringify(value)+'\n```',context);
    const applied=applyVectorAiProfile(context.profile,parsed);
    assert.equal(validateProfile(applied).maxResults,25);
    for(const key of ['id','dbType','connectionName','schema','table','idColumn','vectorColumn','mode','dimensions','model']) assert.deepEqual(clone(applied[key]),clone(context.profile[key]));
    assert.equal(context.profile.maxResults,10); assert.equal(parsed.index.m,24);
  }
});
test('Vector AI rejects unknown keys, wrong request identity, unsafe ranges, unknown columns and SQL payloads',()=>{
  const context=fixture();
  for(const mutate of [
    v=>v.password='secret',v=>v.sql='DROP TABLE docs',v=>v.settings.table='other',v=>v.settings.model='other',v=>v.requestId='old',v=>v.version=2,
    v=>v.settings.maxResults=1001,v=>v.settings.maxResults=NaN,v=>v.settings.chunkTokens=31,v=>v.settings.overlapTokens=129,
    v=>{v.settings.chunkTokens=32;v.settings.overlapTokens=32;},v=>v.settings.batchSize=0,
    v=>v.settings.textColumns=['invented'],v=>v.settings.textColumns=['id'],v=>v.settings.returnColumns=['embedding'],v=>v.settings.textColumns=['body','body'],
    v=>v.settings.sourceTextColumns=['body'],v=>v.search.filters=[{column:'unknown',operator:'eq',value:'a'}],
    v=>v.search.filters=[{column:'body',operator:'raw-sql',value:'1=1'}],v=>v.search.filters=[{column:'body',operator:'eq',value:12}],
    v=>v.search.filters=Array.from({length:17},()=>({column:'body',operator:'eq',value:''})),
    v=>v.index.m=101,v=>v.index.efConstruction=4,v=>v.index.accuracy=101,v=>v.index.name='bad\nname',v=>v.search.query='a'.repeat(8001)
  ]) {const value=clone(context.baseline);mutate(value);assert.throws(()=>validateVectorAi(value,context));}
  assert.throws(()=>parseVectorAi('Explanation {}',context));
  assert.throws(()=>parseVectorAi(' '.repeat(256*1024+1),context),/vector_ai_size/);
});
test('Vector AI checks collection source columns and preserves file mappings and external model generation parameters',()=>{
  const c=fixture('oracle','collection'),v=clone(c.baseline);v.settings.sourceTextColumns=['title'];
  assert.equal(applyVectorAiProfile(c.profile,validateVectorAi(v,c)).source.textColumns[0],'title');
  c.profile.source.kind='file';assert.throws(()=>validateVectorAi(v,c));
  c.profile.mode='existing';c.profile.model='external';
  const e=fixture();e.profile.model='external';e.baseline.search.query='';
  assert.equal(validateVectorAi(e.baseline,e).search.query,'');
  for(const key of ['chunkTokens','overlapTokens','batchSize']) {const value=clone(e.baseline);value.settings[key]++;assert.throws(()=>validateVectorAi(value,e));}
  const value=clone(e.baseline);value.search.query='new text';assert.throws(()=>validateVectorAi(value,e));
});
test('Vector AI request includes metadata and output template, with validation sharing opt-in and bounded evidence',()=>{
  const c=fixture(),prompt=buildVectorAiPrompt(c,'Find Japanese FAQs');
  assert.ok(prompt.includes('responseTemplate'));assert.ok(prompt.includes('targetColumns'));assert.ok(prompt.includes('request-a'));
  assert.ok(!prompt.includes('optionalValidation'));assert.ok(prompt.includes('No extra keys'));assert.ok(prompt.includes('unsaved screen draft'));
  assert.ok(buildVectorAiPrompt(c,'Improve recall','evidence-token').includes('evidence-token'));
  assert.throws(()=>buildVectorAiPrompt(c,' '));assert.throws(()=>buildVectorAiPrompt(c,'a'.repeat(8001)));
  assert.throws(()=>buildVectorAiPrompt(c,'rules','x'.repeat(256*1024)),/vector_ai_size/);
});
function panel({enabled=false,invoke}={}) {
  const c=fixture(),calls=[],applied=[];
  const props={profile:c.profile,search:c.baseline.search,index:c.baseline.index,detail:'private evidence',active:true,enabled,onBusy(){},onApply:v=>applied.push(v)};
  const h=componentHarness('src/features/vector/VectorAiPanel.tsx',props,{globals,dependencies:{
    '@/shared/api/desktop':{ipcRenderer:{invoke:async(...args)=>{calls.push(args);return invoke?invoke(...args):{canceled:true};}}},
    './vectorClient':{vectorCall:async(action,input)=>{calls.push([action,input]);return c.columns;},readVectorFile:async f=>f.text()}
  }});
  return {h,c,calls,applied};
}
function field(h,label,value) {h.node('TextField',n=>n.props.label===label).props.onChange({target:{value}});h.render();}
function check(h,label) {h.node('FormControlLabel',n=>n.props.label===label).props.control.props.onChange({target:{checked:true}});h.render();}
async function prepare(h){
 await h.flush();field(h,'vector_ai_requirements','Find relevant FAQs');await h.click('vector_ai_prepare');await h.flush();
 const deadline=Date.now()+5000;
 while(h.button('vector_ai_prepare')?.props.disabled&&Date.now()<deadline)await h.flush();
 assert.equal(h.button('vector_ai_prepare').props.disabled,false,'Wait for request fingerprinting to complete.');
}
test('Offline Vector AI imports validated JSON, shows differences and applies only after explicit review, with no database writes',async()=>{
  const {h,calls,applied}=panel();await prepare(h);
  assert.equal(h.button('vector_ask_ai').props.disabled,true);
  const prompt=h.node('TextField',n=>n.props.label==='vector_ai_preview').props.value;
  const data=JSON.parse(prompt.slice(prompt.indexOf('{\n'))),next=data.responseTemplate;next.settings.maxResults=25;
  const input=h.node('input',n=>n.props.type==='file');
  input.props.onChange({target:{files:[{text:async()=>JSON.stringify(next)}],value:'fixture.json'}});await h.flush();
  assert.equal(h.button('vector_ai_apply').props.disabled,true);check(h,'vector_ai_accept');await h.click('vector_ai_apply');
  assert.equal(applied.length,1);assert.equal(applied[0].settings.maxResults,25);
  assert.deepEqual(calls.map(c=>c[0]),['table-columns']);h.unmount();
});
test('Vector AI live path requires send consent and keeps invalid answers visible without adoption',async()=>{
  const {h,calls}=panel({enabled:true,invoke:async channel=>channel==='ask-ai'?{success:true,answer:'{"invalid":true}'}:{}});
  await prepare(h);assert.equal(h.button('vector_ask_ai').props.disabled,true);
  check(h,'vector_ai_send_consent');await h.click('vector_ask_ai');await h.flush();
  assert.equal(calls.filter(c=>c[0]==='ask-ai').length,1);
  assert.equal(h.node('TextField',n=>n.props.label==='vector_ai_answer').props.value,'{"invalid":true}');
  assert.equal(h.button('vector_ai_apply'),undefined);h.unmount();
});
test('Changing requirements invalidates answers and unmounting cancels requests and discards late answers',async()=>{
  let resolve;const response=new Promise(r=>{resolve=r;});
  const {h,calls}=panel({enabled:true,invoke:async channel=>channel==='ask-ai'?response:{}});
  await prepare(h);check(h,'vector_ai_send_consent');
  void h.button('vector_ask_ai').props.onClick();await h.flush();
  h.unmount();assert.ok(calls.some(c=>c[0]==='cancel-ai'));
  const before=h.stateWrites.length;resolve({success:true,answer:'{}'});await h.hooks.settle();assert.equal(h.stateWrites.length,before);
  const p=panel();await prepare(p.h);field(p.h,'vector_ai_requirements','new requirements');assert.equal(p.h.node('TextField',n=>n.props.label==='vector_ai_preview'),undefined);p.h.unmount();
});
test('Vector AI fingerprints reopen identical offline contexts and invalidate changed metadata or requirements',async()=>{
  const {vectorAiRequestId}=loadTypeScript('src/features/vector/vectorAi.ts',{},globals);
  const c=fixture(),evidence={profile:c.profile,columns:c.columns,requirements:'Japanese FAQs'};
  assert.equal(await vectorAiRequestId(evidence),await vectorAiRequestId(clone(evidence)));
  assert.notEqual(await vectorAiRequestId(evidence),await vectorAiRequestId({...evidence,requirements:'Other goal'}));
  assert.notEqual(await vectorAiRequestId(evidence),await vectorAiRequestId({...evidence,columns:c.columns.slice(1)}));
});
test('A valid in-app Vector AI answer uses the same review gate as offline JSON and is never automatically adopted',async()=>{
  const {h,applied}=panel({enabled:true,invoke:async(channel,prompt)=>{
    if(channel!=='ask-ai')return{};
    const next=JSON.parse(prompt.slice(prompt.indexOf('{\n'))).responseTemplate;
    next.settings.maxResults=12;return{success:true,answer:JSON.stringify(next)};
  }});
  await prepare(h);check(h,'vector_ai_send_consent');await h.click('vector_ask_ai');await h.flush();
  assert.equal(applied.length,0);assert.equal(h.button('vector_ai_apply').props.disabled,true);
  check(h,'vector_ai_accept');await h.click('vector_ai_apply');assert.equal(applied[0].settings.maxResults,12);h.unmount();
});
test('Vector AI preparation fails explicitly on metadata errors and cannot prepare an empty request',async()=>{
  const {h}=panel();await h.flush();assert.equal(h.button('vector_ai_prepare').props.disabled,true);h.unmount();
  const c=fixture(),p={profile:c.profile,search:c.baseline.search,index:c.baseline.index,detail:'',active:true,enabled:false,onBusy(){},onApply(){throw Error('Must not adopt');}};
  const missing=componentHarness('src/features/vector/VectorAiPanel.tsx',p,{globals,dependencies:{'./vectorClient':{vectorCall:async()=>[],readVectorFile:async()=>''}}});
  await prepare(missing);assert.equal(missing.node('TextField',n=>n.props.label==='vector_ai_preview'),undefined);assert.ok(missing.text().includes('vector_ai_metadata'));missing.unmount();
});
