'use strict';
// No full name or email in Flow 3's input rows. 41 leaves StudentGoogleID and
// StudentName blank on a new row and on a retried copy; 50's scrub empties
// them in rows written before that. Pins: the preview changes nothing; the
// apply empties only those two cells; a READY row for today or later is left,
// since an edit can start Studio on it again; a READY row whose lesson day has
// passed is finished first; and a moved column stops it.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const ROOT = path.join(__dirname, '..', '..');
const PROJECT = require('../../tools/gas-lint/project-map.json')['cas-ccps:central-ledger'];
const FILES = PROJECT.files.map((f) => path.join(ROOT, f));
const NOW = new Date('2026-12-24T12:00:00-05:00');
const NAME = 'Alex Example';
const EMAIL = '1111111@ccpsnet.net';

function setup() {
  const env = loadGasFiles(FILES, ['buildWarmUpFlowInputs', 'wfbRetryStaleInputs_', 'WFB_FLOW3_HEADERS',
    'WFB_FLOW4_HEADERS', 'WQ', 'WQ_BASE_WIDTH', 'scrubWarmUpInputNames_', 'previewWarmUpInputNameScrub']);
  const { exported: x, sandbox } = env;
  const ss = sandbox.SpreadsheetApp.create('Central Ledger');
  sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  const props = sandbox.PropertiesService.getScriptProperties();
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  props.setProperty('ADMIN_SS_ID', ss.getId());
  const logged = [];
  sandbox.Logger = { log: (m) => logged.push(String(m)) };
  const h = (name) => x.WFB_FLOW3_HEADERS.indexOf(name);
  // [id, status, lesson day, email, name], every other cell its own column's name.
  const input = (rows) => {
    const tab = ss.getSheetByName('Flow3Input') || ss.insertSheet('Flow3Input');
    if (!tab.getLastRow()) tab.appendRow(x.WFB_FLOW3_HEADERS);
    rows.forEach(([id, status, day, email, name]) => {
      const r = x.WFB_FLOW3_HEADERS.slice();
      r[0] = new Date('2026-12-01T03:35:00-05:00');
      r[1] = id; r[2] = status;
      r[h('LessonDate')] = day; r[h('StudentGoogleID')] = email; r[h('StudentName')] = name;
      tab.appendRow(r);
    });
    return tab;
  };
  return { x, ss, h, input, logged };
}

const holds = (values) => /Alex|Example|1111111/.test(JSON.stringify(values));

test('a new Flow 3 row holds the first name only: no full name, no email, anywhere in it', () => {
  const t = setup();
  const wq = t.ss.insertSheet('WarmUpQueue');
  wq.appendRow(new Array(t.x.WQ_BASE_WIDTH).fill('header'));
  const row = new Array(t.x.WQ_BASE_WIDTH).fill('');
  row[t.x.WQ.QUEUE_ID] = 'WUQ-1';
  row[t.x.WQ.STUDENT_EMAIL] = EMAIL;
  row[t.x.WQ.GOOGLE_ID] = EMAIL;
  row[t.x.WQ.STUDENT_NAME] = NAME;
  row[t.x.WQ.LESSON_DATE] = '2099-01-05';
  row[t.x.WQ.LESSON_CTX_SNAP] = JSON.stringify({ course_name: 'Sports Entertainment and Event Marketing', warmup_anchor: 'a' });
  row[t.x.WQ.STUDENT_PROFILE_SNAP] = JSON.stringify({ student_name: 'Alex', student_email: EMAIL });
  row[t.x.WQ.STATUS] = 'PENDING';
  wq.appendRow(row);
  assert.equal(t.x.buildWarmUpFlowInputs().flow3, 1);

  const tab = t.ss.getSheetByName('Flow3Input');
  assert.deepEqual(tab.getRange(1, 1, 1, 30).getValues()[0], t.x.WFB_FLOW3_HEADERS, 'the columns stay where Studio has them');
  const written = tab.getRange(2, 1, 1, 30).getValues()[0];
  assert.equal(written[t.h('FirstName')], 'Alex');
  assert.equal(written[t.h('LessonDate')], '2099-01-05', 'the columns after them did not shift');
  assert.ok(String(written[t.h('PromptText')]).length > 100);
  assert.equal(written[t.h('StudentGoogleID')], '');
  assert.equal(written[t.h('StudentName')], '');
  assert.doesNotMatch(JSON.stringify(written), /Example|1111111/);
});

test('a retried copy of an older row leaves the name and email behind and keeps the rest', () => {
  const t = setup();
  const tab = t.input([['WUQ-1', 'READY', '2026-12-24', EMAIL, NAME]]);
  const four = t.ss.insertSheet('Flow4Input');
  four.appendRow(t.x.WFB_FLOW4_HEADERS);
  four.appendRow([new Date('2026-12-01T03:35:00-05:00'), 'WUQ-2', 'READY', 'Q?', 'An answer', 3, 0, 'doc', 'prompt']);
  assert.equal(t.x.wfbRetryStaleInputs_(t.ss, { 3: tab, 4: four }, 10, NOW), 2);
  const copy = tab.getRange(3, 1, 1, 30).getValues()[0];
  assert.deepEqual([copy[1], copy[2]], ['WUQ-1', 'READY']);
  assert.equal(copy[t.h('LessonDate')], '2026-12-24');
  assert.equal(copy[t.h('PromptText')], 'PromptText');
  assert.ok(!holds(copy));
  assert.deepEqual(four.rows[2].slice(1),
    ['WUQ-2', 'READY', 'Q?', 'An answer', 3, 0, 'doc', 'prompt'], 'a Flow 4 retry is copied whole, no wider');
});

const ROWS = [
  ['WUQ-1', 'CONSUMED', '2026-12-01', EMAIL, NAME],
  ['WUQ-2', 'RETRIED', '2026-12-01', EMAIL, ''],
  ['WUQ-3', 'READY', '2026-12-24', EMAIL, NAME],                             // today: Studio may still be on it
  ['WUQ-4', 'READY', new Date('2026-12-23T05:00:00Z'), EMAIL, NAME],         // its day has passed; the cell is a date
  ['WUQ-5', 'CONSUMED', '2026-12-01', '', ''],                               // written after the fix
  ['WUQ-6', 'CONSUMED', '2026-12-01', '', NAME],
];

test('the preview counts the rows and changes nothing; its lines are counts only', () => {
  const t = setup();
  const tab = t.input(ROWS);
  const before = JSON.stringify(tab.getDataRange().getValues());
  const r = t.x.scrubWarmUpInputNames_({ apply: false, now: NOW });
  assert.deepEqual([r.holding, r.cleared, r.waiting], [5, 0, 1]);
  assert.match(r.message, /^DRY RUN: 5 Flow3Input row\(s\)/);
  assert.match(r.message, /1 still waiting for Studio would be left/);
  assert.equal(JSON.stringify(tab.getDataRange().getValues()), before);
  t.x.previewWarmUpInputNameScrub();
  assert.equal(JSON.stringify(tab.getDataRange().getValues()), before);
  assert.doesNotMatch(t.logged.join('\n'), /Alex|1111111|WUQ-/);
});

test('the apply empties the two cells only, leaves today\'s READY row, and finishes a past one first', () => {
  const t = setup();
  const tab = t.input(ROWS);
  const before = tab.getDataRange().getValues();
  // What was edited, in order: the past READY row must be CONSUMED before its cells change.
  const edits = [];
  const getRange = tab.getRange.bind(tab);
  tab.getRange = (r, c, n, w) => {
    const range = getRange(r, c, n, w);
    ['setValue', 'clearContent'].forEach((fn) => {
      const real = range[fn].bind(range);
      range[fn] = (v) => { edits.push([fn, r, c, n || 1, w || 1]); return real(v); };
    });
    return range;
  };
  const r = t.x.scrubWarmUpInputNames_({ apply: true, now: NOW });
  assert.deepEqual([r.holding, r.cleared, r.waiting], [5, 4, 1]);
  assert.match(r.message, /1 still waiting for Studio were left: run it again after their lesson day/);
  assert.deepEqual(edits, [['setValue', 5, 3, 1, 1],
    ['clearContent', 2, 27, 2, 2], ['clearContent', 5, 27, 1, 2], ['clearContent', 7, 27, 1, 2]]);

  const after = tab.getDataRange().getValues();
  before.forEach((row, i) => row.forEach((v, c) => {
    const id = row[1];
    const emptied = (c === t.h('StudentGoogleID') || c === t.h('StudentName')) && i > 0 && id !== 'WUQ-3';
    const want = emptied ? '' : id === 'WUQ-4' && c === 2 ? 'CONSUMED' : v;
    assert.deepEqual(after[i][c], want, 'row ' + (i + 1) + ', column ' + (c + 1));
  }));

  // The next day nothing is waiting, so a second run finishes the job.
  const again = t.x.scrubWarmUpInputNames_({ apply: true, now: new Date('2026-12-25T12:00:00-05:00') });
  assert.deepEqual([again.holding, again.cleared, again.waiting], [1, 1, 0]);
  assert.ok(!holds(tab.getDataRange().getValues()));
  assert.equal(t.x.scrubWarmUpInputNames_({ apply: true, now: NOW }).holding, 0);
});

test('a tab whose columns moved is left alone, and a missing or empty one is nothing to do', () => {
  const t = setup();
  assert.match(t.x.scrubWarmUpInputNames_({ apply: true, now: NOW }).message, /^No Flow3Input rows/);
  const tab = t.input([]);
  assert.match(t.x.scrubWarmUpInputNames_({ apply: true, now: NOW }).message, /^No Flow3Input rows/);
  t.input(ROWS);
  tab.getRange(1, 27).setValue('Something else');
  const before = JSON.stringify(tab.getDataRange().getValues());
  assert.match(t.x.scrubWarmUpInputNames_({ apply: true, now: NOW }).message, /^Stopped, nothing changed: columns 27 and 28/);
  assert.equal(JSON.stringify(tab.getDataRange().getValues()), before);
});
