// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0

// Read the actual server version; connection profiles never choose a protocol version.
function requireSupportedMysqlVersion(value) {
  if (typeof value !== 'string' || /mariadb/i.test(value)) throw new Error('This workspace supports MySQL 8.4 and MySQL 9.x.');
  const match = /^(\d+)\.(\d+)\.(\d+)(?:[.-][A-Za-z0-9.-]+)?$/.exec(value);
  if (!match) throw new Error('This workspace supports MySQL 8.4 and MySQL 9.x.');
  const major = Number(match[1]), minor = Number(match[2]);
  if (!(major === 8 && minor === 4 || major === 9)) throw new Error('This workspace supports MySQL 8.4 and MySQL 9.x.');
  return { major, minor };
}

module.exports = { requireSupportedMysqlVersion };
