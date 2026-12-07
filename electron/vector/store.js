// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0
'use strict';
const fs = require('node:fs'), path = require('node:path'), { randomUUID } = require('node:crypto');
const { profile, id, integer, fail } = require('./profile');
function createVectorStore(directory) {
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
    const settingsFile = path.join(directory, 'settings.json');
    const defaults = () => ({ cacheDirectory: path.join(directory, 'models'), workerTimeoutSeconds: 180 });
    function settings() {
        const base = defaults(), saved = read(settingsFile, {});
        // Read only active settings; retired service settings and secret files stay untouched on disk.
        return { cacheDirectory: saved.cacheDirectory ?? base.cacheDirectory, workerTimeoutSeconds: saved.workerTimeoutSeconds ?? base.workerTimeoutSeconds, model: require('./profile').MODEL };
    }
    function saveSettings(input) {
        if (!input || typeof input.cacheDirectory !== 'string' || !path.isAbsolute(input.cacheDirectory) || input.cacheDirectory.length > 1024)
            fail('Select an absolute model cache path.');
        write(settingsFile, { ...read(settingsFile, {}), cacheDirectory: path.resolve(input.cacheDirectory), workerTimeoutSeconds: integer(input.workerTimeoutSeconds, 10, 3600) });
        return settings();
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
    return { directory, settings, saveSettings, saveProfile, loadProfile, profiles, readJob, writeJob, saveCases, readCases: name => read(filename('cases', name), []), listJobs: () => fs.readdirSync(path.join(directory, 'jobs')).filter(n => n.endsWith('.json')).slice(0, 1000).map(n => readJob(n.slice(0, -5))), saveImport: records => { const name = require('./profile').hash(JSON.stringify(records)); write(filename('imports', name), records); return name; }, readImport: name => read(filename('imports', name), null) };
}
module.exports = { createVectorStore };
