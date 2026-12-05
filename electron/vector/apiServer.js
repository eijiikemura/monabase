// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0
'use strict';
const http = require('node:http'), https = require('node:https'), fs = require('node:fs');
const { createHash, timingSafeEqual, randomUUID } = require('node:crypto');
const { id, integer, fail } = require('./profile');
const digest = value => createHash('sha256').update(value).digest();
function tlsFile(file) { const s = fs.lstatSync(file); if (!s.isFile() || s.isSymbolicLink() || s.size > 65536)
    fail('TLS material must be a regular file up to 64 KiB.'); return fs.readFileSync(file); }
async function startVectorApi({ settings, apiKey, search, loadProfile }) {
    if (!settings.enabled)
        fail('Enable the search API in settings before starting it.');
    if (typeof apiKey !== 'string' || apiKey.length < 32)
        fail('Configure a strong API key before starting the search API.');
    if (!['127.0.0.1', '::1', '0.0.0.0'].includes(settings.host))
        fail('Unsupported listening address.');
    const lan = settings.host === '0.0.0.0';
    if (lan && (!settings.allowLan || !settings.tlsCertificate || !settings.tlsKey))
        fail('LAN access requires explicit enablement, HTTPS and authentication.');
    integer(settings.port, 1024, 65535);
    integer(settings.concurrency, 1, 8);
    integer(settings.maxBodyKb, 1, 1024);
    integer(settings.requestTimeoutSeconds, 1, 600);
    integer(settings.requestsPerMinute, 1, 10000);
    integer(settings.maxResults, 1, 1000);
    const expected = digest(apiKey), rates = new Map(), controllers = new Set();
    let active = 0, requests = 0, failures = 0, stopping = false;
    const reply = (res, status, data) => { if (res.writableEnded || res.destroyed)
        return; res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(JSON.stringify(data)); };
    const handler = async (req, res) => {
        const requestId = randomUUID();
        requests++;
        if (stopping) {
            reply(res, 503, { error: 'Service is stopping.', requestId });
            return;
        }
        // This API is intended for server-to-server calls. Browser origins are not implicitly trusted.
        if (req.headers.origin) {
            reply(res, 403, { error: 'Browser origins are not enabled.', requestId });
            return;
        }
        const authorization = req.headers.authorization || '', supplied = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
        if (supplied.length > 128 || !timingSafeEqual(expected, digest(supplied))) {
            reply(res, 401, { error: 'Authentication required.', requestId });
            return;
        }
        const address = req.socket.remoteAddress || 'unknown', minute = Math.floor(Date.now() / 60000), entry = rates.get(address);
        if (!entry || entry.minute !== minute) {
            if (rates.size >= 1024)
                rates.clear();
            rates.set(address, { minute, count: 1 });
        }
        else if (++entry.count > settings.requestsPerMinute) {
            reply(res, 429, { error: 'Rate limit exceeded.', requestId });
            return;
        }
        if (req.url === '/health' && req.method === 'GET') {
            reply(res, 200, { status: 'ok' });
            return;
        }
        if (req.url !== '/api/search' || req.method !== 'POST') {
            reply(res, 404, { error: 'Unknown endpoint.', requestId });
            return;
        }
        if (active >= settings.concurrency) {
            reply(res, 429, { error: 'Search capacity is busy.', requestId });
            return;
        }
        active++;
        const controller = new AbortController();
        controllers.add(controller);
        const timer = setTimeout(() => { controller.abort(); res.once('finish', () => req.destroy()); reply(res, 504, { error: 'Search timed out.', requestId }); }, settings.requestTimeoutSeconds * 1000);
        const abort = () => controller.abort();
        res.on('close', abort);
        try {
            const parts = [];
            let bytes = 0;
            for await (const chunk of req) {
                bytes += chunk.length;
                if (bytes > settings.maxBodyKb * 1024) {
                    reply(res, 413, { error: 'Request is too large.', requestId });
                    controller.abort();
                    return;
                }
                parts.push(chunk);
                if (controller.signal.aborted)
                    return;
            }
            if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) {
                reply(res, 415, { error: 'Use application/json.', requestId });
                return;
            }
            let input;
            try {
                input = JSON.parse(Buffer.concat(parts).toString('utf8'));
                if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(k => !['profile', 'query', 'limit', 'filters'].includes(k)))
                    throw new Error();
                id(input.profile);
                if (!settings.profiles.includes(input.profile))
                    throw new Error();
                if (typeof input.query !== 'string' || !input.query.trim() || input.query.length > 8000)
                    throw new Error();
            }
            catch {
                reply(res, 400, { error: 'Invalid search request or unpublished profile.', requestId });
                return;
            }
            const profile = loadProfile(input.profile);
            if (profile.model === 'external') {
                reply(res, 400, { error: 'This profile does not accept text queries.', requestId });
                return;
            }
            const limit = integer(input.limit ?? Math.min(profile.maxResults, settings.maxResults), 1, Math.min(profile.maxResults, settings.maxResults));
            const result = await search(profile, { queryText: input.query, limit, filters: input.filters }, controller.signal);
            if (Buffer.byteLength(JSON.stringify(result.rows)) > 4 * 1024 * 1024) {
                reply(res, 413, { error: 'Search results exceed 4 MiB. Reduce the result count or published columns.', requestId });
                return;
            }
            if (!controller.signal.aborted)
                reply(res, 200, { matches: result.rows, elapsedMs: result.elapsedMs, model: { id: profile.model.id, revision: profile.model.revision }, requestId });
        }
        catch (error) {
            failures++;
            reply(res, error.code === 'VECTOR_VALIDATION' ? 400 : 503, { error: error.code === 'VECTOR_VALIDATION' ? 'Invalid search parameters.' : 'Search is unavailable. Check the service configuration.', requestId });
        }
        finally {
            clearTimeout(timer);
            res.removeListener('close', abort);
            controllers.delete(controller);
            active--;
        }
    };
    const tls = Boolean(settings.tlsCertificate && settings.tlsKey);
    const server = tls ? https.createServer({ cert: tlsFile(settings.tlsCertificate), key: tlsFile(settings.tlsKey), minVersion: 'TLSv1.2', maxHeaderSize: 8192 }, handler) : http.createServer({ maxHeaderSize: 8192 }, handler);
    server.headersTimeout = 10000;
    server.requestTimeout = settings.requestTimeoutSeconds * 1000;
    server.keepAliveTimeout = 5000;
    server.maxConnections = settings.concurrency * 8;
    server.maxRequestsPerSocket = 100;
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(settings.port, settings.host, resolve); });
    server.on('error', () => { failures++; });
    return { status: () => ({ running: server.listening, host: settings.host, port: settings.port, tls, active, requests, failures }), stop: async () => {
            stopping = true;
            for (const c of controllers)
                c.abort();
            await new Promise(resolve => { const timeout = setTimeout(() => { server.closeAllConnections(); resolve(); }, 3000); server.close(() => { clearTimeout(timeout); resolve(); }); });
        } };
}
module.exports = { startVectorApi };
