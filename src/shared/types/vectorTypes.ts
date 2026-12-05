// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0
import type { DatabaseRow, ColumnMetadata } from './databaseTypes';
export type VectorDb = 'oracle' | 'postgresql';
export interface VectorModel {
    id: string;
    revision: string;
    dimensions: number;
    dtype: string;
    pooling: string;
    normalize: boolean;
    queryPrefix: string;
    passagePrefix: string;
}
export interface VectorSource {
    kind: 'table' | 'file';
    schema?: string;
    table?: string;
    idColumn: string;
    textColumns: string[];
}
export interface VectorProfile {
    format: 'monabase-vector-profile';
    version: 1;
    id: string;
    label: string;
    dbType: VectorDb;
    connectionName: string;
    schema: string;
    table: string;
    idColumn: string;
    vectorColumn: string;
    textColumns: string[];
    returnColumns: string[];
    dimensions: number;
    metric: 'cosine' | 'l2' | 'dot';
    mode: 'existing' | 'collection';
    source?: VectorSource;
    model: VectorModel | 'external';
    maxResults: number;
    searchMode: 'exact' | 'approximate';
    chunkTokens: number;
    overlapTokens: number;
    batchSize: number;
}
export interface VectorTarget {
    schema: string;
    table: string;
    column: string;
    dimensions: number | null;
    type?: string;
}
export interface VectorColumn {
    name: string;
    type: string;
    nullable: boolean | 'Y' | 'N';
    uniqueKey: boolean;
}
export interface VectorFilter {
    column: string;
    operator: 'eq' | 'lt' | 'lte' | 'gt' | 'gte' | 'contains' | 'isNull';
    value?: string | number | null;
}
export interface VectorQuery {
    profile: VectorProfile;
    vector?: number[];
    queryText?: string;
    limit?: number;
    filters?: VectorFilter[];
    mode?: 'exact' | 'approximate';
}
export interface VectorSearchResult {
    rows: DatabaseRow[];
    metaData: ColumnMetadata[];
    sql: string;
    binds: Record<string, unknown>;
    elapsedMs: number;
    mode: 'exact' | 'approximate';
}
export interface VectorComparison {
    exact: VectorSearchResult;
    approximate: VectorSearchResult;
    matched: number;
    baselineCount: number;
    recall: number | null;
}
export interface VectorPreview {
    token: string;
    documents: {
        id: string | number;
        textHash: string;
        chunks: {
            text: string;
            vector: number[];
        }[];
    }[];
    modelKey: string;
    rowsRead: number;
}
export interface VectorReview {
    token: string;
    sql: string;
    mayCommit: boolean;
}
export interface VectorIndex {
    name: string;
    type?: string;
    status?: string;
    definition: string | null;
}
export interface VectorCase {
    query: string;
    expectedIds: string[];
    limit: number;
}
export interface VectorCaseResult extends VectorCase {
    actualIds: string[];
    passed: boolean;
    elapsedMs: number;
}
export interface VectorJob {
    id: string;
    profileId: string;
    status: string;
    cursor?: string | number;
    processed: number;
    updated: number;
    skipped: number;
    sourceId?: string;
    error?: string;
}
export interface VectorApiSettings {
    enabled: boolean;
    host: '127.0.0.1' | '::1' | '0.0.0.0';
    port: number;
    allowLan: boolean;
    maxBodyKb: number;
    maxResults: number;
    concurrency: number;
    requestTimeoutSeconds: number;
    requestsPerMinute: number;
    profiles: string[];
    tlsCertificate: string;
    tlsKey: string;
}
export interface VectorSettings {
    cacheDirectory: string;
    workerTimeoutSeconds: number;
    api: VectorApiSettings;
    tokenConfigured: boolean;
    model: VectorModel;
}
export interface VectorApiStatus {
    running: boolean;
    host?: string;
    port?: number;
    tls?: boolean;
    active?: number;
    requests?: number;
    failures?: number;
}
type Action<I, O> = {
    input: I;
    output: O;
};
export interface VectorActions {
    settings: Action<Record<string, never>, VectorSettings>;
    'save-settings': Action<VectorSettings, VectorSettings>;
    'rotate-api-key': Action<Record<string, never>, {
        apiKey: string;
    }>;
    'prepare-model': Action<Record<string, never>, {
        prepared: boolean;
        model: VectorModel;
    }>;
    cancel: Action<Record<string, never>, {
        cancelRequested: boolean;
    }>;
    profiles: Action<Record<string, never>, VectorProfile[]>;
    'save-profile': Action<VectorProfile, VectorProfile>;
    capabilities: Action<Record<string, never>, {
        supported: boolean;
        reason?: string;
        extensionVersion?: string;
    }>;
    columns: Action<{
        schema: string;
        offset: number;
    }, VectorTarget[]>;
    'table-columns': Action<{
        schema: string;
        table: string;
    }, VectorColumn[]>;
    indexes: Action<VectorProfile, VectorIndex[]>;
    search: Action<VectorQuery, VectorSearchResult>;
    compare: Action<VectorQuery, VectorComparison>;
    review: Action<{
        profile: VectorProfile;
        kind: 'collection' | 'index';
        index?: {
            name: string;
            m: number;
            efConstruction: number;
            accuracy: number;
        };
    }, VectorReview>;
    'apply-review': Action<{
        profile: VectorProfile;
        token: string;
    }, {
        applied: boolean;
    }>;
    preview: Action<{
        profile: VectorProfile;
        limit: number;
        sourceId?: string;
    }, VectorPreview>;
    'apply-preview': Action<{
        profile: VectorProfile;
        token: string;
    }, {
        rows: number;
        chunks: number;
        requiresCommit: boolean;
    }>;
    'save-cases': Action<{
        profileId: string;
        cases: VectorCase[];
    }, VectorCase[]>;
    cases: Action<{
        profileId: string;
    }, VectorCase[]>;
    'test-cases': Action<{
        profile: VectorProfile;
    }, VectorCaseResult[]>;
    'import-source': Action<{
        profile: VectorProfile;
        format: 'csv' | 'json' | 'text';
        text: string;
    }, {
        sourceId: string;
        rows: number;
    }>;
    jobs: Action<Record<string, never>, VectorJob[]>;
    'start-job': Action<{
        id: string;
        profileId: string;
        sourceId?: string;
        resume: boolean;
    }, {
        id: string;
    }>;
    'cancel-job': Action<{
        id: string;
    }, {
        cancelRequested: boolean;
    }>;
    'api-status': Action<Record<string, never>, VectorApiStatus>;
    'start-api': Action<Record<string, never>, VectorApiStatus>;
    'stop-api': Action<Record<string, never>, VectorApiStatus>;
}
export type VectorRequest = {
    [K in keyof VectorActions]: {
        action: K;
        input: VectorActions[K]['input'];
        skipGlobalLoader?: boolean;
    };
}[keyof VectorActions];
export type VectorResponseValue = VectorActions[keyof VectorActions]['output'];
