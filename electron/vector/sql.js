// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0
'use strict';
const { identifier, integer, vector, fail } = require('./profile');
const quote = name => '"' + identifier(name).replace(/"/g, '""') + '"';
const table = p => quote(p.schema) + '.' + quote(p.table);
const metrics = { cosine: { pg: '<=>', oracle: 'COSINE', opclass: 'vector_cosine_ops' }, l2: { pg: '<->', oracle: 'EUCLIDEAN', opclass: 'vector_l2_ops' }, dot: { pg: '<#>', oracle: 'DOT', opclass: 'vector_ip_ops' } };
function search(p, request = {}, context = {}) {
    if (request.mode !== undefined && !['exact', 'approximate'].includes(request.mode))
        fail('Choose exact or approximate search.');
    const v = vector(request.vector, p.dimensions, p.metric), limit = integer(request.limit ?? p.maxResults, 1, p.maxResults), metric = metrics[p.metric];
    const values = {}, bind = value => { const k = 'v' + Object.keys(values).length; values[k] = value; return ':' + k; };
    const literal = bind(JSON.stringify(v));
    const vectorType = context.extensionSchema ? quote(context.extensionSchema) + '.vector' : 'vector';
    const operator = context.extensionSchema ? 'OPERATOR(' + quote(context.extensionSchema) + '.' + metric.pg + ')' : metric.pg;
    const distance = p.dbType === 'oracle' ? 'VECTOR_DISTANCE(' + quote(p.vectorColumn) + ',TO_VECTOR(' + literal + '),' + metric.oracle + ')' : quote(p.vectorColumn) + ' ' + operator + ' CAST(' + literal + ' AS ' + vectorType + ')';
    const where = [quote(p.vectorColumn) + ' IS NOT NULL'];
    if (p.mode === 'collection')
        where.push('"PROFILE_ID"=' + bind(p.id));
    if (request.filters !== undefined) {
        if (!Array.isArray(request.filters) || request.filters.length > 16)
            fail('Too many filters.');
        const allowed = new Set([p.idColumn, ...p.returnColumns, ...p.textColumns]);
        for (const f of request.filters) {
            if (!f || !allowed.has(f.column) || !['eq', 'lt', 'lte', 'gt', 'gte', 'contains', 'isNull'].includes(f.operator))
                fail('Unsupported filter column or operator.');
            if (f.operator === 'isNull') {
                where.push(quote(f.column) + ' IS NULL');
                continue;
            }
            if (f.value !== null && typeof f.value !== 'string' && !(typeof f.value === 'number' && Number.isFinite(f.value)))
                fail('Filter values must be scalar.');
            if (typeof f.value === 'string' && f.value.length > 4000)
                fail('Filter text is too long.');
            if (f.value === null) {
                if (f.operator !== 'eq')
                    fail('NULL requires equality or isNull.');
                where.push(quote(f.column) + ' IS NULL');
                continue;
            }
            const operators = { eq: '=', lt: '<', lte: '<=', gt: '>', gte: '>=' };
            if (f.operator === 'contains')
                where.push(quote(f.column) + ' LIKE ' + bind('%' + String(f.value).replace(/[\\%_]/g, '\\$&') + '%') + " ESCAPE '\\'");
            else
                where.push(quote(f.column) + operators[f.operator] + bind(f.value));
        }
    }
    const columns = [...new Set([p.idColumn, ...p.returnColumns])].map(name => {
        if (!request.textLimit)
            return quote(name);
        const type = context.columns?.find(c => c.name === name)?.type || '';
        if (/(?:BLOB|RAW|bytea|xml|json|vector|bit\()/i.test(type))
            fail('Bounded search results require scalar text, date and numeric columns.');
        if (/(?:CHAR|TEXT|CLOB)/i.test(type)) {
            const limit = integer(request.textLimit, 100, 8000);
            return (p.dbType === 'postgresql' ? 'LEFT(' + quote(name) + '::text,' + limit + ')' : 'SUBSTR(' + quote(name) + ',1,' + limit + ')') + ' AS ' + quote(name);
        }
        return quote(name);
    });
    const suffix = p.dbType === 'oracle' ? ' FETCH ' + (request.mode === 'approximate' ? 'APPROX' : 'EXACT') + ' FIRST ' + limit + ' ROWS ONLY' : ' LIMIT ' + limit;
    return { sql: 'SELECT ' + columns.join(',') + ',' + distance + ' AS "_vector_distance" FROM ' + table(p) + ' WHERE ' + where.join(' AND ') + ' ORDER BY ' + (p.dbType === 'postgresql' && request.mode !== 'approximate' ? '((' + distance + ') + 0)' : distance) + ' ASC' + suffix, binds: values };
}
function collectionDdl(p, context = {}) {
    const oracle = p.dbType === 'oracle';
    return 'CREATE TABLE ' + table(p) + ' ("ID" ' + (oracle ? 'VARCHAR2(64)' : 'varchar(64)') + ' PRIMARY KEY,"PROFILE_ID" ' + (oracle ? 'VARCHAR2(64)' : 'varchar(64)') + ' NOT NULL,"SOURCE_ID" ' + (oracle ? 'VARCHAR2(2000)' : 'varchar(2000)') + ' NOT NULL,"CHUNK_NUMBER" ' + (oracle ? 'NUMBER(10)' : 'integer') + ' NOT NULL,"TEXT_HASH" ' + (oracle ? 'VARCHAR2(64)' : 'varchar(64)') + ' NOT NULL,"MODEL_KEY" ' + (oracle ? 'VARCHAR2(64)' : 'varchar(64)') + ' NOT NULL,"CONTENT" ' + (oracle ? 'CLOB' : 'text') + ' NOT NULL,"EMBEDDING" ' + (oracle ? 'VECTOR(' + p.dimensions + ',FLOAT32)' : (context.extensionSchema ? quote(context.extensionSchema) + '.' : '') + 'vector(' + p.dimensions + ')') + ')';
}
function indexDdl(p, input, context = {}) {
    const name = identifier(input.name), m = integer(input.m ?? 16, 2, 100), ef = integer(input.efConstruction ?? 64, 4, 1000);
    if (ef < m * 2)
        fail('Construction candidates must be at least twice the neighbor count.');
    if (p.dbType === 'oracle')
        return 'CREATE VECTOR INDEX ' + quote(p.schema) + '.' + quote(name) + ' ON ' + table(p) + ' (' + quote(p.vectorColumn) + ') ORGANIZATION INMEMORY NEIGHBOR GRAPH DISTANCE ' + metrics[p.metric].oracle + ' WITH TARGET ACCURACY ' + integer(input.accuracy ?? 95, 1, 100) + ' PARAMETERS (TYPE HNSW, NEIGHBORS ' + m + ', EFCONSTRUCTION ' + ef + ')';
    return 'CREATE INDEX ' + quote(name) + ' ON ' + table(p) + ' USING hnsw (' + quote(p.vectorColumn) + ' ' + (context.extensionSchema ? quote(context.extensionSchema) + '.' : '') + metrics[p.metric].opclass + ') WITH (m=' + m + ',ef_construction=' + ef + ')';
}
module.exports = { quote, table, metrics, search, collectionDdl, indexDdl };
