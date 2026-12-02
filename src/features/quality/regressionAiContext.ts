// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0
import type { StoredRequest } from '@/shared/api/desktopContract';
import { ipcRenderer } from '@/shared/api/desktop';
import { loadAiObjectReference } from '@/features/ai/aiObjectRepository';
import type { ObjectCategory } from '@/shared/types/objectTypes';
import type { RegressionSuite } from './regression';
import { regressionRequestIdentity, type RegressionAiEvidence } from './regressionAi';

export async function loadRegressionAiDefinitions(suite: RegressionSuite, requests: StoredRequest[] = []): Promise<RegressionAiEvidence[]> {
  const targets = new Map([...suite.cases.map(entry => entry.request), ...requests].map(request => [regressionRequestIdentity(request), request]));
  if (targets.size > 8) throw new Error('quality_ai_target_limit');
  const references: RegressionAiEvidence[] = [];
  for (const [key, request] of targets) {
    let id: string | undefined;
    if (suite.dbType === 'postgresql') {
      const qualified = [request.schema, request.objectName].map(part => '"' + part.replaceAll('"', '""') + '"').join('.');
      const result = await ipcRenderer.invoke('execute-sql-bg', `SELECT p.oid::text AS id FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
        WHERE n.nspname=:schema AND p.proname=:name AND p.prokind=:kind${request.signature !== undefined ? ' AND p.oid=to_regprocedure(:routine)' : ''}`,
      { schema: request.schema, name: request.objectName, kind: request.objectType === 'PROCEDURE' ? 'p' : 'f', ...(request.signature !== undefined ? { routine: qualified + '(' + request.signature + ')' } : {}) });
      if (!result.success || result.rows.length !== 1 || !/^\d+$/.test(String(result.rows[0].id))) throw new Error('quality_ai_definition_failed');
      id = String(result.rows[0].id);
    }
    const reference = await loadAiObjectReference({ key, dbType: suite.dbType, schema: request.schema, name: request.objectName,
      displayName: request.objectName, category: request.objectType as ObjectCategory, id });
    if (!reference.definition.trim()) throw new Error('quality_ai_definition_failed');
    references.push({ target: request.schema + '.' + request.objectName + (request.subProgram ? '.' + request.subProgram : ''), definition: reference.definition });
  }
  return references;
}
