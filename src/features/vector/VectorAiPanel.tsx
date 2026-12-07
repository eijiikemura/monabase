// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, Checkbox, FormControlLabel, Table, TableBody, TableCell, TableHead, TableRow, TextField } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { ipcRenderer } from '@/shared/api/desktop';
import type { VectorProfile } from '@/shared/types/vectorTypes';
import { readVectorFile, vectorCall } from './vectorClient';
import { buildVectorAiPrompt, parseVectorAi, vectorAiBaseline, vectorAiRequestId, type VectorAiContext, type VectorAiIndex, type VectorAiProposal, type VectorAiSearch } from './vectorAi';

interface Props {
  profile: VectorProfile;
  search: VectorAiSearch;
  index: VectorAiIndex;
  detail: string;
  active: boolean;
  enabled: boolean;
  onBusy: (busy: boolean) => void;
  onApply: (proposal: VectorAiProposal) => void;
}
export default function VectorAiPanel({ profile, search, index, detail, active, enabled, onBusy, onApply }: Props) {
  const { t } = useTranslation();
  const [requirements, setRequirements] = useState(''), [includeValidation, setIncludeValidation] = useState(false);
  const [context, setContext] = useState<VectorAiContext>(), [prompt, setPrompt] = useState('');
  const [reviewed, setReviewed] = useState(false), [accepted, setAccepted] = useState(false), [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState(''), [proposal, setProposal] = useState<VectorAiProposal>(), [error, setError] = useState('');
  const mounted = useRef(false), pending = useRef(false), request = useRef<string>();
  const activeRef = useRef(active), busyObserver = useRef(onBusy);
  activeRef.current = active; busyObserver.current = onBusy;
  const current = () => mounted.current && activeRef.current;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (pending.current) busyObserver.current(false);
      if (request.current) void ipcRenderer.invoke('cancel-ai', request.current).catch(() => {});
    };
  }, []);
  const task = async (action: () => Promise<void>) => {
    if (pending.current || !current()) return;
    pending.current = true; setBusy(true); onBusy(true); setError('');
    try { await action(); }
    catch (failure) { if (current()) setError(failure instanceof Error ? failure.message : String(failure)); }
    finally { pending.current = false; request.current = undefined; if (mounted.current) { setBusy(false); busyObserver.current(false); } }
  };
  const invalidate = () => { setContext(undefined); setPrompt(''); setAnswer(''); setProposal(undefined); setReviewed(false); setAccepted(false); setError(''); };
  const prepare = () => task(async () => {
    invalidate();
    const columns = profile.mode === 'existing' ? await vectorCall('table-columns', { schema: profile.schema, table: profile.table }) : [];
    const sourceColumns = profile.mode === 'collection' && profile.source?.kind === 'table'
      ? await vectorCall('table-columns', { schema: profile.source.schema || '', table: profile.source.table || '' }) : [];
    if ((profile.mode === 'existing' && (!columns.length || !columns.some(c => c.name === profile.idColumn && c.uniqueKey) || !columns.some(c => c.name === profile.vectorColumn && /vector/i.test(c.type)))) ||
      (profile.mode === 'collection' && (!profile.source || (profile.source.kind === 'table' && (!sourceColumns.length || !sourceColumns.some(c => c.name === profile.source?.idColumn && c.uniqueKey)))))) throw new Error('vector_ai_metadata');
    // The same reviewed context can reopen an offline answer after restarting the app.
    const requestId = await vectorAiRequestId({ profile, search, index, columns, sourceColumns, requirements: requirements.trim(), ...(includeValidation ? { validation: detail } : {}) });
    const next: VectorAiContext = { requestId, profile: structuredClone(profile), columns, sourceColumns, baseline: vectorAiBaseline(profile, search, index, requestId) };
    const value = buildVectorAiPrompt(next, requirements, includeValidation ? detail : undefined);
    if (current()) { setContext(next); setPrompt(value); }
  });
  const acceptAnswer = (raw: string, snapshot: VectorAiContext) => {
    if (!current()) return;
    setAnswer(raw); setProposal(undefined); setAccepted(false);
    setProposal(parseVectorAi(raw, snapshot));
  };
  const send = () => task(async () => {
    if (!context || !prompt || !reviewed || !enabled) return;
    setAnswer(''); setProposal(undefined); setAccepted(false);
    const id = crypto.randomUUID(); request.current = id;
    const response = await ipcRenderer.invoke('ask-ai', prompt, [], 'vector_search', id, { stream: false });
    if (!current() || request.current !== id) return;
    if (response.cancelled) throw new Error('quality_ai_cancelled');
    if (!response.success) throw new Error(response.error || 'quality_execution_failed');
    acceptAnswer(response.answer, context);
  });
  const exportPrompt = () => task(async () => {
    if (!prompt) return;
    const result = await ipcRenderer.invoke('show-save-dialog', { defaultPath: 'vector-ai-request.txt', filters: [{ name: 'Text', extensions: ['txt'] }] });
    if (!current() || result.canceled || !result.filePath) return;
    const saved = await ipcRenderer.invoke('save-file', result.filePath, prompt, 'utf8');
    if (!saved.success) throw new Error(saved.error);
  });
  const changes = proposal && context ? [
    ...Object.entries(proposal.settings).map(([key, value]) => ({ key, before: context.baseline.settings[key as keyof typeof proposal.settings], after: value })),
    ...Object.entries(proposal.search).map(([key, value]) => ({ key: 'search.' + key, before: context.baseline.search[key as keyof VectorAiSearch], after: value })),
    ...Object.entries(proposal.index).map(([key, value]) => ({ key: 'index.' + key, before: context.baseline.index[key as keyof VectorAiIndex], after: value }))
  ].filter(change => JSON.stringify(change.before) !== JSON.stringify(change.after)) : [];
  return <Box sx={{ display: 'grid', gap: 1.5 }}>
    <Alert severity="info">{t('vector_ai_help')}</Alert>
    <TextField label={t('vector_ai_requirements')} value={requirements} multiline minRows={3} disabled={busy || !active} onChange={e => { setRequirements(e.target.value); invalidate(); }} />
    <FormControlLabel label={t('vector_ai_include_validation')} control={<Checkbox checked={includeValidation} disabled={busy || !detail || !active} onChange={e => { setIncludeValidation(e.target.checked); invalidate(); }} />} />
    <Box><Button variant="outlined" disabled={busy || !active || !requirements.trim() || !profile.table || !profile.schema} onClick={() => void prepare()}>{t('vector_ai_prepare')}</Button></Box>
    {!enabled && <Alert severity="info">{t('vector_ai_offline')}</Alert>}
    {prompt && <>
      <TextField label={t('vector_ai_preview')} value={prompt} multiline minRows={5} maxRows={12} InputProps={{ readOnly: true }} />
      <FormControlLabel label={t('vector_ai_send_consent')} control={<Checkbox checked={reviewed} disabled={busy || !active} onChange={e => setReviewed(e.target.checked)} />} />
      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
        <Button variant="contained" disabled={busy || !active || !enabled || !reviewed} onClick={() => void send()}>{t('vector_ask_ai')}</Button>
        <Button disabled={busy || !active} onClick={() => void exportPrompt()}>{t('vector_export_ai')}</Button>
        <Button component="label" disabled={busy || !active}>{t('vector_ai_import')}<input hidden type="file" accept=".json" disabled={busy || !active} onChange={e => {
          const file = e.target.files?.[0]; e.target.value = '';
          if (file && context) void task(async () => { setAnswer(''); setProposal(undefined); setAccepted(false); acceptAnswer(await readVectorFile(file), context); });
        }} /></Button>
      </Box>
      <TextField label={t('vector_ai_answer')} value={answer} multiline minRows={4} maxRows={12} disabled={busy || !active} onChange={e => { setAnswer(e.target.value); setProposal(undefined); setAccepted(false); setError(''); }} />
      <Box><Button disabled={busy || !active || !answer.trim()} onClick={() => void task(async () => { if (context) acceptAnswer(answer, context); })}>{t('vector_ai_validate')}</Button></Box>
    </>}
    {proposal && <>
      <Alert severity="warning">{t('vector_ai_review_help')}</Alert>
      {changes.length ? <Box sx={{ overflow: 'auto' }}><Table size="small" aria-label={t('vector_ai_changes')}><TableHead><TableRow><TableCell>{t('vector_ai_field')}</TableCell><TableCell>{t('vector_ai_before')}</TableCell><TableCell>{t('vector_ai_after')}</TableCell></TableRow></TableHead><TableBody>{changes.map(change => <TableRow key={change.key}><TableCell>{change.key}</TableCell><TableCell sx={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{JSON.stringify(change.before)}</TableCell><TableCell sx={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{JSON.stringify(change.after)}</TableCell></TableRow>)}</TableBody></Table></Box> : <Alert severity="info">{t('vector_ai_no_changes')}</Alert>}
      <FormControlLabel label={t('vector_ai_accept')} control={<Checkbox checked={accepted} disabled={busy || !active || !changes.length} onChange={e => setAccepted(e.target.checked)} />} />
      <Box><Button variant="contained" disabled={busy || !active || !accepted || !changes.length} onClick={() => { if (current()) onApply(proposal); }}>{t('vector_ai_apply')}</Button></Box>
    </>}
    {busy && request.current && <Button onClick={() => { const id = request.current; request.current = undefined; if (id) void ipcRenderer.invoke('cancel-ai', id).catch(() => {}); }}>{t('cancel')}</Button>}
    {error && <Alert severity="error">{t(error)}</Alert>}
  </Box>;
}
