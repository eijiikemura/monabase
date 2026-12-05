// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0
const { test } = require('node:test'), assert = require('node:assert/strict'), net = require('node:net');
const { startVectorApi } = require('../electron/vector/apiServer');
const { MODEL } = require('../electron/vector/profile');
async function port() { const s = net.createServer(); await new Promise(r => s.listen(0, '127.0.0.1', r)); const n = s.address().port; await new Promise(r => s.close(r)); return n; }
const settings = async () => ({ enabled: true, host: '127.0.0.1', port: await port(), allowLan: false, maxBodyKb: 1, maxResults: 5, concurrency: 1, requestTimeoutSeconds: 1, requestsPerMinute: 100, profiles: ['demo'] });
test('Vector REST API authenticates, rejects browser origins and unpublished profiles and bounds outputs', async (t) => {
    const s = await settings(), key = 'k'.repeat(43);
    let searches = 0;
    const api = await startVectorApi({ settings: s, apiKey: key, loadProfile: () => ({ model: MODEL, maxResults: 10 }), search: async (p, q) => { searches++; return { rows: [{ id: 1, content: q.queryText }], elapsedMs: 1 }; } });
    t.after(() => api.stop());
    const url = 'http://127.0.0.1:' + s.port;
    const call = (body, headers = {}) => fetch(url + '/api/search', { method: 'POST', headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
    assert.equal((await fetch(url + '/health')).status, 401);
    assert.equal((await call({ profile: 'demo', query: 'hello' }, { Origin: 'https://evil.example' })).status, 403);
    assert.equal((await call({ profile: 'other', query: 'hello' })).status, 400);
    assert.equal((await call({ profile: 'demo', query: 'hello', limit: 6 })).status, 400);
    assert.equal((await call({ profile: 'demo', query: 'x'.repeat(2000) })).status, 413);
    const r = await call({ profile: 'demo', query: 'こんにちは', limit: 2 });
    assert.equal(r.status, 200);
    const v = await r.json();
    assert.equal(v.matches[0].content, 'こんにちは');
    assert.equal(v.sql, undefined);
    assert.equal(searches, 1);
});
test('Vector REST API refuses unauthenticated LAN and aborts timed-out searches without revealing DB errors', async (t) => {
    const s = await settings();
    await assert.rejects(startVectorApi({ settings: { ...s, host: '0.0.0.0' }, apiKey: 'x'.repeat(40) }), /LAN/);
    let aborted = false;
    const api = await startVectorApi({ settings: s, apiKey: 'x'.repeat(40), loadProfile: () => ({ model: MODEL, maxResults: 5 }), search: async (p, q, signal) => new Promise((resolve, reject) => signal.addEventListener('abort', () => { aborted = true; reject(new Error('password=secret')); }, { once: true })) });
    t.after(() => api.stop());
    const response = await fetch('http://127.0.0.1:' + s.port + '/api/search', { method: 'POST', headers: { authorization: 'Bearer ' + 'x'.repeat(40), 'content-type': 'application/json' }, body: JSON.stringify({ profile: 'demo', query: 'hello' }) });
    assert.equal(response.status, 504);
    assert.equal(aborted, true);
    assert.ok(!(await response.text()).includes('secret'));
});
