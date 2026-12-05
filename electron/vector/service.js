// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0
'use strict';
const { randomUUID } = require('node:crypto');
const { profile, hash, fingerprint, integer, vector, fail } = require('./profile');
const db = require('./database'), sql = require('./sql');
const { jobLock } = require('./jobs');
function createVectorService({ store, model, getConnection, now = Date.now }) {
    const reviews = new Map(), previews = new Map();
    let cancellation = 0;
    function connection(p) {
        const c = getConnection();
        if (!c?.client || !['oracle', 'postgresql'].includes(c.dbType))
            fail('Connect to Oracle or PostgreSQL.');
        if (p && (p.dbType !== c.dbType || p.connectionName !== c.connectionName))
            fail('The profile belongs to a different connection.');
        return c;
    }
    function prune(map) { for (const [k, v] of map)
        if (now() - v.created > 10 * 60 * 1000)
            map.delete(k); if (map.size >= 4)
        fail('Too many pending vector previews. Apply, cancel or wait for them to expire.'); }
    const stamp = client => client.connection || client.client || client;
    function take(map, token, p, client) {
        const value = map.get(token);
        map.delete(token);
        if (!value || now() - value.created > 10 * 60 * 1000 || value.client !== client || value.physical !== stamp(client) || value.profileHash !== hash(JSON.stringify(p)))
            fail('This preview expired or the connection/profile changed. Prepare it again.');
        return value;
    }
    async function queryVector(p, input) {
        if (input.queryText !== undefined) {
            if (p.model === 'external')
                fail('This profile requires an existing query vector.');
            return (await model.request('query', { text: input.queryText })).chunks[0].vector;
        }
        return vector(input.vector, p.dimensions, p.metric);
    }
    async function search(input) {
        const p = profile(input.profile), c = connection(p), physical = stamp(c.client), epoch = cancellation, v = await queryVector(p, input);
        if (epoch !== cancellation || connection(p).client !== c.client || stamp(c.client) !== physical)
            fail('Vector operation cancelled or connection changed.');
        return db.runSearch(c.client, p, { ...input, vector: v, mode: input.mode || p.searchMode });
    }
    async function compare(input) {
        const p = profile(input.profile), c = connection(p), physical = stamp(c.client), epoch = cancellation, v = await queryVector(p, input);
        if (epoch !== cancellation || connection(p).client !== c.client || stamp(c.client) !== physical)
            fail('Vector comparison cancelled or connection changed.');
        const params = { vector: v, filters: input.filters, limit: input.limit };
        const exact = await db.runSearch(c.client, p, { ...params, mode: 'exact' }), approximate = await db.runSearch(c.client, p, { ...params, mode: 'approximate' }), ids = new Set(exact.rows.map(r => String(r[p.idColumn]))), matched = approximate.rows.filter(r => ids.has(String(r[p.idColumn]))).length;
        return { exact, approximate, matched, baselineCount: ids.size, recall: ids.size ? matched / ids.size : null };
    }
    async function review(input) {
        const p = profile(input.profile), { client } = connection(p);
        db.writable(client);
        prune(reviews);
        let definition, metadata;
        const context = p.dbType === 'postgresql' ? await db.capabilities(client, p.dbType) : {};
        if (input.kind === 'collection') {
            if (p.mode !== 'collection')
                fail('Choose a managed collection profile.');
            if (await db.validateTarget(client, p, { missing: true }))
                fail('The destination table already exists.');
            if (p.source.kind !== 'file')
                await db.validateTarget(client, p, { source: true });
            definition = sql.collectionDdl(p, context);
            metadata = null;
        }
        else if (input.kind === 'index') {
            metadata = await db.validateTarget(client, p);
            definition = sql.indexDdl(p, input.index || {}, context);
        }
        else
            fail('Unknown vector DDL operation.');
        const token = randomUUID();
        reviews.set(token, { client, physical: stamp(client), profileHash: hash(JSON.stringify(p)), created: now(), definition, metadata, kind: input.kind });
        return { token, sql: definition, mayCommit: true };
    }
    async function applyReview(input) {
        const p = profile(input.profile), { client } = connection(p);
        db.writable(client);
        const r = take(reviews, input.token, p, client), metadata = await db.validateTarget(client, p, { missing: r.kind === 'collection' });
        if (r.kind === 'collection' ? Boolean(metadata) : metadata.fingerprint !== r.metadata.fingerprint)
            fail('The table changed after review. Prepare the operation again.');
        await db.execute(client, r.definition);
        return { applied: true };
    }
    async function preview(input) {
        const p = profile(input.profile), { client } = connection(p), epoch = cancellation;
        db.writable(client);
        prune(previews);
        if (p.model === 'external')
            fail('Text generation requires the local model.');
        await db.validateTarget(client, p);
        const s = p.source || p, imported = s.kind === 'file' ? store.readImport(input.sourceId) : null;
        if (s.kind === 'file' && !imported)
            fail('Import a source file first.');
        const rows = imported ? imported.slice(0, integer(input.limit ?? 5, 1, 20)) : await db.readSource(client, p, input.after, integer(input.limit ?? 5, 1, 20)), documents = [];
        let count = 0;
        for (const row of rows) {
            const text = imported ? row.text : s.textColumns.map(k => String(row[k] ?? '')).join('\n\n');
            if (!text.trim())
                continue;
            const generated = await model.request('document', { text, chunkTokens: p.chunkTokens, overlapTokens: p.overlapTokens });
            if (epoch !== cancellation || connection(p).client !== client)
                fail('Vector preview cancelled or connection changed.');
            if (p.mode === 'existing' && generated.chunks.length !== 1)
                fail('This text needs multiple chunks. Use a separate managed collection.');
            count += generated.chunks.length;
            if (count > 256)
                fail('Preview exceeds 256 chunks. Reduce the preview row count.');
            const sourceId = imported ? row.id : row[s.idColumn];
            if (sourceId === null || sourceId === undefined || !['string', 'number'].includes(typeof sourceId) || (typeof sourceId === 'number' && !Number.isSafeInteger(sourceId)))
                fail('Choose a non-null text or numeric source key.');
            documents.push({ id: sourceId, textHash: generated.textHash, chunks: generated.chunks });
        }
        const token = randomUUID();
        previews.set(token, { client, physical: stamp(client), profileHash: hash(JSON.stringify(p)), created: now(), documents });
        return { token, documents, modelKey: fingerprint(p), rowsRead: rows.length };
    }
    async function applyPreview(input) {
        const p = profile(input.profile), { client } = connection(p), r = take(previews, input.token, p, client);
        db.writable(client);
        const release = jobLock(store.directory, 'profile-' + hash(p.id).slice(0, 48));
        try {
            await db.atomicWrite(client, p.dbType, async () => { for (const d of r.documents)
                await db.writeDocument(client, p, d, d.chunks, fingerprint(p)); });
        }
        finally {
            release();
        }
        return { rows: r.documents.length, chunks: r.documents.reduce((n, d) => n + d.chunks.length, 0), requiresCommit: true };
    }
    async function testCases(input) {
        const p = profile(input.profile), cases = store.readCases(p.id), results = [];
        for (const c of cases) {
            const r = await search({ profile: p, queryText: c.query, limit: Math.min(c.limit, p.maxResults) }), actual = r.rows.map(row => String(row[p.idColumn])), found = c.expectedIds.filter(id => actual.includes(id));
            results.push({ limit: c.limit, query: c.query, expectedIds: c.expectedIds, actualIds: actual, passed: c.expectedIds.length ? found.length === c.expectedIds.length : actual.length === 0, elapsedMs: r.elapsedMs });
        }
        return results;
    }
    return { search, compare, review, applyReview, preview, applyPreview, testCases, queryVector,
        capabilities: () => { const c = connection(); return db.capabilities(c.client, c.dbType); },
        listColumns: (schema, offset) => { const c = connection(); return db.listColumns(c.client, c.dbType, schema, offset); },
        columns: (schema, table) => { const c = connection(); return db.columns(c.client, c.dbType, schema, table); },
        indexes: async (input) => { const p = profile(input), c = connection(p); await db.validateTarget(c.client, p); return db.indexes(c.client, p); },
        cancel: () => { cancellation++; previews.clear(); model.cancel(); }, clear: () => { cancellation++; reviews.clear(); previews.clear(); model.stop(); } };
}
module.exports = { createVectorService };
