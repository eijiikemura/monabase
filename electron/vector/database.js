// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0
'use strict';
const { quote, table, search } = require('./sql');
const { identifier, integer, hash, fail } = require('./profile');
async function execute(client, sql, binds = {}, background = false) { return client.execute(sql, binds, null, false, background); }
async function capabilities(client, db) {
    if (!['oracle', 'postgresql'].includes(db))
        return { supported: false, reason: 'Vector search requires Oracle AI Vector Search or PostgreSQL with pgvector.' };
    if (db === 'postgresql') {
        const r = await execute(client, "SELECT extversion AS version,n.nspname AS schema FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace WHERE extname='vector'", {}, true);
        return r.rows.length ? { supported: true, extensionVersion: r.rows[0].version, extensionSchema: r.rows[0].schema } : { supported: false, reason: 'Install and enable pgvector in this database before using vector search.' };
    }
    try {
        await execute(client, "SELECT VECTOR_DIMENSION_COUNT(TO_VECTOR('[1,0]')) AS dimensions FROM dual", {}, true);
        return { supported: true };
    }
    catch (e) {
        if ([904, 902, 933].includes(e.errorNum))
            return { supported: false, reason: 'This Oracle database does not provide the required VECTOR functions.' };
        throw e;
    }
}
async function listColumns(client, db, schema, offset = 0) {
    identifier(schema);
    integer(offset, 0, 1000000);
    const sql = db === 'oracle' ?
        'SELECT TABLE_NAME AS "table",COLUMN_NAME AS "column" FROM ALL_TAB_COLUMNS WHERE OWNER=:schema AND DATA_TYPE=\'VECTOR\' ORDER BY TABLE_NAME,COLUMN_ID OFFSET ' + offset + ' ROWS FETCH NEXT 100 ROWS ONLY' :
        'SELECT c.relname AS "table",a.attname AS "column",format_type(a.atttypid,a.atttypmod) AS "type" FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_type t ON t.oid=a.atttypid JOIN pg_extension e ON e.extname=\'vector\' AND e.extnamespace=t.typnamespace WHERE n.nspname=:schema AND c.relkind IN (\'r\',\'p\',\'v\',\'m\') AND a.attnum>0 AND NOT a.attisdropped AND t.typname=\'vector\' ORDER BY c.relname,a.attnum LIMIT 100 OFFSET ' + offset;
    const r = await execute(client, sql, { schema }, true);
    return r.rows.map(v => ({ ...v, schema, dimensions: v.type ? Number(/\((\d+)\)$/.exec(v.type)?.[1]) || null : null }));
}
async function columns(client, db, schema, name) {
    identifier(schema);
    identifier(name);
    const sql = db === 'oracle' ? 'SELECT COLUMN_NAME AS "name",DATA_TYPE AS "type",NULLABLE AS "nullable" FROM ALL_TAB_COLUMNS WHERE OWNER=:schema AND TABLE_NAME=:name ORDER BY COLUMN_ID' :
        'SELECT a.attname AS "name",format_type(a.atttypid,a.atttypmod) AS "type",NOT a.attnotnull AS "nullable" FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=:schema AND c.relname=:name AND a.attnum>0 AND NOT a.attisdropped AND c.relkind IN (\'r\',\'p\',\'v\',\'m\') ORDER BY a.attnum';
    const rows = (await execute(client, sql, { schema, name }, true)).rows;
    const keySql = db === 'oracle' ? 'SELECT MIN(cc.COLUMN_NAME) AS "name" FROM ALL_CONSTRAINTS c JOIN ALL_CONS_COLUMNS cc ON cc.OWNER=c.OWNER AND cc.CONSTRAINT_NAME=c.CONSTRAINT_NAME AND cc.TABLE_NAME=c.TABLE_NAME WHERE c.OWNER=:schema AND c.TABLE_NAME=:name AND c.CONSTRAINT_TYPE IN (\'P\',\'U\') AND c.STATUS=\'ENABLED\' AND c.VALIDATED=\'VALIDATED\' GROUP BY c.CONSTRAINT_NAME HAVING COUNT(*)=1' :
        'SELECT a.attname AS "name" FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum=k.conkey[1] WHERE n.nspname=:schema AND c.relname=:name AND k.contype IN (\'p\',\'u\') AND array_length(k.conkey,1)=1';
    const keys = new Set((await execute(client, keySql, { schema, name }, true)).rows.map(r => r.name));
    return rows.map(r => ({ ...r, uniqueKey: keys.has(r.name) && (r.nullable === false || r.nullable === 'N') }));
}
async function validateTarget(client, p, { source = false, missing = false } = {}) {
    const target = source ? p.source : p, cols = await columns(client, p.dbType, target.schema, target.table), byName = new Map(cols.map(c => [c.name, c]));
    if (!cols.length) {
        if (missing)
            return null;
        fail('The selected table is missing or is not visible to this connection.');
    }
    const required = source ? [target.idColumn, ...target.textColumns] : [p.idColumn, p.vectorColumn, ...p.textColumns, ...p.returnColumns, ...(p.mode === 'collection' ? ['PROFILE_ID', 'SOURCE_ID', 'CHUNK_NUMBER', 'TEXT_HASH', 'MODEL_KEY'] : [])];
    if (required.some(c => !byName.has(c)))
        fail('The profile references a missing column. Reload the table definition.');
    if (!byName.get(target.idColumn).uniqueKey)
        fail('Choose a non-null single-column primary or unique key.');
    if (!source) {
        const type = byName.get(p.vectorColumn).type;
        if (p.dbType === 'postgresql') {
            // pgvector installed in a non-default schema has a qualified type name.
            if (!/(?:^|\.)vector(?:\(\d+\))?$/.test(type))
                fail('Choose a pgvector vector column.');
            const dims = Number(/\((\d+)\)$/.exec(type)?.[1]);
            if (dims && dims !== p.dimensions)
                fail('The vector column has a different dimension count.');
        }
        else {
            if (type !== 'VECTOR')
                fail('Choose an Oracle VECTOR column.');
            const r = await execute(client, 'SELECT ' + quote(p.vectorColumn) + ' FROM ' + table(p) + ' WHERE 1=0', {}, true);
            const dimensions = r.metaData?.[0]?.vectorDimensions;
            if (dimensions && dimensions !== 65535 && dimensions !== p.dimensions)
                fail('The vector column has a different dimension count.');
        }
    }
    return { columns: cols, fingerprint: hash(JSON.stringify(cols)) };
}
async function indexes(client, p) {
    const sql = p.dbType === 'oracle' ? 'SELECT INDEX_NAME AS "name",INDEX_TYPE AS "type",STATUS AS "status",PARAMETERS AS "definition" FROM ALL_INDEXES WHERE TABLE_OWNER=:schema AND TABLE_NAME=:name ORDER BY INDEX_NAME' :
        'SELECT indexname AS "name",indexdef AS "definition" FROM pg_indexes WHERE schemaname=:schema AND tablename=:name ORDER BY indexname';
    return (await execute(client, sql, { schema: p.schema, name: p.table }, true)).rows;
}
async function runSearch(client, p, input) {
    const metadata = await validateTarget(client, p), context = p.dbType === 'postgresql' ? await capabilities(client, p.dbType) : {};
    if (p.mode === 'collection') {
        const r = await execute(client, 'SELECT COUNT(*) AS "n" FROM ' + table(p) + ' WHERE "PROFILE_ID"=:id AND "MODEL_KEY"<>:model', { id: p.id, model: require('./profile').fingerprint(p) });
        if (Number(r.rows[0].n) > 0)
            fail('The collection contains another embedding definition. Regenerate it before searching.');
    }
    const statement = search(p, input, { ...context, columns: metadata.columns });
    const started = Date.now();
    const result = await execute(client, statement.sql, statement.binds, false);
    return { ...result, sql: statement.sql, binds: statement.binds, elapsedMs: Date.now() - started, mode: input.mode || 'exact' };
}
function writable(client) { if (client.isReadonly)
    fail('This connection is read-only.'); }
function sourceQuery(p, after, limit) {
    const s = p.source || p, where = after === undefined ? '' : ' WHERE ' + quote(s.idColumn) + ' > :after';
    return { sql: 'SELECT ' + [...new Set([s.idColumn, ...s.textColumns])].map(quote).join(',') + ' FROM ' + quote(s.schema) + '.' + quote(s.table) + where + ' ORDER BY ' + quote(s.idColumn) + (p.dbType === 'oracle' ? ' FETCH FIRST ' + integer(limit, 1, 1000) + ' ROWS ONLY' : ' LIMIT ' + integer(limit, 1, 1000)), binds: after === undefined ? {} : { after } };
}
async function readSource(client, p, after, limit) { await validateTarget(client, p, { source: p.mode === 'collection' }); const q = sourceQuery(p, after, limit); return (await execute(client, q.sql, q.binds, false)).rows; }
async function writeDocument(client, p, doc, chunks, modelKey) {
    writable(client);
    await validateTarget(client, p);
    const s = p.source || p;
    if (s.kind !== 'file') {
        const current = await execute(client, 'SELECT ' + s.textColumns.map(quote).join(',') + ' FROM ' + quote(s.schema) + '.' + quote(s.table) + ' WHERE ' + quote(s.idColumn) + '=:id FOR UPDATE', { id: doc.id });
        const content = row => s.textColumns.map(c => String(row[c] ?? '')).join('\n\n');
        if (current.rows.length !== 1 || hash(content(current.rows[0])) !== doc.textHash)
            fail('The source changed after embedding. Regenerate this document.');
    }
    if (p.mode === 'existing') {
        if (chunks.length !== 1)
            fail('Long documents require a managed chunk collection.');
        const vectorBind = p.dbType === 'oracle' ? 'TO_VECTOR(:embedding)' : ':embedding';
        return execute(client, 'UPDATE ' + table(p) + ' SET ' + quote(p.vectorColumn) + '=' + vectorBind + ' WHERE ' + quote(p.idColumn) + '=:id', { embedding: JSON.stringify(chunks[0].vector), id: doc.id });
    }
    const sourceId = String(doc.id);
    if (Buffer.byteLength(sourceId, 'utf8') > 2000)
        fail('Source ID is too long.');
    await execute(client, 'DELETE FROM ' + table(p) + ' WHERE "PROFILE_ID"=:profile AND "SOURCE_ID"=:source', { profile: p.id, source: sourceId });
    for (let i = 0; i < chunks.length; i++) {
        const c = chunks[i], expr = p.dbType === 'oracle' ? 'TO_VECTOR(:embedding)' : ':embedding';
        await execute(client, 'INSERT INTO ' + table(p) + ' ("ID","PROFILE_ID","SOURCE_ID","CHUNK_NUMBER","TEXT_HASH","MODEL_KEY","CONTENT","EMBEDDING") VALUES (:v_id,:v_profile,:v_source,:v_chunk,:v_hash,:v_model,:v_content,' + expr + ')', {
            v_id: hash(p.id + '\n' + sourceId + '\n' + i), v_profile: p.id, v_source: sourceId, v_chunk: i, v_hash: doc.textHash, v_model: modelKey, v_content: c.text, embedding: JSON.stringify(c.vector)
        });
    }
}
async function atomicWrite(client, db, operation) {
    writable(client);
    const name = 'MBV_' + require('node:crypto').randomBytes(10).toString('hex').toUpperCase();
    if (db === 'postgresql' && client.client?.getTransactionStatus?.() === 'I')
        await execute(client, 'BEGIN');
    await execute(client, 'SAVEPOINT ' + name);
    let result;
    try {
        result = await operation();
    }
    catch (error) {
        try {
            await execute(client, 'ROLLBACK TO SAVEPOINT ' + name);
            if (db === 'postgresql')
                await execute(client, 'RELEASE SAVEPOINT ' + name);
        }
        catch {
            fail('Vector update failed and its transaction state is unknown. Reconnect and inspect the outcome.');
        }
        throw error;
    }
    if (db === 'postgresql')
        await execute(client, 'RELEASE SAVEPOINT ' + name);
    return result;
}
async function unchanged(client, p, sourceId, textHash, modelKey) {
    if (p.mode !== 'collection')
        return false;
    const r = await execute(client, 'SELECT "TEXT_HASH","MODEL_KEY" FROM ' + table(p) + ' WHERE "PROFILE_ID"=:profile AND "SOURCE_ID"=:source' + (p.dbType === 'oracle' ? ' FETCH FIRST 1 ROWS ONLY' : ' LIMIT 1'), { profile: p.id, source: String(sourceId) });
    return r.rows.length === 1 && r.rows[0].TEXT_HASH === textHash && r.rows[0].MODEL_KEY === modelKey;
}
module.exports = { execute, capabilities, listColumns, columns, validateTarget, indexes, runSearch, writable, sourceQuery, readSource, writeDocument, atomicWrite, unchanged };
