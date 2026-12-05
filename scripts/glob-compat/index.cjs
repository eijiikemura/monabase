// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0

const upstream = require('glob-v14');

// Only the callback, promisify, sync and hasMagic APIs used by ASAR and rimraf
// are adapted. Traversal and ignore handling stay in the patched upstream code.
function optionsFor(options) {
  const platform = options?.platform || process.platform;
  return { posix: platform !== 'win32', windowsPathsNoEscape: platform === 'win32', ...options };
}

function glob(pattern, options, callback) {
  if (typeof options === 'function') {
    callback = options;
    options = undefined;
  }
  const result = upstream.glob(pattern, optionsFor(options));
  if (typeof callback === 'function') {
    result.then(files => callback(null, files), error => callback(error));
    return undefined;
  }
  return result;
}

function sync(pattern, options) {
  return upstream.globSync(pattern, optionsFor(options));
}

function hasMagic(pattern, options) {
  return upstream.hasMagic(pattern, optionsFor(options));
}

module.exports = Object.assign(glob, upstream, { glob, sync, globSync: sync, hasMagic });
