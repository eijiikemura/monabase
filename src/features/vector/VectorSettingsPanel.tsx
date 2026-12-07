// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0
import { useEffect, useState } from 'react';
import { Alert, Box, Button, Checkbox, CircularProgress, FormControlLabel, TextField, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { ipcRenderer } from '@/shared/api/desktop';
import type { VectorSettings } from '@/shared/types/vectorTypes';
import { vectorCall } from './vectorClient';
export default function VectorSettingsPanel({ active = true }: { active?: boolean }) {
    const { t } = useTranslation(), [settings, setSettings] = useState<VectorSettings | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState(''), [consent, setConsent] = useState(false);
    useEffect(() => {
        if (!active) return;
        let live = true;
        void vectorCall('settings', {}).then(value => { if (live) setSettings(value); }).catch(e => { if (live) setError(e instanceof Error ? e.message : String(e)); });
        return () => { live = false; };
    }, [active]);
    const run = async (action: () => Promise<void>) => { setBusy(true); setError(''); setMessage(''); try { await action(); } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); } };
    if (!settings) return <Box sx={{ p: 1 }}>{error ? <Alert severity="error">{error}</Alert> : <CircularProgress size={24}/>}</Box>;
    const choose = async () => {
        const result = await ipcRenderer.invoke('show-open-folder-dialog', t('vector_cache_path'));
        if (result.filePaths?.[0]) setSettings({ ...settings, cacheDirectory: result.filePaths[0] });
    };
    return <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, pt: 1 }}>
        {error && <Alert severity="error" onClose={() => setError('')}>{error}</Alert>}{message && <Alert severity="success">{message}</Alert>}
      <Typography variant="body2">{settings.model.id} · {settings.model.dimensions} {t('vector_dimensions')}</Typography>
      <Typography variant="caption" sx={{ wordBreak: 'break-all' }}>Revision: {settings.model.revision}</Typography>
      <TextField size="small" label={t('vector_cache_path')} value={settings.cacheDirectory} disabled={busy} onChange={e => setSettings({ ...settings, cacheDirectory: e.target.value })}/>
      <Button variant="outlined" disabled={busy} onClick={() => void run(() => choose())}>{t('vector_choose_folder')}</Button>
      <TextField size="small" type="number" label={t('vector_worker_timeout')} value={settings.workerTimeoutSeconds} disabled={busy} onChange={e => setSettings({ ...settings, workerTimeoutSeconds: Number(e.target.value) })}/>
      <Alert severity="info">{t('vector_model_download_help')}</Alert>
      <FormControlLabel label={t('vector_download_consent')} control={<Checkbox checked={consent} disabled={busy} onChange={e => setConsent(e.target.checked)}/>}/>
      <Button variant="outlined" disabled={busy || !consent} onClick={() => void run(async () => { setSettings(await vectorCall('save-settings', settings)); await vectorCall('prepare-model', {}); setMessage(t('vector_model_ready')); })}>{t('vector_prepare_model')}</Button>
      <Button disabled={!busy} onClick={() => void vectorCall('cancel', {}).catch(() => { })}>{t('cancel')}</Button>
        <Button variant="contained" disabled={busy} onClick={() => void run(async () => { setSettings(await vectorCall('save-settings', settings)); setMessage(t('vector_settings_saved')); })}>{t('vector_apply_settings')}</Button>
        {busy && <CircularProgress size={24}/>}
    </Box>;
}
