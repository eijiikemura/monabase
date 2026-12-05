// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0
import { useState } from 'react';
import { Box, Button, Checkbox, FormControl, InputLabel, MenuItem, Select, TextField, FormControlLabel, Alert } from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { VectorProfile, VectorColumn, VectorModel } from '@/shared/types/vectorTypes';
import { vectorCall } from './vectorClient';
interface Props {
    value: VectorProfile;
    onChange: (value: VectorProfile) => void;
    schemas: string[];
    model?: VectorModel;
    disabled: boolean;
    onError: (message: string) => void;
}
export default function VectorProfileEditor({ value: p, onChange, schemas, model, disabled, onError }: Props) {
    const { t } = useTranslation(), [columns, setColumns] = useState<VectorColumn[]>([]), [sourceColumns, setSourceColumns] = useState<VectorColumn[]>([]);
    const change = <K extends keyof VectorProfile>(key: K, value: VectorProfile[K]) => { onChange({ ...p, [key]: value }); };
    const load = async (source: boolean) => {
        try {
            const schema = source ? p.source?.schema : p.schema, table = source ? p.source?.table : p.table;
            if (!schema || !table)
                return;
            const cols = await vectorCall('table-columns', { schema, table });
            if (source) {
                setSourceColumns(cols);
                return;
            }
            setColumns(cols);
            const key = cols.find(c => c.uniqueKey), vec = cols.find(c => /vector/i.test(c.type)), text = cols.find(c => /char|text|clob/i.test(c.type) && !c.uniqueKey);
            onChange({ ...p, idColumn: key?.name || p.idColumn, vectorColumn: vec?.name || p.vectorColumn, textColumns: text ? [text.name] : p.textColumns, returnColumns: text ? [text.name] : p.returnColumns, dimensions: Number(/\((\d+)\)/.exec(vec?.type || '')?.[1]) || p.dimensions });
        }
        catch (e) {
            onError(e instanceof Error ? e.message : String(e));
        }
    };
    const multiple = (label: string, selected: string[], options: VectorColumn[], set: (value: string[]) => void) => <FormControl size="small" sx={{ minWidth: 190, flex: 1 }} disabled={disabled}><InputLabel>{label}</InputLabel><Select multiple label={label} value={selected} onChange={e => set(typeof e.target.value === 'string' ? e.target.value.split(',') : e.target.value)}>{[...new Set([...selected, ...options.map(c => c.name)])].map(name => <MenuItem key={name} value={name}>{name}</MenuItem>)}</Select></FormControl>;
    return <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
    <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
      <TextField size="small" label={t('vector_profile_id')} value={p.id} disabled={disabled} onChange={e => change('id', e.target.value)}/>
      <TextField size="small" label={t('vector_profile_label')} value={p.label} disabled={disabled} onChange={e => change('label', e.target.value)}/>
      <TextField size="small" label={t('vector_connection')} value={p.connectionName} InputProps={{ readOnly: true }}/>
    </Box>
    <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
      <TextField select size="small" label={t('vector_mode')} value={p.mode} disabled={disabled} onChange={e => {
            const collection = e.target.value === 'collection';
            onChange({ ...p, mode: collection ? 'collection' : 'existing', ...(collection ? { idColumn: 'ID', vectorColumn: 'EMBEDDING', textColumns: ['CONTENT'], returnColumns: ['SOURCE_ID', 'CONTENT'], model: model || 'external', dimensions: 384, source: p.source || { kind: 'table', schema: p.schema, table: '', idColumn: p.dbType === 'oracle' ? 'ID' : 'id', textColumns: [p.dbType === 'oracle' ? 'CONTENT' : 'content'] } } : {}) });
        }}><MenuItem value="existing">{t('vector_existing')}</MenuItem><MenuItem value="collection">{t('vector_collection')}</MenuItem></TextField>
      <TextField select size="small" label={t('vector_schema')} value={p.schema} disabled={disabled} onChange={e => change('schema', e.target.value)} sx={{ minWidth: 150 }}>{[...new Set([p.schema, ...schemas])].map(s => <MenuItem key={s} value={s}>{s}</MenuItem>)}</TextField>
      <TextField size="small" label={t('vector_target_table')} value={p.table} disabled={disabled} onChange={e => { setColumns([]); change('table', e.target.value); }}/>
      <Button size="small" disabled={disabled || !p.table} onClick={() => void load(false)}>{t('vector_load_columns')}</Button>
    </Box>
    {p.mode === 'existing' && <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
      <TextField select size="small" label={t('vector_key_column')} value={p.idColumn} disabled={disabled} sx={{ minWidth: 150 }} onChange={e => change('idColumn', e.target.value)}>{[...new Set([p.idColumn, ...columns.filter(c => c.uniqueKey).map(c => c.name)])].map(n => <MenuItem key={n} value={n}>{n}</MenuItem>)}</TextField>
      <TextField select size="small" label={t('vector_column')} value={p.vectorColumn} disabled={disabled} sx={{ minWidth: 150 }} onChange={e => change('vectorColumn', e.target.value)}>{[...new Set([p.vectorColumn, ...columns.filter(c => /vector/i.test(c.type)).map(c => c.name)])].map(n => <MenuItem key={n} value={n}>{n}</MenuItem>)}</TextField>
      {multiple(t('vector_text_columns'), p.textColumns, columns, v => change('textColumns', v))}
      {multiple(t('vector_return_columns'), p.returnColumns, columns, v => change('returnColumns', v))}
    </Box>}
    {p.mode === 'collection' && p.source && <>
      <Alert severity="info">{t('vector_collection_help')}</Alert>
      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
        <TextField select size="small" label={t('vector_source_kind')} value={p.source.kind} disabled={disabled} onChange={e => change('source', { ...p.source!, kind: e.target.value as 'table' | 'file' })}><MenuItem value="table">{t('vector_source_table')}</MenuItem><MenuItem value="file">{t('vector_source_file')}</MenuItem></TextField>
        {p.source.kind === 'table' && <>
          <TextField size="small" label={t('vector_source_schema')} value={p.source.schema || ''} disabled={disabled} onChange={e => change('source', { ...p.source!, schema: e.target.value })}/>
          <TextField size="small" label={t('vector_source_table')} value={p.source.table || ''} disabled={disabled} onChange={e => change('source', { ...p.source!, table: e.target.value })}/>
          <Button disabled={disabled || !p.source.table} onClick={() => void load(true)}>{t('vector_load_columns')}</Button>
        </>}
        <TextField size="small" label={t('vector_source_key')} value={p.source.idColumn} disabled={disabled} onChange={e => change('source', { ...p.source!, idColumn: e.target.value })}/>
        {p.source.kind === 'file' ? <TextField size="small" label={t('vector_text_columns')} value={p.source.textColumns.join(',')} disabled={disabled} onChange={e => change('source', { ...p.source!, textColumns: e.target.value.split(',').map(s => s.trim()) })}/> : multiple(t('vector_text_columns'), p.source.textColumns, sourceColumns, v => change('source', { ...p.source!, textColumns: v }))}
      </Box>
    </>}
    <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
      <TextField select size="small" label={t('vector_distance_metric')} value={p.metric} disabled={disabled} onChange={e => change('metric', e.target.value as VectorProfile['metric'])}><MenuItem value="cosine">Cosine</MenuItem><MenuItem value="l2">L2 / Euclidean</MenuItem><MenuItem value="dot">Inner product</MenuItem></TextField>
      <TextField size="small" type="number" label={t('vector_dimensions')} value={p.dimensions} disabled={disabled || p.model !== 'external'} onChange={e => change('dimensions', Number(e.target.value))} sx={{ width: 130 }}/>
      <TextField size="small" type="number" label={t('vector_result_limit')} value={p.maxResults} disabled={disabled} onChange={e => change('maxResults', Number(e.target.value))} sx={{ width: 130 }}/>
      <FormControlLabel label={t('vector_use_local_model')} control={<Checkbox checked={p.model !== 'external'} disabled={disabled || !model || p.mode === 'collection'} onChange={e => onChange({ ...p, model: e.target.checked && model ? model : 'external', dimensions: e.target.checked ? 384 : p.dimensions })}/>}/>
    </Box>
    {p.model !== 'external' && <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
      <TextField size="small" type="number" label={t('vector_chunk_tokens')} value={p.chunkTokens} disabled={disabled} onChange={e => change('chunkTokens', Number(e.target.value))}/>
      <TextField size="small" type="number" label={t('vector_overlap_tokens')} value={p.overlapTokens} disabled={disabled} onChange={e => change('overlapTokens', Number(e.target.value))}/>
      <TextField size="small" type="number" label={t('vector_batch_size')} value={p.batchSize} disabled={disabled} onChange={e => change('batchSize', Number(e.target.value))}/>
    </Box>}
  </Box>;
}
