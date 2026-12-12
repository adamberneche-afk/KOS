'use strict';
// tools/notebook-docs/Publish.gs overwrites one standing Google Doc per
// notebook source. Pins, against stubbed Drive, Docs and Properties services:
// a Doc is created once and then overwritten by its recorded ID; an
// unchanged source is skipped; a source over the Doc cap is never written;
// a failed check leaves the source stale so the next run retries it; two
// Docs with one name stop the run; a trashed or deleted Doc is replaced;
// conflict copies are not sources; a large source late in a run waits;
// nothing is ever deleted; and the builders' --out option writes and checks
// another folder.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const SRC = fs.readFileSync(path.join(ROOT, 'tools', 'notebook-docs', 'Publish.gs'), 'utf8');

function world(opts) {
  const o = opts || {};
  const props = {};
  const docs = {};          // id -> { name, text, folder, trashed }
  const files = [];         // source files in the source folder
  const log = [];
  let nextId = 1;
  const counters = { created: 0, deleted: 0 };

  function docObj(id) {
    return {
      getId: () => id,
      getUrl: () => 'https://docs.google.com/document/d/' + id,
      getBody: () => ({
        setText: (t) => { docs[id].text = t; },
        editAsText: () => ({ appendText: (t) => { docs[id].text += t; } }),
        getText: () => (o.corrupt ? docs[id].text.slice(0, -50) : docs[id].text),
      }),
      saveAndClose: () => {},
    };
  }
  const iter = (arr) => { let i = 0; return { hasNext: () => i < arr.length, next: () => arr[i++] }; };
  const sandbox = {
    Logger: { log: (s) => log.push(s) },
    PropertiesService: { getScriptProperties: () => ({
      getProperty: (k) => (k in props ? props[k] : null),
      setProperty: (k, v) => { props[k] = v; },
      getKeys: () => Object.keys(props),
    }) },
    MimeType: { GOOGLE_DOCS: 'application/vnd.google-apps.document' },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
      computeDigest: (alg, text) => Array.from(crypto.createHash('sha256').update(text, 'utf8').digest()).map((b) => (b > 127 ? b - 256 : b)),
    },
    DocumentApp: {
      create: (name) => { const id = 'doc' + (nextId++); docs[id] = { name, text: '', folder: null }; counters.created++; return docObj(id); },
      openById: (id) => { if (!docs[id]) throw new Error('no such Doc ' + id); return docObj(id); },
    },
    DriveApp: {
      getFolderById: (id) => ({
        getFiles: () => iter(id === 'SRC' ? files : []),
        getFilesByName: (name) => iter(Object.keys(docs).filter((k) => docs[k].name === name && docs[k].folder === id)
          .map((k) => ({ getId: () => k, getMimeType: () => 'application/vnd.google-apps.document', isTrashed: () => !!docs[k].trashed }))),
      }),
      getFileById: (id) => {
        if (!docs[id]) throw new Error('no such file ' + id);
        return { moveTo: (folder) => { docs[id].folder = 'DOCS'; }, isTrashed: () => !!docs[id].trashed };
      },
    },
  };
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox);
  const api = {
    sandbox, props, docs, files, log, counters,
    setSource(name, text) {
      const i = files.findIndex((f) => f.getName() === name);
      const f = { getName: () => name, getSize: () => Buffer.byteLength(text), getBlob: () => ({ getDataAsString: () => text }) };
      if (i === -1) files.push(f); else files[i] = f;
    },
    run(fn, ...args) {
      const out = vm.runInContext('(' + fn + ')', sandbox).apply(null, args);
      return out === undefined ? out : JSON.parse(JSON.stringify(out));   // plain objects, not the sandbox's
    },
  };
  api.run('configure', 'SRC', 'DOCS');
  return api;
}

test('the first run creates one Doc per source and records its ID', () => {
  const w = world();
  w.setSource('KOS_CONTEXT_00_GUIDE.md', 'guide text\n');
  w.setSource('KOS_CODE_TOOLS.md', 'tools text\n');
  w.setSource('README.md', 'not a source');
  const r = w.run('publishAll');
  assert.deepEqual(r.map((x) => x.action).sort(), ['written', 'written']);
  assert.equal(w.counters.created, 2);
  assert.deepEqual(Object.values(w.docs).map((d) => d.name).sort(), ['KOS_CODE_TOOLS', 'KOS_CONTEXT_00_GUIDE']);
});

test('a second run with nothing changed writes nothing', () => {
  const w = world();
  w.setSource('KOS_CONTEXT_00_GUIDE.md', 'guide text\n');
  w.run('publishAll');
  const before = JSON.stringify(w.docs);
  const r = w.run('publishAll');
  assert.equal(r[0].action, 'skip');
  assert.equal(JSON.stringify(w.docs), before);
});

test('a changed source overwrites the same Doc by its ID and never creates another', () => {
  const w = world();
  w.setSource('KOS_CONTEXT_00_GUIDE.md', 'first\n');
  w.run('publishAll');
  const id = Object.keys(w.docs)[0];
  w.setSource('KOS_CONTEXT_00_GUIDE.md', 'second, longer\n');
  const r = w.run('publishAll');
  assert.equal(r[0].action, 'written');
  assert.deepEqual(Object.keys(w.docs), [id]);
  assert.equal(w.docs[id].text, 'second, longer\n');
  assert.equal(w.counters.created, 1);
});

test('a large source is written in chunks and arrives whole', () => {
  const w = world();
  const big = ('line of text that repeats\n').repeat(12000);   // ~300k characters
  w.setSource('KOS_CONTEXT_SYSTEMS.md', big);
  const r = w.run('publishAll');
  assert.equal(r[0].action, 'written');
  assert.equal(Object.values(w.docs)[0].text, big);
});

test('a source over the Doc cap is never written, and says so', () => {
  const w = world();
  w.setSource('KOS_CODE_CAS_CCPS_SOURCE_D.md', 'x'.repeat(1000001));
  const r = w.run('publishAll');
  assert.equal(r[0].action, 'too-large');
  assert.equal(w.counters.created, 0);
  assert.match(r[0].why, /split the source/);
});

test('a failed check records nothing, so the next run tries again', () => {
  const bad = world({ corrupt: true });
  bad.setSource('KOS_CONTEXT_00_GUIDE.md', 'z'.repeat(5000));
  const r = bad.run('publishAll');
  assert.equal(r[0].action, 'failed');
  assert.equal(Object.keys(bad.props).filter((k) => k.startsWith('ND_STATE:')).length, 0);
});

test('an existing Doc with the name is adopted; two with the name stop the run', () => {
  const one = world();
  one.docs.pre = { name: 'KOS_CONTEXT_00_GUIDE', text: 'old', folder: 'DOCS' };
  one.setSource('KOS_CONTEXT_00_GUIDE.md', 'new\n');
  assert.equal(one.run('publishAll')[0].action, 'written');
  assert.equal(one.counters.created, 0);
  assert.equal(one.docs.pre.text, 'new\n');

  const two = world();
  two.docs.a = { name: 'KOS_CONTEXT_00_GUIDE', text: '', folder: 'DOCS' };
  two.docs.b = { name: 'KOS_CONTEXT_00_GUIDE', text: '', folder: 'DOCS' };
  two.setSource('KOS_CONTEXT_00_GUIDE.md', 'new\n');
  const r = two.run('publishAll');
  assert.equal(r[0].action, 'failed');
  assert.match(r[0].why, /2 Docs named/);
});

test('a source that goes away leaves its Doc alone and shows in status', () => {
  const w = world();
  w.setSource('KOS_CONTEXT_00_GUIDE.md', 'hello\n');
  w.run('publishAll');
  w.files.length = 0;
  const lines = w.run('status');
  assert.ok(lines.some((l) => /KOS_CONTEXT_00_GUIDE.*source file missing/.test(l)));
  assert.equal(Object.keys(w.docs).length, 1);
  assert.equal(w.counters.deleted, 0);
});

test('a recorded Doc that was trashed or deleted is replaced, not written into or failed forever', () => {
  const w = world();
  w.setSource('KOS_CONTEXT_00_GUIDE.md', 'one\n');
  w.run('publishAll');
  const first = JSON.parse(w.props['ND_STATE:KOS_CONTEXT_00_GUIDE']).docId;
  w.docs[first].trashed = true;
  w.setSource('KOS_CONTEXT_00_GUIDE.md', 'two\n');
  assert.equal(w.run('publishAll')[0].action, 'written');
  const second = JSON.parse(w.props['ND_STATE:KOS_CONTEXT_00_GUIDE']).docId;
  assert.notEqual(second, first);
  assert.equal(w.docs[first].text, 'one\n', 'the trashed Doc is left as it was');
  delete w.docs[second];
  w.setSource('KOS_CONTEXT_00_GUIDE.md', 'three\n');
  assert.equal(w.run('publishAll')[0].action, 'written', 'a deleted Doc is replaced too');
});

test('a Drive for desktop conflict copy is not a source; a large source late in a run waits', () => {
  const w = world();
  assert.equal(w.run('ndIsSource_', 'KOS_CONTEXT_00_GUIDE.md'), true);
  assert.equal(w.run('ndIsSource_', 'KOS_CONTEXT_00_GUIDE (1).md'), false);
  assert.equal(w.run('ndIsSource_', 'NOTES.md'), false);
  assert.equal(w.run('ndShouldDefer_', 1000, 5e6), '', 'early: even a large one goes');
  assert.match(w.run('ndShouldDefer_', 200000, 400000), /large, and late/);
  assert.equal(w.run('ndShouldDefer_', 200000, 1000), '', 'a small one still fits');
  assert.match(w.run('ndShouldDefer_', 280000, 10), /out of time/);
});

test('the script holds no delete or trash call', () => {
  assert.doesNotMatch(SRC, /\.setTrashed\(|\.deleteFile|Drive\.Files\.(remove|trash)|\.removeFile\(/);
});

test('the codebase builder writes and checks another folder with --out, and its stale hint keeps --out', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nbcode-'));
  const run = (args) => execFileSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  run(['tools/notebook-codebase/build.js', '--out', dir]);
  const names = fs.readdirSync(dir).filter((f) => /^KOS_CODE_.*\.md$/.test(f));
  assert.ok(names.length >= 10, 'wrote the code sources');
  fs.appendFileSync(path.join(dir, names[0]), 'drift\n');
  assert.throws(() => run(['tools/notebook-codebase/build.js', '--out', dir, '--check']),
    (e) => /stale: /.test(String(e.stdout)) && /--out/.test(String(e.stdout) + String(e.stderr)));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the context builder writes and checks another folder with --out', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nbout-'));
  const run = (args) => execFileSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8' });
  run(['tools/notebook-context/build.js', '--out', dir]);
  const names = fs.readdirSync(dir).filter((f) => /^KOS_CONTEXT_.*\.md$/.test(f));
  assert.ok(names.length >= 6, 'wrote the context sources');
  assert.match(run(['tools/notebook-context/build.js', '--out=' + dir, '--check']), /All sources current/);
  fs.appendFileSync(path.join(dir, names[0]), 'drift\n');
  assert.throws(() => run(['tools/notebook-context/build.js', '--out', dir, '--check']), (e) => /stale: .*\/?KOS_CONTEXT_/.test(String(e.stdout)));
  assert.throws(() => run(['tools/notebook-context/build.js', '--out']), /--out needs a folder/);
  fs.rmSync(dir, { recursive: true, force: true });
});
