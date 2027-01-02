'use strict';
// Tests for the run record (shared/run-record/run-record.js, as CAS's
// 00r_RunRecord.js carries it with its roster screen: what each check, report
// and preview logged, kept in the month's "KOS run results" Doc) and for
// tools/run-record/wrap.js, which puts a function through it.
//
// Recording needs Logger.getLog(), which the shared sandbox's Logger doesn't
// have (so every other test runs unrecorded). Here Logger, console, DriveApp,
// DocumentApp and the roster sheet are small fakes.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');
const { wrap, unwrap, HEADER, WRAPPED } = require('../../tools/run-record/wrap.js');
const { evaluateRunRecord } = require('../../tools/gas-lint/check.js');

const S = (f) => path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', f);
const FILES = [S('00_SharedConfig.js'), S('00r_RunRecord.js')];
const EXPOSE = ['runRecorded_', 'runRecordScreen_', 'runRecordRoster_', 'RUN_RECORD_MAX_LINES'];

function makeFakes(roster) {
  const log = [];
  const Logger = {
    log: (m) => { log.push('[26-12-21 10:05:01:123 EST] ' + m); },
    getLog: () => log.map((l) => l + '\n').join(''),
  };
  const docs = new Map();
  const folders = [];
  let nextId = 1;
  const para = (text) => ({ text, heading: null, italic: false,
    setText(t) { this.text = t; return this; },
    setHeading(h) { this.heading = h; return this; },
    setItalic(b) { this.italic = b; return this; } });
  const iter = (list) => { let i = 0; return { hasNext: () => i < list.length, next: () => list[i++] }; };
  const DocumentApp = {
    ParagraphHeading: { TITLE: 'TITLE', HEADING3: 'HEADING3' },
    create(title) {
      const id = 'doc' + nextId++;
      const paras = [para('')];
      const doc = { title, id, paras, getId: () => id,
        getBody: () => ({ getChild: (i) => ({ asParagraph: () => paras[i] }), appendParagraph: (t) => { const p = para(t); paras.push(p); return p; } }) };
      docs.set(id, doc);
      return doc;
    },
    openById(id) { if (!docs.has(id)) throw new Error('no doc ' + id); return docs.get(id); },
  };
  // Drive's search, for the two things the record asks of it: the exact title,
  // and (only when asked) not in the trash and owned by this account.
  const matches = (q, title, x) => q.includes("title = '" + title + "'") &&
    !(x.trashed && q.includes('trashed = false')) && !(x.shared && q.includes("'me' in owners"));
  const DriveApp = {
    searchFolders: (q) => iter(folders.filter((f) => matches(q, f.name, f))),
    createFolder(name) {
      const files = [];
      const f = { name, files, searchFiles: (q) => iter(files.filter((d) => matches(q, d.title, d)).map((d) => ({ getId: () => d.id }))) };
      folders.push(f);
      return f;
    },
    getFileById: (id) => ({ moveTo: (folder) => folder.files.push(docs.get(id)) }),
  };
  const sheet = {
    getLastRow: () => roster.length + 1,
    getRange: (r, c, n) => ({ getValues: () => roster.slice(0, n).map((name) => [name]) }),
  };
  const SpreadsheetApp = { openById: () => ({ getSheetByName: () => sheet }) };
  const printed = [];
  const console = { log: (m) => printed.push(m), info: (m) => printed.push(m), warn: (m) => printed.push(m), error: (m) => printed.push(m) };
  return { log, docs, folders, printed, globals: { Logger, DocumentApp, DriveApp, SpreadsheetApp, console } };
}

function loadWith(f) {
  const { exported, sandbox } = loadGasFiles(FILES, EXPOSE, f.globals);
  sandbox.PropertiesService.getScriptProperties().setProperty('CENTRAL_LEDGER_SS_ID', 'ledger');
  return { ...f, rr: exported, L: f.globals.Logger, sandbox };
}

function load(roster = ['Avery Lee-Smith']) {
  return loadWith(makeFakes(roster));
}

// The entries in the one Doc: { heading, text, note }.
function entries(docs) {
  const all = [...docs.values()];
  assert.equal(all.length, 1, 'one Doc');
  const out = [];
  for (const p of all[0].paras) {
    if (p.heading === 'HEADING3') out.push({ heading: p.text, text: null, note: '' });
    else if (out.length && out[out.length - 1].text === null) out[out.length - 1].text = p.text;
    else if (out.length && p.italic) out[out.length - 1].note = p.text;
  }
  return out;
}

test('the screen leaves out a line naming a student or carrying an ID, and counts it', () => {
  const { rr } = load();
  const names = rr.runRecordRoster_(['Avery Lee-Smith']);
  const r = rr.runRecordScreen_([
    'checked 42 rows; 3 problems',
    'row 7: Avery has no workspace',
    'sent to someone@example.org',
    'config VDOE-AB12CD-2026 missing',
    'student 1234567 skipped',
    'doc 1aB2cD3eF4gH5iJ6kL7mN8oP9qR0sT is gone',
    'dates 2026-12-21 and 12/21/2026 are fine',
  ], { roster: names });
  assert.deepEqual(r.kept, ['checked 42 rows; 3 problems', 'dates 2026-12-21 and 12/21/2026 are fine']);
  assert.equal(r.left, 5);
});

// The audit's finding 5 (12-23): a name in capitals, a short one and half of a
// hyphenated one got through, since a word had to match as typed. Made-up names.
test('a name is found however a line writes it', () => {
  const { rr } = load();
  const roster = rr.runRecordRoster_(['Avery Lee-Smith', 'Jo Nguyễn', 'Ty O\'Brien', 'Zoë Muñoz Jr', 'quinn harlow', 'Will Park III']);
  const left = (line) => rr.runRecordScreen_([line], { roster }).left === 1;
  for (const line of [
    'row 7: AVERY LEE-SMITH', 'row 7: AVERY', 'Avery\'s doc', 'Avery’s doc', 'for Smith', 'Lee has none', 'LeeSmith', 'Avery_Lee',
    'row 2: Jo', 'JO', 'Nguyen, Jo', 'NGUYỄN', 'O’Brien', 'OBrien', 'BRIEN', 'Zoe', 'MUNOZ', 'Mun\u0303oz',
    'quinn has no doc', 'Quinn', 'HARLOW', 'Will has no doc',
    'avery lee-smith', 'smith, avery', '{"student":"jo nguyen"}', 'avery smith',
  ]) assert.ok(left(line), line);
  // Words that only look like one are kept, so the entry still says something.
  for (const line of [
    'it will run tonight', 'park the row', '3 rows for Marketing II', 'joined 4 tabs', 'Jobs: 3', 'Averys Tab', 'a lee side', 'J. K. rows 2', 'don\'t mark row 3',
  ]) assert.ok(!left(line), line);
});

test('a recorded run writes one entry: the heading, what it logged, and what was left out', () => {
  const { rr, docs, folders, L } = load();
  const value = rr.runRecorded_('previewThing', function (a, b) {
    L.log('[X] previewThing: ' + (a + b) + ' rows would change');
    L.log('[X] row 3: Avery is new');
    return { n: a + b };
  }, null, [2, 3]);
  assert.equal(value.n, 5, 'the function\'s own value comes back');
  assert.equal(folders.length, 1);
  assert.equal(folders[0].name, 'KOS run results');
  const doc = [...docs.values()][0];
  assert.match(doc.title, /^KOS run results — \d{4}-\d{2}$/);
  assert.equal(doc.paras[0].heading, 'TITLE');
  const [e] = entries(docs);
  assert.match(e.heading, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2} · previewThing\(\) · \d+ s$/);
  assert.equal(e.text, '[X] previewThing: 5 rows would change', 'the log prefix is stripped');
  assert.equal(e.note, '1 line left out: they may name a person or carry an ID (the editor\'s log has them).');
});

test('without a roster, a capitalized word the code never uses is taken for a name', () => {
  const { rr } = load();
  const known = new Set(['Turnstile', 'Row', 'Studio', 'PENDING', 'FLOW']);
  const r = rr.runRecordScreen_([
    '[Turnstile] Row 4 released to Studio',
    '[Turnstile] Row 5 PENDING FLOW',
    '[Turnstile] Row 6: Jordan asked about grades',
    '[Turnstile] Row 7: Óscar asked', '[Turnstile] Row 8: JO asked',
    'all lower case words pass',
  ], { known });
  assert.deepEqual(r.kept, ['[Turnstile] Row 4 released to Studio', '[Turnstile] Row 5 PENDING FLOW', 'all lower case words pass']);
  assert.equal(r.left, 3);
  assert.throws(() => rr.runRecordScreen_(['x'], {}), /no name screen/);
});

test('what console prints is recorded with what Logger logs, and console is put back', () => {
  const f = makeFakes([]);
  const { rr, L } = loadWith(f);
  const con = f.globals.console;
  const before = con.log;
  rr.runRecorded_('checkMixed', function () {
    L.log('from Logger');
    con.log('[Studio] 3 rows', { n: 3 });
    con.warn('a warning');
  }, null, []);
  assert.equal(con.log, before, 'console.log restored');
  assert.deepEqual(f.printed.slice(0, 2), ['[Studio] 3 rows', 'a warning'], 'console still prints');
  assert.equal(entries(f.docs)[0].text, 'from Logger\n[Studio] 3 rows {"n":3}\na warning');
});

test('where Logger.log can\'t be tapped, its lines are read back from Logger.getLog()', () => {
  const f = makeFakes([]);
  Object.freeze(f.globals.Logger);
  const { rr, L } = loadWith(f);
  rr.runRecorded_('checkFrozen', function () { L.log('read back'); f.globals.console.log('printed'); }, null, []);
  assert.equal(entries(f.docs)[0].text, 'read back\nprinted', 'the editor log\'s prefix is stripped');
});

test('only the outermost recorded run writes', () => {
  const { rr, docs, L } = load();
  rr.runRecorded_('checkOuter', function () {
    L.log('outer starts');
    rr.runRecorded_('checkInner', function () { L.log('inner'); }, null, []);
    L.log('outer ends');
  }, null, []);
  const all = entries(docs);
  assert.equal(all.length, 1);
  assert.match(all[0].heading, /checkOuter\(\)/);
  assert.equal(all[0].text, 'outer starts\ninner\nouter ends');
});

test('a run that throws is recorded as stopped, and the error still reaches the caller', () => {
  const { rr, docs, L } = load();
  assert.throws(() => rr.runRecorded_('reportBroken', function () {
    L.log('read 10 rows');
    throw new Error('the tab is missing');
  }, null, []), /the tab is missing/);
  const [e] = entries(docs);
  assert.match(e.heading, / · stopped with an error$/);
  assert.equal(e.text, 'read 10 rows\nStopped with an error: the tab is missing');
  // The depth counter came back down: the next run writes.
  rr.runRecorded_('reportNext', function () { L.log('ok'); }, null, []);
  assert.equal(entries(docs).length, 2);
});

test('the same output from the same function is written once; a change is written again', () => {
  const { rr, docs, L } = load();
  let n = 1;
  const fn = function () { L.log('found ' + n); };
  rr.runRecorded_('checkSame', fn, null, []);
  // Logger.getLog() grows across an execution; each run records only its own lines.
  rr.runRecorded_('checkSame', fn, null, []);
  assert.equal(entries(docs).length, 1);
  n = 2;
  rr.runRecorded_('checkSame', fn, null, []);
  const all = entries(docs);
  assert.equal(all.length, 2);
  assert.equal(all[1].text, 'found 2');
});

test('a long log is cut at RUN_RECORD_MAX_LINES and the rest counted', () => {
  const { rr, docs, L } = load();
  const max = rr.RUN_RECORD_MAX_LINES;
  rr.runRecorded_('reportLong', function () { for (let i = 0; i < max + 3; i++) L.log('line ' + i); }, null, []);
  const [e] = entries(docs);
  assert.equal(e.text.split('\n').length, max);
  assert.equal(e.note, '3 more lines in the editor\'s log.');
});

test('a folder or Doc of the same name that is someone else\'s, or in the trash, is never written to', () => {
  const f = makeFakes([]);
  const theirs = f.globals.DriveApp.createFolder('KOS run results');
  theirs.shared = true;
  const trashed = f.globals.DriveApp.createFolder('KOS run results');
  trashed.trashed = true;
  const own = f.globals.DriveApp.createFolder('KOS run results');
  const month = new Date().toISOString().slice(0, 7);
  const planted = f.globals.DocumentApp.create('KOS run results — ' + month);
  planted.shared = true;
  own.files.push(planted);
  const { rr, L } = loadWith(f);
  rr.runRecorded_('checkThing', function () { L.log('all well'); }, null, []);
  assert.equal(theirs.files.length + trashed.files.length, 0);
  assert.equal(planted.paras.length, 1, 'the planted Doc is as it was');
  assert.equal(own.files.length, 2, 'a new Doc, in the account\'s own folder');
  assert.ok(own.files[1].paras.some((p) => p.text === 'all well'));
});

test('without Logger.getLog nothing is written and the function runs as before', () => {
  const f = makeFakes([]);
  f.globals.Logger = { log: () => {} };
  const { rr } = loadWith(f);
  assert.equal(rr.runRecorded_('checkQuiet', function (x) { return x * 2; }, null, [21]), 42);
  assert.equal(f.docs.size, 0);
});

test('a recording problem is logged and never stops the run', () => {
  const f = makeFakes([]);
  f.globals.DriveApp.searchFolders = () => { throw new Error('Drive is down'); };
  const { rr } = loadWith(f);
  assert.equal(rr.runRecorded_('checkFine', function () { f.globals.Logger.log('ok'); return 'done'; }, null, []), 'done');
  assert.ok(f.log.some((l) => /\[RUN RECORD\] checkFine was not recorded: Drive is down/.test(l)));
});

test('a Ledger tab that is missing writes nothing; one with no students yet writes', () => {
  const gone = makeFakes([]);
  gone.globals.SpreadsheetApp.openById = () => ({ getSheetByName: () => null });
  const a = loadWith(gone);
  a.rr.runRecorded_('checkNoTab', function () { a.L.log('ok'); }, null, []);
  assert.equal(gone.docs.size, 0);
  assert.ok(gone.log.some((l) => /checkNoTab was not recorded: no Ledger tab/.test(l)));
  const b = load([]);
  b.rr.runRecorded_('checkNewTeacher', function () { b.L.log('ok'); }, null, []);
  assert.equal(entries(b.docs)[0].text, 'ok');
});

test('when the roster can\'t be read, nothing is written: a name could not be screened out', () => {
  const f = makeFakes([]);
  const { exported } = loadGasFiles(FILES, EXPOSE, f.globals); // no CENTRAL_LEDGER_SS_ID
  assert.equal(exported.runRecorded_('checkNoRoster', function () { f.globals.Logger.log('ok'); return 1; }, null, []), 1);
  assert.equal(f.docs.size, 0);
  assert.ok(f.log.some((l) => /\[RUN RECORD\] checkNoRoster was not recorded/.test(l)));
});

// ── tools/run-record/wrap.js ─────────────────────────────────────────────────

const SOURCE = [
  '// A check.',
  'function checkThing(a, b) {',
  '  return a + b;',
  '}',
  'function previewOne() { return one_(true); }',
  'function reportSkipped() {',
  '}',
  'function helper_() {}',
  'function checkThingRecorded_() {}',
].join('\n');

test('wrap converts each check/report/preview, leaves the body as it was, and unwrap undoes it', () => {
  const r = wrap(SOURCE, { reportSkipped: 'why' });
  assert.deepEqual(r.names, ['checkThing', 'previewOne']);
  const lines = r.text.split('\n');
  assert.equal(lines[1], 'function checkThing(a, b) { return runRecorded_("checkThing", checkThingRecorded_, this, arguments); }');
  assert.equal(lines[2], 'function checkThingRecorded_(a, b) {');
  assert.equal(lines[3], '  return a + b;');
  assert.equal(lines[6], 'function previewOneRecorded_() { return one_(true); }');
  assert.ok(WRAPPED.test(lines[1]) && WRAPPED.test(lines[5]));
  assert.equal(wrap(r.text, { reportSkipped: 'why' }).names.length, 0, 'a second run changes nothing');
  assert.equal(unwrap(r.text), SOURCE);
  assert.ok(!HEADER.test('function checkThingRecorded_() {'), 'a body is never itself wrapped');
});

test('a wrapped function behaves as the original, this and arguments included', () => {
  const r = wrap('function checkSum(a, b) {\n  return (this && this.k || 0) + a + b + arguments.length;\n}', {});
  const runRecorded_ = (name, fn, self, args) => fn.apply(self, args);
  // eslint-disable-next-line no-new-func
  const checkSum = new Function('runRecorded_', r.text + '\nreturn checkSum;')(runRecorded_);
  assert.equal(checkSum.call({ k: 10 }, 1, 2), 15);
});

// ── gas-lint's run-record check ──────────────────────────────────────────────

test('the lint check finds an unrecorded function and a stale exception', () => {
  const wrapped = wrap(SOURCE, { reportSkipped: 'why' }).text;
  const ok = evaluateRunRecord([{ path: 'a.js', src: wrapped }], { reportSkipped: 'why', _comment: 'x' });
  assert.deepEqual(ok, { unrecorded: [], staleExcept: [] });
  const bad = evaluateRunRecord([{ path: 'a.js', src: SOURCE }], { reportGone: 'why' });
  assert.deepEqual(bad.unrecorded.map((u) => u.name + ':' + u.line), ['checkThing:2', 'previewOne:5', 'reportSkipped:6']);
  assert.deepEqual(bad.staleExcept, ['reportGone']);
});
