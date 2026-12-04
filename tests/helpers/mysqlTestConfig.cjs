// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0
const path = require('node:path');
const mysqlTestVersion = process.env.MONABASE_MYSQL_TEST_VERSION || '8.4';
if (!['8.4', '9.7'].includes(mysqlTestVersion)) throw new Error('Choose a pinned disposable MySQL fixture: 8.4 or 9.7.');
const mysqlTestPort = mysqlTestVersion === '9.7' ? 13307 : 13306;
const mysqlFixtureCompose = path.resolve(__dirname, mysqlTestVersion === '9.7' ? '../fixtures/mysql9/compose.yml' : '../fixtures/mysql/compose.yml');
module.exports = { mysqlTestVersion, mysqlTestPort, mysqlFixtureCompose };
