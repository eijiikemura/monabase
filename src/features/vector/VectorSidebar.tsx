// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0
import { navigateSidebar } from '@/features/objects/sidebarNavigation';
import { useEffect, useState } from 'react';
import { Alert, Box, Button, Collapse, List, ListItemButton, ListItemText } from '@mui/material';
import ExpandMore from '@mui/icons-material/ExpandMore';
import ChevronRight from '@mui/icons-material/ChevronRight';
import { useTranslation } from 'react-i18next';
import type { VectorTarget } from '@/shared/types/vectorTypes';
import { openVectorTarget, vectorCall } from './vectorClient';
export default function VectorSidebar({ schema }: {
    schema: string;
}) {
    const { t } = useTranslation(), [supported, setSupported] = useState(false), [open, setOpen] = useState(false), [rows, setRows] = useState<VectorTarget[]>([]), [page, setPage] = useState(0), [error, setError] = useState(''), [busy, setBusy] = useState(false);
    useEffect(() => { let live = true; void vectorCall('capabilities', {}).then(r => { if (live)
        setSupported(r.supported); }).catch(() => { }); return () => { live = false; }; }, []);
    useEffect(() => { if (!open)
        return; let live = true; setBusy(true); void vectorCall('columns', { schema, offset: page * 100 }).then(r => { if (live) {
        setRows(r);
        setError('');
    } }).catch(e => { if (live)
        setError(String(e.message)); }).finally(() => { if (live)
        setBusy(false); }); return () => { live = false; }; }, [open, schema, page]);
    if (!supported)
        return null;
    return <><ListItemButton data-sidebar-row data-sidebar-level={2} onKeyDown={navigateSidebar} aria-expanded={open} sx={{ pl: 4 }} onClick={() => setOpen(!open)}>{open ? <ExpandMore fontSize="small"/> : <ChevronRight fontSize="small"/>}<ListItemText primary={t('vector_columns')}/></ListItemButton><Collapse in={open} unmountOnExit><List dense disablePadding>{error && <Alert severity="error">{error}</Alert>}{rows.map(r => <ListItemButton data-sidebar-row data-sidebar-level={3} onKeyDown={navigateSidebar} key={r.table + '\0' + r.column} disabled={busy} sx={{ pl: 7 }} onDoubleClick={() => openVectorTarget(r)} onClick={() => openVectorTarget(r)}><ListItemText primary={r.table + '.' + r.column} secondary={r.dimensions ? String(r.dimensions) : undefined}/></ListItemButton>)}{!rows.length && !busy && <Box sx={{ pl: 7, fontSize: 12 }}>{t('vector_no_columns')}</Box>}<Box sx={{ pl: 5, display: 'flex' }}><Button disabled={busy || page === 0} onClick={() => setPage(page - 1)}>{t('previous')}</Button><Button disabled={busy || rows.length < 100} onClick={() => setPage(page + 1)}>{t('next')}</Button></Box></List></Collapse></>;
}
