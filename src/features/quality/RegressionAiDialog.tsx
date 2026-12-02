// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, TextField, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { StoredRequest } from '@/shared/api/desktopContract';
import { ipcRenderer } from '@/shared/api/desktop';
import { getErrorMessage } from '@/shared/utils/errorUtils';
import { buildRegressionAiPrompt, parseAiRegressionSuite, validateAiRegressionSuite } from './regressionAi';
import { loadRegressionAiDefinitions } from './regressionAiContext';
import { getQualityConnectionEpoch } from './qualitySession';
import { readQualityFile } from './qualityFiles';
import type { RegressionSuite } from './regression';

interface Props {
  baseline: RegressionSuite;
  templates: StoredRequest[];
  onApply: (suite: RegressionSuite) => void;
  onClose: () => void;
  onBusy: (busy: boolean) => void;
}
export default function RegressionAiDialog({ baseline, templates, onApply, onClose, onBusy }: Props) {
  const { t } = useTranslation();
  const [requirements, setRequirements] = useState(''), [includeSource, setIncludeSource] = useState(false);
  const [prompt, setPrompt] = useState(''), [reviewed, setReviewed] = useState(false);
  const [answer, setAnswer] = useState(''), [proposal, setProposal] = useState<RegressionSuite>();
  const [accepted, setAccepted] = useState(false), [enabled, setEnabled] = useState(false), [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const mounted = useRef(false), active = useRef(false), request = useRef<string>();
  const epoch = useRef(getQualityConnectionEpoch());
  const busyObserver = useRef(onBusy);
  busyObserver.current = onBusy;
  const isCurrent = () => mounted.current && epoch.current === getQualityConnectionEpoch();
  useEffect(() => {
    mounted.current = true;
    void ipcRenderer.invoke('get-ai-settings').then(settings => { if (mounted.current) setEnabled(Boolean(settings?.isAiEnabled)); })
      .catch(() => { if (mounted.current) setEnabled(false); });
    return () => {
      mounted.current = false;
      if (active.current) busyObserver.current(false);
      if (request.current) void ipcRenderer.invoke('cancel-ai', request.current).catch(() => {});
    };
  }, []);
  const invalidate = () => { setPrompt(''); setReviewed(false); setAnswer(''); setProposal(undefined); setAccepted(false); setError(''); };
  const task = async (callback: () => Promise<void>) => {
    if (active.current) return;
    active.current = true; setBusy(true); onBusy(true); setError('');
    try {
      if (!isCurrent()) throw new Error('quality_ai_stale');
      await callback();
    } catch (failure) { if (isCurrent()) setError(getErrorMessage(failure)); }
    finally {
      active.current = false; request.current = undefined;
      if (mounted.current) { setBusy(false); onBusy(false); }
    }
  };
  const prepare = () => task(async () => {
    setPrompt(''); setProposal(undefined); setAnswer(''); setReviewed(false); setAccepted(false);
    const definitions = includeSource ? await loadRegressionAiDefinitions(baseline, templates) : [];
    const next = buildRegressionAiPrompt(baseline.dbType, baseline, requirements, definitions, templates);
    if (isCurrent()) { setPrompt(next); setReviewed(false); setAnswer(''); setProposal(undefined); setAccepted(false); }
  });
  const exportPrompt = () => task(async () => {
    const file = await ipcRenderer.invoke('show-save-dialog', { defaultPath: 'regression-ai-request.txt', filters: [{ name: 'Text', extensions: ['txt'] }] });
    if (!isCurrent() || file.canceled || !file.filePath) return;
    const saved = await ipcRenderer.invoke('save-file', file.filePath, prompt, 'utf8');
    if (!saved.success) throw new Error(saved.error);
  });
  const send = () => task(async () => {
    if (!enabled || !reviewed || !prompt) return;
    setAnswer(''); setProposal(undefined); setAccepted(false);
    const id = crypto.randomUUID(); request.current = id;
    const response = await ipcRenderer.invoke('ask-ai', prompt, [], 'stored_regression', id, { stream: false });
    if (!isCurrent() || request.current !== id) return;
    if (response.cancelled) throw new Error('quality_ai_cancelled');
    if (!response.success) throw new Error(response.error || 'quality_execution_failed');
    // Keep the raw answer visible even if it fails the schema/target contract.
    setAnswer(response.answer);
    setProposal(parseAiRegressionSuite(response.answer, baseline, templates));
  });
  const importAnswer = (file: File) => task(async () => {
    setProposal(undefined); setAccepted(false); setAnswer('');
    const value = await readQualityFile(file);
    const suite = validateAiRegressionSuite(value, baseline, templates);
    if (isCurrent()) { setAnswer(JSON.stringify(suite, null, 2)); setProposal(suite); setAccepted(false); }
  });
  return <Dialog open fullWidth maxWidth="lg" onClose={() => { if (!busy) onClose(); }}>
    <DialogTitle>{t('quality_ai_title')}</DialogTitle>
    <DialogContent dividers sx={{ display: 'grid', gap: 2 }}>
      <Alert severity="warning">{t('quality_ai_help')}</Alert>
      <Typography>{t('quality_ai_target_count', { count: baseline.cases.length, db: baseline.dbType })}</Typography>
      <TextField label={t('quality_ai_requirements')} multiline minRows={3} value={requirements} disabled={busy}
        onChange={event => { setRequirements(event.target.value); invalidate(); }} helperText={t('quality_ai_requirements_help')} />
      <FormControlLabel control={<Checkbox checked={includeSource} disabled={busy} onChange={event => { setIncludeSource(event.target.checked); invalidate(); }} />} label={t('quality_ai_include_source')} />
      <Box><Button variant="outlined" disabled={busy || !requirements.trim()} onClick={() => void prepare()}>{t('quality_ai_prepare')}</Button></Box>
      {!enabled && <Alert severity="info">{t('quality_ai_offline')}</Alert>}
      {prompt && <>
        <TextField label={t('quality_ai_prompt')} value={prompt} multiline minRows={5} maxRows={12} InputProps={{ readOnly: true }} />
        <FormControlLabel control={<Checkbox checked={reviewed} disabled={busy} onChange={event => setReviewed(event.target.checked)} />} label={t('quality_ai_send_consent')} />
        <Box sx={{ display: 'flex', gap: 1 }}>
          <Button disabled={busy || !reviewed || !enabled} variant="contained" onClick={() => void send()}>{t('quality_ai_send')}</Button>
          <Button disabled={busy} onClick={() => void exportPrompt()}>{t('quality_ai_export')}</Button>
        </Box>
      </>}
      <Button component="label" disabled={busy}>{t('quality_ai_open_json')}<input hidden type="file" accept=".json" onChange={event => {
        const file = event.target.files?.[0]; event.target.value = ''; if (file) void importAnswer(file);
      }} /></Button>
      {answer && <TextField label={t('quality_ai_answer')} value={answer} multiline minRows={4} maxRows={12} InputProps={{ readOnly: true }} />}
      {proposal && <FormControlLabel control={<Checkbox checked={accepted} disabled={busy} onChange={event => setAccepted(event.target.checked)} />} label={t('quality_ai_accept_consent')} />}
      {error && <Alert severity="error">{t(error)}</Alert>}
    </DialogContent>
    <DialogActions>
      {busy && request.current && <Button onClick={() => { const id = request.current; if (id) void ipcRenderer.invoke('cancel-ai', id).catch(() => {}); }}>{t('quality_ai_cancel')}</Button>}
      <Button disabled={busy} onClick={onClose}>{t('close')}</Button>
      <Button variant="contained" disabled={busy || !accepted || !proposal} onClick={() => {
        if (!isCurrent()) { setError('quality_ai_stale'); return; }
        if (proposal) onApply(proposal);
      }}>{t('quality_ai_apply')}</Button>
    </DialogActions>
  </Dialog>;
}
