// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0
const { test } = require('node:test'), assert = require('node:assert/strict'), { randomBytes } = require('node:crypto'), { fork } = require('node:child_process'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { loadModule } = require('../helpers/loadModule.cjs'), { MODEL, profile } = require('../../electron/vector/profile'), { createVectorStore } = require('../../electron/vector/store'), { createModelHost } = require('../../electron/vector/modelHost'), { runJob } = require('../../electron/vector/jobs'), { createVectorService } = require('../../electron/vector/service'), db = require('../../electron/vector/database'), sql = require('../../electron/vector/sql');
if (process.env.MONABASE_VECTOR_DISPOSABLE !== '1' || !process.env.MONABASE_VECTOR_MODEL_CACHE)
    throw Error('Set MONABASE_VECTOR_DISPOSABLE=1 and MONABASE_VECTOR_MODEL_CACHE to a prepared local cache. This test never downloads models.');
for (const type of ['postgresql', 'oracle'])
    test(type + ': real offline multilingual embeddings feed native vector search', { timeout: 180000 }, async (t) => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mb-vector-model-')), store = createVectorStore(dir), name = 'MBT_' + randomBytes(6).toString('hex').toUpperCase(), schema = type === 'oracle' ? 'TEST' : 'test';
        const host = createModelHost({ fork: file => fork(file, [], { stdio: ['ignore', 'pipe', 'pipe', 'ipc'] }), cacheDirectory: path.resolve(process.env.MONABASE_VECTOR_MODEL_CACHE), timeoutMs: 120000 });
        const Client = loadModule('electron/' + (type === 'oracle' ? 'oracle/oracleClient' : 'postgres/postgresClient') + '.js', { electron: { app: { isPackaged: true } } }, {}, { strict: false }), client = new Client();
        const config = { dbType: type, name: 'test', host: '127.0.0.1', port: type === 'oracle' ? 1522 : 15432, database: type === 'oracle' ? 'FREEPDB1' : 'mb_vector_test', user: 'test', password: 'test', schema: 'test', queryTimeout: 20 };
        let created = false;
        const p = profile({ format: 'monabase-vector-profile', version: 1, id: 'local', dbType: type, connectionName: 'test', schema, table: name, idColumn: 'ID', vectorColumn: 'EMBEDDING', textColumns: ['CONTENT'], returnColumns: ['CONTENT', 'SOURCE_ID'], dimensions: 384, model: MODEL, mode: 'collection', source: { kind: 'file', idColumn: 'id', textColumns: ['text'] } });
        store.saveProfile(p);
        t.after(async () => { host.stop(); const failures = []; try {
            await client.rollback();
            if (created) {
                await db.execute(client, 'DROP TABLE ' + sql.table(p));
                await client.commit();
            }
        }
        catch (e) {
            failures.push(e.message);
        } try {
            await client.disconnect();
        }
        catch (e) {
            failures.push(e.message);
        } fs.rmSync(dir, { recursive: true, force: true }); assert.deepEqual(failures, []); });
        await client.connect(config);
        await db.execute(client, sql.collectionDdl(p, await db.capabilities(client, type)));
        created = true;
        await client.commit();
        const snapshot = require('../../electron/vector/files').records(JSON.stringify([{ id: 'git', text: 'MonaBase tracks stored procedure source code changes with Git version control.' }, { id: 'cooking', text: '野菜を細かく切ってスープを作ります。' }]), 'json', p.source), sourceId = store.saveImport(snapshot);
        const record = await runJob({ store, model: host, client, input: { id: 'real-model', profileId: p.id, sourceId }, signal: new AbortController().signal });
        assert.equal(record.updated, 2);
        const service = createVectorService({ store, model: host, getConnection: () => ({ client, dbType: type, connectionName: 'test' }) }), found = await service.search({ profile: p, queryText: 'データベースのソースをGitで管理する', limit: 2 });
        assert.equal(found.rows[0].SOURCE_ID, 'git');
        assert.ok(Number(found.rows[0]._vector_distance) < Number(found.rows[1]._vector_distance));
        const query = await host.request('query', { text: 'version control' }), norm = Math.sqrt(query.chunks[0].vector.reduce((n, v) => n + v * v, 0));
        assert.ok(Math.abs(norm - 1) < 0.0001);
        assert.equal(query.chunks[0].vector.length, 384);
    });
