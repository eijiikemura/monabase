// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0
import { useEffect, useState } from 'react';
import { Alert, Box, Button, Checkbox, CircularProgress, FormControlLabel, MenuItem, TextField, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { ipcRenderer } from '@/shared/api/desktop';
import type { VectorSettings, VectorApiSettings, VectorProfile, VectorApiStatus } from '@/shared/types/vectorTypes';
import { vectorCall } from './vectorClient';
export default function VectorSettingsPanel({ api = false, active = true }: {
    api?: boolean;
    active?: boolean;
}) {
    const { t } = useTranslation(), [settings, setSettings] = useState<VectorSettings | null>(null), [profiles, setProfiles] = useState<VectorProfile[]>([]), [busy, setBusy] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState(''), [consent, setConsent] = useState(false), [key, setKey] = useState(''), [status, setStatus] = useState<VectorApiStatus>({ running: false });
    useEffect(() => { if (!active) {
        setKey('');
        return;
    } let live = true; void Promise.all([vectorCall('settings', {}), vectorCall('profiles', {}), vectorCall('api-status', {})]).then(([s, p, state]) => { if (live) {
        setSettings(s);
        setProfiles(p);
        setStatus(state);
    } }).catch(e => { if (live)
        setError(e instanceof Error ? e.message : String(e)); }); return () => { live = false; }; }, [active]);
    const run = async (action: () => Promise<void>) => { setBusy(true); setError(''); setMessage(''); try {
        await action();
    }
    catch (e) {
        setError(e instanceof Error ? e.message : String(e));
    }
    finally {
        setBusy(false);
    } };
    if (!settings)
        return <Box sx={{ p: 1 }}>{error ? <Alert severity="error">{error}</Alert> : <CircularProgress size={24}/>}</Box>;
    const patchApi = <K extends keyof VectorApiSettings>(k: K, value: VectorApiSettings[K]) => setSettings({ ...settings, api: { ...settings.api, [k]: value } });
    const choose = async (field: 'cacheDirectory' | 'tlsCertificate' | 'tlsKey') => {
        if (field === 'cacheDirectory') {
            const r = await ipcRenderer.invoke('show-open-folder-dialog', t('vector_cache_path'));
            if (r.filePaths?.[0])
                setSettings({ ...settings, cacheDirectory: r.filePaths[0] });
        }
        else {
            const r = await ipcRenderer.invoke('show-open-dialog', { properties: ['openFile'], filters: [{ name: 'TLS', extensions: ['pem', 'crt', 'key'] }] });
            if (r.filePaths?.[0])
                patchApi(field, r.filePaths[0]);
        }
    };
    return <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, pt: 1 }}>
    {error && <Alert severity="error" onClose={() => setError('')}>{error}</Alert>}{message && <Alert severity="success">{message}</Alert>}
    {!api ? <>
      <Typography variant="body2">{settings.model.id} · {settings.model.dimensions} {t('vector_dimensions')}</Typography>
      <Typography variant="caption" sx={{ wordBreak: 'break-all' }}>Revision: {settings.model.revision}</Typography>
      <TextField size="small" label={t('vector_cache_path')} value={settings.cacheDirectory} disabled={busy} onChange={e => setSettings({ ...settings, cacheDirectory: e.target.value })}/>
      <Button variant="outlined" disabled={busy} onClick={() => void run(() => choose('cacheDirectory'))}>{t('vector_choose_folder')}</Button>
      <TextField size="small" type="number" label={t('vector_worker_timeout')} value={settings.workerTimeoutSeconds} disabled={busy} onChange={e => setSettings({ ...settings, workerTimeoutSeconds: Number(e.target.value) })}/>
      <Alert severity="info">{t('vector_model_download_help')}</Alert>
      <FormControlLabel label={t('vector_download_consent')} control={<Checkbox checked={consent} disabled={busy} onChange={e => setConsent(e.target.checked)}/>}/>
      <Button variant="outlined" disabled={busy || !consent} onClick={() => void run(async () => { setSettings(await vectorCall('save-settings', settings)); await vectorCall('prepare-model', {}); setMessage(t('vector_model_ready')); })}>{t('vector_prepare_model')}</Button>
      <Button disabled={!busy} onClick={() => void vectorCall('cancel', {}).catch(() => { })}>{t('cancel')}</Button>
    </> : <>
      <Alert severity="info">{t('vector_api_help')}</Alert>
      <FormControlLabel label={t('vector_api_enabled')} control={<Checkbox checked={settings.api.enabled} disabled={busy || status.running} onChange={e => patchApi('enabled', e.target.checked)}/>}/>
      <FormControlLabel label={t('vector_api_lan')} control={<Checkbox checked={settings.api.allowLan} disabled={busy || status.running} onChange={e => setSettings({ ...settings, api: { ...settings.api, allowLan: e.target.checked, host: e.target.checked ? '0.0.0.0' : '127.0.0.1' } })}/>}/>
      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
        <TextField select size="small" label={t('vector_api_host')} value={settings.api.host} disabled={busy || status.running} onChange={e => patchApi('host', e.target.value as VectorApiSettings['host'])}>{['127.0.0.1', '::1', '0.0.0.0'].map(h => <MenuItem key={h} value={h}>{h}</MenuItem>)}</TextField>
        <TextField size="small" type="number" label={t('vector_api_port')} value={settings.api.port} disabled={busy || status.running} onChange={e => patchApi('port', Number(e.target.value))}/>
      </Box>
      <TextField select size="small" label={t('vector_api_profiles')} SelectProps={{ multiple: true }} value={settings.api.profiles} disabled={busy || status.running} onChange={e => patchApi('profiles', typeof e.target.value === 'string' ? e.target.value.split(',') : e.target.value)}>{profiles.map(p => <MenuItem key={p.id} value={p.id}>{p.label} ({p.connectionName})</MenuItem>)}</TextField>
      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>{(['maxBodyKb', 'maxResults', 'concurrency', 'requestTimeoutSeconds', 'requestsPerMinute'] as const).map(k => <TextField key={k} size="small" type="number" label={t('vector_api_' + k)} value={settings.api[k]} disabled={busy || status.running} sx={{ width: 180 }} onChange={e => patchApi(k, Number(e.target.value))}/>)}</Box>
      {<>{(['tlsCertificate', 'tlsKey'] as const).map(k => <Box key={k} sx={{ display: 'flex', gap: 1 }}><TextField size="small" label={t('vector_api_' + k)} value={settings.api[k]} disabled={busy || status.running} fullWidth onChange={e => patchApi(k, e.target.value)}/><Button disabled={busy || status.running} onClick={() => void run(() => choose(k))}>{t('open')}</Button></Box>)}</>}
      <Typography variant="body2">{t(settings.tokenConfigured ? 'vector_api_key_configured' : 'vector_api_key_missing')}</Typography>
      <Button variant="outlined" disabled={busy || status.running} onClick={() => void run(async () => { const r = await vectorCall('rotate-api-key', {}); setKey(r.apiKey); setSettings({ ...settings, tokenConfigured: true }); })}>{t('vector_api_rotate_key')}</Button>
      {key && <Box sx={{ display: 'flex', gap: 1 }}><TextField size="small" type="password" label={t('vector_api_key')} value={key} InputProps={{ readOnly: true }} fullWidth/><Button onClick={() => void ipcRenderer.invoke('copy-to-clipboard', key)}>{t('copy')}</Button><Button onClick={() => setKey('')}>{t('close')}</Button></Box>}
      <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
        <Button variant="contained" disabled={busy || status.running || !settings.api.enabled || !settings.tokenConfigured} onClick={() => void run(async () => { await vectorCall('save-settings', settings); setStatus(await vectorCall('start-api', {})); })}>{t('vector_api_start')}</Button>
        <Button variant="outlined" disabled={busy || !status.running} onClick={() => void run(async () => setStatus(await vectorCall('stop-api', {})))}>{t('vector_api_stop')}</Button>
        <Button disabled={busy} onClick={() => void run(async () => setStatus(await vectorCall('api-status', {})))}>{t('refresh')}</Button>
      </Box>
      <Typography variant="body2">{status.running ? (status.tls ? 'https://' : 'http://') + status.host + ':' + status.port + ' · ' + t('vector_api_requests', { count: status.requests || 0 }) : t('vector_api_stopped')}</Typography>
    </>}
    <Button variant="contained" disabled={busy || status.running} onClick={() => void run(async () => { setSettings(await vectorCall('save-settings', settings)); setMessage(t('vector_settings_saved')); })}>{t('vector_apply_settings')}</Button>
    {busy && <CircularProgress size={24}/>}
  </Box>;
}
