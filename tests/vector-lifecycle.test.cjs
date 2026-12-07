// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0
const { test } = require('node:test'), assert = require('node:assert/strict'), { EventEmitter } = require('node:events'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { createModelHost } = require('../electron/vector/modelHost'), { registerVectorHandlers } = require('../electron/ipc/vector'), { createSqlBatches } = require('../electron/services/sqlBatches'), { parseMode } = require('../electron/vector/mode'), db = require('../electron/vector/database');
const defer = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
test('Embedding workers are lazy, cancelled promises reject, and old exits cannot terminate a replacement', async () => {
    const children = [];
    const host = createModelHost({ cacheDirectory: '/cache', timeoutMs: 1000, fork: () => { const child = new EventEmitter(); child.postMessage = m => { child.last = m; }; child.kill = () => { child.killed = true; }; children.push(child); return child; } });
    assert.equal(children.length, 0);
    const first = host.request('query', { text: 'old' });
    host.cancel();
    await assert.rejects(first, /stopped/);
    const next = host.request('query', { text: 'new' });
    children[0].emit('exit');
    children[1].emit('message', { id: children[1].last.id, result: { value: 1 } });
    assert.deepEqual(await next, { value: 1 });
    host.stop();
});
test('Embedding worker deadlines terminate hung inference and release the request queue', async () => {
    let killed = false;
    const host = createModelHost({ cacheDirectory: '/cache', timeoutMs: 20, fork: () => Object.assign(new EventEmitter(), { postMessage() { }, kill() { killed = true; } }) });
    await assert.rejects(host.request('query', { text: 'demo' }), /stopped/);
    assert.equal(killed, true);
    assert.equal(host.busy, false);
});
test('Vector IPC reserves the main SQL session for the entire asynchronous embedding/search operation', async () => {
    const state = { type: 'oracle', client: { getMainTransactionState: () => false } }, batches = createSqlBatches(() => state.client), pending = defer(), handlers = new Map(), event = { sender: Object.assign(new EventEmitter(), { id: 9 }) };
    registerVectorHandlers({ ipcMain: { handle: (name, handler) => handlers.set(name, handler) }, state, sqlBatches: batches, getController: () => ({ store: {}, service: { search: () => pending.promise } }), getTransactionState: () => ({ hasUncommittedTx: false }) });
    const request = handlers.get('vector-request'), running = request(event, { action: 'search', input: {} });
    assert.equal(batches.isReserved(), true);
    const duplicate = await request(event, { action: 'search', input: {} });
    assert.equal(duplicate.success, false);
    pending.resolve({ rows: [] });
    assert.equal((await running).success, true);
    assert.equal(batches.isReserved(), false);
});
test('Vector IPC rejects stale connection responses and releases reservations after failures', async () => {
    const original = {}, state = { type: 'oracle', client: original }, batches = createSqlBatches(() => state.client), pending = defer(), handlers = new Map(), event = { sender: { id: 9 } };
    registerVectorHandlers({ ipcMain: { handle: (name, handler) => handlers.set(name, handler) }, state, sqlBatches: batches, getController: () => ({ store: {}, service: { search: () => pending.promise } }), getTransactionState: () => ({}) });
    const running = handlers.get('vector-request')(event, { action: 'search' });
    state.client = {};
    pending.resolve({ rows: [] });
    assert.equal((await running).success, false);
    assert.equal(batches.isReserved(), false);
});
test('Savepoint rollback failure is not hidden by a later RELEASE error or retried as a full rollback', async () => {
    const statements = [], client = { execute: async (sql) => { statements.push(sql); if (sql.startsWith('ROLLBACK TO'))
            throw Error('lost connection'); }, client: { getTransactionStatus: () => 'T' } };
    await assert.rejects(db.atomicWrite(client, 'postgresql', async () => { throw Error('invalid source'); }), /transaction state is unknown/);
    assert.equal(statements.filter(s => s.startsWith('RELEASE')).length, 0);
    assert.equal(statements.filter(s => s === 'ROLLBACK').length, 0);
});
test('Vector command line modes are explicit and batch execution requires a job file', () => {
    assert.deepEqual(parseMode([]), { mode: 'gui' });
    assert.deepEqual(parseMode(['app', '--vector-batch', '--job', 'job.json', '--resume']), { mode: 'batch', jobFile: 'job.json', resume: true });
    assert.throws(() => parseMode(['--vector-batch']), /requires/);
    assert.throws(() => parseMode(['--vector-batch', '--vector-api']), /retired/);
    assert.throws(() => parseMode(['--vector-api']), /retired/);
});
test('Commit-unknown jobs cannot resume and cannot overwrite the original checkpoint', async (t) => {
    const { runJob } = require('../electron/vector/jobs'), { createVectorStore } = require('../electron/vector/store'), { MODEL, profile } = require('../electron/vector/profile');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mb-vector-resume-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const store = createVectorStore(dir), p = profile({ format: 'monabase-vector-profile', version: 1, id: 'p', dbType: 'oracle', connectionName: 'test', schema: 'TEST', table: 'MBT_T', idColumn: 'ID', vectorColumn: 'V', textColumns: ['CONTENT'], returnColumns: ['CONTENT'], dimensions: 384, model: MODEL });
    store.saveProfile(p);
    const record = { profileHash: require('../electron/vector/profile').hash(JSON.stringify(p)), status: 'commit-unknown', cursor: 2 };
    store.writeJob('j', record);
    await assert.rejects(runJob({ store, model: {}, client: {}, input: { id: 'j', profileId: 'p', resume: true } }), /outcome is unknown/);
    assert.deepEqual(store.readJob('j'), record);
});
test('A failed commit persists uncertainty before any resume cursor advances and is never silently retried', async (t) => {
    const { loadModule } = require('./helpers/loadModule.cjs'), { createVectorStore } = require('../electron/vector/store'), { MODEL, profile } = require('../electron/vector/profile');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mb-vector-commit-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const store = createVectorStore(dir), p = profile({ format: 'monabase-vector-profile', version: 1, id: 'p', dbType: 'oracle', connectionName: 'test', schema: 'TEST', table: 'MBT_T', idColumn: 'ID', vectorColumn: 'EMBEDDING', textColumns: ['CONTENT'], returnColumns: ['CONTENT'], dimensions: 384, model: MODEL, mode: 'collection', source: { kind: 'file', idColumn: 'id', textColumns: ['text'] } });
    store.saveProfile(p);
    const sourceId = store.saveImport([{ id: 'one', text: 'Demo text' }]);
    let commits = 0, writes = 0;
    const { runJob } = loadModule('electron/vector/jobs.js', { './database': { writable() { }, validateTarget: async () => { }, unchanged: async () => false, atomicWrite: async (c, d, f) => f(), writeDocument: async () => { writes++; } } }, {}, { strict: false });
    const input = { id: 'j', profileId: 'p', sourceId }, client = { commit: async () => { commits++; throw Error('reply lost'); }, rollback: async () => { throw Error('Must not roll back an unknown commit'); } }, model = { request: async () => ({ chunks: [{ text: 'Demo text', vector: [1] }] }) };
    await assert.rejects(runJob({ store, client, model, input }), /outcome is unknown/);
    assert.equal(store.readJob('j').status, 'commit-unknown');
    assert.equal(store.readJob('j').cursor, undefined);
    assert.equal(writes, 1);
    assert.equal(commits, 1);
    await assert.rejects(runJob({ store, client, model, input: { ...input, resume: false } }), /outcome is unknown/);
    assert.equal(commits, 1);
});
test('Cancelling a model download cannot cancel an unrelated SQL script',async()=>{
 const client={breakExecution:async()=>{throw Error('Unexpected native cancellation');}},state={type:'oracle',client},batches=createSqlBatches(()=>client),handlers=new Map(),event={sender:{id:8}};batches.begin(event,'ordinary-sql');const batch=batches.enter(event,'ordinary-sql');registerVectorHandlers({ipcMain:{handle:(name,handler)=>handlers.set(name,handler)},state,sqlBatches:batches,getController:()=>({store:{},cancelModel(){}}),getTransactionState:()=>({})});assert.equal((await handlers.get('vector-request')(event,{action:'cancel'})).success,true);assert.equal(batch.cancelled,false);batch.active=false;batches.end(event,'ordinary-sql');
});
