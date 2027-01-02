'use strict';
// The live-sheet data axioms (92_DataAxioms.js, Loud Checks B2, SPRINTS_2027-01
// 7.5): a fixture Ledger with broken rows yields exactly the expected
// violations by tab and row, the hard ones marked; nothing is written; the
// summary line's form; and the nightly rollout's line can't stop it.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const ROOT = path.join(__dirname, '..', '..');
const PROJECT = require('../../tools/gas-lint/project-map.json')['cas-ccps:central-ledger'];
const FILES = PROJECT.files.map((f) => path.join(ROOT, f));

function setup() {
  const env = loadGasFiles(FILES, ['dataAxiomsReport_', 'dataAxiomsLine_', 'checkDataAxioms', 'logDataAxiomsSummary_', 'lessonDateLine_']);
  const ss = env.sandbox.SpreadsheetApp.create('Central Ledger');
  env.sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  env.sandbox.PropertiesService.getScriptProperties().setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  const tab = (name, rows) => { const s = ss.insertSheet(name); rows.forEach((r) => s.appendRow(r)); return s; };
  tab('LessonSchedule', [
    ['course', 'lesson_key', 'lesson', 'start_date', 'config_id', 'notes', 'release'],
    ['8175', 'A', 'L1', '2026-12-14', '', '', ''],   // 2: ok (Monday)
    ['8175', 'B', 'L2', '2026-12-16', '', '', ''],   // 3: ok
    ['8175', 'C', 'L3', 'Dec 32', '', '', ''],       // 4: can't be read
    ['8175', 'D', 'L4', '2026-12-16', '', '', ''],   // 5: the same day as row 3
    ['8177', 'E', 'L1', '2026-12-19', '', '', ''],   // 6: a Saturday, and due before it starts (hard ×2)
    ['8177', 'F', 'L2', '2026-12-21', '', '', ''],   // 7: a day off (hard)
    ['8177', 'G', 'L3', '', '', '', ''],             // 8: not dated yet: fine
    ['8177', 'H', 'L4', '2026-12-15', '', '', ''],   // 9: ok
  ]);
  tab('NoSchoolDays', [['date', 'why'], ['2026-12-21', 'break'], ['not a date', ''], ['2026-12-19', 'a Saturday']]);
  tab('AgendaAnnouncements', [['from', 'to', 'course', 'text'],
    ['2026-12-14', '', '8175', 'Bring a pencil'],     // 2: ok
    ['2026-12-15', '2026-12-14', '', 'Backwards'],    // 3: to before from
    ['2026-12-14', '', '9999', 'Unknown course'],     // 4: not one of this school's
    ['', '', '', '']]);                               // 5: blank: skipped
  tab('_CONFIG', [['Key', 'Value'], ['ROLLOUT_AUTO_APLY', 'x']]);
  const values = {
    SCHOOL_DAYS_OFF: '2026-12-22, bogus',
    EARLY_RELEASE_DAYS: '2026-12-15,2026-12-21',
    SCHEDULE_DAYS: '2026-12-14=DELAY,2026-12-15=NOPE,12/16',
  };
  return Object.assign(env, { ss, values });
}

const snapshot = (ss) => JSON.stringify(ss.getSheets().map((s) => [s.getName(),
  s.getLastRow() ? s.getRange(1, 1, s.getLastRow(), Math.max(1, s.getLastColumn())).getValues() : []]));

test('each broken row is named by tab and row, the hard ones marked, and nothing is written', () => {
  const env = setup();
  const before = snapshot(env.ss);
  const r = env.exported.dataAxiomsReport_(env.ss, env.values, '2026-12-01');
  assert.equal(snapshot(env.ss), before, 'read-only: no cell or tab changed');
  const by = Object.fromEntries(r.axioms.map((a) => [a.id, a]));
  const list = (id, k) => by[id][k].map((v) => (v.hard ? 'HARD ' : '') + v.where + ': ' + v.why);

  assert.deepEqual(list('R1', 'violations'), [
    "LessonSchedule row 4: a start date that can't be read",
    'HARD LessonSchedule row 6: starts on a Saturday (2026-12-19)',
    'HARD LessonSchedule row 7: starts on a day off (2026-12-21)',
    'LessonSchedule row 5: starts the same day as LessonSchedule row 3 (2026-12-16)',
    'HARD LessonSchedule row 6: due 2026-12-18, before it starts (2026-12-19)',
  ]);
  assert.deepEqual(list('R2', 'violations'), [
    'SCHOOL_DAYS_OFF entry "bogus": a date that can\'t be read',
    "NoSchoolDays row 3: a date that can't be read",
  ]);
  assert.deepEqual(list('R2', 'warnings'), ['NoSchoolDays row 4: a Saturday: it changes nothing']);
  assert.deepEqual(list('R3', 'violations'), [
    'SCHEDULE_DAYS entry "2026-12-15=NOPE": no schedule named NOPE',
    'SCHEDULE_DAYS entry "12/16": not "yyyy-MM-dd=SCHEDULE"',
    'EARLY_RELEASE_DAYS 2026-12-21: a day off',
  ]);
  assert.deepEqual(list('R4', 'violations'), [
    'AgendaAnnouncements row 3: "to" before "from"',
    "AgendaAnnouncements row 4: a course that isn't one of this school's",
  ]);
  assert.deepEqual(list('R5', 'warnings'), ['_CONFIG row 2: ROLLOUT_AUTO_APLY is read by nothing (did you mean ROLLOUT_AUTO_APPLY?)']);
  assert.equal(r.violations, 12);
  assert.equal(r.hard, 3);
  assert.equal(r.warnings, 2);
  assert.equal(env.exported.dataAxiomsLine_(r),
    'Data axioms: 2 ok, 12 violation(s) (R1×5, R2×2, R3×3, R4×2), 3 of them hard; 2 warning(s). checkDataAxioms() names them.');
});

test('R1 skips a lesson that started before today, which can no longer be moved', () => {
  const env = setup();
  const r = env.exported.dataAxiomsReport_(env.ss, env.values, '2026-12-17');
  const r1 = r.axioms.find((a) => a.id === 'R1');
  // Rows 3 and 5 (12-16) both started: their clash is no longer named.
  assert.deepEqual(r1.violations.map((v) => (v.hard ? 'HARD ' : '') + v.where + ': ' + v.why), [
    "LessonSchedule row 4: a start date that can't be read",
    'HARD LessonSchedule row 6: starts on a Saturday (2026-12-19)',
    'HARD LessonSchedule row 7: starts on a day off (2026-12-21)',
    'HARD LessonSchedule row 6: due 2026-12-18, before it starts (2026-12-19)',
  ]);
  // Every start in the past: nothing left to flag but the unreadable one.
  const later = env.exported.dataAxiomsReport_(env.ss, env.values, '2027-01-04').axioms.find((a) => a.id === 'R1');
  assert.deepEqual(later.violations.map((v) => v.where), ['LessonSchedule row 4']);
});

test('the morning line: each lesson once, the days it can\'t start on, no course or lesson; "" when dates are fine', () => {
  const env = setup();
  const line = (today) => env.exported.lessonDateLine_(env.ss, today);
  const fix = ' Pick another start date in 📅 Lessons on your Teacher Dashboard.';
  assert.equal(line('2026-12-14'), '2 lessons start on a day without school (Sat Dec 19, Mon Dec 21).' + fix,
    'row 6 breaks two rules and is one lesson; an unreadable date and two on one day are not this line');
  assert.equal(line('2026-12-20'), 'A lesson starts on a day without school (Mon Dec 21).' + fix);
  assert.equal(line('2026-12-22'), '', 'a lesson already started can\'t be moved');
  const tab = env.ss.getSheetByName('LessonSchedule');
  ['2027-01-16', '2027-01-17', '2027-01-17', '2027-01-23'].forEach((d, i) => tab.appendRow(['8175', 'Z' + i, 'Lz', d, '', '', '']));
  assert.equal(line('2026-12-22'), '4 lessons start on a day without school (Sat Jan 16, Sun Jan 17, Sat Jan 23).' + fix);
  assert.equal(line('2026-12-14'), '6 lessons start on a day without school (Sat Dec 19, Mon Dec 21, Sat Jan 16 and 2 more).' + fix);
  assert.equal(env.exported.lessonDateLine_(env.sandbox.SpreadsheetApp.create('An empty Ledger'), '2026-12-14'), '');
});

test('clean data: every axiom ok', () => {
  const env = setup();
  const empty = env.sandbox.SpreadsheetApp.create('An empty Ledger');
  const r = env.exported.dataAxiomsReport_(empty, {});
  assert.equal(r.violations, 0);
  assert.equal(env.exported.dataAxiomsLine_(r), 'Data axioms: 6 ok, 0 violation(s). checkDataAxioms() names them.');
});

test('the editor run logs tab, row and reason only; the nightly line never throws', () => {
  const env = setup();
  const logged = [];
  env.sandbox.Logger.log = (m) => logged.push(String(m));
  env.exported.logDataAxiomsSummary_(env.ss);
  assert.match(logged[0], /^\[S92\] Data axioms: \d+ ok/);
  // A failure inside is logged, and the rollout goes on.
  const broken = { getSheetByName() { throw new Error('boom'); } };
  assert.equal(env.exported.logDataAxiomsSummary_(broken), '');
  assert.match(logged[logged.length - 1], /\[S92\] Data axioms could not run: boom/);
});

test('the nightly rollout calls the summary, outside catch-ups', () => {
  const src = require('fs').readFileSync(path.join(ROOT, 'cas-ccps/scripts/58_LessonRollout.js'), 'utf8');
  assert.match(src, /if \(!opts\.catchUp\) \{\s*_lrCheckExports_\([^)]*\);\s*logDataAxiomsSummary_\(ss\);/);
});
