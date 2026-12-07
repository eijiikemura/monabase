# Linux x64 distribution

The release workflow builds Linux **x64** on **Ubuntu 24.04**, in addition to Windows. It produces `MonaBase-VERSION-linux-x86_64.AppImage` and `MonaBase-VERSION-linux-x64.tar.gz`. Both are included in SHA256SUMS and GitHub Artifact Attestations before draft-release creation. Mac Developer ID signing/notarization remains a separate manual process. These settings do not change existing public releases.

## Building

Use a native Linux x64 runner/container so native ONNX/Sharp/Oracle libraries match the target:

```sh
ONNXRUNTIME_NODE_INSTALL=skip npm ci
npm run build:linux
npm run verify:package
```

`build:linux` rejects other OS/architectures, builds the renderer, and creates both formats without publishing. Optional CUDA downloads are disabled because embeddings use the bundled CPU runtime. Release files are written under `release/`. Native SSH accelerators are excluded, using the existing JavaScript fallback. No dependencies are upgraded by this build command.

## Installing and starting

For AppImage, grant execute permission and run it from a desktop session:

```sh
chmod +x MonaBase-VERSION-linux-x86_64.AppImage
./MonaBase-VERSION-linux-x86_64.AppImage
```

AppImage requires a compatible FUSE environment. If it is unavailable, extract the tar.gz archive and run `./monabase` in the extracted directory. Keep all application files together. The binary name follows the package name `monabase`. Use the archive's actual directory name; do not overwrite personal settings or an older installation in place.

A Linux desktop/display environment and the libraries required by Electron must be available. Ubuntu 24.04 is the build reference, not a guarantee that all distributions work. Linux arm64 is not included. The Linux build uses `build/linux/AppRun` and an empty executable-argument list to replace the builder's automatic unsandboxed launcher. It never adds a sandbox-disabling flag when namespaces are unavailable. Keep Electron's Chromium sandbox enabled: do not use `--no-sandbox`, run the app as root, or disable OS security features to bypass a launch error. Follow the distribution administrator's sandbox configuration policy if user namespaces are restricted. The packaged `chrome-sandbox` fallback requires appropriate administrator-managed ownership and mode; do not silently grant those permissions from the app.

Set up an OS credential store such as Secret Service and ensure its session is unlocked. A missing or insecure key store causes sensitive API settings to fail closed; profiles do not contain passwords. Git is a separate installed executable. Oracle thin mode and PostgreSQL/MySQL drivers are bundled; an optional Oracle thick client must match the Linux platform and be installed separately.

## API and batch operation

Use the same saved connections, model cache and profiles as the GUI:

```sh
./monabase --vector-api
./monabase --vector-batch --job /absolute/job.json
./monabase --vector-batch --job /absolute/job.json --resume
```

These modes create no application window, but still start Electron. A display session (or an administrator-managed virtual display), session bus and unlocked credential store are needed. This is not a standalone daemon; logged-out system services are not supported/verified. A virtual display alone does not unlock the credential store. Prefer a logged-in desktop user's scheduler. Use tar.gz to avoid AppImage/FUSE requirements; it does not remove the Electron runtime requirements.

Prepare the local model explicitly before scheduling. The API is off by default, requires a Bearer token and published profiles, and uses dedicated read-only DB connections. Bind loopback by default; explicit LAN access requires HTTPS. See [Vector search](VECTOR_SEARCH.md) for DB minimum versions, profile preparation, security limits and checkpoint recovery.

## CLI-only API servers

The separate [Node.js vector server](VECTOR_SERVER.md) runs without Electron, Xvfb, a session bus or an unlocked desktop keyring. Use `node scripts/vector-server.cjs serve --config /absolute/server.json`; install Node.js 22.12+ and target-OS dependencies first. It uses private secret files and separate server state, never the desktop credentials. Linux systemd and Windows noninteractive Task Scheduler instructions are provided in that guide. The display restrictions above apply to the **Electron executable**, not this Node.js entry point.

## Release verification

CI builds/verifies the unpacked Linux app. Prepare release runs the ordinary tests on Ubuntu 24.04, builds both formats, checks their names/count and attaches provenance and checksums. These automated checks do not replace target-system runtime tests:

1. Download both files from the draft. Verify SHA256SUMS and `gh attestation verify FILE --repo eijiikemura/monabase`.
2. Run AppImage with FUSE, and the extracted tar.gz separately, using a test account and isolated configuration. Check sandbox startup, icons, language switching and key-store availability.
3. Connect to dedicated Oracle/PostgreSQL/MySQL environments; verify SQL, Commit/Rollback, read-only mode, Git/SSH, and local model inference in the actual package.
4. Test API authentication, native vector search and batch completion/resume with the dedicated vector fixtures. Confirm no BrowserWindow is created and GUI transactions remain unchanged.
5. Record the distribution, architecture, display/key-store backend and outcomes in the release notes. Do not label unexecuted checks as passed.

Building files is not publication. The workflow creates a draft; release publication and website deployment remain explicit steps.
