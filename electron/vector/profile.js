// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0
'use strict';
const crypto = require('node:crypto');
const MODEL = Object.freeze({ id: 'Xenova/multilingual-e5-small', revision: '761b726dd34fb83930e26aab4e9ac3899aa1fa78', dimensions: 384, dtype: 'q8', pooling: 'mean', normalize: true, queryPrefix: 'query: ', passagePrefix: 'passage: ' });
function fail(message) { throw Object.assign(new Error(message), { code: 'VECTOR_VALIDATION' }); }
function object(value) { if (!value || typeof value !== 'object' || Array.isArray(value))
    fail('Expected an object.'); return value; }
function text(value, max = 128) { if (typeof value !== 'string' || !value.trim() || value.length > max || Array.from(value).some(c => c.charCodeAt(0) < 32))
    fail('Invalid or oversized name.'); return value; }
function identifier(value) { return text(value); }
function id(value) { if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(value))
    fail('Use a profile ID with 1–64 letters, digits, underscores or hyphens.'); return value; }
function integer(value, min, max) { if (!Number.isSafeInteger(value) || value < min || value > max)
    fail('Integer is outside its allowed range.'); return value; }
function names(value, max = 16) { if (!Array.isArray(value) || !value.length || value.length > max)
    fail('Select a bounded list of columns.'); const result = value.map(identifier); if (new Set(result).size !== result.length)
    fail('Duplicate columns are not allowed.'); return result; }
function profile(input) {
    const p = object(input);
    const allowed = new Set(['format', 'version', 'id', 'label', 'dbType', 'connectionName', 'schema', 'table', 'idColumn', 'vectorColumn', 'textColumns', 'returnColumns', 'dimensions', 'metric', 'mode', 'source', 'model', 'maxResults', 'searchMode', 'chunkTokens', 'overlapTokens', 'batchSize']);
    if (Object.keys(p).some(k => !allowed.has(k)))
        fail('Profile contains unknown fields or credentials.');
    if (p.format !== 'monabase-vector-profile' || p.version !== 1)
        fail('Unsupported vector profile format.');
    if (!['oracle', 'postgresql'].includes(p.dbType))
        fail('Vector search supports Oracle and PostgreSQL.');
    const result = { format: p.format, version: 1, id: id(p.id), label: text(p.label || p.id, 120), dbType: p.dbType,
        connectionName: text(p.connectionName, 120), schema: identifier(p.schema), table: identifier(p.table), idColumn: identifier(p.idColumn), vectorColumn: identifier(p.vectorColumn),
        textColumns: names(p.textColumns), returnColumns: names(p.returnColumns), dimensions: integer(p.dimensions, 1, 65535), metric: p.metric || 'cosine', mode: p.mode || 'existing',
        maxResults: integer(p.maxResults ?? 10, 1, 1000), searchMode: p.searchMode || 'exact', chunkTokens: integer(p.chunkTokens ?? 384, 32, 480), overlapTokens: integer(p.overlapTokens ?? 48, 0, 128), batchSize: integer(p.batchSize ?? 20, 1, 1000) };
    if (!['cosine', 'l2', 'dot'].includes(result.metric) || !['existing', 'collection'].includes(result.mode) || !['exact', 'approximate'].includes(result.searchMode))
        fail('Unsupported vector search setting.');
    if (result.overlapTokens >= result.chunkTokens)
        fail('Chunk overlap must be smaller than the chunk length.');
    if (p.model === 'external')
        result.model = 'external';
    else {
        if (p.model && (Object.keys(p.model).length !== Object.keys(MODEL).length || Object.keys(MODEL).some(k => p.model[k] !== MODEL[k])))
            fail('Local embedding model settings must match the pinned model.');
        result.model = { ...MODEL };
        if (result.dimensions !== MODEL.dimensions)
            fail('The local model produces 384 dimensions.');
    }
    if (result.mode === 'collection') {
        const s = object(p.source);
        if (s.kind && !['table', 'file'].includes(s.kind))
            fail('Unsupported source kind.');
        result.source = s.kind === 'file' ? { kind: 'file', idColumn: identifier(s.idColumn), textColumns: names(s.textColumns) } : { kind: 'table', schema: identifier(s.schema), table: identifier(s.table), idColumn: identifier(s.idColumn), textColumns: names(s.textColumns) };
        if (result.idColumn !== 'ID' || result.vectorColumn !== 'EMBEDDING' || JSON.stringify(result.textColumns) !== '["CONTENT"]')
            fail('Managed collections use ID, CONTENT and EMBEDDING columns.');
        if (result.source.kind === 'table' && result.source.schema === result.schema && result.source.table === result.table)
            fail('A collection must use a separate destination table.');
        if (result.model === 'external')
            fail('Managed text collections require the local embedding model.');
    }
    return result;
}
function vector(input, dimensions, metric = 'cosine') {
    const v = typeof input === 'string' ? JSON.parse(input) : input;
    if (!Array.isArray(v) || v.length !== dimensions || v.some(n => typeof n !== 'number' || !Number.isFinite(n) || Math.abs(n) > 3.402823466e38))
        fail('Vector dimensions or numeric values are invalid.');
    if (metric === 'cosine' && !v.some(n => n !== 0))
        fail('A cosine query cannot use a zero vector.');
    return v;
}
function fingerprint(p) { return crypto.createHash('sha256').update(JSON.stringify({ model: p.model, dimensions: p.dimensions, chunkTokens: p.chunkTokens, overlapTokens: p.overlapTokens })).digest('hex'); }
function hash(value) { return crypto.createHash('sha256').update(value).digest('hex'); }
module.exports = { MODEL, fail, object, text, identifier, id, integer, names, profile, vector, fingerprint, hash };
