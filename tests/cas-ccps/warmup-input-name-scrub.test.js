'use strict';
// Flow 3 is never told who the student is: no first name, full name or email
// in a new input row, in the prompt (all three modes) or in the profile
// snapshot. 50's scrub takes them out of rows written before that. Pins: the
// preview changes nothing; the apply touches only the three cells and the
// prompt's name line; a READY row for today or later is left, since an edit
// can start Studio on it again; a READY row whose lesson day has passed is
// finished first; a moved column stops it; and a run that hits its time limit
// says so and a later one finishes.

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
const NAMES_THEM = /Alex|Example|1111111/;
const COURSE = 'Sports Entertainment and Event Marketing';
const BLANK = ['FirstName', 'StudentGoogleID', 'StudentName'];
// The start of a prompt saved before the change: Modes A and B, then Mode C.
const PROMPT_AB = 'You are personalizing a warm-up.\n\nTODAY\'S LESSON:\nCourse: X\n\nSTUDENT CONTEXT:\nName: Alex\nCompetency gaps today: none\n\nLAST ANSWER:\nName: a brand I like is a shoe company\n\nARCHETYPE: X';
const PROMPT_C = 'You are writing a baseline warm-up.\n\nSTUDENT:\nName: Alex\nCourse: X\n';

function setup() {
  const env = loadGasFiles(FILES, ['buildWarmUpFlowInputs', 'wfbBuildFlow3Row_', 'WFB_FLOW3_HEADERS', 'WFB_FLOW3_BLANK',
    'WQ', 'WQ_BASE_WIDTH', 'scrubWarmUpInputNames_', 'previewWarmUpInputNameScrub', 'getStudentProfileSnapshot_']);
  const { exported: x, sandbox } = env;
  const ss = sandbox.SpreadsheetApp.create('Central Ledger');
  sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  const props = sandbox.PropertiesService.getScriptProperties();
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  props.setProperty('ADMIN_SS_ID', ss.getId());
  const logged = [];
  sandbox.Logger = { log: (m) => logged.push(String(m)) };
  const h = (name) => x.WFB_FLOW3_HEADERS.indexOf(name);
  // [id, status, lesson day, cells], every other cell its own column's name.
  const input = (rows) => {
    const tab = ss.getSheetByName('Flow3Input') || ss.insertSheet('Flow3Input');
    if (!tab.getLastRow()) tab.appendRow(x.WFB_FLOW3_HEADERS);
    rows.forEach(([id, status, day, cells]) => {
      const r = x.WFB_FLOW3_HEADERS.slice();
      const set = Object.assign({ Timestamp: new Date('2026-12-01T03:35:00-05:00'), QueueID: id, Status: status,
        LessonDate: day, FirstName: '', StudentGoogleID: '', StudentName: '' }, cells);
      Object.keys(set).forEach((k) => { r[h(k)] = set[k]; });
      tab.appendRow(r);
    });
    return tab;
  };
  // A WarmUpQueue row as 24 writes it; its snapshot is one from before the change, name and all.
  const queueRow = (lesson) => {
    const row = new Array(x.WQ_BASE_WIDTH).fill('');
    row[x.WQ.QUEUE_ID] = 'WUQ-1';
    row[x.WQ.STUDENT_EMAIL] = row[x.WQ.GOOGLE_ID] = EMAIL;
    row[x.WQ.STUDENT_NAME] = NAME;
    row[x.WQ.LESSON_DATE] = '2099-01-05';
    row[x.WQ.LESSON_CTX_SNAP] = JSON.stringify(Object.assign({ course_name: COURSE }, lesson));
    row[x.WQ.STUDENT_PROFILE_SNAP] = JSON.stringify({ student_name: 'Alex', student_email: EMAIL });
    row[x.WQ.STATUS] = 'PENDING';
    return row;
  };
  return { x, ss, h, input, logged, queueRow };
}

test('a new Flow 3 row and its prompt never name the student, in any mode', () => {
  const t = setup();
  t.ss.insertSheet('Ledger'); // the name filter's roster (40b)
  const wq = t.ss.insertSheet('WarmUpQueue');
  wq.appendRow(new Array(t.x.WQ_BASE_WIDTH).fill('header'));
  wq.appendRow(t.queueRow({ warmup_anchor: 'a' }));
  assert.equal(t.x.buildWarmUpFlowInputs().flow3, 1);
  const tab = t.ss.getSheetByName('Flow3Input');
  assert.deepEqual(tab.getRange(1, 1, 1, 30).getValues()[0], t.x.WFB_FLOW3_HEADERS, 'the columns stay where Studio has them');
  const rows = [tab.getRange(2, 1, 1, 30).getValues()[0]];

  const direct = { appendRow: (r) => rows.push(r) };
  t.x.wfbBuildFlow3Row_(direct, t.queueRow({ warmup_anchor: 'a', flow5_prior_response: 'An earlier answer.' }), 'WUQ-2', 0);
  t.x.wfbBuildFlow3Row_(direct, t.queueRow({}), 'WUQ-3', 0);
  t.x.wfbBuildFlow3Row_(direct, t.queueRow({}), 'WUQ-4', 14);
  assert.deepEqual(rows.map((r) => r[t.h('Mode')]).slice(1), ['A', 'B', 'C']);
  assert.deepEqual(Array.from(t.x.WFB_FLOW3_BLANK), BLANK);
  rows.forEach((r) => {
    assert.equal(r.length, 30);
    assert.doesNotMatch(JSON.stringify(r), NAMES_THEM);
    BLANK.forEach((c) => assert.equal(r[t.h(c)], '', c));
    assert.equal(r[t.h('LessonDate')], '2099-01-05', 'the other columns did not shift');
    assert.ok(r[t.h('PromptText')].length > 500);
    assert.doesNotMatch(r[t.h('PromptText')], /^Name:/m, 'no name line left empty');
  });
});

test('the profile snapshot the warm-up is built from holds no name, with or without a profile', () => {
  const t = setup();
  const snapshot = () => t.x.getStudentProfileSnapshot_(t.ss, { tabs: { studentProfiles: 'StudentProfiles' } }, EMAIL, ['8175-1'], []);
  const none = snapshot();
  const sp = t.ss.insertSheet('StudentProfiles');
  sp.appendRow(['student_email', 'student_name']);
  sp.appendRow([EMAIL, NAME]);
  const some = snapshot();
  assert.equal(some.student_email, EMAIL);
  assert.ok('shadow_archetype_note' in some && 'last_updated' in some);
  [none, some].forEach((s) => {
    assert.ok(!('student_name' in s));
    assert.doesNotMatch(JSON.stringify(s), /Alex|Example/);
  });
});

const FULL = { FirstName: 'Alex', StudentGoogleID: EMAIL, StudentName: NAME, PromptText: PROMPT_AB };
const ROWS = [
  ['WUQ-1', 'CONSUMED', '2026-12-01', FULL],
  ['WUQ-2', 'RETRIED', '2026-12-01', { PromptText: PROMPT_C }],                    // only the prompt names them
  ['WUQ-3', 'READY', '2026-12-24', FULL],                                         // today: Studio may still be on it
  ['WUQ-4', 'READY', new Date('2026-12-23T05:00:00Z'), FULL],                     // its day has passed; the cell is a date
  ['WUQ-5', 'CONSUMED', '2026-12-01', { PromptText: 'STUDENT CONTEXT:\nCompetency gaps today: none' }], // after the fix
  ['WUQ-6', 'CONSUMED', '2026-12-01', { FirstName: 'Alex' }],
];

test('the preview counts the rows and changes nothing; its lines are counts only', () => {
  const t = setup();
  const tab = t.input(ROWS);
  const before = JSON.stringify(tab.getDataRange().getValues());
  const r = t.x.scrubWarmUpInputNames_({ apply: false, now: NOW });
  assert.deepEqual([r.holding, r.cleared, r.waiting, r.done], [5, 0, 1, true]);
  assert.match(r.message, /^DRY RUN: 5 Flow3Input row\(s\) name the student/);
  assert.match(r.message, /1 still waiting for Studio would be left/);
  assert.equal(JSON.stringify(tab.getDataRange().getValues()), before);
  t.x.previewWarmUpInputNameScrub();
  assert.equal(JSON.stringify(tab.getDataRange().getValues()), before);
  assert.doesNotMatch(t.logged.join('\n'), /Alex|1111111|WUQ-/);
});

test('the apply takes out the cells and the prompt\'s name line only, leaves today\'s READY row, and finishes a past one first', () => {
  const t = setup();
  const tab = t.input(ROWS);
  const before = tab.getDataRange().getValues();
  // Which rows were edited, in order: the past READY row must be CONSUMED before anything else in it changes.
  const edits = [];
  const getRange = tab.getRange.bind(tab);
  tab.getRange = (r, c, n, w) => {
    const range = getRange(r, c, n, w);
    const note = (fn) => { const real = range[fn].bind(range); range[fn] = (v) => { edits.push([r, n || 1, c]); return real(v); }; };
    note('setValue');
    note('setValues'); // clearContent goes through it
    return range;
  };
  const r = t.x.scrubWarmUpInputNames_({ apply: true, now: NOW });
  assert.deepEqual([r.holding, r.cleared, r.waiting, r.done], [5, 4, 1, true]);
  assert.match(r.message, /1 still waiting for Studio were left: run it again after their lesson day/);
  assert.deepEqual(edits, [[5, 1, 3], [2, 2, 6], [2, 2, 27], [2, 2, 28], [2, 2, 30],
    [5, 1, 6], [5, 1, 27], [5, 1, 28], [5, 1, 30], [7, 1, 6], [7, 1, 27], [7, 1, 28], [7, 1, 30]]);

  const after = tab.getDataRange().getValues();
  before.forEach((row, i) => row.forEach((v, c) => {
    let want = v;
    if (i > 0 && row[1] !== 'WUQ-3') {
      if (BLANK.indexOf(t.x.WFB_FLOW3_HEADERS[c]) !== -1) want = '';
      if (row[1] === 'WUQ-4' && c === 2) want = 'CONSUMED';
      if (c === 29) want = v === PROMPT_AB ? PROMPT_AB.replace('Name: Alex\n', '') : v === PROMPT_C ? PROMPT_C.replace('Name: Alex\n', '') : v;
    }
    assert.deepEqual(after[i][c], want, 'row ' + (i + 1) + ', column ' + (c + 1));
  }));
  assert.match(after[1][29], /\nName: a brand I like/, 'a line the student wrote stays');

  // The next day nothing is waiting, so a second run finishes the job.
  const again = t.x.scrubWarmUpInputNames_({ apply: true, now: new Date('2026-12-25T12:00:00-05:00') });
  assert.deepEqual([again.holding, again.cleared, again.waiting], [1, 1, 0]);
  assert.doesNotMatch(JSON.stringify(tab.getDataRange().getValues()), NAMES_THEM);
  assert.equal(t.x.scrubWarmUpInputNames_({ apply: true, now: NOW }).holding, 0);
});

test('a long tab is done in pieces; past the time limit it stops, says so, and the next run finishes', () => {
  const t = setup();
  const tab = t.input(ROWS.filter((r) => r[0] !== 'WUQ-3'));
  const stopped = t.x.scrubWarmUpInputNames_({ apply: true, now: NOW, budgetMs: -1 });
  assert.deepEqual([stopped.done, stopped.cleared], [false, 0]);
  assert.match(stopped.message, /Stopped at the time limit: run it again for the rest/);
  const r = t.x.scrubWarmUpInputNames_({ apply: true, now: NOW, chunk: 2 });
  assert.deepEqual([r.done, r.holding, r.cleared], [true, 4, 4]);
  assert.doesNotMatch(JSON.stringify(tab.getDataRange().getValues()), NAMES_THEM);
});

test('a tab whose columns moved is left alone, and a missing or empty one is nothing to do', () => {
  const t = setup();
  assert.match(t.x.scrubWarmUpInputNames_({ apply: true, now: NOW }).message, /^No Flow3Input rows/);
  const tab = t.input([]);
  assert.match(t.x.scrubWarmUpInputNames_({ apply: true, now: NOW }).message, /^No Flow3Input rows/);
  t.input(ROWS);
  [3, 6, 27, 28, 29, 30].forEach((c) => {
    const real = tab.getRange(1, c).getValue();
    tab.getRange(1, c).setValue('Something else');
    const before = JSON.stringify(tab.getDataRange().getValues());
    assert.match(t.x.scrubWarmUpInputNames_({ apply: true, now: NOW }).message,
      new RegExp("^Stopped, nothing changed: Flow3Input's column " + c + " isn't headed " + real));
    assert.equal(JSON.stringify(tab.getDataRange().getValues()), before);
    tab.getRange(1, c).setValue(real);
  });
});
