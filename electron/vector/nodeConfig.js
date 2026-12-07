// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0
'use strict';
const path = require('node:path');
const { createHash, timingSafeEqual } = require('node:crypto');
const { readFile, secretFile, resolveFile, privateAccess } = require('./nodeFiles');
const { profile, text, integer, id, fail } = require('./profile');
function keys(value, allowed) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !allowed.includes(key))) fail('Unknown or invalid server configuration fields.');
  return value;
}
function loadNodeConfig(file, { secrets = true } = {}) {
  file = path.resolve(file);
  const base = path.dirname(file), input = keys(JSON.parse(readFile(file, { secret: true })), ['format', 'version', 'stateDirectory', 'cacheDirectory', 'workerTimeoutSeconds', 'profiles', 'connections', 'apiKeyFile', 'api']);
  if (input.format !== 'monabase-vector-server' || input.version !== 1) fail('Unsupported vector server configuration.');
  const stateDirectory = resolveFile(base, input.stateDirectory), cacheDirectory = resolveFile(base, input.cacheDirectory);
  if (stateDirectory === base || stateDirectory === cacheDirectory) fail('Use a separate private server state directory.');
  if (!Array.isArray(input.profiles) || !input.profiles.length || input.profiles.length > 100 || !Array.isArray(input.connections) || !input.connections.length || input.connections.length > 100) fail('Configure bounded profiles and connections.');
  const profiles = input.profiles.map(name => profile(JSON.parse(readFile(resolveFile(base, name), { secret: true }))));
  if (new Set(profiles.map(p => p.id)).size !== profiles.length) fail('Duplicate profile IDs.');
  const connections = input.connections.map(raw => {
    const c = keys(raw, ['name', 'dbType', 'host', 'port', 'database', 'user', 'passwordFile', 'pgSslMode', 'pgSslCaFile', 'pgSslServerName', 'useSshTunnel', 'sshHost', 'sshPort', 'sshUser', 'sshAuthType', 'sshKeyFile', 'sshPasswordFile', 'sshHostFingerprint']);
    if (!['oracle', 'postgresql'].includes(c.dbType)) fail('Server connections support Oracle and PostgreSQL.');
    const result = { ...c, name: text(c.name, 120), host: text(c.host, 255), port: integer(c.port, 1, 65535), database: text(c.database, 500), user: text(c.user, 128) };
    if (c.pgSslMode !== undefined && !['disable', 'verify-full'].includes(c.pgSslMode)) fail('Use disabled TLS or full certificate verification.');
    for (const key of ['pgSslCaFile', 'sshKeyFile']) if (c[key]) result[key] = resolveFile(base, c[key]);
    if (c.pgSslServerName !== undefined) text(c.pgSslServerName, 255);
    if (c.useSshTunnel !== undefined && typeof c.useSshTunnel !== 'boolean') fail('Invalid SSH setting.');
    if (c.useSshTunnel) {
      text(c.sshHost, 255); text(c.sshUser, 128); integer(c.sshPort, 1, 65535);
      if (!['password', 'key'].includes(c.sshAuthType) || !/^SHA256:[A-Za-z0-9+/]{43}$/.test(c.sshHostFingerprint || '')) fail('SSH requires an explicitly verified host fingerprint.');
      if (c.sshAuthType === 'key' && !c.sshKeyFile) fail('SSH key authentication requires a private key file.');
      if (secrets && c.sshAuthType === 'key') privateAccess(result.sshKeyFile);
      if (secrets && (c.sshAuthType === 'password' || c.sshPasswordFile)) result.sshPassword = secretFile(resolveFile(base, c.sshPasswordFile));
    }
    if (secrets) result.password = secretFile(resolveFile(base, c.passwordFile));
    delete result.passwordFile; delete result.sshPasswordFile;
    return result;
  });
  if (new Set(connections.map(c => c.name)).size !== connections.length || profiles.some(p => !connections.some(c => c.name === p.connectionName && c.dbType === p.dbType))) fail('Profiles must match a unique configured connection.');
  const api = keys(input.api, ['enabled', 'host', 'port', 'allowLan', 'maxBodyKb', 'maxResults', 'concurrency', 'requestTimeoutSeconds', 'requestsPerMinute', 'profiles', 'tlsCertificate', 'tlsKey']);
  for (const key of ['tlsCertificate', 'tlsKey']) if (api[key]) api[key] = resolveFile(base, api[key]);
  if (secrets && api.tlsKey) privateAccess(api.tlsKey);
  if (!Array.isArray(api.profiles) || !api.profiles.length || api.profiles.some(name => !profiles.some(p => p.id === id(name)))) fail('Publish only explicitly configured profiles.');
  const apiKey = secrets ? secretFile(resolveFile(base, input.apiKeyFile)) : undefined;
  if (secrets && (!/^[\x21-\x7e]{32,128}$/.test(apiKey))) fail('Use an API key with 32–128 visible ASCII characters.');
  return { file, stateDirectory, cacheDirectory, profiles, connections, apiKey, settings: { cacheDirectory, workerTimeoutSeconds: integer(input.workerTimeoutSeconds ?? 180, 10, 3600), api: {
    enabled: true, host: '127.0.0.1', port: 3000, allowLan: false, maxBodyKb: 32, maxResults: 100, concurrency: 1, requestTimeoutSeconds: 60, requestsPerMinute: 60, tlsCertificate: '', tlsKey: '', ...api
  } } };
}
function sshVerifier(connections) {
  return ({ host, port }) => (key, callback) => {
    const pins = connections.filter(c => c.useSshTunnel && c.sshHost.toLowerCase().trim() === host.toLowerCase().trim() && c.sshPort === port).map(c => c.sshHostFingerprint);
    const actual = 'SHA256:' + createHash('sha256').update(key).digest('base64').replace(/=+$/, '');
    const accepted = pins.length > 0 && pins.every(pin => timingSafeEqual(Buffer.from(pin), Buffer.from(actual)));
    callback(accepted);
  };
}
module.exports = { loadNodeConfig, sshVerifier };
