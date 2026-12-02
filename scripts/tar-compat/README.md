# Patched tar build-tool bridge

The root override routes build-time `tar` consumers to this private local package,
which delegates archive parsing and writing to the unmodified official
`tar@8.0.5` package (`tar-v8`). It does not retain the vulnerable v7 parser or
silence npm audit. Keep this directory, the minimatch bridge and the lockfile
together when cloning or using `npm ci`.

Current electron-builder uses promise-based file creation, which v8 supports.
Node-gyp also pipes downloaded headers into `tar.extract()` as a Node writable.
Version 8 instead accepts an input stream and returns a promise. The bridge
adapts that boundary with a web stream and a Node writable, waits for extraction
to finish before emitting completion, and propagates parse/filesystem errors.
It also converts archive output to a Node readable, and routes legacy `sync`
command options to v8's explicit synchronous commands. It is not a full v7 class
or stream implementation; unsupported old low-level APIs are not emulated.

CommonJS and ESM expose the adapted commands and their single-letter aliases.
Extraction safety and option handling remain in upstream v8. Node.js 22 or newer
is required; this is compatible with the project's existing development/CI floor.
MonaBase's renderer and database services do not import this package.

Run `node --test tests/build-dependency-compat.test.cjs`, `npm run check`,
`npm run i18n:extract` and an isolated unpacked build/verification after updates.
Tests cover valid gzip/file/stream extraction with filtering and strip options,
completion, corrupt input, traversal and link escapes. The Windows command-shim
argument test runs on Windows CI; a macOS result does not verify that branch.
Remove this bridge once the consuming build tools support patched tar natively.

- [Official v8 migration guide](https://github.com/isaacs/node-tar/tree/v8.0.5#readme)
- [Official releases](https://github.com/isaacs/node-tar/releases/tag/v8.0.5)
