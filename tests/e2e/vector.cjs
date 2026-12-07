// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0
const { app, BrowserWindow, ipcMain } = require('electron'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = path.resolve(__dirname, '../..'), temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'mb-vector-ui-')), { MODEL, profile } = require('../../electron/vector/profile');
app.disableHardwareAcceleration();
app.setPath('userData', path.join(temporary, 'profile'));
let db = 'postgresql', language = 'en', win, searches = 0, applied = 0, profiles = [], settings, modelSaves = 0;
const baseSettings = require('../../electron/services/settings').createSettingsStore({ app: { isReady: () => true, getLocale: () => language }, SETTINGS_FILE: path.join(temporary, 'settings.json'), t: k => k, setLanguage() { } }).load();
ipcMain.handle('load-settings', () => ({ ...baseSettings, language }));
ipcMain.handle('get-connections', () => [{ name: 'Vector fixture', dbType: db, user: 'test', database: 'test', host: 'fixture.invalid', password: '' }]);
for (const [channel, value] of Object.entries({ 'connect-db': { success: true }, 'get-schemas': { success: true, schemas: ['test'] }, 'get-db-info': { success: true, info: 'Vector fixture' }, 'git-status-check': { success: true, isRepo: false }, 'get-sql-history': [], 'get-objects': { success: true, objects: [] }, 'get-columns': { success: true, columns: [] }, 'get-app-version': '1.2.1', 'report-focus-state': {}, 'get-focus-diagnostics': [], 'execute-sql-bg': { success: true, rows: [] }, 'get-ai-settings': { isAiEnabled: false } }))
    ipcMain.handle(channel, () => value);
ipcMain.handle('vector-request', (_event, { action, input }) => {
    let value;
    switch (action) {
        case 'capabilities':
            value = { supported: true };
            break;
        case 'columns':
            value = [{ schema: 'test', table: 'documents', column: 'embedding', dimensions: 384 }];
            break;
        case 'settings':
            value = settings;
            break;
        case 'save-settings':
            settings = require('../../electron/vector/store').createVectorStore(path.join(temporary, db + language)).saveSettings(input);
            modelSaves++; value = settings;
            break;
        case 'profiles':
            value = profiles;
            break;
        case 'save-profile':
            value = profile(input);
            profiles = [value];
            break;
        case 'table-columns':
            value = [{ name: 'id', type: 'integer', nullable: false, uniqueKey: true }, { name: 'content', type: 'text', nullable: true }, { name: 'embedding', type: 'vector(384)', nullable: true }];
            break;
        case 'search':
            searches++;
            assert.equal(input.profile.table, 'documents');
            value = { rows: [{ id: 1, content: 'Searches actual execution data', _vector_distance: 0.05 }], metaData: [{ name: 'id' }, { name: 'content' }, { name: '_vector_distance' }], sql: 'SELECT content FROM documents', binds: {}, elapsedMs: 4, mode: 'exact' };
            break;
        case 'preview':
            value = { token: 'one', documents: [{ id: 1, textHash: 'abc', chunks: [{ text: 'Document preview', vector: [1] }] }], modelKey: 'x', rowsRead: 1 };
            break;
        case 'apply-preview':
            applied++;
            value = { rows: 1, chunks: 1, requiresCommit: true };
            break;
        case 'cancel':
            value = { cancelRequested: true };
            break;
        case 'jobs':
        case 'cases':
        case 'indexes':
            value = [];
            break;
        default: throw Error('Unexpected vector UI action ' + action);
    }
    return { success: true, value, ...(action === 'apply-preview' ? { hasUncommittedTx: true } : {}) };
});
const errors = [], pause = ms => new Promise(r => setTimeout(r, ms)), js = code => win.webContents.executeJavaScript(code, true);
async function wait(code) { for (let i = 0; i < 200; i++) {
    if (await js(code))
        return;
    await pause(50);
} throw Error('Vector UI condition timed out: ' + code); }
async function click(selector, text) { await js(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(selector)})].find(e=>e.getBoundingClientRect().width>0&&(e.textContent.trim()===${JSON.stringify(text)}||e.querySelector('.MuiListItemText-primary')?.textContent.trim()===${JSON.stringify(text)}));if(!e)throw Error('Missing vector control');e.click();return true})()`); }
async function enter(label, text) { await js(`(()=>{const l=[...document.querySelectorAll('label')].find(e=>e.getBoundingClientRect().width>0&&e.textContent===${JSON.stringify(label)}),e=l&&document.getElementById(l.htmlFor);if(!e)throw Error('Missing field '+${JSON.stringify(label)});Object.getOwnPropertyDescriptor(e.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(text)});e.dispatchEvent(new Event('input',{bubbles:true}));return true})()`); }
const timer = setTimeout(() => { console.error('Vector UI timeout', errors); app.exit(1); }, 90000);
app.whenReady().then(async () => {
    let exit = 0;
    try {
        win = new BrowserWindow({ width: 1500, height: 1050, show: false, webPreferences: { preload: path.join(root, 'electron/preload.js'), sandbox: true, contextIsolation: true, backgroundThrottling: false } });
        win.webContents.on('console-message', e => { if (e.level === 'error')
            errors.push(e.message); });
        win.webContents.session.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (req, done) => done({ cancel: /^https?:/.test(req.url) }));
        for (db of ['postgresql', 'oracle'])
            for (language of ['en', 'ja']) {
                profiles = [];
                settings = { ...require('../../electron/vector/store').createVectorStore(path.join(temporary, db + language)).settings(), model: MODEL };
                const w = JSON.parse(fs.readFileSync(path.join(root, 'src/locales', language + '.json')));
                await win.loadFile(path.join(root, 'dist/index.html'));
                await wait("Array.from(document.querySelectorAll('input')).some(e=>e.value==='Vector fixture')");
                await click('button', w.connect);
                await wait("Array.from(document.querySelectorAll('header button')).some(e=>e.textContent.trim()==='" + w.view_4 + "')");
                await click('header button', w.view_4);
                await click('[role=menuitem]', w.vector_search);
                await wait("document.body.textContent.includes(" + JSON.stringify(w.vector_target_table) + ")");
                await js(`(()=>{const row=document.getElementById('schema-test');if(row&&row.getAttribute('aria-expanded')!=='true')row.click();return true})()`);await wait("document.body.textContent.includes("+JSON.stringify(w.vector_columns)+")");await click('[data-sidebar-row]',w.vector_columns);await wait("document.body.textContent.includes('documents.embedding')");await click('[data-sidebar-row]','documents.embedding');await enter(w.vector_target_table, 'documents');
                await click('button', w.vector_load_columns);
                await wait(`(()=>{const l=[...document.querySelectorAll('label')].find(e=>e.getBoundingClientRect().width>0&&e.textContent===${JSON.stringify(w.vector_key_column)});return l&&document.getElementById(l.htmlFor)?.textContent==='id'})()`);
                await js(`(()=>{const l=[...document.querySelectorAll('label')].find(e=>e.textContent===${JSON.stringify(w.vector_use_local_model)});l.querySelector('input').click();return true})()`);
                await click('button', w.save);
                await wait("document.body.textContent.includes(" + JSON.stringify(w.vector_profile_saved) + ")");
                await click('[aria-label=vector-workbench-tabs] [role=tab]', w.vector_search);
                await enter(w.vector_query_text, 'database tools');
                const prior = searches;
                await click('button', w.execute);
                await wait("document.body.textContent.includes('Searches actual execution data')");
                assert.equal(searches, prior + 1);
                await click('[aria-label=vector-workbench-tabs] [role=tab]', w.vector_generate);
                await click('button', w.vector_preview_embeddings);
                await wait("document.body.textContent.includes('Document preview')");
                const before = applied;
                await click('button', w.vector_apply_embeddings);
                await wait("document.body.textContent.includes(" + JSON.stringify(w.vector_manual_commit) + ")");
                assert.equal(applied, before + 1);
                assert.equal(await js("document.querySelectorAll('[aria-label=vector-workbench-tabs] [role=tab]').length"), 7);
                await click('[aria-label=vector-workbench-tabs] [role=tab]', w.vector_model_settings);
                await wait(`Array.from(document.querySelectorAll('label')).some(e=>e.textContent===${JSON.stringify(w.vector_cache_path)})`);
                assert.equal(await js(`[...document.querySelectorAll('button')].find(e=>e.textContent===${JSON.stringify(w.vector_prepare_model)}).disabled`), true);
                const beforeModelSave = modelSaves;
                await enter(w.vector_worker_timeout, '45');
                await click('button', w.vector_apply_settings);
                await wait(`document.body.textContent.includes(${JSON.stringify(w.vector_settings_saved)})`);
                assert.equal(modelSaves, beforeModelSave + 1); assert.equal(settings.workerTimeoutSeconds, 45);
                assert.deepEqual(Object.keys(settings).sort(), ['cacheDirectory', 'model', 'workerTimeoutSeconds']);
                await click('[aria-label=vector-workbench-tabs] [role=tab]', w.vector_ai_assistance);
                await enter(w.vector_ai_requirements, 'Search database documentation; return 25 results.');
                await click('button', w.vector_ai_prepare);
                await wait("Array.from(document.querySelectorAll('label')).some(e=>e.textContent===" + JSON.stringify(w.vector_ai_preview) + ")");
                const requestText = await js(`(()=>{const l=[...document.querySelectorAll('label')].find(e=>e.textContent===${JSON.stringify(w.vector_ai_preview)});return document.getElementById(l.htmlFor).value})()`);
                const proposal = JSON.parse(requestText.slice(requestText.indexOf('{\n'))).responseTemplate;
                const invalid = { ...proposal, requestId: 'wrong-request' };
                await enter(w.vector_ai_answer, JSON.stringify(invalid));
                await click('button', w.vector_ai_validate);
                await wait('document.body.textContent.includes(' + JSON.stringify(w.vector_ai_stale) + ')');
                proposal.settings.maxResults = 25; proposal.search.query = 'database documentation';
                proposal.index.m = 24; proposal.index.efConstruction = 96;
                const beforeAiSearches = searches, beforeAiWrites = applied, beforeSaved = JSON.stringify(profiles);
                await js(`(()=>{const b=[...document.querySelectorAll('input[type=file]')].find(e=>e.closest('label')?.textContent.includes(${JSON.stringify(w.vector_ai_import)}));if(!b)throw Error('Missing answer import');const d=new DataTransfer();d.items.add(new File([${JSON.stringify(JSON.stringify(proposal))}],'answer.json',{type:'application/json'}));b.files=d.files;b.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
                await wait('document.body.textContent.includes(' + JSON.stringify(w.vector_ai_accept) + ')');
                assert.equal(await js("[...document.querySelectorAll('button')].find(e=>e.textContent===" + JSON.stringify(w.vector_ai_apply) + ").disabled"), true);
                await js(`(()=>{const l=[...document.querySelectorAll('label')].find(e=>e.textContent===${JSON.stringify(w.vector_ai_accept)});l.querySelector('input').click();return true})()`);
                await click('button', w.vector_ai_apply);
                await wait('document.body.textContent.includes(' + JSON.stringify(w.vector_ai_applied) + ')');
                assert.equal(searches, beforeAiSearches); assert.equal(applied, beforeAiWrites); assert.equal(JSON.stringify(profiles), beforeSaved);
                assert.equal(await js(`(()=>{const l=[...document.querySelectorAll('label')].find(e=>e.textContent===${JSON.stringify(w.vector_result_limit)});return document.getElementById(l.htmlFor).value})()`), '25');
                await click('[aria-label=vector-workbench-tabs] [role=tab]', w.vector_search);
                assert.equal(await js(`(()=>{const l=[...document.querySelectorAll('label')].find(e=>e.textContent===${JSON.stringify(w.vector_query_text)});return document.getElementById(l.htmlFor).value})()`), 'database documentation');
                console.log(db + ' ' + language + ': vector window, preview/apply, search, model settings and reviewed AI JSON draft verified.');
            }
        assert.deepEqual(errors.filter(e => !e.includes('No handler registered')), []);
    }
    catch (e) {
        exit = 1;
        console.error(e.stack);
        if (win && !win.isDestroyed()) console.error('Vector UI diagnostic', await js("JSON.stringify({alerts:[...document.querySelectorAll('[role=alert]')].map(e=>e.textContent),tabs:[...document.querySelectorAll('[role=tab][aria-selected=true]')].map(e=>e.textContent)})"));
        console.error(errors);
    }
    finally {
        clearTimeout(timer);
        win?.destroy();
        fs.rmSync(temporary, { recursive: true, force: true });
        app.exit(exit);
    }
});
