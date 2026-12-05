// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0
'use strict';
const fs = require('node:fs'), path = require('node:path'), { randomUUID, randomBytes } = require('node:crypto');
const { profile, id, integer, fail } = require('./profile');
function createVectorStore(directory, vault) {
    const ensure = folder => { fs.mkdirSync(folder, { recursive: true, mode: 0o700 }); if (fs.lstatSync(folder).isSymbolicLink())
        fail('Vector storage cannot be a symbolic link.'); };
    ensure(directory);
    for (const name of ['profiles', 'jobs', 'cases', 'imports'])
        ensure(path.join(directory, name));
    const read = (file, fallback) => {
        if (!fs.existsSync(file))
            return fallback;
        const stat = fs.lstatSync(file);
        if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 2 * 1024 * 1024)
            fail('Vector settings file is invalid or too large.');
        return JSON.parse(fs.readFileSync(file, 'utf8'));
    };
    const write = (file, value) => {
        if (fs.existsSync(file) && fs.lstatSync(file).isSymbolicLink())
            fail('Refusing to replace a symbolic link.');
        const data = JSON.stringify(value, null, 2) + '\n';
        if (Buffer.byteLength(data) > 2 * 1024 * 1024)
            fail('Vector settings exceed the file size limit.');
        const temporary = file + '.' + randomUUID() + '.tmp';
        try {
            fs.writeFileSync(temporary, data, { mode: 0o600, flag: 'wx' });
            fs.renameSync(temporary, file);
        }
        finally {
            if (fs.existsSync(temporary))
                fs.unlinkSync(temporary);
        }
    };
    const filename = (group, name) => path.join(directory, group, id(name) + '.json');
    const settingsFile = path.join(directory, 'settings.json'), secretFile = path.join(directory, 'api-secret.json');
    const defaults = () => ({ cacheDirectory: path.join(directory, 'models'), workerTimeoutSeconds: 180, api: { enabled: false, host: '127.0.0.1', port: 3000, allowLan: false, maxBodyKb: 32, maxResults: 100, concurrency: 1, requestTimeoutSeconds: 60, requestsPerMinute: 60, profiles: [], tlsCertificate: '', tlsKey: '' } });
    function settings() {
        const base = defaults(), saved = read(settingsFile, {});
        return { ...base, ...saved, api: { ...base.api, ...saved.api }, model: require('./profile').MODEL, tokenConfigured: Boolean(read(secretFile, {}).encryptedCredentials?.apiKey) };
    }
    function saveSettings(input) {
        if (!input || typeof input.cacheDirectory !== 'string' || !path.isAbsolute(input.cacheDirectory) || input.cacheDirectory.length > 1024)
            fail('Select an absolute model cache path.');
        const api = input.api;
        if (!api || !['127.0.0.1', '::1', '0.0.0.0'].includes(api.host))
            fail('Choose a loopback address or explicit LAN binding.');
        if (typeof api.enabled !== 'boolean' || typeof api.allowLan !== 'boolean')
            fail('Invalid API enablement setting.');
        if (api.host === '0.0.0.0' && !api.allowLan)
            fail('Enable LAN access before binding to all interfaces.');
        if (!Array.isArray(api.profiles) || api.profiles.length > 100)
            fail('Select up to 100 published search profiles.');
        const value = { cacheDirectory: path.resolve(input.cacheDirectory), workerTimeoutSeconds: integer(input.workerTimeoutSeconds, 10, 3600), api: { enabled: api.enabled, host: api.host, port: integer(api.port, 1024, 65535), allowLan: api.allowLan,
                maxBodyKb: integer(api.maxBodyKb, 1, 1024), maxResults: integer(api.maxResults, 1, 1000), concurrency: integer(api.concurrency, 1, 8), requestTimeoutSeconds: integer(api.requestTimeoutSeconds, 1, 600), requestsPerMinute: integer(api.requestsPerMinute, 1, 10000), profiles: api.profiles.map(id), tlsCertificate: api.tlsCertificate || '', tlsKey: api.tlsKey || '' } };
        for (const k of ['tlsCertificate', 'tlsKey'])
            if (typeof value.api[k] !== 'string' || value.api[k].length > 1024)
                fail('Invalid TLS file reference.');
        if (value.api.allowLan && (!value.api.tlsCertificate || !value.api.tlsKey))
            fail('LAN access requires a TLS certificate and private key.');
        write(settingsFile, value);
        return settings();
    }
    function apiKey() {
        if (!vault)
            fail('Secure credentials are unavailable.');
        const result = vault.read(read(secretFile, {}), ['apiKey'], 'vector-api');
        if (!result.apiKey || result.unavailableCredentials?.length)
            fail('Unlock secure storage and configure an API key before starting the service.');
        return result.apiKey;
    }
    function rotateApiKey() {
        if (!vault?.available())
            fail('Secure credential storage is required for API keys.');
        const key = randomBytes(32).toString('base64url'), prepared = vault.prepareWrite({ apiKey: key }, ['apiKey'], 'vector-api', read(secretFile, {}), {}, { consistentSave: true });
        if (!prepared.record.encryptedCredentials?.apiKey)
            fail('Could not encrypt the API key.');
        write(secretFile, prepared.record);
        prepared.commit();
        return key;
    }
    const saveProfile = input => { const value = profile(input); write(filename('profiles', value.id), value); return value; };
    const loadProfile = name => { const value = read(filename('profiles', name), null); if (!value)
        fail('The search profile does not exist.'); return profile(value); };
    const profiles = () => fs.readdirSync(path.join(directory, 'profiles')).filter(n => n.endsWith('.json')).slice(0, 1000).map(n => loadProfile(n.slice(0, -5)));
    const readJob = name => read(filename('jobs', name), null);
    const writeJob = (name, value) => write(filename('jobs', name), value);
    const saveCases = (name, cases) => {
        if (!Array.isArray(cases) || cases.length > 200)
            fail('Save up to 200 search cases.');
        const values = cases.map(c => { if (typeof c.query !== 'string' || c.query.length > 8000 || !Array.isArray(c.expectedIds) || c.expectedIds.length > 1000 || c.expectedIds.some(v => typeof v !== 'string' || v.length > 2000))
            fail('Invalid search case.'); return { query: c.query, expectedIds: c.expectedIds, limit: integer(c.limit ?? 10, 1, 1000) }; });
        write(filename('cases', name), values);
        return values;
    };
    return { directory, settings, saveSettings, apiKey, rotateApiKey, saveProfile, loadProfile, profiles, readJob, writeJob, saveCases, readCases: name => read(filename('cases', name), []), listJobs: () => fs.readdirSync(path.join(directory, 'jobs')).filter(n => n.endsWith('.json')).slice(0, 1000).map(n => readJob(n.slice(0, -5))), saveImport: records => { const name = require('./profile').hash(JSON.stringify(records)); write(filename('imports', name), records); return name; }, readImport: name => read(filename('imports', name), null) };
}
module.exports = { createVectorStore };
