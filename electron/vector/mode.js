// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0
'use strict';
function parseMode(argv = []) {
    const batch = argv.includes('--vector-batch'), api = argv.includes('--vector-api');
    if (batch && api)
        throw new Error('Choose one vector runtime mode.');
    if (!batch && !api)
        return { mode: 'gui' };
    const result = { mode: batch ? 'batch' : 'api' };
    for (let i = 0; i < argv.length; i++) {
        if (argv[i] === '--job') {
            if (!argv[i + 1] || argv[i + 1].startsWith('--'))
                throw new Error('Provide a vector job file.');
            result.jobFile = argv[++i];
        }
        if (argv[i] === '--resume')
            result.resume = true;
    }
    if (batch && !result.jobFile)
        throw new Error('Batch mode requires --job FILE.');
    return result;
}
module.exports = { parseMode };
