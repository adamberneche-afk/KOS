'use strict';
// A practice account (52f, the _CONFIG tab's PRACTICE_ACCOUNTS) stays out of
// class numbers and family reports. Each count runs over three made-up
// classes: three students; the same three and a practice account that isn't
// named; and the same again with it named. The unnamed one must change the
// count (or the test proves nothing) and the named one must not. Its work
// still goes through: it keeps its row on the dashboard, marked Practice, its
// own report, and its warm-ups. Made-up accounts only.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { loadGasFiles } = require('../harness/gas-sandbox');

const ROOT = path.join(__dirname, '..', '..');
const MAP = require('../../tools/gas-lint/project-map.json');
const filesOf = (p) => MAP[p].files.map((f) => path.join(ROOT, f));
const plain = (x) => JSON.parse(JSON.stringify(x));
const DOMAIN = 'ccpsnet.net', TEACHER = 'teacher@example.com'; // the sandbox's signed-in user
const PRACTICE = '1234567', acct = (n) => '100000' + n + '@' + DOMAIN;
const GOAL = '8175-107'; // 8175-L02's first goal
const NOW = new Date(), DAY = 86400000;

const LEDGER = ['LEDGER', 'LEDGER_COL_COUNT', 'WQ', 'EVAL_LOG_HEADERS', 'TALK_HEADERS', 'TURN_IN_CODE_HEADERS', 'TCODE',
  'evaluationHealth_', '_lrReadInputs_', 'lessonReportRows_', '_casSignalScrCounts_', 'getConfig_', 'getEnrolledStudents_',
  'currentTerm_', 'practiceAccounts_', 'isPracticeAccount_', 'settingProblems_', 'settingProblemLine_'];
const DASH = ['LEDGER', 'LEDGER_COL_COUNT', 'getDashboardData', 'getClassMap', 'getFragileConcepts', 'getClassSchedule',
  '_apiGetRoster_', 'getConfig_', 'generateWeeklyParentReports_', '_ldocClassStatus_', '_ldocNotShownYet_', 'lessonGet_',
  'SP_COL_COUNT', 'SP_STUDENT_EMAIL', 'SP_TEACHER_EMAIL', 'SP_EVALUATION_SIGNALS'];

// practice: '' (no such account), 'unnamed' or 'named'.
function world(project, names, practice) {
  const env = loadGasFiles(filesOf(project), names);
  const { sandbox, exported: x } = env;
  const ss = sandbox.SpreadsheetApp.create('Central Ledger');
  sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  const P = sandbox.PropertiesService.getScriptProperties();
  Object.entries({ CENTRAL_LEDGER_SS_ID: ss.getId(), ADMIN_SS_ID: ss.getId(), TEACHER_EMAIL: TEACHER, M2_ENABLED: 'true' })
    .forEach(([k, v]) => P.setProperty(k, v));
  const tab = (name, rows) => { const s = ss.insertSheet(name); rows.forEach((r) => s.appendRow(r)); };
  const fill = (n, o) => Object.assign(new Array(n).fill(''), o);
  tab('_CONFIG', [['Key', 'Value']].concat(practice === 'named' ? [['PRACTICE_ACCOUNTS', PRACTICE]] : []));

  const people = [1, 2, 3].map((n) => ({ id: 'S' + n, name: 'Student ' + n, account: acct(n), outcome: n === 1 ? 'MET' : 'NOT_MET' }));
  if (practice) people.push({ id: 'S9', name: 'CAS Practice', account: PRACTICE + '@' + DOMAIN, outcome: 'NOT_MET' });
  const at = new Date(NOW.getTime() - 60000);
  const L = x.LEDGER;
  tab('Ledger', [new Array(x.LEDGER_COL_COUNT).fill('h')].concat(people.map((s) => fill(x.LEDGER_COL_COUNT, {
    [L.TIMESTAMP]: at, [L.GOOGLE_ID]: s.account, [L.CONFIG_ID]: 'C-' + s.id, [L.FILE_ID]: 'f-' + s.id, [L.STUDENT_NAME]: s.name,
    [L.TEACHER_EMAIL]: TEACHER, [L.COURSE_NAME]: '8175 Marketing', [L.CLASS_NAME]: '8175 Marketing', [L.PERIOD]: '1',
    [L.STATUS]: 'COMPLETE', [L.SUBMISSION_TS]: at, [L.CHECK_COUNT]: 1, [L.LAST_RESULT]: 'NEEDS_REVISION' }))));
  tab('StudentAssignments', [['StudentConfigID', 'GoogleID', 'AssignmentConfigID', 'RecordedAt']]
    .concat(people.map((s) => ['C-' + s.id, s.account, 'CAS-8175-L02', at])));
  tab('CompetencyEvidence', [['student_email', 'competency_id', 'outcome', 'config_id', 'student_file_id', 'evaluated_at', 'archive_status']]
    .concat(people.map((s) => [s.account, GOAL, s.outcome, 'C-' + s.id, 'f-' + s.id, at, ''])));
  if (x.EVAL_LOG_HEADERS) {
    tab('EvaluationLog', [x.EVAL_LOG_HEADERS].concat(people.map((s) => [at, 'C-' + s.id, 'f-' + s.id, 1, 'NEEDS_REVISION', '', 4, ''])));
    tab('STAGING_PIPELINE', [['Timestamp', 'QueueRowRef', 'StudentFileID', 'ConfigID', 'TeacherEmail', 'Status']]
      .concat(people.map((s, i) => [at, i + 2, 'f-' + s.id, 'C-' + s.id, TEACHER, 'ERROR_TIMEOUT'])));
    tab('WarmUpQueue', [new Array(x.WQ.ANSWERED_AT + 1).fill('h')].concat(people.map((s) => fill(x.WQ.ANSWERED_AT + 1, {
      [x.WQ.GOOGLE_ID]: s.account, [x.WQ.LESSON_CTX_SNAP]: '{"course_name":"8175 Marketing"}', [x.WQ.DELIVERED_AT]: at }))));
    tab('TurnInCodes', [x.TURN_IN_CODE_HEADERS].concat(people.map((s) => fill(x.TURN_IN_CODE_HEADERS.length, {
      [x.TCODE.CODE]: 'K' + s.id, [x.TCODE.GOOGLE_ID]: s.account, [x.TCODE.ASSIGNMENT_ID]: 'CAS-8175-L02', [x.TCODE.ISSUED_AT]: at }))));
    const col = (h, v) => ({ [x.TALK_HEADERS.indexOf(h)]: v });
    tab('TalkRequests', [x.TALK_HEADERS].concat(people.map((s) => fill(x.TALK_HEADERS.length, Object.assign({},
      col('RequestId', 'T' + s.id), col('RequestedAt', at), col('StudentEmail', s.account), col('StudentConfigID', 'C-' + s.id), col('Status', 'OPEN'))))));
  } else {
    tab('StudentProfiles', [new Array(x.SP_COL_COUNT).fill('h')].concat(people.map((s) => fill(x.SP_COL_COUNT, {
      [x.SP_STUDENT_EMAIL]: s.account, [x.SP_TEACHER_EMAIL]: TEACHER, [x.SP_EVALUATION_SIGNALS]: '[{"a":1}]' }))));
    tab('ClassSchedule', [['teacher_email', 'period', 'day_type', 'course_name', 'active']]);
  }
  return Object.assign(env, { ss, x, cfg: x.getConfig_() });
}

// read(env) must be the same with a named practice account as with none, and
// different with an unnamed one.
function same(project, names, what, read) {
  const [none, unnamed, named] = ['', 'unnamed', 'named'].map((p) => plain(read(world(project, names, p))));
  assert.notDeepEqual(unnamed, none, what + ': an unnamed practice account counts, so this reads something');
  assert.deepEqual(named, none, what + ': a named one does not');
  return none;
}
const dash = (what, read) => same('cas-ccps:teacher-dashboard', DASH, what, read);
const ledger = (what, read) => same('cas-ccps:central-ledger', LEDGER, what, read);
const L02 = '8175-L02';

test('the dashboard\'s class numbers: the class map, the class list, the fragile three, readiness', () => {
  const map = dash('class map', (e) => { const r = e.x.getClassMap(); assert.equal(r.success, true); return r; });
  assert.equal(map.courses[0].students.length, 3);
  const classes = dash('class list', (e) => { const r = e.x.getClassSchedule(); assert.equal(r.success, true); return r.students; });
  assert.deepEqual(classes, [{ period: '1', course: '8175', count: 3 }]);
  const fragile = dash('fragile three', (e) => { const r = e.x.getFragileConcepts(); assert.equal(r.success, true); return r; });
  assert.equal(fragile.courses[0].concepts[0].students, 3);
  const ready = dash('warm-up readiness', (e) => e.x.getDashboardData('').warmUpReadiness);
  assert.equal(ready.total, 3);
});

test('a lesson doc\'s class status and what its class hasn\'t shown', () => {
  const status = dash('class status', (e) => e.x._ldocClassStatus_(e.ss, e.cfg, L02));
  assert.equal(status['1'].docs, 3);
  const stuck = dash('not shown yet', (e) => e.x._ldocNotShownYet_(e.ss, e.cfg, L02, e.x.lessonGet_(L02)));
  assert.equal(stuck[0].checked, 3);
});

test('LeaderHub\'s student list, and the family reports; its own report still opens', () => {
  const list = dash('LeaderHub\'s list', (e) => { const r = e.x._apiGetRoster_(e.cfg, TEACHER); assert.equal(r.success, true); return r.students; });
  assert.equal(list.length, 3);
  const reports = dash('family reports', (e) => e.x.generateWeeklyParentReports_().reports.map((r) => r.studentName));
  assert.deepEqual(reports, ['Student 1', 'Student 2', 'Student 3']);
  const own = world('cas-ccps:teacher-dashboard', DASH, 'named').x.generateWeeklyParentReports_(undefined, PRACTICE + '@' + DOMAIN);
  assert.deepEqual(plain(own.reports.map((r) => r.studentName)), ['CAS Practice']);
});

test('the pilot\'s measures: Measures, DraftsPerStudent, TalkMeasures and the lesson report', () => {
  const m = (e) => e.x.evaluationHealth_({ now: NOW });
  const drop = (rows) => rows.map((r) => r.slice(0, -1)); // UpdatedAt
  const rows = ledger('Measures', (e) => drop(m(e).rows));
  assert.deepEqual([rows.length, rows[0][1], rows[0][2]], [1, '8175', 6], '3 results and 3 never returned, and no course of its own');
  ledger('the email\'s line', (e) => m(e).line);
  ledger('DraftsPerStudent', (e) => m(e).draftLines);
  ledger('TalkMeasures', (e) => drop(m(e).talkRows));
  const [report] = ledger('lesson report', (e) => e.x.lessonReportRows_(e.x._lrReadInputs_(e.ss, e.cfg)));
  assert.deepEqual([report.assigned, report.submitted, report.codes], [3, 3, 3]);
});

test('the signal\'s count of students below satisfactory', () => {
  const pair = (email) => ({ email, status: 'SUGGESTED', decided: false, row: { 0: '' } });
  const { x } = world('cas-ccps:central-ledger', LEDGER.concat('SCRS'), 'named');
  const at5 = (email) => { const p = pair(email); p.row[x.SCRS.SUGGESTED_RATING] = 5; return p; };
  const out = plain(x._casSignalScrCounts_([at5(acct(1)), at5(PRACTICE + '@' + DOMAIN)]));
  assert.deepEqual(out, { awaiting: 2, awaitingStudents: 2, belowSat: 1 }, 'both still wait for the teacher');
});

test('it still gets its warm-ups', () => {
  const e = world('cas-ccps:central-ledger', LEDGER, 'named');
  const list = e.x.getEnrolledStudents_(e.ss.getSheetByName('Ledger').getDataRange().getValues(), TEACHER, '1', e.x.currentTerm_(), '', {});
  assert.equal(list.length, 4);
});

test('the dashboard keeps its row, marked, and counts it only when it is the one chosen', () => {
  const data = plain(world('cas-ccps:teacher-dashboard', DASH, 'named').x.getDashboardData(''));
  assert.deepEqual(data.students.map((s) => [s.name, s.practice]).sort(),
    [['CAS Practice', true], ['Student 1', false], ['Student 2', false], ['Student 3', false]]);
  const html = fs.readFileSync(path.join(ROOT, 'cas-ccps/scripts/07_TeacherDashboardPage.html'), 'utf8');
  const fn = html.match(/^function counted\(rows\).*$/m)[0];
  const count = (chosen) => vm.runInNewContext(fn + '; counted(rows).length', { rows: data.students, _studentFilter: chosen });
  assert.equal(count(''), 3);
  assert.equal(count(PRACTICE + '@' + DOMAIN), 4, 'one student chosen: whatever is shown is counted');
  assert.match(html, /s\.practice \? ' <span[^\n]*>Practice<\/span>'/);
});

test('reading the setting: IDs or accounts, any separator; a bad entry is ignored and said, never quoted', () => {
  const { x } = world('cas-ccps:central-ledger', LEDGER, '');
  const read = (raw) => { const r = plain(x.practiceAccounts_(raw)); return [Object.keys(r.accounts), r.unread]; };
  assert.deepEqual(read(''), [[], 0]);
  assert.deepEqual(read(null), [[], 0]);
  assert.deepEqual(read('(none)'), [[], 0]);
  assert.deepEqual(read(1234567), [[PRACTICE + '@' + DOMAIN], 0], 'a cell Sheets keeps as a number');
  assert.deepEqual(read(' ' + PRACTICE + ', ' + acct(1).toUpperCase() + ' '), [[PRACTICE + '@' + DOMAIN, acct(1)], 0]);
  assert.deepEqual(read('CAS Practice; 12345'), [[], 3]);
  assert.deepEqual(read('12345678 ' + PRACTICE + '@example.invalid teacher@' + DOMAIN), [[], 3], 'too long, another domain, staff');
  const problems = (raw) => plain(x.settingProblems_({ values: { PRACTICE_ACCOUNTS: raw }, sources: {} }));
  assert.deepEqual(problems(PRACTICE), []);
  const [bad] = problems(PRACTICE + ', 7654');
  assert.match(bad.problem, /^One entry isn't a student account, so its work still counts/);
  assert.doesNotMatch(x.settingProblemLine_(bad, 'Ledger'), /7654|1234567/);
  assert.match(problems('a b')[0].problem, /^2 entries aren't student accounts, so their work still counts/);
});

test('nothing named, or the settings can\'t be read: every account counts', () => {
  const { x } = world('cas-ccps:central-ledger', LEDGER, 'unnamed');
  [PRACTICE + '@' + DOMAIN, acct(1), '', null, undefined, '__proto__', 'constructor'].forEach((a) => assert.equal(x.isPracticeAccount_(a), false));
});
