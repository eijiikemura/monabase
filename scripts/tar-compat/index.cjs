// Copyright 2026 eiji ikemura
// SPDX-License-Identifier: Apache-2.0

const { Readable, Writable } = require('node:stream');
const upstream = require('tar-v8');

// Adapt only the command/stream boundary. All archive parsing and containment checks stay upstream.
function command(name, options = {}, files = [], callback) {
  if (typeof files === 'function') { callback = files; files = []; }
  const { sync, ...settings } = options;
  if (sync) {
    if (callback) throw new TypeError('Synchronous tar commands do not accept callbacks.');
    return upstream[name + 'Sync'](settings, files);
  }
  const result = upstream[name](settings, files);
  if (callback) {
    if (!settings.file && !settings.f && name === 'create') throw new TypeError('A tar callback requires an output file.');
    Promise.resolve(result).then(() => callback(), error => callback(error));
    return;
  }
  return result;
}
function create(options = {}, files = [], callback) {
  const result = command('create', options, files, callback);
  if (options.file || options.f || typeof files === 'function' || callback) return result;
  return options.sync ? Readable.from(result, { objectMode: false }) : Readable.fromWeb(result);
}
function extract(options = {}, files = [], callback) {
  if (options.file || options.f || options.input || options.sync) return command('extract', options, files, callback);
  if (typeof files === 'function' || callback) throw new TypeError('Streaming tar extraction uses stream completion, not callbacks.');
  const input = new TransformStream(), writer = input.writable.getWriter();
  let completion;
  const sink = new Writable({
    write(chunk, _encoding, done) { writer.write(chunk).then(() => done(), done); },
    final(done) { writer.close().then(() => completion).then(() => done(), done); },
    destroy(error, done) {
      if (error) void writer.abort(error).catch(() => {});
      done(error);
    }
  });
  completion = Promise.resolve().then(() => upstream.extract({ ...options, input: input.readable }, files));
  // Propagate parse/filesystem errors to Node's pipeline, even before its input has ended.
  completion.catch(error => sink.destroy(error));
  return sink;
}
const list = (options, files, callback) => command('list', options, files, callback);
const replace = (options, files, callback) => command('replace', options, files, callback);
const update = (options, files, callback) => command('update', options, files, callback);
module.exports = { ...upstream, create, c: create, extract, x: extract, list, t: list, replace, r: replace, update, u: update };
