'use strict';
// A teacher corrects an AI result they disagree with (94, 94b, 94c; audit
// finding 25): Passed or Revise, and each goal. The change reaches everything
// that reads a result (the roster, the student's card, the best outcome per
// goal, the suggested ratings, the doc's header), is logged before it is made,
// and can be put back. Made-up students only.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { loadGasFiles, FakeDriveFile } = require('../harness/gas-sandbox');

const ROOT = path.join(__dirname, '..', '..');
const MAP = require('../../tools/gas-lint/project-map.json');
const files = (project) => MAP['cas-ccps:' + project].files.filter((f) => f.endsWith('.js')).map((f) => path.join(ROOT, f));
const TEACHER = 'teacher@example.com', AMY = 'amy@ccpsnet.net';
const plain = (v) => JSON.parse(JSON.stringify(v));
const DAY = 86400000;
const EV = ['evidence_id', 'student_email', 'competency_id', 'milestone_text', 'outcome', 'config_id', 'evaluated_at', 'student_file_id', 'archive_status'];
const SCRS = ['student_email', 'competency_id', 'suggested_rating', 'met_count', 'not_met_count', 'partial_count', 'status', 'last_computed_at',
  'confirmed_rating', 'confirmed_at', 'confirmed_by'];
const G1 = '8177-12 Plan a venue budget.', G2 = '8177-14 Price the tickets.', G3 = '8177-7 Name the audience.';

// The Ledger's sheets, and a project (teacher or student) reading them.
// opts: { attempt, result, status, firstPassed, checks: [[outcomes for G1, G2, G3], ...oldest first], also, alsoLater (ms after its goals), staging, queue, teacher }.
function setUp(project, viewer, exportsWanted, opts) {
  const o = Object.assign({ result: 'NEEDS_REVISION', checks: [['NOT_MET', 'PARTIALLY_MET', 'MET']] }, opts);
  const env = loadGasFiles(files(project), exportsWanted.concat('LEDGER', 'LEDGER_COL_COUNT'), { Session: {
    getActiveUser() { return { getEmail() { return viewer; } }; }, getEffectiveUser() { return { getEmail() { return TEACHER; } }; },
    getScriptTimeZone() { return 'America/New_York'; } } });
  const ss = env.sandbox.SpreadsheetApp.create('Central Ledger');
  const props = env.sandbox.PropertiesService.getScriptProperties();
  Object.entries({ CENTRAL_LEDGER_SS_ID: ss.getId(), ADMIN_SS_ID: ss.getId(), TEACHER_EMAIL: TEACHER }).forEach(([k, v]) => props.setProperty(k, v));
  const L = env.exported.LEDGER, now = Date.now(), n = o.checks.length;
  const ledger = ss.insertSheet('Ledger'), evidence = ss.insertSheet('CompetencyEvidence'), scr = ss.insertSheet('SCRSuggestions');
  ledger.appendRow(new Array(env.exported.LEDGER_COL_COUNT).fill('h'));
  evidence.appendRow(EV);
  scr.appendRow(SCRS);
  const at = (k) => new Date(now - (n - k) * DAY);
  const row = (id, extra) => {
    const r = new Array(env.exported.LEDGER_COL_COUNT).fill('');
    Object.assign(r, { [L.TIMESTAMP]: new Date(now - 9 * DAY), [L.GOOGLE_ID]: AMY, [L.CONFIG_ID]: id, [L.FILE_ID]: 'f-' + id, [L.STUDENT_NAME]: 'Amy Made-Up',
      [L.TEACHER_EMAIL]: TEACHER, [L.STATUS]: 'COMPLETE', [L.PERIOD]: '3', [L.COURSE_NAME]: '8177', [L.SUBMISSION_TS]: new Date(now - 2 * DAY),
      [L.ADMIN_FILE_URL]: 'https://docs.google.com/document/d/f-' + id + '/edit', [L.LAST_SCR_RATING]: 3 }, extra);
    ledger.appendRow(r);
  };
  row('A1', { [L.CHECK_COUNT]: n, [L.LAST_RESULT]: o.result, [L.STATUS]: o.status || 'COMPLETE', [L.FIRST_PASSED_AT]: o.firstPassed ? o.firstPassed(at) : '', [L.TEACHER_EMAIL]: o.teacher || TEACHER });
  row('NEW', { [L.STATUS]: 'ACTIVE', [L.LAST_SCR_RATING]: '' });
  let id = 0;
  const ev = (config, comp, text, outcome, when, email) => evidence.appendRow(['EVD-' + (++id), email || AMY, comp, text, outcome, config, when, 'f-' + config, '']);
  o.checks.forEach((c, k) => c.forEach((out, g) => ev('A1', ['8177-12', '8177-14', '8177-7'][g], [G1, G2, G3][g], out, at(k))));
  if (o.also) ev('A1', '8177-30', 'Also shown (tertiary competency)', 'MET', new Date(at(n - 1).getTime() + (o.alsoLater || 0)));
  // Two other assignments, so 8177-12 has three pieces and a suggested rating.
  ev('B1', '8177-12', G1, 'MET', at(0)); ev('C1', '8177-12', G1, 'MET', at(0));
  ev('A1x', '8177-12', G1, 'NOT_MET', at(0), 'ben@ccpsnet.net');
  scr.appendRow([AMY, '8177-12', 3, 2, 1, 0, 'SUGGESTED', new Date(now - 5 * DAY), '', '', '']);
  scr.appendRow([AMY, '8177-7', 2, 3, 0, 0, 'CONFIRMED', new Date(now - 5 * DAY), 2, new Date(now), TEACHER]);
  scr.appendRow(['ben@ccpsnet.net', '8177-12', '', 0, 1, 0, 'INSUFFICIENT_EVIDENCE', new Date(now - 5 * DAY), '', '', '']);
  if (o.staging) { const s = ss.insertSheet('STAGING_PIPELINE'); s.appendRow(['Timestamp', 'QueueRowRef', 'StudentFileID', 'ConfigID', 'TeacherEmail', 'Status']); s.appendRow([new Date(), '2', 'f-A1', 'A1', TEACHER, o.staging]); }
  if (o.queue) { const q = ss.insertSheet('ReviewQueue'); q.appendRow(['Timestamp', 'GoogleID', 'FileID', 'ConfigID', 'Text', 'Status', 'x']); q.appendRow([new Date(), AMY, 'f-A1', 'A1', '', o.queue, '']); }
  const vals = (sheet) => sheet.getDataRange().getValues().slice(1);
  return Object.assign(env, { ss, props, ledger, evidence, scr, at, vals,
    row: () => vals(ledger)[0],
    states: () => vals(evidence).filter((r) => r[5] === 'A1').map((r) => r[4] + (r[8] ? '/' + r[8] : '')),
    log: () => (ss.getSheetByName('ResultCorrections') ? vals(ss.getSheetByName('ResultCorrections')) : []) });
}
const teacher = (opts) => setUp('teacher-dashboard', TEACHER, ['getResultToCorrect', 'saveResultCorrection', 'getDashboardData', 'getTalkList', 'RC'], opts);
const save = (env, change) => plain(env.exported.saveResultCorrection('A1', Object.assign({ attempt: plain(env.exported.getResultToCorrect('A1')).attempt, reason: 'MISSED' }, change)));

test('the panel shows the latest check\'s result and goals, main goal first, in the student\'s words', () => {
  const env = teacher({ checks: [['MET', 'MET', 'MET'], ['NOT_MET', 'PARTIALLY_MET', 'MET']], also: true });
  const d = plain(env.exported.getResultToCorrect('A1'));
  assert.deepEqual([d.success, d.attempt, d.result, d.checkerResult, d.corrected], [true, 2, 'NEEDS_REVISION', 'NEEDS_REVISION', false]);
  assert.deepEqual(d.goals.map((g) => [g.text, g.comps, g.also, g.now, g.checker]), [
    ['Plan a venue budget', ['8177-12'], false, 'NOT_MET', 'NOT_MET'], ['Price the tickets', ['8177-14'], false, 'PARTIALLY_MET', 'PARTIALLY_MET'],
    ['Name the audience', ['8177-7'], false, 'MET', 'MET'], ['', ['8177-30'], true, 'MET', 'MET']]);
  assert.equal(d.reasons.length, 4);
});

test('Revise to Passed: the Ledger, the evidence, the unconfirmed rating and the log, and nobody else\'s rows', () => {
  const env = teacher();
  const L = env.exported.LEDGER;
  const before = env.vals(env.evidence);
  const out = save(env, { result: 'PASSED', goals: ['MET', 'PARTIALLY_MET', 'MET'] });
  assert.equal(out.success, true, out.error);
  assert.match(out.note, /card says you changed the AI's result/);
  assert.equal(env.row()[L.LAST_RESULT], 'PASSED');
  assert.ok(Date.now() - env.row()[L.FIRST_PASSED_AT].getTime() < 60000, 'first passed now, when the teacher said so');
  assert.equal(env.row()[L.CHECK_COUNT], 1, 'a correction is not a check');
  assert.deepEqual(env.states(), ['MET', 'PARTIALLY_MET', 'MET']);
  // Only one cell of the evidence changed, and no row was added.
  const after = env.vals(env.evidence);
  assert.equal(after.length, before.length);
  assert.deepEqual(after.flatMap((r, i) => r.map((c, j) => (String(c) !== String(before[i][j]) ? [i, j, c] : null)).filter(Boolean)), [[0, 4, 'MET']]);
  // The suggested rating is recalculated now: three pieces met.
  const scr = env.vals(env.scr);
  assert.deepEqual(scr[0].slice(1, 7), ['8177-12', 2, 3, 0, 0, 'SUGGESTED']);
  assert.deepEqual(scr[2].slice(0, 7), ['ben@ccpsnet.net', '8177-12', '', 0, 1, 0, 'INSUFFICIENT_EVIDENCE']);
  const log = env.log();
  assert.equal(log.length, 1);
  assert.deepEqual(log[0].slice(1), [TEACHER, AMY, 'f-A1', 'A1', 1, 'NEEDS_REVISION', 'NEEDS_REVISION', 'PASSED', '{"EVD-1":["NOT_MET","MET"]}', 'MISSED', 'YES']);
});

test('Passed to Revise: this check\'s pass is taken back, and an earlier check\'s better outcome no longer counts', () => {
  const env = teacher({ result: 'PASSED', checks: [['MET', 'MET', 'MET'], ['MET', 'PARTIALLY_MET', 'MET']], firstPassed: (at) => new Date(at(1).getTime() + 2000) });
  const L = env.exported.LEDGER;
  const out = save(env, { result: 'NEEDS_REVISION', goals: ['NOT_MET', 'PARTIALLY_MET', 'MET'], reason: 'GENEROUS' });
  assert.equal(out.success, true, out.error);
  assert.deepEqual([env.row()[L.LAST_RESULT], env.row()[L.FIRST_PASSED_AT]], ['NEEDS_REVISION', '']);
  assert.deepEqual(env.states(), ['MET/SET_ASIDE', 'MET', 'MET', 'NOT_MET', 'PARTIALLY_MET', 'MET'], 'only the goal that was lowered');
  assert.deepEqual(env.vals(env.scr)[0].slice(1, 7), ['8177-12', 3, 2, 1, 0, 'SUGGESTED']);
  assert.deepEqual(plain(env.exported.getResultToCorrect('A1')).goals.map((g) => [g.now, g.checker]), [['NOT_MET', 'MET'], ['PARTIALLY_MET', 'PARTIALLY_MET'], ['MET', 'MET']]);
  const s = plain(env.exported.getDashboardData('ALL')).students.find((x) => x.configId === 'A1');
  assert.deepEqual([s.evalState, s.corrected, s.lastScrRating], ['NOT_PASSING', true, null], 'and the AI\'s passing rating isn\'t shown beside Revise');
  assert.equal(plain(teacher().exported.getDashboardData('ALL')).students.find((x) => x.configId === 'A1').lastScrRating, 3, 'shown while the result is the AI\'s');
});

test('an earlier check\'s pass stays when only the latest one is taken back', () => {
  const first = new Date(Date.now() - 20 * DAY);
  const env = teacher({ result: 'PASSED', checks: [['MET', 'MET', 'MET'], ['MET', 'MET', 'MET']], firstPassed: () => first });
  assert.equal(save(env, { result: 'NEEDS_REVISION', goals: ['PARTIALLY_MET', 'MET', 'MET'] }).success, true);
  assert.equal(env.row()[env.exported.LEDGER.FIRST_PASSED_AT].getTime(), first.getTime());
  assert.equal(plain(env.exported.getDashboardData('ALL')).students.find((x) => x.configId === 'A1').evalState, 'PASSED_BEFORE');
});

test('put back: every cell is as the AI had it, the log says so, and no reason is asked', () => {
  const opts = { result: 'PASSED', checks: [['MET', 'MET', 'MET'], ['MET', 'PARTIALLY_MET', 'MET']], also: true, firstPassed: (at) => new Date(at(1).getTime()) };
  const env = teacher(opts);
  const L = env.exported.LEDGER, before = [env.vals(env.evidence), env.row()[L.LAST_RESULT], env.row()[L.FIRST_PASSED_AT]].map(String);
  assert.equal(save(env, { result: 'NEEDS_REVISION', goals: ['NOT_MET', 'NOT_MET', 'MET', 'SET_ASIDE'] }).success, true);
  assert.equal(save(env, { result: 'NEEDS_REVISION', goals: ['PARTIALLY_MET', 'NOT_MET', 'MET', 'SET_ASIDE'] }).success, true, 'changed again');
  const d = plain(env.exported.getResultToCorrect('A1'));
  assert.deepEqual([d.checkerResult, d.goals.map((g) => g.checker)], ['PASSED', ['MET', 'PARTIALLY_MET', 'MET', 'MET']], 'the AI\'s own, not the last save\'s');
  const out = save(env, { result: d.checkerResult, goals: d.goals.map((g) => g.checker), reason: '' });
  assert.deepEqual([out.success, out.corrected, out.error], [true, false, undefined]);
  assert.deepEqual([env.vals(env.evidence), env.row()[L.LAST_RESULT], env.row()[L.FIRST_PASSED_AT]].map(String), before);
  assert.deepEqual(env.log().map((r) => [r[10], r[11]]), [['MISSED', 'YES'], ['MISSED', 'YES'], ['PUT_BACK', 'NO']]);
  assert.equal(plain(env.exported.getDashboardData('ALL')).students.find((x) => x.configId === 'A1').corrected, false);
});

// Checks made before 2026-12-21 wrote their extra row a moment after their goals.
test('an extra row written after its goals doesn\'t hide them: the change reaches the evidence, the unlock and the rating', () => {
  for (const alsoLater of [0, 1, 400, 5000]) {
    const env = teacher({ also: true, alsoLater });
    const d = plain(env.exported.getResultToCorrect('A1'));
    assert.deepEqual(d.goals.map((g) => [g.comps[0], g.also, g.now]), [['8177-12', false, 'NOT_MET'], ['8177-14', false, 'PARTIALLY_MET'], ['8177-7', false, 'MET'], ['8177-30', true, 'MET']], alsoLater + ' ms');
    assert.match(save(env, { result: 'PASSED', goals: ['MET'] }).error, /each goal/);
    assert.equal(save(env, { result: 'PASSED', goals: ['MET', 'PARTIALLY_MET', 'MET', 'MET'] }).success, true);
    assert.deepEqual(env.states(), ['MET', 'PARTIALLY_MET', 'MET', 'MET']);
    assert.equal(env.sandbox._lpLatestOutcomes_(env.evidence)['f-A1']['8177-12'].outcome, 'MET', 'what opens the next part');
    assert.deepEqual(env.vals(env.scr)[0].slice(1, 7), ['8177-12', 2, 3, 0, 0, 'SUGGESTED']);
  }
  // Taken back, the pass was this check's although FirstPassedAt is before the extra row.
  const back = teacher({ result: 'PASSED', checks: [['MET', 'MET', 'MET'], ['MET', 'MET', 'MET']], also: true, alsoLater: 5000, firstPassed: (at) => new Date(at(1).getTime() + 2000) });
  assert.equal(save(back, { result: 'NEEDS_REVISION', goals: ['NOT_MET', 'MET', 'MET', 'MET'] }).success, true);
  assert.equal(back.row()[back.exported.LEDGER.FIRST_PASSED_AT], '');
  // An earlier check's extra is not the latest check's.
  const old = teacher({ checks: [['MET', 'MET', 'MET'], ['NOT_MET', 'MET', 'MET']] });
  old.evidence.appendRow(['EVD-OLD', AMY, '8177-31', 'Also shown (tertiary competency)', 'MET', 'A1', new Date(old.at(0).getTime() + 400), 'f-A1', '']);
  assert.deepEqual(plain(old.exported.getResultToCorrect('A1')).goals.map((g) => g.also), [false, false, false]);
});

test('raising a goal never cancels an earlier check\'s better outcome; lowering it does, and putting it back undoes that', () => {
  const env = teacher({ checks: [['NOT_MET', 'MET', 'MET'], ['MET', 'NOT_MET', 'MET']] });
  assert.equal(save(env, { result: 'PASSED', goals: ['MET', 'PARTIALLY_MET', 'MET'] }).success, true);
  assert.deepEqual(env.states(), ['NOT_MET', 'MET', 'MET', 'MET', 'PARTIALLY_MET', 'MET']);
  // Lowered, then put back as the AI had it, or raised past it: the earlier outcome counts again.
  for (const then of ['PARTIALLY_MET', 'MET']) {
    const two = teacher({ checks: [['NOT_MET', 'MET', 'MET'], ['MET', 'PARTIALLY_MET', 'MET']] });
    assert.equal(save(two, { result: 'NEEDS_REVISION', goals: ['MET', 'NOT_MET', 'MET'] }).success, true);
    assert.equal(two.states()[1], 'MET/SET_ASIDE');
    assert.equal(save(two, { result: 'NEEDS_REVISION', goals: ['MET', then, 'MET'] }).success, true);
    assert.equal(two.states()[1], 'MET');
  }
});

test('Revise on work marked Done takes the mark off, so the student can submit again; Passed puts it back', () => {
  const done = { result: 'PASSED', checks: [['MET', 'MET', 'MET']], status: 'COMPLIANT', firstPassed: (at) => at(0) };
  const all = ['MET', 'MET', 'MET'], low = ['NOT_MET', 'MET', 'MET'];
  const env = teacher(done), L = env.exported.LEDGER, now = () => [env.row()[L.STATUS], env.row()[L.LAST_RESULT]];
  const student = setUp('student-dashboard', AMY, ['resolveStudentPill_', 'DASH_NO_SUBMIT_STATUSES'], {}).exported;
  const out = save(env, { result: 'NEEDS_REVISION', goals: low, reason: 'GENEROUS' });
  assert.match(out.note, /That mark is off, so the student can submit again/);
  assert.deepEqual(now(), ['COMPLETE', 'NEEDS_REVISION']);
  assert.equal(plain(student.DASH_NO_SUBMIT_STATUSES)[now()[0]], undefined, 'Submit isn\'t refused');
  assert.equal(student.resolveStudentPill_(now()[0], undefined, now()[1]), 'Revise');
  assert.deepEqual(JSON.parse(env.log()[0][9]).LEDGER_STATUS, ['COMPLIANT', 'COMPLETE'], 'logged like the rest');
  assert.equal(save(env, { result: 'NEEDS_REVISION', goals: ['PARTIALLY_MET', 'MET', 'MET'] }).success, true);
  assert.match(save(env, { result: 'PASSED', goals: all, reason: '' }).note, /marked Done again/);
  assert.deepEqual(now(), ['COMPLIANT', 'PASSED']);
  // Not Done before: Passed doesn't make it so. A goal alone leaves the mark. A newer check starts over.
  const plainRow = teacher(Object.assign({}, done, { status: 'COMPLETE' }));
  assert.equal(save(plainRow, { result: 'NEEDS_REVISION', goals: low }).success, true);
  assert.doesNotMatch(save(plainRow, { result: 'PASSED', goals: all, reason: '' }).note, /Done/);
  assert.equal(plainRow.row()[L.STATUS], 'COMPLETE');
  const goal = teacher(done);
  assert.equal(save(goal, { result: 'PASSED', goals: ['MET', 'PARTIALLY_MET', 'MET'] }).success, true);
  assert.equal(goal.row()[L.STATUS], 'COMPLIANT');
  assert.equal(save(goal, { result: 'NEEDS_REVISION', goals: low }).success, true);
  goal.ledger.getRange(2, L.CHECK_COUNT + 1).setValue(2);
  assert.doesNotMatch(save(goal, { result: 'PASSED', goals: all }).note, /Done/);
  assert.equal(goal.row()[L.STATUS], 'COMPLETE');
});

// A save that stops at its first write to one column of a sheet.
function cutOff(sheet, column, fn) {
  const getRange = sheet.getRange.bind(sheet), stop = () => { throw new Error('cut off'); };
  sheet.getRange = (r, c, n, w) => { const x = getRange(r, c, n, w); if (r > 1 && c === column) x.setValue = x.setValues = stop; return x; };
  try { return fn(); } finally { sheet.getRange = getRange; }
}

test('a save cut off part way can be pressed again, or put back, and the Done mark ends up right', () => {
  const low = { result: 'NEEDS_REVISION', goals: ['NOT_MET', 'MET', 'MET'] }, back = { result: 'PASSED', goals: ['MET', 'MET', 'MET'], reason: '' };
  const start = () => teacher({ result: 'PASSED', checks: [['MET', 'MET', 'MET']], status: 'COMPLIANT' });
  const L = start().exported.LEDGER, now = (env) => [env.row()[L.STATUS], env.row()[L.LAST_RESULT], env.states()[0]];
  for (const [sheet, column] of [['evidence', 5], ['ledger', L.STATUS + 1], ['ledger', L.LAST_RESULT + 1]]) {
    const cut = (env, change) => assert.match(cutOff(env[sheet], column, () => save(env, change)).error, /could not be saved in full/, sheet + column);
    const again = start(); // cut off, then the same save again
    cut(again, low);
    assert.match(save(again, low).note, /That mark is off/);
    assert.deepEqual(now(again), ['COMPLETE', 'NEEDS_REVISION', 'NOT_MET']);
    cut(again, back);
    assert.equal(save(again, back).success, true);
    assert.deepEqual(now(again), ['COMPLIANT', 'PASSED', 'MET'], sheet + column);
    if (sheet === 'evidence') continue; // nothing was changed yet
    const other = start(); // cut off, then put back instead
    cut(other, low);
    assert.equal(save(other, back).success, true);
    assert.deepEqual(now(other), ['COMPLIANT', 'PASSED', 'MET'], sheet + column);
  }
});

test('putting back an AI\'s Revise the teacher had marked Done keeps it Done; a mark made on the teacher\'s own Passed comes off', () => {
  const pass = { result: 'PASSED', goals: ['MET', 'PARTIALLY_MET', 'MET'] }, back = { result: 'NEEDS_REVISION', goals: ['NOT_MET', 'PARTIALLY_MET', 'MET'], reason: '' };
  const env = teacher({ status: 'COMPLIANT' }), L = env.exported.LEDGER;
  assert.equal(save(env, pass).success, true);
  assert.doesNotMatch(save(env, back).note, /mark is off/);
  assert.deepEqual([env.row()[L.STATUS], env.row()[L.LAST_RESULT]], ['COMPLIANT', 'NEEDS_REVISION']);
  const later = teacher();
  assert.equal(save(later, pass).success, true);
  later.ledger.getRange(2, L.STATUS + 1).setValue('COMPLIANT');
  assert.match(save(later, back).note, /mark is off/);
  assert.equal(later.row()[L.STATUS], 'COMPLETE');
});

test('reopened work isn\'t "turned in again" to the family: the time the Done mark stamped goes', () => {
  const env = teacher({ result: 'PASSED', checks: [['MET', 'MET', 'MET']], status: 'COMPLIANT' }), L = env.exported.LEDGER;
  const checked = new Date(Date.now() - 2 * DAY), marked = new Date(Date.now() - DAY);
  env.ledger.getRange(2, L.SUBMISSION_TS + 1).setValue(marked); // 10 writes it with the mark
  env.ledger.getRange(2, L.LAST_EVAL + 1).setValue(checked);
  assert.equal(save(env, { result: 'NEEDS_REVISION', goals: ['NOT_MET', 'MET', 'MET'] }).success, true);
  const r = env.row();
  assert.equal(r[L.SUBMISSION_TS].getTime(), checked.getTime());
  assert.equal(env.sandbox._prItemStatus_({ status: r[L.STATUS], lastResult: r[L.LAST_RESULT], submittedAt: r[L.SUBMISSION_TS], lastEval: r[L.LAST_EVAL], firstPassedAt: r[L.FIRST_PASSED_AT] }).key, 'REVISING');
  // Turned in before the check, or never marked Done: the time is the student's.
  for (const [status, at] of [['COMPLIANT', new Date(checked.getTime() - DAY)], ['COMPLETE', marked]]) {
    const other = teacher({ result: 'PASSED', checks: [['MET', 'MET', 'MET']], status });
    other.ledger.getRange(2, L.SUBMISSION_TS + 1).setValue(at);
    other.ledger.getRange(2, L.LAST_EVAL + 1).setValue(checked);
    assert.equal(save(other, { result: 'NEEDS_REVISION', goals: ['NOT_MET', 'MET', 'MET'] }).success, true);
    assert.equal(other.row()[L.SUBMISSION_TS].getTime(), at.getTime(), status);
  }
});

test('reopened work its student could only view goes back to editing; nothing else is shared', () => {
  const low = { result: 'NEEDS_REVISION', goals: ['NOT_MET', 'MET', 'MET'] };
  const run = (access, opts) => {
    const env = teacher(Object.assign({ result: 'PASSED', checks: [['MET', 'MET', 'MET']], status: 'COMPLIANT' }, opts));
    const f = new FakeDriveFile('f-A1', 'work', 'application/vnd.google-apps.document');
    if (access) f._setRole(AMY, access);
    env.sandbox.DriveApp.getFileById = (id) => { if (!access) throw new Error('no such file'); assert.equal(id, 'f-A1'); return f; };
    return [save(env, low).note, f._access(AMY), f.isShareableByEditors()];
  };
  const viewer = run('viewer');
  assert.deepEqual(viewer.slice(1), ['editor', false], 'and can\'t share it on');
  assert.doesNotMatch(viewer[0], /still edit/);
  assert.deepEqual(run('editor').slice(1), ['editor', true], 'left as it was');
  assert.equal(run('viewer', { status: 'COMPLETE' })[1], 'viewer', 'only work the Done mark closed');
  assert.match(run('')[0], /That mark is off.*check that they can still edit it/);
});

test('two goals that share a competency: lowering one sets the earlier outcome aside, whichever comes last', () => {
  for (const goals of [['NOT_MET', 'PARTIALLY_MET', 'MET'], ['NOT_MET', 'NOT_MET', 'MET'], ['PARTIALLY_MET', 'NOT_MET', 'MET']]) {
    const env = teacher({ checks: [['MET', 'MET', 'MET'], ['PARTIALLY_MET', 'NOT_MET', 'MET']] });
    env.vals(env.evidence).forEach((r, i) => { if (r[5] === 'A1' && r[2] === '8177-14') env.evidence.getRange(i + 2, 3).setValue('8177-12'); });
    const lowered = goals[0] === 'NOT_MET';
    const out = save(env, { result: 'NEEDS_REVISION', goals });
    assert.equal(out.success, lowered, out.error);
    assert.deepEqual(env.states().slice(0, 2), lowered ? ['MET/SET_ASIDE', 'MET/SET_ASIDE'] : ['MET', 'MET'], goals.join());
  }
});

test('a log that can\'t be read never stops the class list from loading', () => {
  const env = teacher();
  env.sandbox.resultCorrectionRows_ = () => { throw new Error('no'); };
  assert.equal(plain(env.exported.getDashboardData('ALL')).students.length, 2);
});

test('an extra competency the AI credited can be left out, without touching the result', () => {
  const env = teacher({ result: 'PASSED', checks: [['MET', 'MET', 'MET']], also: true });
  assert.equal(save(env, { result: 'PASSED', goals: ['MET', 'MET', 'MET', 'SET_ASIDE'] }).success, true);
  assert.deepEqual(env.states(), ['MET', 'MET', 'MET', 'MET/SET_ASIDE']);
  assert.match(save(env, { result: 'PASSED', goals: ['SET_ASIDE', 'MET', 'MET', 'MET'] }).error, /each goal/, 'a goal of the assignment is judged, not left out');
});

test('a rating the teacher already decided stays, and they are told', () => {
  const env = teacher();
  const was = String(env.vals(env.scr)[1]);
  const out = save(env, { result: 'NEEDS_REVISION', goals: ['NOT_MET', 'PARTIALLY_MET', 'NOT_MET'] });
  assert.match(out.note, /already decided the rating for 8177-7.*stays as you set it/);
  assert.equal(String(env.vals(env.scr)[1]), was);
});

test('refused, with nothing changed: a pass its goals don\'t support, no reason, no change, a newer check, not theirs, not checked', () => {
  const env = teacher();
  const before = String(env.vals(env.evidence)) + env.vals(env.ledger);
  const same = ['NOT_MET', 'PARTIALLY_MET', 'MET'];
  for (const [change, why] of [
    [{ result: 'PASSED', goals: same }, /first goal must be shown/], [{ result: 'PASSED', goals: ['MET', 'NOT_MET', 'MET'] }, /not shown yet/],
    [{ result: 'PASSED', goals: ['MET', 'MET', 'MET'], reason: '' }, /reason/], [{ result: 'PASSED', goals: ['MET', 'MET', 'MET'], reason: 'toString' }, /reason/],
    [{ result: 'NEEDS_REVISION', goals: same }, /Nothing was changed/], [{ result: 'PASSED', goals: ['MET'] }, /each goal/],
    [{ result: 'PASSED', goals: ['=1+1', 'MET', 'MET'] }, /each goal/], [{ result: 'DONE', goals: same }, /Passed or Revise/],
    [{ result: 'PASSED', goals: ['MET', 'MET', 'MET'], attempt: 0 }, /newer check/]]) assert.match(save(env, change).error, why);
  assert.match(plain(env.exported.getResultToCorrect('NEW')).error, /hasn't checked/);
  for (const id of ['nope', '', undefined]) assert.match(plain(env.exported.getResultToCorrect(id)).error, /not in your classes/);
  assert.match(plain(teacher({ teacher: 'someone.else@example.com' }).exported.getResultToCorrect('A1')).error, /not in your classes/);
  env.props.setProperty('TEACHER_EMAIL', 'someone.else@example.com');
  assert.equal(plain(env.exported.getResultToCorrect('A1')).error, 'Not authorized.');
  assert.equal(plain(env.exported.saveResultCorrection('A1', { attempt: 1, result: 'PASSED', goals: ['MET', 'MET', 'MET'], reason: 'MISSED' })).error, 'Not authorized.');
  assert.equal(String(env.vals(env.evidence)) + env.vals(env.ledger), before);
  assert.equal(env.log().length, 0);
});

test('work in line, being checked or held can\'t be changed: its new result would overwrite it', () => {
  for (const o of [{ staging: 'IN_PROCESS' }, { staging: 'HELD' }, { staging: 'PENDING_INFERENCE' }, { queue: 'PENDING' }, { queue: 'STAGED' }]) {
    assert.match(plain(teacher(o).exported.getResultToCorrect('A1')).error, /in line, being checked, or its feedback is held/, JSON.stringify(o));
  }
  assert.equal(plain(teacher({ staging: 'COMPLETE', queue: 'COMPLETE' }).exported.getResultToCorrect('A1')).success, true);
});

test('logged before anything changes: if the log can\'t be written, nothing is', () => {
  const env = teacher();
  const insert = env.ss.insertSheet.bind(env.ss);
  env.ss.insertSheet = (n) => { if (n === 'ResultCorrections') throw new Error('no room'); return insert(n); };
  assert.match(save(env, { result: 'PASSED', goals: ['MET', 'MET', 'MET'] }).error, /could not be saved in full/);
  assert.deepEqual([env.states(), env.row()[env.exported.LEDGER.LAST_RESULT]], [['NOT_MET', 'PARTIALLY_MET', 'MET'], 'NEEDS_REVISION']);
});

test('rows that moved between reading and writing: refused, not written onto someone else\'s', () => {
  const env = teacher();
  const attempt = 1, S = env.sandbox;
  const real = S.LockService.getScriptLock;
  // The Ledger project deletes a row above while this save is planning: play it at the ID check.
  const getRange = env.evidence.getRange.bind(env.evidence);
  env.evidence.getRange = (r, c, n, w) => { const x = getRange(r, c, n, w); if (r === 1 && c === 1 && w === 1) { const v = x.getValues(); v.splice(1, 1); return { getValues: () => v }; } return x; };
  assert.equal(real, S.LockService.getScriptLock);
  assert.match(plain(env.exported.saveResultCorrection('A1', { attempt, result: 'PASSED', goals: ['MET', 'MET', 'MET'], reason: 'MISSED' })).error, /could not be saved/);
  assert.deepEqual([env.states(), env.log().length], [['NOT_MET', 'PARTIALLY_MET', 'MET'], 0]);
});

test('a corrected main goal opens the next part (68 reads it as met), and the panel says when', () => {
  const env = teacher();
  const met = () => env.sandbox._lpLatestOutcomes_(env.evidence)['f-A1']['8177-12'].outcome;
  assert.equal(met(), 'NOT_MET');
  env.sandbox.partOfConfigId_ = () => ({ n: 1, next: { n: 2 } });
  assert.match(save(env, { result: 'PASSED', goals: ['MET', 'MET', 'MET'] }).note, /If Part 2 is still locked, it opens within about 15 minutes/);
  assert.equal(met(), 'MET');
  // Help after the save that fails is not the save failing.
  const env2 = teacher();
  env2.sandbox.partOfConfigId_ = () => { throw new Error('no lesson data'); };
  env2.sandbox.computeSuggestion_ = () => { throw new Error('no'); };
  assert.equal(save(env2, { result: 'PASSED', goals: ['MET', 'MET', 'MET'] }).success, true);
});

// ── The student ─────────────────────────────────────────────────────────────

test('the student\'s card says the teacher changed it, shows the new result, and stops saying so after a newer check', () => {
  const env = setUp('student-dashboard', AMY, ['getStudentDashboardData', 'RESULT_CORRECTIONS_HEADERS'], { result: 'PASSED', checks: [['MET', 'MET', 'MET']] });
  const card = () => plain(env.exported.getStudentDashboardData()).assignments.find((a) => a.configId === 'A1');
  assert.doesNotMatch(card().statusNote, /changed/);
  const log = env.ss.insertSheet('ResultCorrections');
  log.appendRow(plain(env.exported.RESULT_CORRECTIONS_HEADERS));
  const saved = (attempt, stands) => log.appendRow([new Date(), TEACHER, AMY, 'f-A1', 'A1', attempt, 'NEEDS_REVISION', 'NEEDS_REVISION', 'PASSED', '{}', 'MISSED', stands]);
  saved(1, 'YES');
  assert.equal(card().statusPill, 'Passed ✓');
  assert.match(card().statusNote, /^Your teacher reviewed this work and changed the AI’s result\. Feedback is ready/);
  assert.equal(card().corrected, true, 'so the page doesn\'t call the result the AI\'s');
  saved(1, 'NO');
  assert.doesNotMatch(card().statusNote, /changed/, 'put back');
  saved(1, 'YES');
  env.ledger.getRange(2, env.exported.LEDGER.CHECK_COUNT + 1).setValue(2);
  assert.doesNotMatch(card().statusNote, /changed/, 'a newer check is a new result');
});

// ── What else reads these rows ──────────────────────────────────────────────

test('reactivating archived evidence leaves what a teacher set aside', () => {
  const src = fs.readFileSync(path.join(ROOT, 'cas-ccps/scripts/30_SCRSuggestionEngine.js'), 'utf8');
  const fn = src.slice(src.indexOf('function reactivateCompetencyEvidence()'));
  assert.match(fn.slice(0, fn.indexOf('\n}\n')), /!== "ARCHIVED"\) continue/);
});

// ── The panel's script ──────────────────────────────────────────────────────

function panel(d) {
  const html = fs.readFileSync(path.join(ROOT, 'cas-ccps/scripts/94c_ResultCorrectionPanel.html'), 'utf8');
  const els = {}, calls = [];
  const el = (id) => (els[id] = els[id] || { id, value: '', innerHTML: '', textContent: '', hidden: false, disabled: false, classList: { s: new Set(), add(x) { this.s.add(x); }, remove(x) { this.s.delete(x); }, contains(x) { return this.s.has(x); } }, focus() {} });
  const radios = [{ value: 'PASSED' }, { value: 'NEEDS_REVISION' }];
  let ok = null;
  const out = { hold: false };
  const run = { withSuccessHandler(f) { ok = f; return run; }, withFailureHandler() { return run; },
    getResultToCorrect() { ok(d); }, saveResultCorrection(...a) { calls.push(a); out.answer = () => ok({ success: true, note: 'Saved.' }); if (!out.hold) out.answer(); } };
  const ctx = vm.createContext({ google: { script: { run } }, loadData() { calls.push('reload'); }, showToast() {}, safeDocUrl: (u) => u, escNum: (n) => String(n),
    esc: (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'), jsAttr: (s) => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'"),
    document: { getElementById: el, querySelector: () => ({ focus() {} }), querySelectorAll: () => radios, addEventListener() {} } });
  vm.runInContext(html.slice(html.indexOf('<script>') + 8, html.indexOf('</script>')), ctx);
  return Object.assign(out, { ctx, el, radios, calls, goals: () => plain(vm.runInContext('_rc.goals', ctx)), result: () => vm.runInContext('_rc.result', ctx) });
}
const VIEW = { success: true, attempt: 1, result: 'NEEDS_REVISION', checkerResult: 'NEEDS_REVISION', corrected: false, docUrl: 'https://docs.google.com/x',
  goals: [{ text: 'Plan <b>', comps: ['8177-12'], also: false, now: 'NOT_MET', checker: 'NOT_MET' }, { text: 'Price', comps: ['8177-14'], also: false, now: 'NOT_MET', checker: 'NOT_MET' },
    { text: '', comps: ['8177-30'], also: true, now: 'MET', checker: 'MET' }], reasons: [{ key: 'MISSED', label: 'missed' }] };

test('choosing Passed raises the goals that fall short, lowering one turns it back to Revise, and it says so', () => {
  const p = panel(VIEW);
  p.ctx.openResultCorrection('A1', 'Amy', null);
  assert.match(p.el('rc-body').innerHTML, /Plan &lt;b>/);
  assert.equal(p.el('rc-save').disabled, true, 'nothing changed yet');
  p.ctx.rcPickResult('PASSED');
  assert.deepEqual(p.goals(), ['MET', 'PARTIALLY_MET', 'MET']);
  assert.match(p.el('rc-msg').textContent, /Raised 2 goals/);
  assert.equal(p.el('rc-ai-0').textContent, 'The AI said: Not shown yet');
  assert.equal(p.el('rc-save').disabled, true, 'a reason first');
  p.el('rc-reason').value = 'MISSED'; p.ctx.rcRefresh('');
  assert.equal(p.el('rc-save').disabled, false);
  p.ctx.rcPickGoal(1, 'NOT_MET');
  assert.equal(p.result(), 'NEEDS_REVISION');
  assert.match(p.el('rc-msg').textContent, /now Revise/);
  p.ctx.rcPickGoal(2, 'SET_ASIDE');
  p.ctx.rcPickResult('PASSED');
  assert.deepEqual(p.goals(), ['MET', 'PARTIALLY_MET', 'SET_ASIDE'], 'an extra never decides a pass');
  p.ctx.saveResultCorrectionNow();
  assert.deepEqual(plain(p.calls[0]), ['A1', { attempt: 1, result: 'PASSED', goals: ['MET', 'PARTIALLY_MET', 'SET_ASIDE'], reason: 'MISSED' }]);
  p.ctx.closeResultCorrection();
  assert.equal(p.calls[1], 'reload');
  // Closed while it saves: the roster is read again once the answer is in.
  const q = panel(VIEW);
  q.ctx.openResultCorrection('A1', 'Amy', null);
  q.ctx.rcPickResult('PASSED');
  q.hold = true; q.ctx.saveResultCorrectionNow(); q.ctx.closeResultCorrection(); q.answer();
  assert.deepEqual(q.calls.slice(1), ['reload', 'reload']);
});

test('putting it back needs no reason; a work with no goals is only Passed or Revise', () => {
  const v = plain(VIEW); v.corrected = true; v.result = 'PASSED'; v.goals[0].now = 'MET'; v.goals[1].now = 'MET';
  const p = panel(v);
  p.ctx.openResultCorrection('A1', 'Amy', null);
  p.ctx.rcPutBack();
  assert.deepEqual([p.result(), p.goals(), p.el('rc-save').disabled], ['NEEDS_REVISION', ['NOT_MET', 'NOT_MET', 'MET'], false]);
  const bare = panel(Object.assign(plain(VIEW), { goals: [] }));
  bare.ctx.openResultCorrection('A1', 'Amy', null);
  assert.doesNotMatch(bare.el('rc-body').innerHTML, /What the work shows/);
  bare.ctx.rcPickResult('PASSED');
  assert.equal(bare.result(), 'PASSED');
});

test('the row\'s button: checked and settled work only, and one per checked part', () => {
  const p = panel(VIEW);
  const s = { configId: 'c1', name: 'Amy', assignmentName: 'Budget', checkCount: 1, statusClass: 'evaluated' };
  assert.match(p.ctx.correctionRowHtml(s), /openResultCorrection\('c1'/);
  assert.match(p.ctx.correctionRowHtml(Object.assign({ corrected: true }, s)), /You changed the AI's result/);
  for (const x of [{ checkCount: 0 }, { statusClass: 'held' }, { statusClass: 'active' }, { statusClass: 'queued' }, { statusClass: 'flagged' }]) assert.equal(p.ctx.correctionRowHtml(Object.assign({}, s, x)), '');
  const part = (n, o) => Object.assign({ n, open: true, configId: 'p' + n, checkCount: 1, statusClass: 'evaluated' }, o);
  const html = p.ctx.correctionRowHtml(Object.assign({}, s, { part: { n: 2 }, parts: [part(1), part(2), part(3, { open: false, checkCount: 0 })] }));
  assert.deepEqual([...html.matchAll(/>(Change result[^<]*)</g)].map((m) => m[1]), ['Change result, Part 1', 'Change result, Part 2']);
  // Its spoken name starts with the words on it, for someone using voice control (WCAG 2.5.3).
  assert.deepEqual([...html.matchAll(/aria-label="([^"]*)"/g)].map((m) => m[1]), ['Change result, Part 1 for Amy', 'Change result, Part 2 for Amy']);
});

// ── The doc's header, and the Talk to list ──────────────────────────────────

test('the doc\'s feedback line follows the result, and goes back to the AI\'s own line when it is put back', () => {
  const env = teacher();
  const set = [];
  env.sandbox.docFeedbackCommentUrl_ = () => 'https://docs.google.com/document/d/x/edit?disco=abc';
  env.sandbox.setDocFeedbackStatus_ = (id, state, o) => { set.push([id, state, plain(o)]); return true; };
  assert.equal(save(env, { result: 'PASSED', goals: ['MET', 'MET', 'MET'] }).success, true);
  assert.equal(save(env, { result: 'PASSED', goals: ['MET', 'PARTIALLY_MET', 'MET'] }).success, true, 'a goal alone doesn\'t touch the doc');
  assert.equal(save(env, { result: 'NEEDS_REVISION', goals: ['NOT_MET', 'PARTIALLY_MET', 'MET'] }).success, true);
  assert.deepEqual(set.map((x) => x.slice(0, 2)), [['f-A1', 'TEACHER_PASSED'], ['f-A1', 'REVISE']]);
  assert.deepEqual(set[0][2], { commentUrl: 'https://docs.google.com/document/d/x/edit?disco=abc', inComments: true, onSlides: false });
  const src = fs.readFileSync(path.join(ROOT, 'cas-ccps/scripts/63_DocHeader.js'), 'utf8');
  for (const s of ['TEACHER_PASSED', 'TEACHER_REVISE']) assert.match(src, new RegExp('\\n  ' + s + ': \\{ text: ".*Your teacher changed the AI\'s result.*\\{where\\}'));
});

test('after "The feedback was wrong", and only then, the Talk to list offers to change that result', () => {
  const html = fs.readFileSync(path.join(ROOT, 'cas-ccps/scripts/91e_TalkListPanel.html'), 'utf8');
  const q = { id: 'q1', configId: 'A1', studentEmail: 'a@x', name: 'Amy <b>', assignment: 'Lesson 6', attempt: 2, reason: 'r', requestedAt: 'x', usedThisTerm: 1, days: 0 };
  const els = { 'tk-out-0': { value: 'WRONG' }, 'tk-concern-0': { checked: false }, 'talk-list': { hidden: false, innerHTML: '' } };
  let ok = null, answer = { success: true, open: [], outcomes: [], cap: 3 };
  const run = { withSuccessHandler(f) { ok = f; return run; }, withFailureHandler() { return run; }, getTalkList() { ok({ success: true, open: [q], outcomes: [], cap: 3 }); }, markTalked() { ok(answer); } };
  const ctx = vm.createContext({ google: { script: { run } }, setInterval() {}, safeDocUrl: () => '', workTypeShort: () => '', escNum: String, jsAttr: String,
    esc: (s) => String(s || '').replace(/</g, '&lt;'), document: { getElementById: (id) => els[id], addEventListener() {} } });
  vm.runInContext(html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>')), ctx);
  const talked = () => { ctx.loadTalkList(); ctx.markTalkedFromList({ getAttribute: () => '0' }); return els['talk-list'].innerHTML; };
  assert.match(talked(), /Marked: talked with Amy &lt;b>\..*id="tk-fix"/);
  assert.deepEqual(plain(vm.runInContext('_tk.fix', ctx)), { configId: 'A1', name: 'Amy <b>, Lesson 6' });
  els['tk-out-0'].value = 'STANDS';
  assert.doesNotMatch(talked(), /tk-fix/);
  els['tk-out-0'].value = 'WRONG'; answer = { success: false, error: 'No.' };
  assert.doesNotMatch(talked(), /tk-fix/, 'not when it could not be saved');
});
