// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0
'use strict';
const { randomUUID } = require('node:crypto');
const { createVectorStore } = require('./store'), { createModelHost } = require('./modelHost'), { createVectorService } = require('./service'), { startVectorApi } = require('./apiServer'), { runJob } = require('./jobs');
const { profile, fail } = require('./profile');
function createVectorController({ directory, vault, fork, getConnection, createClient, store: suppliedStore }) {
    const store = suppliedStore || createVectorStore(directory, vault);
    let model, api, apiModel;
    const jobs = new Map();
    const newModel = () => { const s = store.settings(); return createModelHost({ fork, cacheDirectory: s.cacheDirectory, timeoutMs: s.workerTimeoutSeconds * 1000 }); };
    const proxy = { request: (...args) => { model ??= newModel(); return model.request(...args); }, cancel: () => model?.cancel(), stop: () => { model?.stop(); model = undefined; } };
    const service = createVectorService({ store, model: proxy, getConnection });
    async function startApi() {
        if (api)
            fail('The search API is already running.');
        const settings = store.settings();
        apiModel = newModel();
        try {
            if (!settings.api.profiles.length)
                fail('Publish at least one search profile.');
            const published = new Map(settings.api.profiles.map(name => [name, store.loadProfile(name)]));
            for (const p of published.values())
                if (p.model === 'external')
                    fail('Published text searches require the local model.');
            const snapshots = new Map([...published].map(([name, p]) => [name, createClient.snapshot?.(p)]));
            await apiModel.request('query', { text: 'readiness check' });
            api = await startVectorApi({ settings: settings.api, apiKey: store.apiKey(), loadProfile: name => published.get(name), search: async (p, input, signal) => {
                    if (signal.aborted)
                        fail('Search cancelled.');
                    const client = await createClient(p, { configSnapshot: snapshots.get(p.id), readonly: true, queryTimeout: settings.api.requestTimeoutSeconds });
                    let disconnecting;
                    const close = () => { disconnecting ??= client.disconnect().catch(() => {}); }; 
                    signal.addEventListener('abort', close, { once: true });
                    try {
                        if (signal.aborted)
                            fail('Search cancelled.');
                        const s = createVectorService({ store, model: apiModel, getConnection: () => ({ client, dbType: p.dbType, connectionName: p.connectionName }) });
                        const result = await s.search({ profile: p, ...input, textLimit: 2000 });
                        if (signal.aborted)
                            fail('Search cancelled.');
                        return result;
                    }
                    finally {
                        signal.removeEventListener('abort', close);
                        if(disconnecting)await disconnecting;else await client.disconnect();
                    }
                } });
            return api.status();
        }
        catch (error) {
            apiModel.stop();
            apiModel = undefined;
            throw error;
        }
    }
    async function stopApi() { const old = api; api = undefined; await old?.stop(); apiModel?.stop(); apiModel = undefined; return { running: false }; }
    async function startJob(input) {
        if (jobs.size)
            fail('A vector batch is already active in this application.');
        const p = profile(store.loadProfile(input.profileId)), controller = new AbortController(), host = newModel(), jobId = input.id || randomUUID();
        let readyResolve, readyReject;
        const ready = new Promise((resolve, reject) => { readyResolve = resolve; readyReject = reject; });
        const state = { controller, host, promise: null };
        jobs.set(jobId, state);
        state.promise = (async () => {
            let client;
            try {
                client = await createClient(p, { readonly: false, queryTimeout: 120 });
                state.client=client;
                return await runJob({ store, model: host, client, input: { ...input, id: jobId }, signal: controller.signal, onProgress: () => readyResolve({ id: jobId }) });
            }
            catch (error) {
                readyReject(error);
                throw error;
            }
            finally {
                host.stop();
                await client?.disconnect();
                jobs.delete(jobId);
            }
        })();
        // The result is persisted by runJob. A background failure must not become an unhandled rejection.
        state.promise.catch(() => { });
        return ready;
    }
    const cancelJob = name => { const j = jobs.get(name); j?.controller.abort(); j?.host.cancel(); if(j?.client?.breakExecution)void j.client.breakExecution().catch(()=>{}); return { cancelRequested: Boolean(j) }; };
    return { store, service, prepareModel: () => proxy.request('prepare'), cancelModel: () => service.cancel(),
        saveSettings: async (input) => { if (api || jobs.size || model?.busy)
            fail('Stop active API/model/jobs before changing vector settings.'); proxy.stop(); return store.saveSettings(input); },
        rotateApiKey: () => { if (api)
            fail('Stop the API before replacing its key.'); return store.rotateApiKey(); },
        saveProfile: input => { if (api || jobs.size)
            fail('Stop API and batches before editing profiles.'); return store.saveProfile(input); },
        startApi, stopApi, apiStatus: () => api?.status() || { running: false }, startJob, cancelJob,
        activeJobs: () => [...jobs.keys()], waitJob: async (name) => { const j = jobs.get(name); return j ? j.promise : store.readJob(name); },
        shutdown: async () => { for (const name of jobs.keys())cancelJob(name); await Promise.allSettled([...jobs.values()].map(j => j.promise)); await stopApi(); service.clear(); },
        get running() { return Boolean(api || jobs.size || model?.busy); } };
}
function clientFactory({ connections, createSshHostVerifier, driverOptions = {} }) {
    const snapshot = p => connections.load().find(c => c.name === p.connectionName);
    const create = async (p, options = {}) => {
        const c = options.configSnapshot || snapshot(p);
        if (!c || c.unavailableCredentials?.length || !['oracle', 'postgresql', 'postgres'].includes(c.dbType) || (c.dbType === 'postgres' ? 'postgresql' : c.dbType) !== p.dbType)
            fail('The saved connection is missing, locked or belongs to another DB type.');
        const Driver = require(p.dbType === 'oracle' ? '../oracle/oracleClient' : '../postgres/postgresClient'), client = new Driver({ ...driverOptions, createSshHostVerifier });
        try {
            await client.connect({ ...c, readonly: options.readonly === true, queryTimeout: options.queryTimeout ?? 120 });
            return client;
        }
        catch {
            await client.disconnect();
            fail('Could not open the dedicated vector connection. Check credentials, TLS and trusted SSH host keys.');
        }
    };
    create.snapshot = snapshot;
    return create;
}
module.exports = { createVectorController, clientFactory };
