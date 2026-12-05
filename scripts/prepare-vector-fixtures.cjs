// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0
'use strict';
const { spawnSync } = require('node:child_process');
if (process.env.MONABASE_VECTOR_DISPOSABLE !== '1')
    throw new Error('Set MONABASE_VECTOR_DISPOSABLE=1 to prepare only the isolated vector fixture.');
const compose = ['compose', '-f', 'tests/fixtures/vector/compose.yml'];
function docker(args, input) { const r = spawnSync('docker', args, { input, encoding: 'utf8', timeout: 600000 }); if (r.status !== 0)
    throw new Error('Disposable vector fixture preparation failed. Inspect Docker health.'); return r.stdout; }
docker([...compose, 'up', '-d', '--wait']);
const name = 'monabase-vector-test-oracle-1', info = JSON.parse(docker(['inspect', name]))[0];
if (info.Config.Labels['com.docker.compose.project'] !== 'monabase-vector-test' || info.Config.Labels['com.docker.compose.service'] !== 'oracle')
    throw new Error('Refusing to modify an unrelated Oracle container.');
const run = text => docker(['exec', '-i', name, 'sqlplus', '-s', '/ as sysdba'], 'WHENEVER SQLERROR EXIT FAILURE\n' + text + '\nEXIT SUCCESS\n');
run('ALTER SYSTEM SET vector_memory_size=128M SCOPE=SPFILE;');
docker(['restart', name]);
// Compose waits for the native health check after the intentional fixture-only restart.
docker([...compose, 'up', '-d', '--wait', 'oracle']);
run('ALTER SESSION SET CONTAINER=FREEPDB1;\nALTER SYSTEM SET vector_memory_size=128M SCOPE=BOTH;');
console.log('Dedicated vector fixtures are ready on PostgreSQL 15432 and Oracle 1522.');
