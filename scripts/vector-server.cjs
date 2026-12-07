#!/usr/bin/env node
// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0
'use strict';
const fs = require('node:fs'), path = require('node:path');
const { randomBytes } = require('node:crypto');
function argumentsFor(argv) {
  const command = argv[0];
  if (!['init', 'serve', 'check', 'prepare-model', 'stop', 'help'].includes(command)) throw Error('Unknown command.');
  const result = { command };
  for (let i = 1; i < argv.length; i += 2) {
    const key = argv[i], value = argv[i + 1];
    if (!['--config', '--directory'].includes(key) || !value || value.startsWith('--') || Object.hasOwn(result, key.slice(2))) throw Error('Invalid arguments.');
    result[key.slice(2)] = path.resolve(value);
  }
  if (command === 'init' ? !result.directory || result.config : command === 'help' ? result.config || result.directory : !result.config || result.directory) throw Error('Specify only the required configuration/directory path.');
  return result;
}
function initialize(directory) {
  const { privateDirectory } = require('../electron/vector/nodeFiles');
  const { MODEL } = require('../electron/vector/profile');
  if (fs.existsSync(directory) && fs.readdirSync(directory).length) throw Error('Choose a new empty directory.');
  privateDirectory(directory);
  const write = (name, value) => fs.writeFileSync(path.join(directory, name), typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
  write('api-key.secret', randomBytes(32).toString('base64url') + '\n');
  write('db-password.secret', '');
  write('profile.json', { format: 'monabase-vector-profile', version: 1, id: 'faq', label: 'FAQ', dbType: 'postgresql', connectionName: 'server-db', schema: 'public', table: 'faq', idColumn: 'id', vectorColumn: 'embedding', textColumns: ['content'], returnColumns: ['id', 'content'], dimensions: 384, metric: 'cosine', mode: 'existing', model: MODEL, maxResults: 10, searchMode: 'exact', chunkTokens: 384, overlapTokens: 48, batchSize: 20 });
  write('server.json', { format: 'monabase-vector-server', version: 1, stateDirectory: 'state', cacheDirectory: 'models', workerTimeoutSeconds: 180, profiles: ['profile.json'], connections: [{ name: 'server-db', dbType: 'postgresql', host: '127.0.0.1', port: 5432, database: 'example', user: 'vector_reader', passwordFile: 'db-password.secret', pgSslMode: 'verify-full' }], apiKeyFile: 'api-key.secret', api: { enabled: true, host: '127.0.0.1', port: 3000, allowLan: false, profiles: ['faq'] } });
}
async function main(argv = process.argv.slice(2)) {
  const args = argumentsFor(argv);
  if (args.command === 'help') {
    console.log('MonaBase vector server (Node.js, no Electron)\ninit --directory PATH\nserve|check|prepare-model|stop --config PATH\nSecrets must be supplied through private files, never command arguments.');
    return;
  }
  if (args.command === 'init') { initialize(args.directory); console.log('Created private server templates. Edit the profile/connection and fill the password file before use.'); return; }
  const { startNodeServer, stopNodeServer } = require('../electron/vector/nodeRuntime');
  if (args.command === 'stop') { await stopNodeServer(args.config); console.log('MonaBase vector server stopped.'); return; }
  let server, stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    const deadline = setTimeout(() => { console.error('Vector server shutdown timed out.'); process.exit(1); }, 30000);
    deadline.unref();
    if (server) void server.stop().catch(() => { process.exitCode = 1; }).finally(() => clearTimeout(deadline));
  };
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
  try {
    server = await startNodeServer(args.config, { check: args.command === 'check', prepareModel: args.command === 'prepare-model' });
    if (stopping) await server.stop();
    console.log(JSON.stringify({ event: args.command === 'serve' ? 'ready' : 'completed', ...server.status }));
    await server.done;
  } finally { process.removeListener('SIGINT', stop); process.removeListener('SIGTERM', stop); }
}
if (require.main === module) main().catch(() => { console.error('Vector server failed. Check private configuration/secret permissions, the pinned model cache, database access and the private server log.'); process.exitCode = 1; });
module.exports = { argumentsFor, initialize, main };
