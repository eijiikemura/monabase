// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Alert, Box, Button, Checkbox, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, MenuItem, Tab, Tabs, TextField, Typography, Table, TableBody, TableCell, TableHead, TableRow } from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { AiContext } from '@/shared/types/aiTypes';
import type { VectorDb, VectorProfile, VectorModel, VectorSearchResult, VectorPreview, VectorReview, VectorJob, VectorFilter } from '@/shared/types/vectorTypes';
import { ipcRenderer } from '@/shared/api/desktop';
import { getVectorTarget, subscribeVectorTarget, newProfile, readVectorFile, saveVectorJson, vectorCall } from './vectorClient';
import VectorProfileEditor from './VectorProfileEditor';
import VectorSettingsPanel from './VectorSettingsPanel';
import VectorAiPanel from './VectorAiPanel';
import { applyVectorAiProfile } from './vectorAi';
interface Props {
    schemas:string[];
    dbType: VectorDb;
    connectionName: string;
    initialSchema: string;
    isActive: boolean;
    onOpenAiSidebar?: (context: AiContext | null) => boolean | void;
    isAiEnabled?: boolean;
}
const display = (v: unknown) => typeof v === 'string' ? v : JSON.stringify(v) ?? '';
export default function VectorWindow({ dbType, connectionName, initialSchema, schemas, isActive, isAiEnabled }: Props) {
    const { t } = useTranslation(), target = useSyncExternalStore(subscribeVectorTarget, getVectorTarget), [p, setP] = useState(() => newProfile(dbType, connectionName, initialSchema)), [profiles, setProfiles] = useState<VectorProfile[]>([]), [support, setSupport] = useState<{
        supported: boolean;
        reason?: string;
    } | null>(null), [model, setModel] = useState<VectorModel>(), [tab, setTab] = useState(0), [busy, setBusy] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState(''), [query, setQuery] = useState(''), [numeric, setNumeric] = useState(false), [result, setResult] = useState<VectorSearchResult | null>(null), [preview, setPreview] = useState<VectorPreview | null>(null), [review, setReview] = useState<VectorReview | null>(null), [consent, setConsent] = useState(false), [sourceId, setSourceId] = useState<string>(), [filters, setFilters] = useState<VectorFilter[]>([]), [cases, setCases] = useState('[]'), [jobId, setJobId] = useState('job-' + crypto.randomUUID().slice(0, 8)), [jobs, setJobs] = useState<VectorJob[]>([]), [indexName, setIndexName] = useState(''), [m, setM] = useState(16), [ef, setEf] = useState(64), [accuracy, setAccuracy] = useState(95), [detail, setDetail] = useState('');
    const mounted = useRef(true), generation = useRef(0), pending = useRef(false);
    useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
    const run = async (action: () => Promise<void>) => { if (pending.current)
        return; pending.current = true; setBusy(true); setError(''); setMessage(''); try {
        await action();
    }
    catch (e) {
        if (mounted.current)
            setError(e instanceof Error ? e.message : String(e));
    }
    finally {
        pending.current = false;
        if (mounted.current)
            setBusy(false);
    } };
    useEffect(() => { if (!isActive)
        return; let live = true; void Promise.all([vectorCall('profiles', {}), vectorCall('settings', {}), vectorCall('capabilities', {})]).then(([items, s, capabilities]) => { if (live) {
        setProfiles(items.filter(v => v.dbType === dbType && v.connectionName === connectionName));
        setModel(s.model);
        setSupport(capabilities);
    } }).catch(e => { if (live)
        setError(e.message); }); return () => { live = false; }; }, [isActive, dbType, connectionName]);
    useEffect(() => { if (!target)
        return; generation.current++; setP(v => ({ ...newProfile(dbType, connectionName, target.schema), table: target.table, vectorColumn: target.column, dimensions: target.dimensions || 384, model: 'external', label: target.table + '.' + target.column, id: v.id })); setPreview(null); setResult(null); setSourceId(undefined); }, [target, dbType, connectionName]);
    useEffect(() => { setPreview(null); setReview(null); setResult(null); setSourceId(undefined); generation.current++; }, [p]);
    useEffect(() => { if (!isActive || tab !== 4)
        return; let live = true; const refresh = () => void vectorCall('jobs', {}).then(r => { if (live)
        setJobs(r); }).catch(e => { if (live)
        setError(e.message); }); refresh(); const timer = setInterval(refresh, 2000); return () => { live = false; clearInterval(timer); }; }, [isActive, tab]);
    const request = () => ({ profile: p, ...(numeric ? { vector: JSON.parse(query) as number[] } : { queryText: query }), limit: p.maxResults, filters });
    const save = async () => { const saved = await vectorCall('save-profile', p); setP(saved); setProfiles(await vectorCall('profiles', {}).then(v => v.filter(v => v.connectionName === connectionName && v.dbType === dbType))); setMessage(t('vector_profile_saved')); };
    const search = async () => { const version = generation.current, r = await vectorCall('search', request()); if (mounted.current && version === generation.current)
        setResult(r); };
    const importProfile = async (file?: File) => { if (!file)
        return; const parsed: unknown = JSON.parse(await readVectorFile(file));
        if(typeof parsed!=='object'||parsed===null||!('dbType' in parsed)||!('connectionName' in parsed)||parsed.dbType!==dbType||parsed.connectionName!==connectionName)throw new Error(t('vector_other_connection')); const saved = await vectorCall('save-profile', parsed as VectorProfile); if (saved.dbType !== dbType || saved.connectionName !== connectionName)
        throw new Error(t('vector_other_connection')); setP(saved); setProfiles(await vectorCall('profiles', {}).then(v => v.filter(v => v.connectionName === connectionName && v.dbType === dbType))); };

    return <Box sx={{ height: '100%', overflow: 'auto', p: 2, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
    <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}><Typography variant="h6">{t('vector_search')}</Typography><TextField select size="small" label={t('vector_profiles')} value={profiles.some(v => v.id === p.id) ? p.id : ''} sx={{ minWidth: 200 }} disabled={busy} onChange={e => { const v = profiles.find(v => v.id === e.target.value); if (v)
        setP(v); }}><MenuItem value="">{t('vector_new_profile')}</MenuItem>{profiles.map(v => <MenuItem key={v.id} value={v.id}>{v.label}</MenuItem>)}</TextField><Button disabled={busy} onClick={() => setP(newProfile(dbType, connectionName, initialSchema, model))}>{t('new')}</Button><Button variant="outlined" disabled={busy} onClick={() => void run(save)}>{t('save')}</Button><Button component="label" disabled={busy}>{t('import')}<input hidden type="file" accept=".json" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; void run(() => importProfile(f)); }}/></Button><Button disabled={busy} onClick={() => void run(() => saveVectorJson(p, p.id + '.json', t('vector_export_profile')))}>{t('export')}</Button></Box>
    {support && !support.supported && <Alert severity="warning">{support.reason}</Alert>}{error && <Alert severity="error" onClose={() => setError('')}>{error}</Alert>}{message && <Alert severity="info" onClose={() => setMessage('')}>{message}</Alert>}
    <Tabs aria-label="vector-workbench-tabs" value={tab} onChange={(_, v: number) => setTab(v)} variant="scrollable" scrollButtons="auto">{['vector_configuration', 'vector_search', 'vector_generate', 'vector_validation', 'vector_jobs', 'vector_model_settings', 'vector_api_settings', 'vector_ai_assistance'].map(k => <Tab key={k} label={t(k)}/>)}</Tabs>
    {busy && tab !== 7 && <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}><CircularProgress size={20}/><Button onClick={() => void vectorCall('cancel', {}).catch(() => { })}>{t('cancel')}</Button></Box>}
    {tab === 0 && <VectorProfileEditor value={p} onChange={setP} model={model} schemas={schemas} onError={setError} disabled={busy || support?.supported === false}/>}
    {tab === 1 && <><FormControlLabel control={<Checkbox checked={numeric} disabled={busy} onChange={e => setNumeric(e.target.checked)}/>} label={t('vector_numeric_query')}/><TextField multiline minRows={2} label={t(numeric ? 'vector_query_array' : 'vector_query_text')} value={query} disabled={busy} onChange={e => setQuery(e.target.value)}/><Box sx={{ display: 'flex', gap: 1 }}><TextField select size="small" label={t('vector_search_mode')} value={p.searchMode} disabled={busy} onChange={e => setP({ ...p, searchMode: e.target.value as VectorProfile['searchMode'] })}><MenuItem value="exact">{t('vector_exact')}</MenuItem><MenuItem value="approximate">{t('vector_approximate')}</MenuItem></TextField><Button variant="contained" disabled={busy || !query.trim()} onClick={() => void run(search)}>{t('execute')}</Button><Button disabled={busy || filters.length >= 20} onClick={() => setFilters([...filters, { column: p.returnColumns[0] || p.idColumn, operator: 'eq', value: '' }])}>{t('vector_add_filter')}</Button></Box>{filters.map((f, i) => <Box key={i} sx={{ display: 'flex', gap: 1 }}><TextField select size="small" value={f.column} label={t('column')} onChange={e => setFilters(filters.map((v, n) => n === i ? { ...v, column: e.target.value } : v))}>{[...new Set([p.idColumn, ...p.textColumns, ...p.returnColumns])].map(c => <MenuItem key={c} value={c}>{c}</MenuItem>)}</TextField><TextField select size="small" value={f.operator} label={t('condition')} onChange={e => setFilters(filters.map((v, n) => n === i ? { ...v, operator: e.target.value as VectorFilter['operator'] } : v))}>{['eq', 'lt', 'lte', 'gt', 'gte', 'contains', 'isNull'].map(o => <MenuItem key={o} value={o}>{o}</MenuItem>)}</TextField><TextField size="small" label={t('value')} value={f.value ?? ''} disabled={f.operator === 'isNull'} onChange={e => setFilters(filters.map((v, n) => n === i ? { ...v, value: e.target.value } : v))}/><Button onClick={() => setFilters(filters.filter((_, n) => n !== i))}>{t('delete')}</Button></Box>)}{result && <><Typography variant="body2">{result.rows.length} {t('rows')} · {result.elapsedMs} ms</Typography><Box sx={{ overflow: 'auto', maxHeight: 450 }}><Table size="small"><TableHead><TableRow>{result.metaData.map(c => <TableCell key={c.name}>{c.name}</TableCell>)}</TableRow></TableHead><TableBody>{result.rows.map((r, i) => <TableRow key={i}>{result.metaData.map(c => <TableCell key={c.name} sx={{ maxWidth: 400, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{display(r[c.name])}</TableCell>)}</TableRow>)}</TableBody></Table></Box><Button disabled={busy} onClick={() => void run(async () => { const r = await ipcRenderer.invoke('explain-sql', result.sql, result.binds); if (!r.success)
        throw new Error(r.error); setMessage(JSON.stringify(r.rows, null, 2)); })}>{t('vector_explain')}</Button><TextField multiline label={t('vector_generated_sql')} value={result.sql} InputProps={{ readOnly: true }}/></>}</>}
    {tab === 2 && <><Alert severity="info">{t('vector_generate_help')}</Alert>{p.source?.kind === 'file' && <Button component="label" disabled={busy}>{t('vector_import_source')}<input type="file" hidden accept=".json,.csv,.txt" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f)
        void run(async () => { const format = f.name.endsWith('.csv') ? 'csv' : f.name.endsWith('.json') ? 'json' : 'text', r = await vectorCall('import-source', { profile: p, text: await readVectorFile(f), format }); setSourceId(r.sourceId); setMessage(t('vector_imported_rows', { count: r.rows })); }); }}/></Button>}<Box sx={{ display: 'flex', gap: 1 }}><Button variant="outlined" disabled={busy || p.mode !== 'collection'} onClick={() => void run(async () => { setReview(await vectorCall('review', { profile: p, kind: 'collection' })); setConsent(false); })}>{t('vector_create_collection')}</Button><Button variant="contained" disabled={busy || p.model === 'external' || (p.source?.kind === 'file' && !sourceId)} onClick={() => void run(async () => setPreview(await vectorCall('preview', { profile: p, limit: 5, sourceId })))}>{t('vector_preview_embeddings')}</Button></Box>{preview && <><Typography>{t('vector_preview_count', { count: preview.documents.length })}</Typography>{preview.documents.map(d => <Box key={d.id} sx={{ p: 1, border: 1, borderColor: 'divider' }}><Typography>{String(d.id)} · {d.chunks.length} {t('vector_chunks')}</Typography>{d.chunks.map((c, i) => <Typography variant="body2" key={i}>{c.text}</Typography>)}</Box>)}<Button variant="contained" disabled={busy} onClick={() => void run(async () => { await vectorCall('apply-preview', { profile: p, token: preview.token }); setPreview(null); setMessage(t('vector_manual_commit')); })}>{t('vector_apply_embeddings')}</Button></>}</>}
    {tab === 3 && <><Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}><TextField size="small" label={t('vector_index_name')} value={indexName} onChange={e => setIndexName(e.target.value)}/>{([{ label: 'M', value: m, set: setM }, { label: 'efConstruction', value: ef, set: setEf }, { label: t('vector_accuracy'), value: accuracy, set: setAccuracy }]).map(v => <TextField key={v.label} size="small" type="number" label={v.label} value={v.value} onChange={e => v.set(Number(e.target.value))}/>)}<Button disabled={busy} onClick={() => void run(async () => { setReview(await vectorCall('review', { profile: p, kind: 'index', index: { name: indexName, m, efConstruction: ef, accuracy } })); setConsent(false); })}>{t('vector_create_index')}</Button><Button disabled={busy} onClick={() => void run(async () => setDetail(JSON.stringify(await vectorCall('indexes', p), null, 2)))}>{t('vector_list_indexes')}</Button><Button disabled={busy || !query} onClick={() => void run(async () => { const r = await vectorCall('compare', request()); setDetail(JSON.stringify({ recall: r.recall, matched: r.matched, baselineCount: r.baselineCount, exactMs: r.exact.elapsedMs, approximateMs: r.approximate.elapsedMs, exactSql: r.exact.sql, approximateSql: r.approximate.sql }, null, 2)); })}>{t('vector_compare_searches')}</Button></Box><Alert severity="info">{t('vector_recall_help')}</Alert><TextField multiline minRows={3} label={t('vector_expected_cases')} value={cases} onChange={e => setCases(e.target.value)}/><Box sx={{ display: 'flex', gap: 1 }}><Button disabled={busy} onClick={() => void run(async () => { await vectorCall('save-cases', { profileId: p.id, cases: JSON.parse(cases) }); setMessage(t('saved')); })}>{t('save')}</Button><Button disabled={busy} onClick={() => void run(async () => setCases(JSON.stringify(await vectorCall('cases', { profileId: p.id }), null, 2)))}>{t('open')}</Button><Button disabled={busy} onClick={() => void run(async () => setDetail(JSON.stringify(await vectorCall('test-cases', { profile: p }), null, 2)))}>{t('vector_run_cases')}</Button><Button disabled={busy} onClick={() => void run(() => saveVectorJson({ format: 'monabase-vector-cases', version: 1, profileId: p.id, cases: JSON.parse(cases) }, p.id + '.cases.json', t('export')))}>{t('export')}</Button></Box></>}
    {tab === 4 && <><Alert severity="info">{t('vector_jobs_help')}</Alert><TextField size="small" label={t('vector_job_id')} value={jobId} disabled={busy} onChange={e => setJobId(e.target.value)}/><Box sx={{ display: 'flex', gap: 1 }}>{[false, true].map(resume => <Button key={String(resume)} disabled={busy || !profiles.some(v => v.id === p.id)} onClick={() => void run(async () => { await vectorCall('start-job', { id: jobId, profileId: p.id, sourceId, resume }); setJobs(await vectorCall('jobs', {})); })}>{t(resume ? 'vector_resume_job' : 'vector_start_job')}</Button>)}<Button disabled={busy} onClick={() => void run(() => saveVectorJson({ format: 'monabase-vector-job', version: 1, id: jobId, profileId: p.id }, jobId + '.json', t('export')))}>{t('vector_export_job')}</Button></Box>{jobs.filter(j => j.profileId === p.id).map(j => <Box key={j.id} sx={{ display: 'flex', gap: 1, alignItems: 'center' }}><Typography>{j.id} · {j.status} · {j.processed}/{j.updated}/{j.skipped}</Typography><Button onClick={() => void run(async () => { await vectorCall('cancel-job', { id: j.id }); })}>{t('cancel')}</Button></Box>)}</>}
    {tab === 5 && <VectorSettingsPanel active={isActive && tab === 5}/>}{tab === 6 && <VectorSettingsPanel api active={isActive && tab === 6}/>}
    {tab === 7 && isActive && <VectorAiPanel key={JSON.stringify([p, query, numeric, filters, indexName, m, ef, accuracy, detail])}
      profile={p} search={{ query: numeric ? '' : query, filters }} index={{ name: indexName, m, efConstruction: ef, accuracy }}
      detail={detail} active={isActive} enabled={Boolean(isAiEnabled)} onBusy={setBusy} onApply={proposal => {
        setP(applyVectorAiProfile(p, proposal)); if (p.model !== 'external') { setQuery(proposal.search.query); setNumeric(false); } setFilters(proposal.search.filters);
        setIndexName(proposal.index.name); setM(proposal.index.m); setEf(proposal.index.efConstruction); setAccuracy(proposal.index.accuracy);
        setDetail(''); setTab(0); setMessage(t('vector_ai_applied'));
      }} />}

    {detail && tab === 3 && <TextField multiline minRows={4} label={t('vector_validation_result')} value={detail} InputProps={{ readOnly: true }}/>}
    <Dialog open={Boolean(review)} onClose={() => !busy && setReview(null)} maxWidth="md" fullWidth><DialogTitle>{t('vector_review_ddl')}</DialogTitle><DialogContent><Alert severity="warning">{t('vector_ddl_commit_warning')}</Alert><TextField multiline fullWidth value={review?.sql || ''} InputProps={{ readOnly: true }} sx={{ mt: 2 }}/><FormControlLabel label={t('vector_ddl_consent')} control={<Checkbox checked={consent} onChange={e => setConsent(e.target.checked)}/>}/></DialogContent><DialogActions><Button disabled={busy} onClick={() => setReview(null)}>{t('cancel')}</Button><Button variant="contained" disabled={busy || !consent} onClick={() => void run(async () => { if (review)
        await vectorCall('apply-review', { profile: p, token: review.token }); setReview(null); setMessage(t('vector_ddl_applied')); })}>{t('execute')}</Button></DialogActions></Dialog>
  </Box>;
}
