// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0
const { test } = require('node:test'), assert = require('node:assert/strict'), { randomBytes } = require('node:crypto');
const { loadModule } = require('../helpers/loadModule.cjs'), { profile } = require('../../electron/vector/profile'), db = require('../../electron/vector/database'), sql = require('../../electron/vector/sql');
if (process.env.MONABASE_VECTOR_DISPOSABLE !== '1')
    throw new Error('Set MONABASE_VECTOR_DISPOSABLE=1 for the isolated vector fixtures.');
for (const type of (process.env.MONABASE_VECTOR_DATABASES || 'postgresql,oracle').split(','))
    test(type + ': vector search, metadata, HNSW and rollback preserve native transactions', { timeout: 120000 }, async (t) => {
        assert.ok(['oracle', 'postgresql'].includes(type));
        const config = { dbType: type, host: '127.0.0.1', port: type === 'oracle' ? 1522 : 15432, database: type === 'oracle' ? 'FREEPDB1' : 'mb_vector_test', user: 'test', password: 'test', schema: 'test', name: 'vector-test', queryTimeout: 30 };
        const Client = loadModule('electron/' + (type === 'oracle' ? 'oracle/oracleClient' : 'postgres/postgresClient') + '.js', { electron: { app: { isPackaged: true } } }, {}, { strict: false }), client = new Client(), observer = new Client();
        const name = 'MBT_' + randomBytes(6).toString('hex').toUpperCase(), schema = type === 'oracle' ? 'TEST' : 'test';
        const p = profile({ format: 'monabase-vector-profile', version: 1, id: 'native', dbType: type, connectionName: 'vector-test', schema, table: name, idColumn: 'id', vectorColumn: 'embedding', textColumns: ['content'], returnColumns: ['content'], model: 'external', dimensions: 3, maxResults: 3 });
        let created = false;
        t.after(async () => { const errors = []; try {
            await client.rollback();
            if (created) {
                await db.execute(client, 'DROP TABLE ' + sql.table(p));
                await client.commit();
            }
        }
        catch (e) {
            errors.push(e.message);
        } for (const c of [client, observer])
            try {
                await c.disconnect();
            }
            catch (e) {
                errors.push(e.message);
            } assert.deepEqual(errors, []); });
        await client.connect(config);
        await observer.connect(config);
        assert.equal((await db.capabilities(client, type)).supported, true);
        await db.execute(client, 'CREATE TABLE ' + sql.table(p) + ' ("id" ' + (type === 'oracle' ? 'NUMBER' : 'integer') + ' PRIMARY KEY,"content" ' + (type === 'oracle' ? 'VARCHAR2(500)' : 'text') + ',"embedding" ' + (type === 'oracle' ? 'VECTOR(3,FLOAT32)' : 'vector(3)') + ')');
        created = true;
        for (const [id, text, v] of [[1, 'OracleとPostgreSQL', [1, 0, 0]], [2, 'Database tools', [0.9, 0.1, 0]], [3, 'Cooking', [0, 0, 1]]])
            await db.execute(client, 'INSERT INTO ' + sql.table(p) + ' VALUES (:id,:text,' + (type === 'oracle' ? 'TO_VECTOR(:v)' : ':v') + ')', { id, text, v: JSON.stringify(v) });
        await client.commit();
        if (type === 'oracle')
            assert.ok(Array.isArray((await db.execute(client, 'SELECT "embedding" FROM ' + sql.table(p) + ' WHERE "id"=1')).rows[0].embedding));
        const cols = await db.columns(client, type, schema, name);
        assert.equal(cols.find(c => c.name === 'id').uniqueKey, true);
        assert.ok((await db.listColumns(client, type, schema)).some(c => c.table === name && c.column === 'embedding'));
        const exact = await db.runSearch(client, p, { vector: [1, 0, 0], mode: 'exact', limit: 2 });
        assert.deepEqual(Array.from(exact.rows, r => Number(r.id)), [1, 2]);
        assert.ok(Number(exact.rows[0]._vector_distance) < 0.00001);
        const filtered = await db.runSearch(client, p, { vector: [1, 0, 0], filters: [{ column: 'content', operator: 'contains', value: 'PostgreSQL' }] });
        assert.equal(filtered.rows.length, 1);
        await assert.rejects(db.runSearch(client, { ...p, dimensions: 4 }, { vector: [1, 0, 0, 0] }), /dimension/);
        await db.execute(client, sql.indexDdl(p, { name: name + '_I', m: 16, efConstruction: 64, accuracy: 95 }, await db.capabilities(client, type)));
        await client.commit();
        assert.ok((await db.indexes(client, p)).some(i => i.name === name + '_I'));
        const approximate = await db.runSearch(client, p, { vector: [1, 0, 0], mode: 'approximate', limit: 2 });
        assert.equal(Number(approximate.rows[0].id), 1);
        await db.execute(client, 'UPDATE ' + sql.table(p) + ' SET "content"=:text WHERE "id"=1', { text: 'pending' });
        assert.equal(client.getMainTransactionState(), true);
        await db.capabilities(client, type);
        const aiColumns = await db.columns(client, type, schema, name);
        const { loadTypeScript } = require('../helpers/loadTypeScript.cjs');
        const { vectorAiBaseline, buildVectorAiPrompt, parseVectorAi, applyVectorAiProfile } = loadTypeScript('src/features/vector/vectorAi.ts', {}, { TextEncoder, structuredClone, Error });
        const baseline = vectorAiBaseline(p, { query: '', filters: [] }, { name: '', m: 16, efConstruction: 64, accuracy: 95 }, 'native-ai');
        const context = { requestId: 'native-ai', profile: p, columns: aiColumns, sourceColumns: [], baseline };
        const prompt = buildVectorAiPrompt(context, 'Return only the Japanese document, with at most two results.');
        assert.ok(prompt.includes('targetColumns'));
        assert.ok(!prompt.includes('pending'));
        const proposed = structuredClone(baseline);
        proposed.settings.maxResults = 2;
        proposed.search.filters = [{ column: 'content', operator: 'contains', value: 'pending' }];
        const accepted = parseVectorAi(JSON.stringify(proposed), context);
        const draft = applyVectorAiProfile(p, accepted);
        assert.equal(draft.maxResults, 2);
        const aiSearch = await db.runSearch(client, draft, { vector: [1, 0, 0], filters: accepted.search.filters });
        assert.equal(aiSearch.rows.length, 1);
        assert.equal(Number(aiSearch.rows[0].id), 1);
        const invalid = structuredClone(proposed);
        invalid.settings.returnColumns = ['nonexistent_column'];
        assert.throws(() => parseVectorAi(JSON.stringify(invalid), context));
        assert.equal(client.getMainTransactionState(), true);
        assert.notEqual((await db.execute(observer, 'SELECT "content" FROM ' + sql.table(p) + ' WHERE "id"=1')).rows[0].content, 'pending');
        await assert.rejects(db.atomicWrite(client, type, async () => { await db.execute(client, 'UPDATE ' + sql.table(p) + ' SET "content"=:text WHERE "id"=2', { text: 'discard' }); throw new Error('Injected failure'); }), /Injected failure/);
        assert.equal((await db.execute(client, 'SELECT "content" FROM ' + sql.table(p) + ' WHERE "id"=1')).rows[0].content, 'pending');
        assert.equal((await db.execute(client, 'SELECT "content" FROM ' + sql.table(p) + ' WHERE "id"=2')).rows[0].content, 'Database tools');
        await client.rollback();
    });
for (const type of (process.env.MONABASE_VECTOR_DATABASES || 'postgresql,oracle').split(','))
    test(type + ': managed chunk previews, stale sources, dedicated batches and saved search cases', { timeout: 120000 }, async (t) => {
        const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { createVectorStore } = require('../../electron/vector/store'), { createVectorService } = require('../../electron/vector/service'), { runJob } = require('../../electron/vector/jobs'), { hash, MODEL } = require('../../electron/vector/profile');
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mb-vector-native-')), store = createVectorStore(root), name = 'MBT_' + randomBytes(6).toString('hex').toUpperCase(), schema = type === 'oracle' ? 'TEST' : 'test';
        const Client = loadModule('electron/' + (type === 'oracle' ? 'oracle/oracleClient' : 'postgres/postgresClient') + '.js', { electron: { app: { isPackaged: true } } }, {}, { strict: false }), client = new Client(), worker = new Client(), observer = new Client(), created = [];
        const config = { dbType: type, name: 'test', host: '127.0.0.1', port: type === 'oracle' ? 1522 : 15432, database: type === 'oracle' ? 'FREEPDB1' : 'mb_vector_test', user: 'test', password: 'test', schema: 'test', queryTimeout: 10 };
        const source = sql.quote(schema) + '.' + sql.quote(name + '_S'), p = profile({ format: 'monabase-vector-profile', version: 1, id: 'collection', dbType: type, connectionName: 'test', schema, table: name + '_C', idColumn: 'ID', vectorColumn: 'EMBEDDING', textColumns: ['CONTENT'], returnColumns: ['CONTENT', 'SOURCE_ID'], dimensions: 384, model: MODEL, mode: 'collection', source: { kind: 'table', schema, table: name + '_S', idColumn: 'id', textColumns: ['body'] }, batchSize: 1 });
        store.saveProfile(p);
        const model = { request: async (action, input) => ({ textHash: hash(input.text), chunks: [{ text: input.text, vector: [1, ...Array(383).fill(0)] }] }), cancel() { }, stop() { } };
        t.after(async () => { const errors = []; for (const c of [client, worker])
            try {
                await c.rollback();
            }
            catch (e) {
                errors.push(e.message);
            } for (const name of created.reverse())
            try {
                await db.execute(client, 'DROP TABLE ' + name);
                await client.commit();
            }
            catch (e) {
                errors.push(e.message);
            } for (const c of [client, worker, observer])
            try {
                await c.disconnect();
            }
            catch (e) {
                errors.push(e.message);
            } fs.rmSync(root, { recursive: true, force: true }); assert.deepEqual(errors, []); });
        for (const c of [client, worker, observer])
            await c.connect(config);
        await db.execute(client, 'CREATE TABLE ' + source + ' ("id" ' + (type === 'oracle' ? 'NUMBER' : 'integer') + ' PRIMARY KEY,"body" ' + (type === 'oracle' ? 'VARCHAR2(500)' : 'text') + ')');
        created.push(source);
        for (const id of [1, 2])
            await db.execute(client, 'INSERT INTO ' + source + ' VALUES (:id,:body)', { id, body: 'Japanese 日本語 document ' + id });
        await client.commit();
        const service = createVectorService({ store, model, getConnection: () => ({ client, dbType: type, connectionName: 'test' }) });
        const review = await service.review({ profile: p, kind: 'collection' });
        assert.match(review.sql, /CREATE TABLE/);
        await service.applyReview({ profile: p, token: review.token });
        created.push(sql.table(p));
        await client.commit();
        await assert.rejects(service.applyReview({ profile: p, token: review.token }), /expired/);
        const preview = await service.preview({ profile: p, limit: 2 });
        assert.equal(preview.documents.length, 2);
        await service.applyPreview({ profile: p, token: preview.token });
        assert.equal(client.getMainTransactionState(), true);
        assert.equal(Number((await db.execute(observer, 'SELECT COUNT(*) AS "n" FROM ' + sql.table(p))).rows[0].n), 0);
        await client.rollback();
        assert.equal(Number((await db.execute(client, 'SELECT COUNT(*) AS "n" FROM ' + sql.table(p))).rows[0].n), 0);
        const stale = await service.preview({ profile: p, limit: 1 });
        await db.execute(client, 'UPDATE ' + source + ' SET "body"=:body WHERE "id"=1', { body: 'Changed after preview' });
        await assert.rejects(service.applyPreview({ profile: p, token: stale.token }), /source changed/);
        assert.equal((await db.execute(client, 'SELECT "body" FROM ' + source + ' WHERE "id"=1')).rows[0].body, 'Changed after preview');
        await client.rollback();
        await db.execute(client, 'INSERT INTO ' + source + ' VALUES (99,:body)', { body: 'uncommitted GUI edit' });
        const record = await runJob({ store, model, client: worker, input: { id: 'batch', profileId: p.id }, signal: new AbortController().signal });
        assert.equal(record.status, 'completed');
        assert.equal(record.updated, 2);
        assert.equal(client.getMainTransactionState(), true);
        assert.equal((await db.execute(client, 'SELECT "body" FROM ' + source + ' WHERE "id"=99')).rows[0].body, 'uncommitted GUI edit');
        await client.rollback();
        const resumed = await runJob({ store, model, client: worker, input: { id: 'batch', profileId: p.id, resume: true }, signal: new AbortController().signal });
        assert.equal(resumed.processed, 2);
        const next = await runJob({ store, model, client: worker, input: { id: 'again', profileId: p.id }, signal: new AbortController().signal });
        assert.equal(next.updated, 0);
        assert.equal(next.skipped, 2);
        const rows = await service.search({ profile: p, queryText: 'Japanese' });
        assert.equal(rows.rows.length, 2);
        store.saveCases(p.id, [{ query: 'Japanese', expectedIds: [String(rows.rows[0].ID)], limit: 10 }]);
        assert.equal((await service.testCases({ profile: p }))[0].passed, true);
        const before = store.readJob('batch');
        store.writeJob('batch', { ...before, status: 'commit-unknown' });
        await assert.rejects(runJob({ store, model, client: worker, input: { id: 'batch', profileId: p.id, resume: true } }), /outcome is unknown/);
    });
