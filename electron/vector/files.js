// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0
'use strict';
const { fail, hash } = require('./profile');
function csv(text) {
    const rows = [];
    let row = [], field = '', quoted = false, closed = false;
    for (let i = 0; i <= text.length; i++) {
        const c = text[i];
        if (quoted) {
            if (c === undefined)
                fail('Unclosed CSV quote.');
            if (c === '"') {
                if (text[i + 1] === '"') {
                    field += '"';
                    i++;
                }
                else {
                    quoted = false;
                    closed = true;
                }
            }
            else
                field += c;
            continue;
        }
        if (c === '"') {
            if (field || closed)
                fail('Unexpected CSV quote.');
            quoted = true;
            continue;
        }
        if (c === ',' || c === '\r' || c === '\n' || c === undefined) {
            row.push(field);
            field = '';
            closed = false;
            if (c !== ',') {
                if (row.some(s => s !== ''))
                    rows.push(row);
                row = [];
                if (c === '\r' && text[i + 1] === '\n')
                    i++;
            }
            continue;
        }
        if (closed)
            fail('Unexpected content after a CSV quote.');
        field += c;
    }
    const header = rows.shift();
    if (!header || new Set(header).size !== header.length || header.some(s => !s))
        fail('CSV requires unique nonempty column names.');
    if (rows.some(r => r.length !== header.length))
        fail('CSV row lengths must match the header.');
    return rows.map(r => Object.fromEntries(header.map((h, i) => [h, r[i]])));
}
function records(text, format, source) {
    if (typeof text !== 'string' || Buffer.byteLength(text) > 2 * 1024 * 1024)
        fail('Source files must be at most 2 MiB.');
    text = text.replace(/^\uFEFF/, '');
    let values;
    if (format === 'json')
        values = JSON.parse(text);
    else if (format === 'csv')
        values = csv(text);
    else if (format === 'text')
        values = text.split(/\r?\n/).filter(s => s.trim()).map((s, i) => ({ [source.idColumn]: String(i + 1), [source.textColumns[0]]: s }));
    else
        fail('Choose CSV, JSON or text.');
    if (!Array.isArray(values) || values.length > 100000)
        fail('Source data must be a bounded array of records.');
    const seen = new Set();
    const result = values.map(row => {
        if (!row || typeof row !== 'object' || Array.isArray(row))
            fail('Expected source records.');
        const id = row[source.idColumn];
        if (!['string', 'number'].includes(typeof id) || !String(id) || String(id).length > 2000 || typeof id === 'number' && !Number.isFinite(id))
            fail('Source records need finite, nonempty text/numeric keys.');
        if (seen.has(String(id)))
            fail('Source keys must be unique.');
        seen.add(String(id));
        const content = source.textColumns.map(k => { const v = row[k]; if (v === null || v === undefined)
            return ''; if (!['string', 'number', 'boolean'].includes(typeof v))
            fail('Source text columns require scalar values.'); return String(v); }).join('\n\n');
        return { id, text: content, textHash: hash(content) };
    });
    return result.sort((a, b) => String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0);
}
module.exports = { csv, records };
