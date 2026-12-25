'use strict';
// An install's nightly check of the central library (98_KosLibrary.js), the
// Ledger's side, and the Teacher Dashboard's update notice (98b). Pins: with
// no library ID built in (the operator's own Ledger, and every install made
// before there was one) nothing is read, written or said; one good read a
// day, an hour between tries; one bad row and the whole last copy stays; the
// tab and the setting are written only when they change; a week without a read
// is one line of the overnight email; the notice shows for a newer release
// only, and goes by itself. The push that writes the sheet is tested against
// the same check in tests/tools/kos-library.test.js.

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const S = (f) => path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', f);
const TZ = 'America/New_York';
const NIGHT = new Date('2027-01-12T05:20:00Z'); // 12:20 a.m.
const later = (min) => new Date(NIGHT.getTime() + min * 60000);
const DAY = 24 * 60;
const fp = (t) => 'sha256:' + crypto.createHash('sha256').update(t, 'utf8').digest('hex');
/** A prompt's row as the push writes it: the fingerprint covers all of it. */
const prompt = (name, number, from, text) => ['prompt', name, number, from, fp([name, number, from, text].join('\n')), text];
const HEAD = ['part', 'name', 'number', 'from', 'fingerprint', 'text'];
const PROMPT = 'Read the student’s work.\nSay what is met — and what is next.';

const FILES = ['00_SharedConfig.js', '00c_CentralLedgerShared.js', '00d_TeacherDashboardShared.js', '00e_StudentDashboardShared.js',
  '00r_RunRecord.js', '00h_SharedConfigWrite.js', '15b_StudioFlowPrompts_Flow2_Revised.js', '40_FlowPrompts.js', '98_KosLibrary.js'];

/** The library's cells: release n, two prompts and a flow. */
const cells = (n = 2, note = 'Shorter feedback.', text = PROMPT) => [HEAD,
  ['about', '', '', '', '', 'KOS writes this sheet.'],
  ['release', 'KOS', n, '', '', note],
  prompt('FLOW_1', 1, 1, text),
  prompt('A_NEW_ONE', 3, 2, 'For newer code.'),
  ['flow', 'Flow 1', 1, '', 'sha256:' + 'a'.repeat(64), '']];

function ledger(o = {}) {
  const env = loadGasFiles(FILES.map(S), ['syncKosLibraryDaily_', 'kosLibraryProblem_', 'kosLibraryNews_']);
  // Apps Script takes a text without a charset for US-ASCII: a prompt's dashes would never match.
  const digest = env.sandbox.Utilities.computeDigest;
  env.sandbox.Utilities.computeDigest = (a, text, charset) => { assert.equal(charset, 'UTF_8'); return digest(a, text); };
  const app = env.sandbox.SpreadsheetApp;
  const ss = app.create('Central Ledger'), lib = app.create('KOS central library');
  const props = env.sandbox.PropertiesService.getScriptProperties();
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  props.setProperty('ADMIN_SS_ID', ss.getId());
  if (!o.operator) env.sandbox.INSTALL_VALUES = { KOS_LIBRARY_ID: lib.getId() };
  const opened = [], open = app.openById.bind(app);
  const w = Object.assign(env, { ss, lib, props, opened, down: false, said: [] });
  app.openById = (id) => { if (id === lib.getId()) { opened.push(id); if (w.down) throw new Error('You do not have permission to open that.'); } return open(id); };
  env.sandbox.console = { ...console, log() {}, error: (m) => w.said.push(m) };
  w.put = (rows) => { const sh = lib.getSheets()[0]; sh.getDataRange().clearContent(); sh.getRange(1, 1, rows.length, 6).setValues(rows); };
  w.run = (at = NIGHT) => env.exported.syncKosLibraryDaily_(at, TZ);
  w.copy = () => { const sh = ss.getSheetByName('KosLibrary'); return sh ? sh.getDataRange().getValues().map((r) => [...r]) : null; };
  w.setting = () => { const sh = ss.getSheetByName('_CONFIG'); return sh ? sh.getDataRange().getValues().filter((r) => r[0] === 'KOS_UPDATE').map((r) => r[1]) : []; };
  w.state = () => JSON.parse(props.getProperty('KOS_LIBRARY_STATE'));
  w.problem = (at) => env.exported.kosLibraryProblem_(at);
  w.put(cells());
  return w;
}

test('no library ID in the build: nothing is opened, written, recorded or said', () => {
  const w = ledger({ operator: true });
  assert.equal(w.run(), null);
  assert.equal(w.problem(later(30 * DAY)), '');
  assert.deepEqual([w.opened, w.copy(), w.setting(), w.said], [[], null, [], []]);
  assert.equal(w.props.getProperty('KOS_LIBRARY_STATE'), null);
});

test('a good read: the copy on its own tab, the newest release in the settings; once a day, the first run after midnight', () => {
  const w = ledger();
  assert.equal(w.run(), 'read');
  assert.deepEqual(w.copy().map((r) => r.map(String)), cells().map((r) => r.map(String)));
  assert.deepEqual(w.setting().map((v) => JSON.parse(v)), [{ n: 2, note: 'Shorter feedback.' }]);
  assert.deepEqual([w.run(later(10)), w.run(later(23 * 60))], [null, null]);
  assert.equal(w.opened.length, 1);
  assert.equal(w.run(later(23 * 60 + 50)), 'read', '12:10 the next night, though not 24 hours later');
  assert.equal(w.opened.length, 2);
  assert.equal(w.problem(later(20 * DAY)), '', 'the last read worked, so a quiet month (the job off, say) isn\'t the library\'s');
});

test('unchanged, the tab and the setting aren\'t written again; changed, the tab never has an empty moment', () => {
  const w = ledger();
  w.run();
  const sh = w.ss.getSheetByName('KosLibrary'), config = w.ss.getSheetByName('_CONFIG');
  const writes = [];
  let inside = 0; // the stand-in's clearContent() writes blanks itself
  const watch = (s, name) => {
    const get = s.getRange.bind(s);
    s.getRange = (...a) => {
      const r = get(...a);
      for (const m of ['setValues', 'setValue', 'clearContent']) { const f = r[m].bind(r); r[m] = (...v) => { if (!inside) writes.push([name, m, ...a]); inside++; try { return f(...v); } finally { inside--; } }; }
      return r;
    };
  };
  watch(sh, 'copy'); watch(config, 'config');
  for (const m of ['clear', 'clearContents', 'deleteRow', 'deleteRows']) { const f = sh[m]; sh[m] = (...v) => { writes.push(['copy', m]); return f.apply(sh, v); }; }
  w.run(later(DAY));
  assert.deepEqual(writes, []);
  w.put(cells(3).slice(0, 4)); // two rows fewer
  assert.equal(w.run(later(2 * DAY)), 'read');
  assert.deepEqual(writes, [['copy', 'setValues', 1, 1, 4, 6], ['copy', 'clearContent', 5, 1, 2, 6], ['config', 'setValue', 2, 2]]);
  assert.equal(JSON.parse(w.setting()[0]).n, 3);
  assert.equal(w.setting().length, 1);
});

test('one bad row, or a library that won\'t open: the whole last copy stays, tried again an hour later', () => {
  const bad = {
    'a prompt changed by hand': (r) => { r[3][5] += ' And this.'; },
    'a version changed by hand': (r) => { r[3][2] = 11; },
    'which code can use it, changed by hand': (r) => { r[4][3] = 1; },
    'a prompt cut off': (r) => { r[3][5] = r[3][5].slice(0, 20); },
    'an empty prompt': (r) => { r[4] = prompt('A_NEW_ONE', 3, 2, ''); },
    'an error where the text was': (r) => { r[4][5] = '#REF!'; },
    'a prompt that doesn\'t say which code can use it': (r) => { r[4] = prompt('A_NEW_ONE', 3, '', 'For newer code.'); },
    'no release': (r) => { r.splice(2, 1); },
    'two releases': (r) => { r.push(r[2].slice()); },
    'a release that isn\'t a number': (r) => { r[2][2] = 'three'; },
    'half a release': (r) => { r[2][2] = 2.5; },
    'a note too long to show': (r) => { r[2][5] = 'x'.repeat(201); },
    'other columns': (r) => { r[0] = ['part', 'name', 'number', 'fingerprint', 'text', ''];  },
    'a row of something else': (r) => { r.push(['setting', 'M2_ENABLED', 1, '', '', 'true']); },
    'nothing at all': (r) => { r.length = 1; r[0] = ['', '', '', '', '', '']; },
  };
  for (const [what, break_] of Object.entries(bad)) {
    const w = ledger();
    w.run();
    const was = [w.copy(), w.setting()];
    const rows = cells(3);
    break_(rows);
    w.put(rows);
    assert.equal(w.run(later(DAY)), 'failed', what);
    assert.deepEqual([w.copy(), w.setting()], was, what);
    assert.match(w.said.join('\n'), /Not read in full, so the last good copy stays: /, what);
    assert.ok(!w.said.join('\n').includes(w.lib.getId()));
    w.put(cells(3));
    assert.equal(w.run(later(DAY + 50)), null, 'not every ten minutes');
    assert.equal(w.run(later(DAY + 60)), 'read', what);
    assert.equal(JSON.parse(w.setting()[0]).n, 3);
  }
});

test('a week with no good read is one line of the overnight email, counted from the last one or the first try', () => {
  const w = ledger();
  w.run();
  w.down = true;
  for (let d = 1; d <= 8; d++) w.run(later(d * DAY));
  assert.equal(w.problem(later(7 * DAY - 1)), '');
  const line = w.problem(later(8 * DAY));
  assert.match(line, /^KOS updates: the central library hasn't been read for 8 days \(You do not have permission to open that\.\), so this copy of KOS can't say when an update is ready\./);
  assert.ok(!line.includes(w.lib.getId()));
  w.down = false;
  w.run(later(9 * DAY));
  assert.equal(w.problem(later(9 * DAY)), '');

  const never = ledger();
  never.down = true;
  never.run();
  assert.equal(never.problem(later(6 * DAY)), '');
  assert.match(never.problem(later(7 * DAY)), /for 7 days/);
  assert.deepEqual([never.copy(), never.setting()], [null, []]);
});

test('no release out yet: no setting; a text a sheet would take for a formula stays text', () => {
  const w = ledger();
  const rows = cells(0, '');
  w.put(rows);
  assert.equal(w.run(), 'read');
  assert.deepEqual(w.setting(), []);
  const kept = ledger(), odd = '+1 for each part';
  const sheet = kept.lib.getSheets()[0];
  kept.put(cells(2, 'n', odd));
  assert.equal(String(sheet.getRange(4, 6).getValue()), odd);
  assert.equal(kept.run(), 'read');
  assert.equal(kept.copy()[3][5], "'" + odd, 'as 00\'s sheetSafeText_ writes it: a real sheet keeps the mark out of the value');
});

// ── the Teacher Dashboard's notice ───────────────────────────────────────────

function notice(update, build = { KOS_RELEASE: '2' }) {
  const env = loadGasFiles([S('00_SharedConfig.js'), S('00c_CentralLedgerShared.js'), S('00i_CasTheme.js'), S('98b_UpdateNotice.js')], ['updateNoticeHtml_']);
  const ss = env.sandbox.SpreadsheetApp.create('Central Ledger');
  const props = env.sandbox.PropertiesService.getScriptProperties();
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  const tab = ss.insertSheet('_CONFIG');
  tab.appendRow(['Key', 'Value']);
  if (update !== undefined) tab.appendRow(['KOS_UPDATE', update]);
  if (build) env.sandbox.INSTALL_VALUES = build;
  return env.exported.updateNoticeHtml_();
}
const set = (n, note) => JSON.stringify({ n, note });

test('the notice: a newer release only, with its note as text and what to double-click', () => {
  const html = notice(set(3, 'Shorter feedback <b>& more</b>.'));
  assert.match(html, /^<section id="kos-update" aria-labelledby="kos-update-h"/);
  assert.match(html, /<h2 id="kos-update-h"[^>]*>An update to KOS is ready<\/h2>/);
  assert.match(html, /Shorter feedback &lt;b&gt;&amp; more&lt;\/b&gt;\./);
  assert.match(html, /open the KOS folder and double-click <strong>Update KOS<\/strong>/);
  assert.match(notice(set(10, ''), { KOS_RELEASE: '9' }), /<p[^>]*>When no class is using KOS/, 'by number, not by letter; no note, no gap');
  for (const [what, args] of Object.entries({
    'the same release': [set(2, 'x')], 'an older one': [set(1, 'x')], 'none yet': [undefined], 'junk': ['soon'], 'a list': ['[]'],
    'no number': [JSON.stringify({ note: 'x' })], 'the operator\'s own dashboard': [set(9, 'x'), null], 'a build with no release': [set(9, 'x'), { TEACHER_EMAIL: 'x' }],
  })) assert.equal(notice(...args), '', what);
});
