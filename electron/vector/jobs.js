// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0
'use strict';
const fs = require('node:fs'), path = require('node:path'), { randomUUID } = require('node:crypto');
const { profile, id, hash, fingerprint, fail } = require('./profile'), db = require('./database');
function jobLock(directory, name) {
    const parent = path.join(directory, 'job-locks');
    fs.mkdirSync(parent, { recursive: true, mode: 0o700 });
    const folder = path.join(parent, id(name)), owner = 'owner-' + process.pid + '-' + randomUUID() + '.json';
    for (let i = 0; i < 3; i++) {
        try {
            fs.mkdirSync(folder, { mode: 0o700 });
            const before = fs.lstatSync(folder);
            fs.writeFileSync(path.join(folder, owner), '{}', { flag: 'wx', mode: 0o600 });
            const after = fs.lstatSync(folder);
            if (before.ino !== after.ino || before.birthtimeMs !== after.birthtimeMs)
                fail('Job lock changed while acquiring it.');
            return () => { try {
                const s = fs.lstatSync(folder);
                if (s.ino === before.ino && s.birthtimeMs === before.birthtimeMs) {
                    fs.unlinkSync(path.join(folder, owner));
                    fs.rmdirSync(folder);
                }
            }
            catch { /* Another failed contender may already have removed an empty lock. */ } };
        }
        catch (error) {
            if (error.code !== 'EEXIST')
                throw error;
            if (fs.lstatSync(folder).isSymbolicLink())
                fail('Invalid job lock.');
            const files = fs.readdirSync(folder);
            if (!files.length && Date.now() - fs.lstatSync(folder).mtimeMs < 60000)
                fail('Another process is acquiring the job lock.');
            for (const name of files) {
                const m = /^owner-(\d+)-[a-f0-9-]+\.json$/.exec(name);
                if (!m)
                    fail('Unrecognized job lock.');
                try {
                    process.kill(Number(m[1]), 0);
                    fail('This job is already running.');
                }
                catch (e) {
                    if (e.code !== 'ESRCH')
                        throw e;
                }
                try {
                    fs.unlinkSync(path.join(folder, name));
                }
                catch (e) {
                    if (e.code !== 'ENOENT')
                        throw e;
                }
            }
            try {
                fs.rmdirSync(folder);
            }
            catch (e) {
                if (!['ENOENT', 'ENOTEMPTY'].includes(e.code))
                    throw e;
            }
        }
    }
    fail('Could not acquire the job lock.');
}
async function runJob({ store, model, client, input, signal, onProgress = () => { } }) {
    const name = id(input.id), p = profile(store.loadProfile(input.profileId));
    db.writable(client);
    if (p.model === 'external')
        fail('Batch text generation requires a local embedding profile.');
    const release = jobLock(store.directory, 'job-' + hash(name).slice(0, 48)), profileHash = hash(JSON.stringify(p));
    let record, releaseProfile;
    try {
        releaseProfile = jobLock(store.directory, 'profile-' + hash(p.id).slice(0, 48));
    }
    catch (e) {
        release();
        throw e;
    }
    try {
        const previous = store.readJob(name);
        if (previous && ['committing', 'commit-unknown', 'rollback-unknown'].includes(previous.status))
            fail('The previous transaction outcome is unknown. Inspect it before starting a new job.');
        if (input.resume) {
            if (!previous || previous.profileHash !== profileHash)
                fail('Resume requires the unchanged original profile.');
            if (['committing', 'commit-unknown', 'rollback-unknown'].includes(previous.status))
                fail('The previous transaction outcome is unknown. Inspect it before starting a new job.');
        }
        record = { id: name, profileId: p.id, profileHash, status: 'running', cursor: input.resume ? previous.cursor : undefined, processed: input.resume ? previous.processed : 0, updated: input.resume ? previous.updated : 0, skipped: input.resume ? previous.skipped : 0, startedAt: new Date().toISOString() };
        const sourceId = input.sourceId || (input.resume ? previous.sourceId : undefined), imported = sourceId ? store.readImport(sourceId) : null;
        if (p.source?.kind === 'file' && !imported)
            fail('Import a source snapshot before running a file-backed job.');
        const sourceHash = imported ? hash(JSON.stringify(imported)) : null;
        if (input.resume && previous.sourceHash !== sourceHash)
            fail('The imported source changed. Start a new job.');
        record.sourceHash = sourceHash;
        record.sourceId = sourceId;
        store.writeJob(name, record);
        onProgress({ ...record });
        await db.validateTarget(client, p);
        const s = p.source || p;
        while (true) {
            if (signal?.aborted)
                throw new Error('Job cancelled.');
            const source = imported ? imported.filter(r => record.cursor === undefined || String(r.id) > String(record.cursor)).slice(0, p.batchSize) : await db.readSource(client, p, record.cursor, p.batchSize);
            if (!source.length)
                break;
            let updated = 0, skipped = 0, last;
            for (const row of source) {
                if (signal?.aborted)
                    throw new Error('Job cancelled.');
                const doc = imported ? row : { id: row[s.idColumn], text: s.textColumns.map(c => String(row[c] ?? '')).join('\n\n') };
                if (!['string', 'number'].includes(typeof doc.id) || doc.id === null || (typeof doc.id === 'number' && !Number.isSafeInteger(doc.id)))
                    fail('Batch sources require text or numeric unique keys.');
                doc.textHash = hash(doc.text);
                last = doc.id;
                if (!doc.text.trim() || await db.unchanged(client, p, doc.id, doc.textHash, fingerprint(p))) {
                    skipped++;
                    continue;
                }
                const generated = await model.request('document', { text: doc.text, chunkTokens: p.chunkTokens, overlapTokens: p.overlapTokens });
                if (p.mode === 'existing' && generated.chunks.length !== 1)
                    fail('Long documents require a managed collection.');
                await db.atomicWrite(client, p.dbType, () => db.writeDocument(client, p, doc, generated.chunks, fingerprint(p)));
                updated++;
            }
            record.status = 'committing';
            store.writeJob(name, record);
            try {
                await client.commit();
            }
            catch {
                record.status = 'commit-unknown';
                store.writeJob(name, record);
                fail('Commit outcome is unknown. The batch will not be replayed automatically.');
            }
            const next = { ...record, status: 'running', cursor: last, processed: record.processed + source.length, updated: record.updated + updated, skipped: record.skipped + skipped };
            store.writeJob(name, next);
            record = next;
            onProgress({ ...record });
        }
        record.status = 'completed';
        record.finishedAt = new Date().toISOString();
        store.writeJob(name, record);
        return record;
    }
    catch (error) {
        if (record && !['committing', 'commit-unknown'].includes(record.status)) {
            try {
                await client.rollback();
                record.status = signal?.aborted ? 'cancelled' : 'failed';
            }
            catch {
                record.status = 'rollback-unknown';
            }
            record.error = 'The job stopped. Review the source, profile, model cache and database before resuming.';
            store.writeJob(name, record);
        }
        throw error;
    }
    finally {
        releaseProfile();
        release();
    }
}
module.exports = { jobLock, runJob };
