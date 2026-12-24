'use strict';
// Competency IDs that Sheets stores as dates: "8177-7" written into a plain
// cell is read back as July 1, 8177. competencyIdText_ (00) turns such a cell
// back into its ID; appendCompetencyRow_ (30c) and the other writers keep it
// text; scrStandingRows_ (30c) picks the row that stands when the weekly run
// had added extra ones; 37b's preview and apply repair what is stored.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles, FakeSheet } = require('../harness/gas-sandbox');
const { likeSheets } = require('../harness/like-sheets');

const ROOT = path.join(__dirname, '..', '..');
const MAP = require('../../tools/gas-lint/project-map.json');
const project = (name, names) => loadGasFiles(MAP['cas-ccps:' + name].files.map((f) => path.join(ROOT, f)), names);
const load = (names) => project('central-ledger', names);
const TEACHER = 'teacher@example.com'; // the sandbox's default signed-in user
const AMY = '1234567@ccpsnet.net', BO = '7654321@ccpsnet.net';
const isDate = (v) => Object.prototype.toString.call(v) === '[object Date]';
const may = (n) => new Date(8177, n - 1, 1); // "8177-<n>" as Sheets stores it

const HEADERS = {
  CompetencyEvidence: ['evidence_id', 'student_email', 'competency_id', 'milestone_text', 'outcome', 'config_id', 'evaluated_at', 'student_file_id', 'archive_status'],
  SCRSuggestions: ['student_email', 'competency_id', 'suggested_rating', 'met_count', 'not_met_count', 'partial_count', 'status', 'last_computed_at', 'confirmed_rating', 'confirmed_at', 'confirmed_by'],
  SCRDecisionLog: ['decision_id', 'student_email', 'competency_id', 'suggested_rating', 'final_rating', 'decision_type', 'decided_at', 'decided_by', 'evidence_snapshot', 'archive_status'],
  AlignmentLog: ['log_id', 'lesson_id', 'logged_at', 'lesson_date', 'teacher_email', 'learning_objective', 'competency_id', 'competency_text', 'strand'],
};

// A Ledger with those tabs, each reading its cells as Sheets does.
function ledger(name, names, rows) {
  const env = project(name, names);
  const ss = env.sandbox.SpreadsheetApp.create('Central Ledger');
  env.sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  const props = env.sandbox.PropertiesService.getScriptProperties();
  ['CENTRAL_LEDGER_SS_ID', 'ADMIN_SS_ID'].forEach((k) => props.setProperty(k, ss.getId()));
  props.setProperty('TEACHER_EMAIL', TEACHER);
  const tabs = {};
  Object.keys(HEADERS).forEach((n) => {
    tabs[n] = likeSheets(ss.insertSheet(n));
    tabs[n].appendRow(HEADERS[n]);
    ((rows || {})[n] || []).forEach((r) => tabs[n].appendRow(r));
  });
  const logs = [];
  env.sandbox.Logger.log = (m) => logs.push(String(m));
  return { x: env.exported, sandbox: env.sandbox, ss, tabs, logs, all: (n) => tabs[n].getDataRange().getValues().slice(1) };
}

const met = (email, comp, config, outcome) => ['e', email, comp, '', outcome || 'MET', config, new Date(), 'F-' + config, ''];
const suggested = (email, comp, rating) => [email, comp, rating || 2, 3, 0, 0, 'SUGGESTED', new Date(), '', '', ''];
const decided = (email, comp, rating, at) => [email, comp, 2, 3, 0, 0, 'CONFIRMED', new Date(), rating, at, TEACHER];
const logged = (email, comp, rating, at) => ['SCD-' + rating, email, comp, 2, rating, 'CONFIRMED', at, TEACHER, '', ''];

test('competencyIdText_: a date is course-month; text is trimmed', () => {
  const { exported } = load(['competencyIdText_']);
  const f = exported.competencyIdText_;
  assert.equal(f(new Date(8177, 6, 1)), '8177-7');
  assert.equal(f(new Date(8175, 11, 1)), '8175-12');
  assert.equal(f(' 8177-19 '), '8177-19');
  assert.equal(f(''), '');
  assert.equal(f(null), '');
  // 2026-11-18: a date already turned into text by String() (37 wrote that
  // into FlowInput, and the harvest into CompetencyEvidence).
  assert.equal(f('Tue Jul 01 8177 00:00:00 GMT-0400 (Eastern Daylight Time)'), '8177-7');
  assert.equal(f('Sat Feb 01 8177 00:00:00 GMT-0500 (Eastern Standard Time)'), '8177-2');
  assert.equal(f(String(new Date(8175, 10, 1))), '8175-11', 'whatever String() of the cell gives');
  assert.equal(f('Tue Jul 15 2026 09:30:00 GMT-0400'), 'Tue Jul 15 2026 09:30:00 GMT-0400', 'not the first at midnight: left alone');
});

test('competencyIdDateRepair_: a dry run counts; apply rewrites only the dated cells, as text', () => {
  const { exported } = load(['competencyIdDateRepair_']);
  const sheet = new FakeSheet('CompetencyEvidence');
  sheet.appendRow(['evidence_id', 'student_email', 'competency_id', 'milestone_text', 'outcome']);
  sheet.appendRow(['e1', 's', new Date(8177, 6, 1), 'm', 'MET']);
  sheet.appendRow(['e2', 's', '8177-19', 'm', 'MET']);
  sheet.appendRow(['e3', 's', new Date(8177, 1, 1), 'm', 'NOT_MET']);
  sheet.appendRow(['e4', 's', new Date(8177, 6, 1), 'm', 'MET']);
  const dry = exported.competencyIdDateRepair_(sheet, false);
  assert.equal(dry.fixed, 3);
  assert.deepEqual({ ...dry.byId }, { '8177-7': 2, '8177-2': 1 });
  assert.ok(sheet.getRange(2, 3).getValue() instanceof Date || Object.prototype.toString.call(sheet.getRange(2, 3).getValue()) === '[object Date]', 'a dry run changes nothing');
  assert.equal(dry.message, 'CompetencyEvidence: would rewrite 3 competency ID cell(s) stored as dates (8177-2 1, 8177-7 2).');
  const res = exported.competencyIdDateRepair_(sheet, true);
  assert.equal(res.fixed, 3);
  assert.deepEqual(sheet.getRange(2, 3, 4, 1).getValues().map((r) => r[0]), ['8177-7', '8177-19', '8177-2', '8177-7']);
  assert.equal(exported.competencyIdDateRepair_(sheet, false).fixed, 0, 'a second run finds nothing');
});

test('competencyIdDateRepair_: a date\'s text is repaired too, and a FlowInput or TeacherMatrix by its columns', () => {
  const { exported } = load(['competencyIdDateRepair_']);
  const ev = new FakeSheet('CompetencyEvidence');
  ev.appendRow(['evidence_id', 'student_email', 'competency_id']);
  ev.appendRow(['e1', 's', 'Tue Jul 01 8177 00:00:00 GMT-0400 (Eastern Daylight Time)']);
  ev.appendRow(['e2', 's', '8177-19']);
  const r = exported.competencyIdDateRepair_(ev, true);
  assert.equal(r.fixed, 1);
  assert.deepEqual(ev.getRange(2, 3, 2, 1).getValues().map((x) => x[0]), ['8177-7', '8177-19']);
  // A TeacherMatrix row: competency IDs in columns 16 to 19; nothing else touched.
  const tm = new FakeSheet('TeacherMatrix');
  tm.appendRow(new Array(20).fill('h'));
  const row = new Array(20).fill('x');
  row[15] = new Date(8177, 6, 1); row[16] = '8177-19'; row[17] = 'Sat Feb 01 8177 00:00:00 GMT-0500 (Eastern Standard Time)'; row[18] = '';
  row[10] = new Date(2026, 10, 1); // AddedAt, a real date
  tm.appendRow(row);
  const t = exported.competencyIdDateRepair_(tm, true, { cols: [16, 17, 18, 19], label: 'TeacherMatrix 1' });
  assert.equal(t.fixed, 2);
  assert.match(t.message, /^TeacherMatrix 1: rewrote 2 /);
  assert.deepEqual(tm.getRange(2, 16, 1, 4).getValues()[0], ['8177-7', '8177-19', '8177-2', '']);
  assert.ok(Object.prototype.toString.call(tm.getRange(2, 11).getValue()) === '[object Date]', 'a real date elsewhere is left alone');
});

// ── The weekly run (30) ──────────────────────────────────────────────────────

test('the weekly run keeps one row for each student and competency, with its ID as text', () => {
  const env = ledger('central-ledger', ['runWeeklySCRSuggestionUpdate_']);
  // As 37b writes them: the ID column text first.
  env.tabs.CompetencyEvidence.getRange(2, 3, 50, 1).setNumberFormat('@');
  ['W1', 'W2', 'W3'].forEach((w) => ['8177-5', '8177-60'].forEach((c) => env.tabs.CompetencyEvidence.appendRow(met(AMY, c, w))));
  const first = env.x.runWeeklySCRSuggestionUpdate_();
  assert.equal(first.newRows, 2);
  assert.deepEqual(env.all('SCRSuggestions').map((r) => r[1]), ['8177-5', '8177-60']);
  for (let week = 0; week < 3; week++) assert.equal(env.x.runWeeklySCRSuggestionUpdate_().unchanged, 2);
  assert.equal(env.all('SCRSuggestions').length, 2, 'no row added in later weeks');
  // New work updates the row in place, and the ID is still text.
  env.tabs.CompetencyEvidence.appendRow(met(AMY, '8177-5', 'W4', 'NOT_MET'));
  assert.equal(env.x.runWeeklySCRSuggestionUpdate_().updated, 1);
  assert.deepEqual(env.all('SCRSuggestions')[0].slice(0, 6), [AMY, '8177-5', 2, 3, 1, 0]);
});

test('the weekly run reads rows already stored as dates: it adds none, updates the standing one and leaves a decision alone', () => {
  const env = ledger('central-ledger', ['runWeeklySCRSuggestionUpdate_'], {
    CompetencyEvidence: ['W1', 'W2', 'W3'].flatMap((w) => [met(AMY, '8177-5', w), met(BO.toUpperCase(), '8177-6', w)]),
    SCRSuggestions: [suggested(AMY, '8177-5', 4), decided(BO, '8177-6', 1, new Date(2026, 10, 2)), suggested(AMY, '8177-5', 3), suggested(BO, '8177-6')],
  });
  assert.ok(isDate(env.all('SCRSuggestions')[0][1]) && isDate(env.all('CompetencyEvidence')[0][2]), 'the fixture is as Sheets stores it');
  const run = env.x.runWeeklySCRSuggestionUpdate_();
  assert.deepEqual([run.pairs, run.newRows, run.updated, run.skippedFrozen], [2, 0, 1, 1]);
  const rows = env.all('SCRSuggestions');
  assert.equal(rows.length, 4);
  assert.deepEqual(rows.map((r) => r[2]), [4, 2, 2, 2], 'the lower of two undecided rows is the one updated');
  assert.equal(rows[1][8], 1, 'the decision is untouched');
});

test('scrStandingRows_: a decision stands over none, then the newest decision, then the lowest row; IDs in any form are one pair', () => {
  const { exported } = load(['scrStandingRows_', 'SCRS']);
  const rows = [['h'], decided(AMY, may(5), 3, new Date(2026, 10, 20)), decided(AMY, '8177-5', 1, new Date(2026, 10, 9)), suggested(AMY.toUpperCase(), String(may(5))),
    suggested(BO, '8177-7'), suggested(BO, may(7)), suggested('', '8177-7'), suggested(BO, '')];
  const got = exported.scrStandingRows_(rows, exported.SCRS).map((p) => [p.email, p.comp, p.rowNumber, p.decided]);
  assert.deepEqual(got, [[AMY, '8177-5', 2, true], [BO, '8177-7', 6, false]]);
});

test('appendCompetencyRow_: the ID is text, only its own row is written, and an ID Sheets leaves alone costs nothing more', () => {
  const { exported } = load(['appendCompetencyRow_']);
  const sheet = likeSheets(new FakeSheet('SCRDecisionLog'));
  sheet.appendRow(HEADERS.SCRDecisionLog);
  exported.appendCompetencyRow_(sheet, logged(AMY, '8177-12', 2, new Date()), 2);
  assert.equal(sheet.getRange(2, 3).getValue(), '8177-12');
  // Another project adds a row right after ours: that row is left alone.
  const add = sheet.appendRow;
  sheet.appendRow = (row) => { add(row); sheet.appendRow = add; add(logged(BO, '8177-60', 4, new Date())); };
  exported.appendCompetencyRow_(sheet, logged(AMY, '8177-3', 1, new Date()), 2);
  assert.equal(sheet.getRange(4, 3).getValue(), '8177-60');
  assert.equal(sheet.getRange(4, 2).getValue(), BO);
  const range = sheet.getRange;
  sheet.getRange = () => { throw new Error('read'); };
  exported.appendCompetencyRow_(sheet, logged(AMY, '8177-13', 1, new Date()), 2);
  sheet.getRange = range;
  assert.equal(sheet.getRange(5, 3).getValue(), '8177-13');
});

test('the tabs this project makes hold their competency IDs as text from the start', () => {
  const { sandbox, exported } = load(['createSCRTabs_', 'createModule2Tabs_']);
  const ss = sandbox.SpreadsheetApp.create('New Ledger');
  sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  ['CENTRAL_LEDGER_SS_ID', 'ADMIN_SS_ID'].forEach((k) => sandbox.PropertiesService.getScriptProperties().setProperty(k, ss.getId()));
  const insert = ss.insertSheet.bind(ss);
  ss.insertSheet = (n) => likeSheets(insert(n));
  exported.createSCRTabs_();
  exported.createModule2Tabs_();
  [['CompetencyEvidence', 3], ['SCRSuggestions', 2], ['SCRDecisionLog', 3], ['AlignmentLog', 7], ['LessonContext', 10]].forEach(([name, col]) => {
    const row = new Array(col).fill('x');
    row[col - 1] = '8175-4';
    ss.getSheetByName(name).appendRow(row);
    assert.equal(ss.getSheetByName(name).getRange(2, col).getValue(), '8175-4', name);
  });
});

// ── The lesson and alignment rows (22, 26) ───────────────────────────────────

test('a lesson on one competency keeps it: the LessonContext row, the AlignmentLog row and the coverage', () => {
  const env = ledger('central-ledger', ['onLessonContextSubmit_', 'buildClassCompetencies_']);
  env.sandbox.PropertiesService.getScriptProperties().setProperty('M2_ENABLED', 'true');
  env.sandbox.PropertiesService.getScriptProperties().setProperty('CURRENT_TERM', '2026-27 S1');
  const lc = likeSheets(env.ss.insertSheet('LessonContext'));
  lc.appendRow(['lesson_id', 'teacher_email', 'submitted_at', 'lesson_date', 'period_or_class', 'activity_description', 'learning_objective', 'key_vocabulary',
    'prior_lesson_connection', 'competency_ids', 'status', 'alignment_logged_at', 'error_notes', 'term']);
  const reg = env.ss.insertSheet('CompetencyRegistry');
  reg.appendRow(['competency_id', 'competency_text', 'subject', 'grade_band', 'strand', 'teacher_email', 'active']);
  reg.appendRow(['8177-5', 'Price a product', 'Marketing', '9-12', 'Pricing', '', 'TRUE']);
  const today = new Date(), pad = (n) => String(n).padStart(2, '0');
  const res = env.x.onLessonContextSubmit_({ teacherEmail: TEACHER, lessonDate: today.getFullYear() + '-' + pad(today.getMonth() + 1) + '-' + pad(today.getDate()), periodOrClass: 'Period 3',
    activityDescription: 'Students set a price for three products.', learningObjective: 'Students will be able to set a price.', competencyIds: '8177-5' });
  assert.equal(res.success, true, JSON.stringify(res));
  assert.equal(lc.getRange(2, 10).getValue(), '8177-5');
  assert.deepEqual(env.all('AlignmentLog').map((r) => [r[6], r[7]]), [['8177-5', 'Price a product']]);
  assert.deepEqual([...env.x.buildClassCompetencies_([['h'], [1, 2, 3, 4, TEACHER, 5, may(5)]], TEACHER)], ['8177-5'], 'an older row, stored as a date');
});

// ── What the ratings' readers count before the repair ────────────────────────

test('a decision logged with its ID stored as a date counts, on the Student Dashboard too', () => {
  const at = new Date(2026, 10, 9), later = new Date(2026, 10, 20);
  ['student-dashboard', 'teacher-dashboard', 'central-ledger'].forEach((name) => {
    const env = ledger(name, ['readLatestScrRatings_', 'getConfig_', 'competencyCompletionFor_'], {
      SCRDecisionLog: [logged(AMY, '8177-5', 4, at), logged(AMY, String(may(5)), 2, later), logged(AMY, '8177-60', 3, at)],
    });
    assert.ok(isDate(env.all('SCRDecisionLog')[0][2]));
    const ratings = env.x.readLatestScrRatings_(env.ss, env.x.getConfig_()).get(AMY);
    assert.deepEqual(ratings.map((r) => [r.competencyId, r.rating]), [['8177-5', 2], ['8177-60', 3]], name);
    assert.deepEqual({ ...env.x.competencyCompletionFor_(ratings, { 8177: 108 }, ['8177'])[0] }, { course: '8177', done: 2, total: 108 }, name);
  });
});

// ── The repair (37b) ─────────────────────────────────────────────────────────

function broken() {
  const old = new Date(2026, 10, 9), newer = new Date(2026, 10, 20);
  const env = ledger('central-ledger', ['previewCompetencyIdRepair', 'applyCompetencyIdRepair'], {
    CompetencyEvidence: [met(AMY, '8177-5', 'W1')],
    SCRSuggestions: [suggested(AMY, '8177-5', 4), suggested(AMY, '8177-60'), decided(AMY, '8177-5', 2, newer), suggested(BO, '8177-6'), suggested(AMY, '8177-5'), suggested(BO, '8177-6'),
      suggested(AMY, '8177-5'), decided(BO, '8177-9', 3, old), decided(BO, '8177-9', 1, newer), decided(BO, '8177-9', 5, old)],
    SCRDecisionLog: [logged(AMY, '8177-5', 2, newer), logged(BO, '8177-9', 3, old), logged(BO, '8177-9', 1, newer)],
    AlignmentLog: [['A1', 'L1', new Date(), '2026-11-09', TEACHER, 'o', '8177-5', 't', 's']],
  });
  env.lessons = likeSheets(env.ss.insertSheet('LessonContext'));
  env.lessons.appendRow(['lesson_id', '', '', '', '', '', '', '', '', 'competency_ids', 'status']);
  [['L1', '8177-5'], ['L2', '8177-5,8177-60']].forEach(([id, comps]) => env.lessons.appendRow([id, '', '', '', '', '', '', '', '', comps, 'RECEIVED']));
  return env;
}

test('previewCompetencyIdRepair changes nothing and says what would change', () => {
  const env = broken();
  const before = JSON.stringify(Object.keys(HEADERS).map(env.all));
  const r = env.x.previewCompetencyIdRepair();
  assert.equal(JSON.stringify(Object.keys(HEADERS).map(env.all)), before);
  assert.deepEqual([r.fixed, ...r.sources.map((s) => s.fixed)].slice(0, 5), [1, 9, 3, 1, 1]);
  assert.deepEqual({ ...r.duplicates }, { extra: 6, removed: 5, kept: 1 });
  const said = env.logs.join('\n');
  assert.match(said, /SCRSuggestions: would rewrite 9 competency ID cell\(s\) stored as dates \(8177-5 4, 8177-6 2, 8177-9 3\)\./);
  assert.match(said, /SCRSuggestions: would remove 5 extra row\(s\).*; 1 more left in place, with a decision SCRDecisionLog doesn't hold\./);
  assert.match(said, /Nothing was changed\. To do it, run applyCompetencyIdRepair\(\)/);
  assert.doesNotMatch(said, /@/, 'no student is named');
});

test('applyCompetencyIdRepair: IDs become text, one row stays for each pair, the permanent record keeps every row', () => {
  const env = broken();
  const log = env.all('SCRDecisionLog').map((r) => r.filter((v, i) => i !== 2).map(String));
  const r = env.x.applyCompetencyIdRepair();
  assert.deepEqual({ ...r.duplicates }, { extra: 6, removed: 5, kept: 1 });
  assert.deepEqual(env.all('SCRSuggestions').map((x) => [x[0], x[1], x[6], x[8]]), [
    [AMY, '8177-60', 'SUGGESTED', ''], [AMY, '8177-5', 'CONFIRMED', 2], [BO, '8177-6', 'SUGGESTED', ''],
    [BO, '8177-9', 'CONFIRMED', 1], [BO, '8177-9', 'CONFIRMED', 5]], 'the 5 is in no log row, so it is not thrown away');
  assert.deepEqual(env.all('SCRDecisionLog').map((x) => x[2]), ['8177-5', '8177-9', '8177-9']);
  assert.deepEqual(env.all('SCRDecisionLog').map((x) => x.filter((v, i) => i !== 2).map(String)), log);
  assert.equal(env.all('CompetencyEvidence')[0][2], '8177-5');
  assert.equal(env.all('AlignmentLog')[0][6], '8177-5');
  assert.deepEqual(env.lessons.getRange(2, 10, 2, 2).getValues(), [['8177-5', 'RECEIVED'], ['8177-5,8177-60', 'RECEIVED']]);
  const again = env.x.applyCompetencyIdRepair();
  assert.deepEqual([again.fixed, ...again.sources.map((s) => s.fixed)].filter(Boolean), [], 'a second run finds nothing to rewrite');
  assert.deepEqual({ ...again.duplicates }, { extra: 1, removed: 0, kept: 1 });
  assert.equal(env.all('SCRSuggestions').length, 5);
});

test('the repair is for the script owner only', () => {
  const env = broken();
  env.sandbox.requireScriptOwner_ = () => { throw new Error('not the owner'); };
  assert.throws(() => env.x.applyCompetencyIdRepair(), /not the owner/);
  assert.equal(env.all('SCRSuggestions').length, 10);
});
