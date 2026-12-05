// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { MODEL, profile, vector, fingerprint } = require('../electron/vector/profile');
const sql = require('../electron/vector/sql'), { records, csv } = require('../electron/vector/files'), { createVectorStore } = require('../electron/vector/store'), { jobLock } = require('../electron/vector/jobs');
const base = (extra = {}) => profile({ format: 'monabase-vector-profile', version: 1, id: 'demo', label: 'Demo', dbType: 'postgresql', connectionName: 'test', schema: 'test', table: 'documents', idColumn: 'id', vectorColumn: 'embedding', textColumns: ['content'], returnColumns: ['content'], dimensions: 3, model: 'external', ...extra });
const folder = t => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mb-vector-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };
test('Vector profiles reject credentials, unsupported models, bad dimensions and overlapping chunks', () => {
    assert.throws(() => base({ password: 'secret' }), /unknown fields/);
    assert.throws(() => base({ dbType: 'mysql' }), /Oracle/);
    assert.throws(() => base({ model: MODEL }), /384/);
    assert.throws(() => base({ model: { ...MODEL, revision: 'latest' }, dimensions: 384 }), /pinned/);
    assert.throws(() => base({ chunkTokens: 32, overlapTokens: 32 }), /overlap/);
    assert.throws(() => base({ id: '../escape' }), /profile ID/);
    assert.equal(base().searchMode, 'exact');
    assert.throws(() => vector([0, 0, 0], 3), /zero/);
    assert.throws(() => vector([NaN, 1, 2], 3), /dimensions/);
    assert.throws(() => vector([1, 2], 3), /dimensions/);
    assert.deepEqual(vector([0, 0, 0], 3, 'l2'), [0, 0, 0]);
});
test('Vector SQL quotes identifiers, binds malicious text, qualifies operators and forces the exact baseline', () => {
    const p = base({ table: 'x"; DROP TABLE y;--' }), r = sql.search(p, { vector: [1, 0, 0], filters: [{ column: 'content', operator: 'contains', value: "%'; DELETE FROM x;--" }] }, { extensionSchema: 'extensions' });
    assert.match(r.sql, /"x""; DROP TABLE y;--"/);
    assert.match(r.sql, /OPERATOR\("extensions"\.<=>\)/);
    assert.match(r.sql, /\+ 0\)/);
    assert.ok(!r.sql.includes('DELETE'));
    assert.ok(Object.values(r.binds).some(v => String(v).includes('DELETE')));
    assert.throws(() => sql.search(p, { vector: [1, 0, 0], filters: [{ column: 'secret', operator: 'eq', value: 1 }] }), /Unsupported/);
    assert.throws(() => sql.search(p, { vector: [1, 0, 0], limit: 1001 }), /range/);
    assert.throws(() => sql.indexDdl(p, { name: 'idx', m: 32, efConstruction: 4 }), /twice/);
    assert.match(sql.search(base({ dbType: 'oracle' }), { vector: [1, 0, 0], mode: 'approximate' }).sql, /FETCH APPROX FIRST/);
});
test('CSV and JSON snapshots preserve quoted newlines and reject duplicate IDs and nested values', () => {
    assert.deepEqual(csv('id,text\r\n1,"Hello,\nworld"\r\n2,"a""b"'), [{ id: '1', text: 'Hello,\nworld' }, { id: '2', text: 'a"b' }]);
    const source = { idColumn: 'id', textColumns: ['text'] };
    assert.equal(records('\uFEFFid,text\n1,こんにちは', 'csv', source)[0].text, 'こんにちは');
    assert.throws(() => records('[{"id":1},{"id":"1"}]', 'json', source), /unique/);
    assert.throws(() => records('[{"id":1,"text":{}}]', 'json', source), /scalar/);
    assert.throws(() => csv('id,id\n1,2'), /unique/);
    assert.throws(() => csv('id,text\n1,"x'), /Unclosed/);
    assert.throws(() => csv('id,text\n1,"x"bad'), /Unexpected/);
});
test('Vector store saves portable profiles and cases and never persists a plaintext API token', t => {
    const d = folder(t), vault = { available: () => true, prepareWrite: input => ({ record: { encryptedCredentials: { apiKey: Buffer.from(input.apiKey).toString('base64') } }, commit() { } }), read: r => ({ apiKey: Buffer.from(r.encryptedCredentials.apiKey, 'base64').toString() }) };
    const store = createVectorStore(d, vault), p = store.saveProfile(base());
    assert.deepEqual(store.loadProfile(p.id), p);
    assert.equal(store.profiles().length, 1);
    assert.equal(store.settings().api.enabled, false);
    const key = store.rotateApiKey();
    assert.equal(store.apiKey(), key);
    assert.ok(!fs.readFileSync(path.join(d, 'api-secret.json'), 'utf8').includes(key));
    const s = store.settings();
    assert.throws(() => store.saveSettings({ ...s, api: { ...s.api, host: '0.0.0.0' } }), /LAN/);
    assert.throws(() => store.saveSettings({ ...s, api: { ...s.api, host: '0.0.0.0', allowLan: true } }), /TLS/);
    store.saveCases(p.id, [{ query: 'Find a document', expectedIds: ['1'], limit: 1 }]);
    assert.equal(store.readCases(p.id)[0].limit, 1);
    assert.throws(() => createVectorStore(folder(t), { available: () => false }).rotateApiKey(), /Secure/);
    fs.symlinkSync(d, path.join(d, 'profiles', 'symlink.json'), 'junction');
    assert.throws(() => store.loadProfile('symlink'));
});
test('Profile and job locks prevent concurrent writers and release only their own directory', t => { const d = folder(t), release = jobLock(d, 'profile-demo'); assert.throws(() => jobLock(d, 'profile-demo'), /already running/); release(); jobLock(d, 'profile-demo')(); assert.equal(fs.readdirSync(path.join(d, 'job-locks')).length, 0); });
test('Embedding fingerprints include model revision and chunk configuration independently of search metric', () => { const p = base({ model: MODEL, dimensions: 384 }); assert.notEqual(fingerprint(p), fingerprint({ ...p, chunkTokens: 128 })); assert.equal(fingerprint(p), fingerprint({ ...p, metric: 'l2' })); });
test('Oracle vector search remains read-only without allowing arbitrary package functions',()=>{
 const {isReadOnlySql}=require('../electron/services/readOnlySql');const p=base({dbType:'oracle'});const statement=sql.search(p,{vector:[1,0,0],textLimit:2000},{columns:[{name:'content',type:'CLOB'},{name:'id',type:'NUMBER'}]});assert.equal(isReadOnlySql(statement.sql,'oracle'),true);assert.ok(!statement.sql.includes('DBMS_LOB'));assert.equal(isReadOnlySql('SELECT custom_write_function() FROM dual','oracle'),false);assert.equal(isReadOnlySql('SELECT DBMS_LOB.WRITE(x) FROM dual','oracle'),false);assert.equal(isReadOnlySql('SELECT owner.TO_VECTOR(x) FROM dual','oracle'),false);
});
