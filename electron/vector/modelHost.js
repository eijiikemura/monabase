// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0
'use strict';
const { randomUUID } = require('node:crypto');
const path = require('node:path');
function createModelHost({ fork, cacheDirectory, timeoutMs = 180000, onProgress = () => { } }) {
    let worker;
    const pending = new Map();
    const stop = () => { const current = worker; worker = undefined; for (const p of pending.values()) {
        clearTimeout(p.timer);
        p.reject(new Error('Embedding worker stopped.'));
    } pending.clear(); current?.kill(); };
    const start = () => {
        if (worker)
            return worker;
        worker = fork(path.join(__dirname, 'modelWorker.cjs'));
        worker.stdout?.on('data', () => { });
        worker.stderr?.on('data', () => { });
        worker.on('message', message => {
            if (message.progress) {
                onProgress(message.progress);
                return;
            }
            const p = pending.get(message.id);
            if (!p)
                return;
            pending.delete(message.id);
            clearTimeout(p.timer);
            if (message.error)
                p.reject(Object.assign(new Error(message.error), message.validation ? { code: 'VECTOR_VALIDATION' } : {}));
            else
                p.resolve(message.result);
        });
        const current = worker;
        worker.on('exit', () => { if (worker === current)
            stop(); });
        worker.on('error', () => { if (worker === current)
            stop(); });
        return worker;
    };
    function request(action, input = {}) {
        if (pending.size >= 8)
            return Promise.reject(new Error('The embedding worker queue is full.'));
        const id = randomUUID();
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => stop(), timeoutMs);
            pending.set(id, { resolve, reject, timer });
            try {
                const w = start();
                const payload = { ...input, id, action, cacheDirectory };
                if (w.postMessage)
                    w.postMessage(payload);
                else
                    w.send(payload);
            }
            catch {
                stop();
            }
        });
    }
    return { request, stop, cancel: () => stop(), get busy() { return pending.size > 0; } };
}
module.exports = { createModelHost };
