// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0
'use strict';
const { profile, fail } = require('../vector/profile');
const { randomUUID } = require('node:crypto');
function registerVectorHandlers({ ipcMain, state, sqlBatches, getController, getTransactionState }) {
    const mainActions = new Set(['search', 'compare', 'preview', 'apply-preview', 'apply-review', 'test-cases']);
    let activeVector;
    const metadataActions = new Set(['capabilities', 'columns', 'table-columns', 'indexes', 'review']);
    ipcMain.handle('vector-request', async (event, request) => {
        let batch, batchId;
        const client = state.client;
        try {
            if (!request || typeof request.action !== 'string')
                fail('Invalid vector request.');
            const controller = getController(), store = controller.store, input = request.input || {}, action = request.action;
            if (mainActions.has(action) || metadataActions.has(action)) {
                if (!client || !['oracle', 'postgres', 'postgresql'].includes(state.type))
                    fail('Connect to Oracle or PostgreSQL.');
                if (sqlBatches.isReserved())
                    fail('The SQL workspace is busy.');
                if (mainActions.has(action)) {
                    batchId = 'vector-' + randomUUID();
                    sqlBatches.begin(event, batchId);
                    batch = sqlBatches.enter(event, batchId);
                    activeVector = {id:batchId,client,owner:event.sender?.id ?? 0};
                }
            }
            let value;
            switch (action) {
                case 'settings':
                    value = store.settings();
                    break;
                case 'save-settings':
                    value = await controller.saveSettings(input);
                    break;
                case 'rotate-api-key':
                    value = { apiKey: controller.rotateApiKey() };
                    break;
                case 'prepare-model':
                    value = await controller.prepareModel();
                    break;
                case 'cancel':
                    controller.cancelModel();
                    if (activeVector?.client===client && activeVector.owner===(event.sender?.id ?? 0) && sqlBatches.cancel(event,activeVector.id))
                        await client?.breakExecution();
                    value = { cancelRequested: true };
                    break;
                case 'profiles':
                    value = store.profiles();
                    break;
                case 'save-profile':
                    value = controller.saveProfile(input);
                    break;
                case 'capabilities':
                    value = await controller.service.capabilities();
                    break;
                case 'columns':
                    value = await controller.service.listColumns(input.schema, input.offset ?? 0);
                    break;
                case 'table-columns':
                    value = await controller.service.columns(input.schema, input.table);
                    break;
                case 'indexes':
                    value = await controller.service.indexes(input);
                    break;
                case 'search':
                    value = await controller.service.search(input);
                    break;
                case 'compare':
                    value = await controller.service.compare(input);
                    break;
                case 'review':
                    value = await controller.service.review(input);
                    break;
                case 'apply-review':
                    value = await controller.service.applyReview(input);
                    break;
                case 'preview':
                    value = await controller.service.preview(input);
                    break;
                case 'apply-preview':
                    value = await controller.service.applyPreview(input);
                    break;
                case 'save-cases':
                    value = store.saveCases(input.profileId, input.cases);
                    break;
                case 'cases':
                    value = store.readCases(input.profileId);
                    break;
                case 'test-cases':
                    value = await controller.service.testCases(input);
                    break;
                case 'import-source': {
                    const p = profile(input.profile);
                    if (p.source?.kind !== 'file')
                        fail('Choose a file-backed profile.');
                    const records = require('../vector/files').records(input.text, input.format, p.source);
                    value = { sourceId: store.saveImport(records), rows: records.length };
                    break;
                }
                case 'jobs':
                    value = store.listJobs();
                    break;
                case 'start-job':
                    value = await controller.startJob(input);
                    break;
                case 'cancel-job':
                    value = controller.cancelJob(input.id);
                    break;
                case 'api-status':
                    value = controller.apiStatus();
                    break;
                case 'start-api':
                    value = await controller.startApi();
                    break;
                case 'stop-api':
                    value = await controller.stopApi();
                    break;
                default: fail('Unknown vector operation.');
            }
            if ((mainActions.has(action) || metadataActions.has(action)) && state.client !== client)
                fail('The connection changed during the vector operation.');
            return { success: true, value, ...(mainActions.has(action) ? getTransactionState(client) : {}) };
        }
        catch (error) {
            return { success: false, error: error.code === 'VECTOR_VALIDATION' ? error.message : 'Vector operation failed. Check the connection, profile, model cache and database details.', ...(batch ? getTransactionState(client) : {}) };
        }
        finally {
            if (batch) {
                batch.active = false;
                if(activeVector?.id===batchId)activeVector=undefined;
                try {
                    sqlBatches.end(event, batchId);
                }
                catch { /* Connection teardown already invalidated the reservation. */ }
            }
        }
    });
}
module.exports = { registerVectorHandlers };
