// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0
'use strict';
function parseMode(argv = []) {
    if (argv.includes('--vector-api'))
        throw new Error('The vector API mode has been retired.');
    const batch = argv.includes('--vector-batch');
    if (!batch)
        return { mode: 'gui' };
    const result = { mode: 'batch' };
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
