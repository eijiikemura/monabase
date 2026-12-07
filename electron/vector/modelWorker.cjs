// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0
'use strict';
const path = require('node:path');
const fs = require('node:fs');
const { MODEL, integer, hash, fail } = require('./profile');
let extractor, cacheDirectory, preparing = false;
const cancelled = new Set();
async function load(input) {
    if (typeof input.cacheDirectory !== 'string' || !path.isAbsolute(input.cacheDirectory))
        fail('Choose an absolute model cache directory.');
    if (extractor && cacheDirectory === input.cacheDirectory)
        return extractor;
    if (extractor)
        await extractor.dispose();
    const { pipeline, env } = await import('@huggingface/transformers');
    env.cacheDir = input.cacheDirectory;
    env.allowLocalModels = input.prepare !== true;
    env.allowRemoteModels = input.prepare === true;
    // A cache-only startup must never download a model during a scheduled task or API request.
    cacheDirectory = input.cacheDirectory;
    preparing = input.prepare === true;
    const modelDirectory = path.join(cacheDirectory, MODEL.id, MODEL.revision);
    const files = ['config.json', 'tokenizer.json', 'tokenizer_config.json', 'onnx/model_quantized.onnx'];
    const receiptFile = path.join(modelDirectory, 'monabase-model.json');
    const digests = () => Object.fromEntries(files.map(name => [name, hash(fs.readFileSync(path.join(modelDirectory, name)))]));
    if (!preparing) {
        const receipt = JSON.parse(fs.readFileSync(receiptFile, 'utf8'));
        if (receipt.revision !== MODEL.revision || JSON.stringify(receipt.hashes) !== JSON.stringify(digests()))
            fail('The cached model is incomplete or changed. Prepare it again.');
    }
    extractor = await pipeline('feature-extraction', preparing ? MODEL.id : modelDirectory, { revision: MODEL.revision, dtype: MODEL.dtype, device: 'cpu', local_files_only: !preparing,
        progress_callback: progress => { if (progress.status === 'progress')
            send({ progress: { file: String(progress.file || '').slice(0, 180), percent: Math.max(0, Math.min(100, Number(progress.progress) || 0)) } }); } });
    if (preparing)
        fs.writeFileSync(receiptFile, JSON.stringify({ revision: MODEL.revision, hashes: digests() }) + '\n', { mode: 0o600 });
    return extractor;
}
const send = value => { if (process.parentPort)
    process.parentPort.postMessage(value);
else
    process.send?.(value); };
async function handle(message) {
    const { id, action } = message;
    if (action === 'cancel') {
        cancelled.add(id);
        return;
    }
    try {
        const f = await load({ ...message, prepare: action === 'prepare' });
        if (action === 'prepare') {
            send({ id, result: { model: MODEL, prepared: true } });
            return;
        }
        if (typeof message.text !== 'string' || !message.text.trim() || Buffer.byteLength(message.text, 'utf8') > 2 * 1024 * 1024)
            fail('Enter nonempty text up to 2 MiB.');
        const query = action === 'query', ids = await f.tokenizer.encode(message.text, { add_special_tokens: false });
        if (query && ids.length > 480)
            fail('The search query exceeds the local model token limit. Shorten it.');
        const size = query ? 480 : integer(message.chunkTokens ?? 384, 32, 480), overlap = query ? 0 : integer(message.overlapTokens ?? 48, 0, size - 1), chunks = [];
        if (Math.ceil(ids.length / (size - overlap)) > 2000)
            fail('This document produces too many chunks.');
        for (let start = 0; start < ids.length; start += size - overlap) {
            if (cancelled.has(id))
                fail('Vector operation cancelled.');
            const content = await f.tokenizer.decode(ids.slice(start, start + size), { skip_special_tokens: true });
            const tensor = await f((query ? MODEL.queryPrefix : MODEL.passagePrefix) + content, { pooling: MODEL.pooling, normalize: MODEL.normalize });
            const vector = Array.from(tensor.data);
            if (vector.length !== MODEL.dimensions || !vector.every(Number.isFinite))
                fail('The local model returned an invalid vector.');
            chunks.push({ text: content, vector });
            if (start + size >= ids.length)
                break;
        }
        if (cancelled.has(id))
            fail('Vector operation cancelled.');
        send({ id, result: { chunks, textHash: hash(message.text), tokens: ids.length, model: MODEL } });
    }
    catch (error) {
        send({ id, validation: error.code === 'VECTOR_VALIDATION', error: error.code === 'VECTOR_VALIDATION' ? error.message : preparing ? 'Model preparation failed. Check storage, network access and the selected cache folder.' : 'Local embedding failed. Prepare the pinned model first, or check the input and model cache.' });
    }
    finally {
        cancelled.delete(id);
        preparing = false;
    }
}
// Serialize model operations to bound native-session memory and inference concurrency.
let queue = Promise.resolve();
const receive = m => { if (m.action === 'cancel')
    void handle(m);
else
    queue = queue.then(() => handle(m)); };
if (process.parentPort)
    process.parentPort.on('message', event => receive(event.data));
else {
    process.on('message', receive);
    process.on('disconnect', () => process.exit(0));
}
