// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0
'use strict';
const fs = require('node:fs'), path = require('node:path');
async function run(mode) {
    const { app, safeStorage, utilityProcess } = require('electron');
    await app.whenReady();
    const { getStoragePaths } = require('../services/storagePaths'), { createCredentialVault } = require('../services/credentials'), { createConnectionStore } = require('../services/connections'), { createSshHostKeyVerifier } = require('../services/sshHostKeys');
    const { createVectorController, clientFactory } = require('./controller'), { fail } = require('./profile');
    const vault = createCredentialVault(safeStorage), paths = getStoragePaths(), connections = createConnectionStore(paths.connectionsFile, vault);
    const createSshHostVerifier = createSshHostKeyVerifier({ file: path.join(app.getPath('userData'), 'ssh-host-keys.json'), t:require('../i18n').t, confirm: async () => false, notify: async () => { } });
    const controller = createVectorController({ directory: path.join(app.getPath('userData'), 'vector'), vault, fork: file => utilityProcess.fork(file, [], { stdio: 'pipe', serviceName: 'MonaBase Vector' }), getConnection: () => null, createClient: clientFactory({ connections, createSshHostVerifier }) });
    let stopping = false;
    const stop = async (code) => { if (stopping)
        return; stopping = true; await controller.shutdown(); app.exit(code); };
    process.on('SIGINT', () => void stop(130));
    process.on('SIGTERM', () => void stop(143));
    app.on('before-quit', event => { if (!stopping) {
        event.preventDefault();
        void stop(0);
    } });
    try {
        if (mode.mode === 'api') {
            await controller.startApi();
            console.log('MonaBase vector API is ready.');
            return;
        }
        const file = path.resolve(mode.jobFile), s = fs.lstatSync(file);
        if (!s.isFile() || s.isSymbolicLink() || s.size > 2 * 1024 * 1024)
            fail('Invalid vector job file.');
        const job = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (!job || job.format !== 'monabase-vector-job' || job.version !== 1 || Object.keys(job).some(k => !['format', 'version', 'id', 'profileId', 'inputFile', 'inputFormat'].includes(k)))
            fail('Unsupported job file.');
        let sourceId;
        if (job.inputFile) {
            const source = path.resolve(path.dirname(file), job.inputFile), stat = fs.lstatSync(source);
            if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 2 * 1024 * 1024)
                fail('Source must be a regular file up to 2 MiB.');
            const p = controller.store.loadProfile(job.profileId);
            if (p.source?.kind !== 'file')
                fail('Select a file-backed collection profile.');
            sourceId = controller.store.saveImport(require('./files').records(fs.readFileSync(source, 'utf8'), job.inputFormat, p.source));
        }
        const started = await controller.startJob({ id: job.id, profileId: job.profileId, sourceId, resume: mode.resume === true });
        const result = await controller.waitJob(started.id);
        if (result?.status !== 'completed')
            fail('The vector job did not complete.');
        console.log(JSON.stringify({ status: result.status, processed: result.processed, updated: result.updated, skipped: result.skipped }));
        await stop(0);
    }
    catch {
        console.error('Vector runtime failed. Review the job/profile, secure storage, model cache and database.');
        await stop(1);
    }
}
module.exports = { run };
