<!-- Copyright 2026 eiji ikemura -->
<!-- SPDX-License-Identifier: Apache-2.0 -->

# Standalone vector search server

This Node.js entry point runs the existing Oracle/PostgreSQL vector search API without Electron, a display server, a desktop login, a session bus or an OS keychain. It is separate from the desktop application's legacy `MonaBase --vector-api` mode. Existing desktop profiles, credentials and API settings are not read or migrated automatically.

## Requirements and installation

- Node.js **22.12 or later**, with a version supported by your organization; npm is needed for installation.
- Linux or Windows on an OS/architecture supported by the installed ONNX CPU library and DB drivers. Install dependencies on the target OS; do not copy macOS `node_modules` to Linux/Windows.
- A prepared pinned model cache, exported vector profiles and the corresponding DB tables/embeddings. Oracle/pgvector requirements are unchanged; see [Vector search](VECTOR_SEARCH.md).
- An unprivileged service/task account with network access to the DB and read access to the model/cache/configuration. Use a **read-only database account**, not an administrator.

From the repository, install with `npm ci` and run `node scripts/vector-server.cjs help`. To create a separate source bundle:

```sh
node scripts/build-vector-server.cjs --out /absolute/new/vector-server
cd /absolute/new/vector-server
ONNXRUNTIME_NODE_INSTALL=skip npm ci --omit=dev
node scripts/vector-server.cjs help
```

On Windows, set `$env:ONNXRUNTIME_NODE_INSTALL='skip'` before `npm ci --omit=dev`. The bundle uses the existing locked production dependencies; no new library is introduced. It retains the lockfile and development dependency declarations for override compatibility, but `--omit=dev` does not install Electron. It contains no renderer, personal configuration, credentials or model cache. This is a Node.js program, not an independently compiled EXE; Node must remain installed. The trusted release workflow also packages this source bundle as `MonaBase-VERSION-vector-server-node-source.zip`, with checksums and GitHub Artifact Attestations. Download it from the corresponding release.

## Private configuration

Create templates in a **new, empty** directory:

```sh
node scripts/vector-server.cjs init --directory /srv/monabase-vector-config
```

On Windows, use a path such as `C:\MonaBaseServer\config`. This creates:

- `server.json`: server configuration with references to secret files.
- `profile.json`: PostgreSQL example; replace it with your exported Oracle/PostgreSQL profile.
- `api-key.secret`: a random Bearer key; it is never printed.
- `db-password.secret`: initially empty; fill it using a secure editor.

Review the sample table/schema/connection and DB TLS settings. The default example requires full PostgreSQL certificate verification. For an isolated local test DB that does not offer TLS, explicitly select `pgSslMode: "disable"`; never disable verification to bypass an invalid production certificate. The server uses the existing Oracle Thin driver behavior; OS authentication/SYSDBA and custom Thick client paths are not configuration options.

Example `server.json` (all file paths resolve relative to this file):

```json
{
  "format": "monabase-vector-server",
  "version": 1,
  "stateDirectory": "state",
  "cacheDirectory": "models",
  "workerTimeoutSeconds": 180,
  "profiles": ["profile.json"],
  "connections": [{
    "name": "server-db", "dbType": "postgresql",
    "host": "db.example.internal", "port": 5432,
    "database": "knowledge", "user": "vector_reader",
    "passwordFile": "db-password.secret",
    "pgSslMode": "verify-full", "pgSslCaFile": "db-ca.pem"
  }],
  "apiKeyFile": "api-key.secret",
  "api": {
    "enabled": true, "host": "127.0.0.1", "port": 3000,
    "allowLan": false, "profiles": ["faq"]
  }
}
```

The profile `connectionName` must match a connection `name`; its ID must be listed under `api.profiles`. Multiple profiles/connections are allowed, up to 100. No MySQL vector support is added. An API-published profile needs the pinned local model; externally generated numeric-only vector profiles cannot accept text queries.

Configuration, profiles and secret files must be regular files (not links), readable only by the service/task account, root/SYSTEM or Administrators. On POSIX use **600** for files and **700** for the private configuration/state directories. On Windows, `init` restricts its new directory to the current account. Imported files must have suitable ACLs too: properties → Security → Advanced → disable inheritance and grant access only to the scheduled account, SYSTEM and Administrators. The runtime checks SIDs using noninteractive Windows PowerShell; it fails rather than accepting broad inherited access. Use the same service/task account when preparing the files. It does not change permissions on existing user files.

Secret files are protected **plaintext** intended for OS ACLs or a secret manager that mounts protected files. They are not encrypted with the desktop keychain. Protect disks/backups accordingly. Secret values are never accepted in CLI arguments or JSON configuration. A single final newline is stripped; other password characters are preserved. Changing a secret requires a controlled restart. Do not place these files in Git or release packages.

### SSH

Optional connection fields: `useSshTunnel`, `sshHost`, `sshPort`, `sshUser`, `sshAuthType` (`key` or `password`), `sshKeyFile`, `sshPasswordFile`, `sshHostFingerprint`. For key authentication, `sshPasswordFile` can hold the private-key passphrase. The expected `SHA256:...` host fingerprint is mandatory and must be verified independently. The server never shows a trust dialog or accepts a new/changed host key automatically. File paths resolve relative to the config. The DB `host` is resolved from the SSH server when tunneling; DB TLS remains a separate setting.

## Model preparation and startup

Copy the **entire** prepared model cache, including `monabase-model.json` and its hashes, to the configured cache directory. If explicit initial model download is desired, run:

```sh
node scripts/vector-server.cjs prepare-model --config /srv/monabase-vector-config/server.json
```

This explicit command can contact Hugging Face to download the pinned model; it is not a paid AI API call. Ordinary `check` and `serve` are **cache-only** and never download models. The model executes in a separate Node child process with bounded requests/timeouts. No GUI is created.

```sh
node scripts/vector-server.cjs check --config /srv/monabase-vector-config/server.json
node scripts/vector-server.cjs serve --config /srv/monabase-vector-config/server.json
```

Startup loads the local model and verifies vector capabilities/table metadata on dedicated read-only DB connections before listening. Unknown settings, missing files, insecure ACLs, invalid credentials or missing models fail with a nonzero exit code. The API retains its Bearer authentication, profile allowlist, read-only connections, query/body/result/concurrency/time limits and browser-origin rejection. LAN binding requires explicit consent and HTTPS certificates. See [the API contract](VECTOR_SEARCH.md). `/health` indicates that the process is listening; it is not a continuous live-DB readiness probe.

`stateDirectory` must be new/empty or previously created by this server. Do not point it at desktop vector data. It holds bounded `server.log`/`server.log.1`, validated settings, a process lock and a private local-control file. Only fixed lifecycle events are logged; credentials, SQL, search text, rows and raw driver errors are excluded. A configuration failure before log creation reports a generic message to stderr. Do not infer the exact cause from that generic message; review files/permissions and use `check`.

## Stop and restart

```sh
node scripts/vector-server.cjs stop --config /srv/monabase-vector-config/server.json
```

This uses a separately authenticated loopback-only control endpoint. Its random token is stored only in the private state directory and is different from the search API key. Stop works without reading DB secret files. It stops accepting requests, aborts active searches, closes DB sessions/workers and removes control/lock state. SIGINT/SIGTERM also request shutdown. Duplicate launches against one state directory are rejected. Use a new invocation for restart; automatic restarts are the scheduler/service manager's responsibility. Forced process termination is not equivalent to graceful shutdown.

## Linux systemd example

After configuring an ordinary `monabase` account and private files, an administrator can adapt:

```ini
[Unit]
Description=MonaBase vector search API
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=monabase
Group=monabase
WorkingDirectory=/opt/monabase-vector-server
ExecStart=/usr/bin/node /opt/monabase-vector-server/scripts/vector-server.cjs serve --config /srv/monabase-vector-config/server.json
Restart=on-failure
RestartSec=5
TimeoutStopSec=40
UMask=0077
NoNewPrivileges=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
```

No `DISPLAY`, Xvfb or desktop session is needed. Installation/enabling of this service is a separate administrator action; the application does not register it automatically. A forced shutdown or exhausted grace period is a failure, not a successful stop.

## Windows Task Scheduler

1. Install Node.js and the source bundle/dependencies on Windows. Run `init`, edit/import the files and run `check` as the intended task account. Ensure model and native libraries match that Windows architecture.
2. Create a task → **Run whether user is logged on or not**. Use a dedicated ordinary account with network logon rights. Do not select the option that stores no password and limits the task to local resources when DB/SSH network access is needed. Administrator privileges are not required by the API.
3. Action → Program: the absolute path to `node.exe`, e.g. `C:\Program Files\nodejs\node.exe`.
4. Arguments: `"C:\MonaBaseServer\runtime\scripts\vector-server.cjs" serve --config "C:\MonaBaseServer\config\server.json"`. Start in: `C:\MonaBaseServer\runtime`. Arguments contain paths only, no passwords/API keys. Do not launch Electron, `npm`, a `.cmd` wrapper or a GUI application.
5. Choose an At startup trigger with an appropriate network delay. Configure restart on failure, **Do not start a new instance** and disable the default multi-day execution limit for a continuously running API.
6. Start the task and verify the private log plus authenticated `/health` and a real search. Log off and repeat the checks from another machine as appropriate. Storing task credentials is Windows' responsibility; this tool does not change task/account policy.
7. To stop gracefully, execute the same Node action with `stop --config ...`, optionally in a separate on-demand task under the same account. Task Scheduler's **End** may terminate forcibly and must be reserved for an unresponsive process.

Node children use `windowsHide: true`; the server itself needs no interactive desktop. Windows Task Scheduler registration and a real logged-out Windows run cannot be verified on macOS. Cross-platform unit/child-process tests also run in the existing Windows CI job; that is not proof of the local machine's logon/ACL/network policy.

## References

- [Node.js child processes](https://nodejs.org/api/child_process.html)
- [Node.js signal events](https://nodejs.org/api/process.html#signal-events)
- [Microsoft Task Scheduler logon types](https://learn.microsoft.com/en-us/windows/win32/taskschd/taskschedulerschema-logontype-simpletype): S4U logons do not provide network/encrypted-file access.
