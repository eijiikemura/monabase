// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0
'use strict';
const fs = require('node:fs'), path = require('node:path'), { spawnSync } = require('node:child_process');
const { fail } = require('./profile');
// Windows rules use SIDs, so localized account names do not change the policy.
const aclCheck = `$ErrorActionPreference='Stop'; $a=Get-Acl -LiteralPath $env:MONABASE_ACL_PATH; $me=[System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value; $ok=@($me,'S-1-5-18','S-1-5-32-544'); if($ok -notcontains $a.GetOwner([System.Security.Principal.SecurityIdentifier]).Value){exit 1}; foreach($r in $a.GetAccessRules($true,$true,[System.Security.Principal.SecurityIdentifier])){if($r.AccessControlType -eq 'Allow' -and (([int]$r.FileSystemRights -band 852031) -ne 0) -and $ok -notcontains $r.IdentityReference.Value){exit 1}}; exit 0`;
function windowsAcl(file, protect = false) {
  const script = protect ? `$ErrorActionPreference='Stop'; $p=$env:MONABASE_ACL_PATH; $a=Get-Acl -LiteralPath $p; $a.SetAccessRuleProtection($true,$false); foreach($r in @($a.Access)){if($null -ne $r){[void]$a.RemoveAccessRuleSpecific($r)}}; $me=[System.Security.Principal.WindowsIdentity]::GetCurrent().User; $a.SetOwner($me); $r=New-Object System.Security.AccessControl.FileSystemAccessRule($me,'FullControl','ContainerInherit,ObjectInherit','None','Allow'); $a.AddAccessRule($r); Set-Acl -LiteralPath $p -AclObject $a;` : aclCheck;
  // Windows PowerShell must not load PowerShell Core modules inherited from pwsh.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.toUpperCase() !== 'PSMODULEPATH'));
  env.MONABASE_ACL_PATH = file;
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, encoding: 'utf8', timeout: 15000, env, stdio: ['ignore', 'pipe', 'pipe'] });
  if (result.status !== 0) fail('Private file access is required. Restrict the ACL to the task account, SYSTEM and Administrators.');
}
function privateAccess(file, stat = fs.lstatSync(file)) {
  if (stat.isSymbolicLink()) fail('Private runtime paths cannot be symbolic links.');
  if (process.platform === 'win32') windowsAcl(file);
  else if ((stat.mode & 0o077) !== 0 || (typeof process.getuid === 'function' && ![process.getuid(), 0].includes(stat.uid))) fail('Private runtime files/directories require owner-only permissions (600/700).');
}
function readFile(file, { secret = false, max = 2 * 1024 * 1024 } = {}) {
  const before = fs.lstatSync(file);
  if (!before.isFile() || before.isSymbolicLink() || before.size > max) fail('Runtime input must be a bounded regular file.');
  if (secret) privateAccess(file, before);
  const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0));
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.dev !== before.dev || stat.ino !== before.ino || stat.size > max) fail('Runtime input changed while reading.');
    // Reading at most max+1 bytes also bounds a file that grows after opening.
    const buffer = Buffer.alloc(max + 1);
    let count = 0;
    while (count < buffer.length) {
      const bytes = fs.readSync(fd, buffer, count, buffer.length - count, count);
      if (!bytes) break;
      count += bytes;
    }
    if (count > max || fs.fstatSync(fd).size > max) fail('Runtime input exceeds its size limit.');
    return buffer.subarray(0, count).toString('utf8');
  } finally { fs.closeSync(fd); }
}
function secretFile(file) {
  const value = readFile(file, { secret: true, max: 65536 }).replace(/\r?\n$/, '');
  if (!value || value.includes('\0')) fail('A required secret file is empty or invalid.');
  return value;
}
function privateDirectory(directory) {
  const exists = fs.existsSync(directory);
  if (!exists) {
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    if (process.platform === 'win32') windowsAcl(directory, true);
  }
  if (!fs.lstatSync(directory).isDirectory()) fail('Choose a private runtime directory.');
  privateAccess(directory);
}
function resolveFile(base, name) {
  if (typeof name !== 'string' || !name || name.length > 4096 || name.includes('\0')) fail('Invalid runtime file reference.');
  return path.resolve(base, name);
}
module.exports = { readFile, secretFile, privateDirectory, privateAccess, resolveFile };
