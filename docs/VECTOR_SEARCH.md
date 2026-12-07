# Vector search

Vector search is available in Oracle and PostgreSQL workspaces through **View → Vector search**. It searches native vector columns with database-side distance calculations. MySQL is not included. The feature detects capabilities; it does not install extensions or change server-wide memory settings in an existing database.

For Linux development/CI installs, set `ONNXRUNTIME_NODE_INSTALL=skip` when running `npm ci` to avoid optional CUDA downloads; the CPU binaries are already bundled. The app always selects CPU inference.

## Requirements

- Oracle Database 23ai **23.4+**, with AI Vector Search / VECTOR support and `COMPATIBLE >= 23.4.0`; verified against Oracle Free **23.26.3.0.0**. HNSW additionally needs a correctly configured vector pool and index privileges.
- PostgreSQL **13+** with a compatible **pgvector 0.5.0+** (HNSW introduced in 0.5.0) enabled in the connected database; verified with PostgreSQL **16.16**, pgvector **0.8.7**. The extension's schema is discovered rather than assumed to be `public`.
- The table has a non-null, single-column primary or unique key. Use text IDs or safely representable integer IDs for generation. Composite keys and source deletion reconciliation are not implemented.
- Existing vectors can be queried using a JSON numeric array without downloading any model. Text generation/search uses the pinned local model below. Do not mix vectors produced by different models just because their dimensions match.

The optional **Vector columns** sidebar category lists actual VECTOR columns in the expanded schema, 100 at a time. This is a navigation aid, not a new database object type. It opens the same workspace window. Unsupported servers retain their ordinary object categories.

These are technical minimum prerequisites, not a claim that those older combinations were tested. Prefer maintained server releases. Later Oracle vector features may need a higher RU / COMPATIBLE value. References: [Oracle parameters](https://docs.oracle.com/en/database/oracle/oracle-database/26/vecse/oracle-ai-vector-search-parameters.html), [pgvector 0.8.7 compatibility](https://github.com/pgvector/pgvector/blob/v0.8.7/README.md), [HNSW introduction](https://www.postgresql.org/about/news/pgvector-050-released-2700/).

## Local embeddings and privacy

The explicit **Settings → Vector model → Download and prepare model** action retrieves `Xenova/multilingual-e5-small`, revision `761b726dd34fb83930e26aab4e9ac3899aa1fa78`, with Transformers.js 4.3.2, CPU / q8. It requires approximately 120 MB for model data, in addition to packaged runtime libraries. Check available disk space before preparing it. The download contacts Hugging Face; source text is not sent there.

Subsequent GUI, batch and API operations use the local cache only. There is no background model download at application startup. A receipt checks the cached files against their recorded SHA-256 hashes; this detects changed/incomplete cache files, not malicious replacement of both the receipt and files.

The model produces 384-dimensional normalized vectors, with mean pooling, `query: ` for questions and `passage: ` for documents. These prefixes apply to Japanese as well as English. Documents are split by tokenizer tokens (32–480 per chunk, configurable overlap); query text over 480 tokens is rejected. A separate Electron utility process owns inference. Cancel stops that worker and releases pending requests. Local embeddings do not use a paid AI API.

Profiles carry model revision, normalization, pooling and chunk configuration. Managed collections retain a fingerprint per row and reject a search against mixed embedding definitions for that profile.

## Profiles and GUI workflow

1. Connect using a **saved connection**. Create a profile, choose its schema/table, and load columns.
2. Choose **Existing vector column** for an existing compatible vector column, or **Managed chunk collection** for a separate destination table. The latter supports table sources and imported UTF-8 CSV/JSON/text snapshots up to 2 MiB.
3. Existing-column mode updates the chosen vector column only and requires each source document to fit a single chunk. Managed mode preserves source rows and stores one searchable row per chunk. File-backed source mapping uses key/text column names; plain text creates IDs from nonempty lines.
4. Review destination-table SQL and its transaction warning before executing it. DDL can commit previous work, depending on the database/client policy; finish existing transactions first.
5. Preview up to five source documents. **Apply preview** writes those documents with a SAVEPOINT. Changed table-source content is rejected. Choose the ordinary **Commit** or **Rollback** afterward. Previewed updates are not automatically committed.
6. Enter text using the same local model, or choose a numeric JSON query array for external vectors. Set exact/approximate mode, distance (cosine, L2, inner product), result limit and bound filters. Distances are ordered ascending; lower is closer. Inner-product distance is a negated score.
7. Review native HNSW index SQL under **Indexes and validation**. M, construction candidates and Oracle target accuracy are validated. The optimizer may still choose a scan for small tables or selective filters. Approximate mode does not guarantee index selection.
8. Compare exact and approximate results. Exact PostgreSQL search deliberately uses an expression that is not an ANN index ordering. Reported recall is overlap against this query's exact result set, not a general relevance score. Inspect actual execution plans with **Explain execution plan**.
9. Save independent search cases with query text and expected IDs. Empty expected IDs require an actually empty result. Export profiles/cases as JSON into a user-chosen Git workspace for normal Git review/commit. No credentials or vectors are included in exported profiles.

The **AI assistance** tab prepares configuration proposals that can be applied to the screen:

1. Select the target and source in Configuration, then enter your goal in AI assistance. **Prepare AI request** reads only column definitions through the existing background metadata connection. It does not read sample document rows. Including the displayed index/validation details is optional and off by default.
2. Review the full request, which includes the selected profile, available column names/types and the required response JSON template. In-app sending requires explicit consent and configured AI. Alternatively, save **vector-ai-request.txt**, give it to an external AI chat and save the answer as JSON. Saving a file does not transmit it.
3. Open the answer JSON or paste it and choose **Validate answer**. Both routes use the same strict `monabase-vector-ai`, version 1 contract. The request fingerprint binds the answer to the selected profile, column definitions, current query/index settings, requirements and optional evidence. With the same context and requirements, an offline answer can be reopened after restarting. Changed contexts require a new request.
4. Inspect the before/after table and explicitly consent, then choose **Apply to screen**. Configuration settings, textual search/filter settings and index parameters become an **unsaved draft**. Save the profile and run searches separately. For external embeddings, the numeric query and generation parameters are preserved.

Allowed changes include distance, search mode/result limit, local-model chunk/overlap/batch sizes, known textual columns, return columns, collection source text columns, query/filters and HNSW parameters. AI cannot change the connection, profile identity, database/schema/table, unique key/vector column, source identity, mode, model or dimensions; it cannot invent columns. File inputs use only the selected text fields. Answer/import size is limited to 256 KiB, with bounded numeric ranges and filters. No SQL or execution fields are accepted. Invalid or mismatched answers cannot be adopted; editing requirements clears previous proposals. Leaving the tab cancels pending AI requests and late answers are ignored.

Adoption does not save profiles, create tables/indexes, generate embeddings, commit/roll back, start jobs/API services or download models. Changing text/distance/chunk settings can require regeneration and independent relevance testing. API/server/model settings and validation-case expectations are not AI-configurable. Names, requirements and query text can still be sensitive: review before sharing. Paid AI requests remain explicit user actions; normal tests use simulated answers.

## Storage and settings

Vector profiles, case lists, batch checkpoints, imported snapshots and settings are in `<Electron userData>/vector/`. Model files default to its `models/` subfolder; choose another absolute path in Vector model settings. Source snapshots contain the imported text, so protect this folder like other local database exports.

Vector settings have their own **Apply these settings** action. They are separate from the general settings save/reset controls. Model/API settings cannot change while a worker, API or batch is active. Profiles cannot change while this application runs an API or batch. The API freezes published profiles and saved connection configuration at startup; stop/restart it to apply connection/profile changes.

API keys are generated locally, encrypted using the existing OS credential vault and shown only once for copying. API startup fails if secure storage is locked/unavailable. TLS settings reference files, not private-key contents. Portable builds still use the OS user's secure credential storage; copying a profile alone does not copy its credentials.

## Batch jobs and scheduling

Save a profile and export a job definition:

```json
{
  "format": "monabase-vector-job",
  "version": 1,
  "id": "nightly-documents",
  "profileId": "documents"
}
```

For file-backed profiles, add `inputFile` (relative to the job file or absolute) and `inputFormat` (`csv`, `json`, `text`). Imported snapshots are reused by resume when no replacement file is supplied.

```sh
# macOS: use the installed executable, not ELECTRON_RUN_AS_NODE.
/Applications/MonaBase.app/Contents/MacOS/MonaBase --vector-batch --job /absolute/job.json
/Applications/MonaBase.app/Contents/MacOS/MonaBase --vector-batch --job /absolute/job.json --resume
```

On Windows, use the installed `MonaBase.exe` with the same arguments. An installed executable is preferable to Portable for scheduled jobs, because Portable must extract itself on every launch. Use Task Scheduler's **Run only when user is logged on**, or a macOS LaunchAgent in the same logged-in OS account. A logged-out Windows service / macOS LaunchDaemon is not supported: OS credentials and SSH trust may be unavailable. Do not put passwords in command arguments.

Headless mode opens no BrowserWindow. It uses saved credentials, already trusted SSH hosts and a prepared model cache, and refuses interactive trust prompts. Each batch commits its own connection; it never commits the GUI connection. Checkpoints advance only after successful commit. Resume requires the same profile and file snapshot. **committing / commit-unknown / rollback-unknown** checkpoints are not automatically replayed: inspect the DB before starting a new job. OS-process-aware job and profile locks prevent simultaneous writers. Database row locks may cause a batch to wait if the GUI is editing the same source rows; cancel or finish that GUI transaction first. No source rows are deleted by the job.

Linux x64 AppImage/tar.gz distribution and display/credential prerequisites are covered in [Linux distribution](LINUX_DISTRIBUTION.md). No-window mode still runs Electron and does not make the application a standalone daemon.

## Standalone Node.js server (no desktop required)

For Linux CLI-only machines or Windows Task Scheduler tasks running without an interactive logon, use the **separate Node.js server** rather than the Electron flags described above:

```sh
node scripts/vector-server.cjs init --directory /absolute/new/private-config
# Edit/import the profile, connection and private secret files; prepare/copy the pinned model.
node scripts/vector-server.cjs check --config /absolute/new/private-config/server.json
node scripts/vector-server.cjs serve --config /absolute/new/private-config/server.json
node scripts/vector-server.cjs stop --config /absolute/new/private-config/server.json
```

This entry point does not import Electron or use OS desktop credentials. It uses a separate private configuration/state directory, protected secret files, the same pinned CPU model and the same authenticated read-only search API. Ordinary startup is cache-only. An explicit `prepare-model` command is available for initial download. See [standalone installation, Linux systemd and Windows Task Scheduler](VECTOR_SERVER.md). Node.js 22.12+ must be installed; the server source ZIP is attached by the trusted release workflow with checksums and provenance. The legacy Electron batch/no-window modes and their display/keychain restrictions remain unchanged.

## Search API

Disabled by default. Enable it, publish selected **local-model** profiles, generate an API key, and start it under **Settings → Search API**. Alternatively run:

```sh
/Applications/MonaBase.app/Contents/MacOS/MonaBase --vector-api
```

Loopback `127.0.0.1:3000` is the default. LAN binding to `0.0.0.0` requires explicit LAN consent and PEM TLS certificate/private-key files. TLS is also available for loopback when both files are configured. Use a certificate trusted by your client; do not disable TLS verification in production. Browser origins are rejected: this initial API is for authenticated server-to-server calls, without CORS.

`GET /health` and `POST /api/search` both require `Authorization: Bearer <API key>`. Example request body:

```json
{"profile":"documents","query":"How are database changes versioned?","limit":5,"filters":[]}
```

The API accepts profile IDs, not arbitrary schemas, tables, SQL or numeric vectors. It returns only the profile's selected scalar columns, distance and minimal timing/model metadata. Strings are truncated to 2,000 characters; responses are capped at 4 MiB. Configure body size, results, concurrency, deadline and per-IP rate limits. Every request gets a separate read-only DB connection and cannot write vectors, create indexes or control a GUI transaction. The existing application read-only guard complements the DB connection policy; a dedicated DB account with SELECT-only permissions is recommended for deployment.

API enabled settings do not cause a GUI startup to listen automatically: use Start API or the explicit headless flag. Stop the service before rotating its key. No web hosting, Internet exposure, restart-on-crash service or firewall configuration is installed automatically.

## Verification and limits

See [Testing](TESTING.md#vector-search-tests). Tests are split between ordinary validation/security/lifecycle tests, isolated native DB tests, cache-only real-model tests and Electron UI tests. Windows execution and Developer ID distribution signing of the new native runtime still require target-platform release validation; a successful macOS development inference does not prove those environments.

References: [pgvector](https://github.com/pgvector/pgvector), [Oracle AI Vector Search](https://docs.oracle.com/en/database/oracle/oracle-database/26/vecse/), [Transformers.js pipelines](https://huggingface.co/docs/transformers.js/api/pipelines), [Electron utilityProcess](https://www.electronjs.org/docs/latest/api/utility-process).

## Offline transfer and model consistency

Prepare the pinned model on an internet-connected MonaBase PC. Copy the entire configured cache root, preserving `Xenova/multilingual-e5-small/REVISION/`, tokenizer/configuration files, ONNX weights and `monabase-model.json`. Select that root in Vector model settings and apply, or set the Node server cacheDirectory. Do not rerun online preparation on the offline PC. Ordinary loading checks the receipt/hash values and never downloads. There is no dedicated model ZIP importer. DB connectivity is still required. Node/target-OS native dependencies must also be prepared before air-gapped deployment; model weights can move between OSes, native node_modules cannot.

The fixed model revision is `761b726dd34fb83930e26aab4e9ac3899aa1fa78`. Documents and queries must use the same model revision and matching conversion rules (CPU/q8, mean pooling, normalization, and the model-specific passage:/query: prefixes). Equal dimensions alone do not make different models compatible. Model preparation never follows upstream latest automatically. Arbitrary model/revision selection and automated profile/model migration are not implemented.

## Regenerating registered text vectors

For the current model, generation preview re-embeds the first five documents and applies them only after an explicit action followed by manual Commit. A newly named batch processes the source in bounded, independently committed groups. Existing-column mode regenerates nonempty documents; managed collections skip unchanged text/model/chunk fingerprints. There is no force-all button. A changed profile cannot resume an old checkpoint.

For a safe replacement, record the old profile/source/model and representative query results, keep the old serving collection, then create a **new profile ID and separate collection table**. Review DDL (implicit commits can occur), inspect/apply/commit a preview, save and run a new batch ID. Compare the same questions by SOURCE_ID/content: generated chunk IDs include the profile identity and cannot be blindly reused as old expectations. Review/create new indexes as needed, stop the API, select the new published profile and restart. Keep the old tested deployment/profile for rollback. The API uses a startup snapshot, not live-edited profiles.

This separate-destination procedure works for current-model text/chunk changes. A future model/revision change first requires a compatible MonaBase release and supported profile migration; rewriting revision strings or replacing cached files alone is unsupported and may make profiles unreadable. Follow that release's migration instructions before regenerating with a new model. No model switcher or automatic side-by-side migration is implied by this guide.
