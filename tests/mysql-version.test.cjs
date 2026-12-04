// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { requireSupportedMysqlVersion } = require('../electron/mysql/serverCompatibility');

for (const version of ['8.4.0', '8.4.13', '8.4.13.1', '9.0.0', '9.5.0', '9.7.4', '9.7.4-commercial', '9.7.4.1']) {
  test(`MySQL server detection accepts the supported native version ${version}`, () => {
    const parsed = requireSupportedMysqlVersion(version);
    assert.equal(parsed.major, Number(version.split('.')[0]));
    assert.equal(parsed.minor, Number(version.split('.')[1]));
  });
}
for (const version of ['5.7.44', '8.0.40', '8.3.0', '10.0.0', '26.10.0', '9.7', '9.x.0', '', undefined, '9.7.4-MariaDB', '8.4.13-MariaDB', '5.5.5-10.11.0-MariaDB']) {
  test(`MySQL rejects unsupported or ambiguous server identity ${String(version)}`, () => {
    assert.throws(() => requireSupportedMysqlVersion(version), /supports MySQL 8\.4 and MySQL 9\.x/);
  });
}
