// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0
import { ipcRenderer } from '@/shared/api/desktop';
import type { VectorActions, VectorRequest, VectorTarget, VectorProfile, VectorDb, VectorModel } from '@/shared/types/vectorTypes';
export async function vectorCall<K extends keyof VectorActions>(action: K, input: VectorActions[K]['input']): Promise<VectorActions[K]['output']> {
    const response = await ipcRenderer.invoke('vector-request', { action, input, skipGlobalLoader: !['apply-review', 'apply-preview'].includes(action) } as VectorRequest);
    if (!response.success)
        throw new Error(response.error);
    return response.value as VectorActions[K]['output'];
}
export function clearVectorTarget() { target = null; listeners.forEach(f => f()); }
let target: VectorTarget | null = null;
const listeners = new Set<() => void>();
export function openVectorTarget(value: VectorTarget) { target = value; listeners.forEach(f => f()); window.dispatchEvent(new CustomEvent('open-vector-search')); }
export const getVectorTarget = () => target;
export const subscribeVectorTarget = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
export function newProfile(dbType: VectorDb, connectionName: string, schema: string, model?: VectorModel): VectorProfile {
    return { format: 'monabase-vector-profile', version: 1, id: 'search-' + crypto.randomUUID().slice(0, 8), label: '', dbType, connectionName, schema, table: '', idColumn: dbType === 'oracle' ? 'ID' : 'id', vectorColumn: dbType === 'oracle' ? 'EMBEDDING' : 'embedding', textColumns: [dbType === 'oracle' ? 'CONTENT' : 'content'], returnColumns: [dbType === 'oracle' ? 'CONTENT' : 'content'], dimensions: 384, metric: 'cosine', mode: 'existing', model: model || 'external', maxResults: 10, searchMode: 'exact', chunkTokens: 384, overlapTokens: 48, batchSize: 20 };
}
export async function saveVectorJson(value: unknown, name: string, title: string) {
    const result = await ipcRenderer.invoke('show-save-dialog', { title, defaultPath: name, filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (result.canceled || !result.filePath)
        return;
    const saved = await ipcRenderer.invoke('save-file', result.filePath, JSON.stringify(value, null, 2), 'utf8');
    if (!saved.success)
        throw new Error(saved.error);
}
export async function readVectorFile(file: File) { if (file.size > 2 * 1024 * 1024)
    throw new Error('Files must be at most 2 MiB.'); return file.text(); }
