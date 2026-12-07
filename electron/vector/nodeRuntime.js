// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0
'use strict';
const fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const { fork } = require('node:child_process');
const { randomBytes, createHash, timingSafeEqual } = require('node:crypto');
const { loadNodeConfig, sshVerifier } = require('./nodeConfig');
const { privateDirectory, readFile } = require('./nodeFiles');
const { createVectorStore } = require('./store');
const { createVectorController, clientFactory } = require('./controller');
const { createModelHost } = require('./modelHost');
const { jobLock } = require('./jobs');
const { atomicWriteJson } = require('../services/jsonFiles');
const { fail } = require('./profile');
const digest = value => createHash('sha256').update(value).digest();
function nodeFork(file) {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE; delete env.NODE_OPTIONS;
  return fork(file, [], { execPath: process.execPath, execArgv: [], windowsHide: true, serialization: 'json', stdio: ['ignore', 'pipe', 'pipe', 'ipc'], env });
}
function serverStore(config) {
  const directory = config.stateDirectory;
  privateDirectory(directory);
  const marker = path.join(directory, 'server-state.json');
  if (!fs.existsSync(marker)) {
    if (fs.readdirSync(directory).length) fail('Use a new empty server state directory, separate from desktop data.');
    atomicWriteJson(marker, { format: 'monabase-vector-server-state', version: 1 });
  } else {
    const value = JSON.parse(readFile(marker));
    if (value.format !== 'monabase-vector-server-state' || value.version !== 1) fail('Invalid server state directory.');
  }
  const store = createVectorStore(directory);
  const profiles = new Map(config.profiles.map(p => [p.id, p]));
  return { ...store, loadProfile: name => { if (!profiles.has(name)) fail('Unpublished server profile.'); return profiles.get(name); }, profiles: () => [...profiles.values()], apiKey: () => config.apiKey };
}
function logger(directory) {
  const file = path.join(directory, 'server.log');
  return (event, data = {}) => {
    // Only fixed lifecycle events and non-secret listening metadata reach logs.
    if (fs.existsSync(file)) {
      const stat = fs.lstatSync(file);
      if (!stat.isFile() || stat.isSymbolicLink()) fail('Invalid runtime log file.');
      if (stat.size > 1024 * 1024) {
        const previous = file + '.1';
        if (fs.existsSync(previous)) {
          if (!fs.lstatSync(previous).isFile() || fs.lstatSync(previous).isSymbolicLink()) fail('Invalid previous log file.');
          fs.unlinkSync(previous);
        }
        fs.renameSync(file, previous);
      }
    }
    fs.appendFileSync(file, JSON.stringify({ time: new Date().toISOString(), event, ...data }) + '\n', { mode: 0o600 });
  };
}
async function preflight(config, createClient) {
  const model = createModelHost({ fork: nodeFork, cacheDirectory: config.cacheDirectory, timeoutMs: config.settings.workerTimeoutSeconds * 1000 });
  try {
    await model.request('query', { text: 'readiness check' });
    for (const p of config.profiles.filter(p => config.settings.api.profiles.includes(p.id))) {
      const client = await createClient(p, { readonly: true, queryTimeout: config.settings.api.requestTimeoutSeconds });
      try {
        const db = require('./database');
        if (!(await db.capabilities(client, p.dbType)).supported) fail('Vector database capabilities are unavailable.');
        await db.validateTarget(client, p);
      } finally { await client.disconnect(); }
    }
  } finally { model.stop(); }
}
async function startNodeServer(configFile, { check = false, prepareModel = false } = {}) {
  const config = loadNodeConfig(configFile), store = serverStore(config), release = jobLock(store.directory, 'server');
  const log = logger(store.directory), controlFile = path.join(store.directory, 'control.json');
  let controller, control, stopping, doneResolve;
  const done = new Promise(resolve => { doneResolve = resolve; });
  const stop = () => {
    if (stopping) return stopping;
    stopping = (async () => {
      try {
        if (control) await new Promise(resolve => { control.close(resolve); control.closeAllConnections(); });
        await controller?.shutdown();
        if (fs.existsSync(controlFile)) fs.unlinkSync(controlFile);
        log('stopped');
      } finally { release(); doneResolve(); }
    })();
    return stopping;
  };
  try {
    store.saveSettings(config.settings);
    const driverLogger = { log() {}, warn() { log('database-warning'); }, error() { log('database-warning'); } };
    const createClient = clientFactory({ connections: { load: () => config.connections }, createSshHostVerifier: sshVerifier(config.connections), driverOptions: { isPackaged: () => true, logger: driverLogger } });
    controller = createVectorController({ store, fork: nodeFork, getConnection: () => null, createClient });
    log('starting');
    if (prepareModel) {
      await controller.prepareModel();
      await stop();
      return { done, stop, status: { prepared: true } };
    }
    await preflight(config, createClient);
    if (check) {
      await stop();
      return { done, stop, status: { checked: true } };
    }
    const status = await controller.startApi(), token = randomBytes(32).toString('base64url');
    control = http.createServer({ maxHeaderSize: 4096 }, (req, res) => {
      const supplied = req.headers.authorization || '';
      if (req.method !== 'POST' || req.url !== '/stop' || req.headers.origin || !timingSafeEqual(digest(supplied), digest('Bearer ' + token))) { res.writeHead(401); res.end(); return; }
      res.writeHead(204); res.end();
      setImmediate(() => void stop().catch(() => { process.exitCode = 1; }));
    });
    control.headersTimeout = 5000; control.requestTimeout = 5000; control.maxConnections = 4;
    await new Promise((resolve, reject) => { control.once('error', reject); control.listen(0, '127.0.0.1', resolve); });
    control.on('error', () => { try { log('control-failed'); } catch {} void stop().catch(() => { process.exitCode = 1; }); });
    atomicWriteJson(controlFile, { format: 'monabase-vector-server-control', version: 1, pid: process.pid, port: control.address().port, token });
    log('ready', { host: status.host, port: status.port });
    return { stop, done, status };
  } catch (error) {
    try { log('startup-failed'); } catch {}
    await stop().catch(() => {});
    throw error;
  }
}
async function stopNodeServer(configFile) {
  const file = path.resolve(configFile), input = JSON.parse(readFile(file, { secret: true }));
  if (input.format !== 'monabase-vector-server' || typeof input.stateDirectory !== 'string') fail('Invalid server configuration.');
  const directory = path.resolve(path.dirname(file), input.stateDirectory), controlFile = path.join(directory, 'control.json');
  const control = JSON.parse(readFile(controlFile, { secret: true, max: 4096 }));
  if (control.format !== 'monabase-vector-server-control' || !Number.isInteger(control.port) || control.port < 1024 || control.port > 65535 || !/^[\w-]{43}$/.test(control.token)) fail('Invalid local server control file.');
  await new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: control.port, path: '/stop', method: 'POST', headers: { Authorization: 'Bearer ' + control.token }, timeout: 5000 }, res => { res.resume(); if (res.statusCode === 204) resolve(); else reject(new Error('Stop request was rejected.')); });
    req.on('error', reject); req.on('timeout', () => req.destroy(new Error('Stop timed out.'))); req.end();
  });
  const deadline = Date.now() + 30000;
  while (fs.existsSync(controlFile)) {
    const current = JSON.parse(readFile(controlFile, { secret: true, max: 4096 }));
    if (current.token !== control.token) fail('The server restarted while stopping.');
    if (Date.now() > deadline) fail('Server shutdown did not finish within 30 seconds.');
    await new Promise(resolve => setTimeout(resolve, 100));
  }
}
module.exports = { startNodeServer, stopNodeServer, nodeFork, serverStore, preflight };
