'use strict';
// 68's unlocks (archive/2026-27-Q2/meta/STUDENT_WORK_PLAN_2026-10.md, Phase 3): a student's next
// part opens when their latest check of the part before found its primary
// MET, or when their teacher unlocks it; PartUnlocks records each.
// explainLockedParts (2026-11-16) says why each next locked part is locked,
// with the turn-in code and the 11-15 re-grade beside it.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');
const { atEveryMoment } = require('../harness/two-at-once');

const S = (f) => path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', f);
const KEY = '8177-market-research-survey-design';
const PART = (n) => 'CAS-' + KEY.toUpperCase() + '-P' + n;
const TEACHER = 'teacher@ccpsnet.net';

function setup() {
  const env = loadGasFiles([S('00_SharedConfig.js'), S('00r_RunRecord.js'), S('00c_CentralLedgerShared.js'), S('00d_TeacherDashboardShared.js'), S('00e_StudentDashboardShared.js'), S('00b_ScriptOwnerGuard.js'), S('32_CompetencyRubricImporter.js'), S('55b_LessonAssignmentData.js'), S('55c_Lessons.js'), S('64_LedgerCycle.js'), S('52c_Unenrolled.js'), S('52f_PracticeAccounts.js'), S('68_LessonParts.js')],
    ['unlockReadyParts', 'previewPartUnlocks', 'unlockNextPart_', 'partOfConfigId_', 'lessonPartsOf_', 'getConfig_',
      'partHeldSchoolDays_', 'partsHeldByFailure_', 'foldPartRows_', 'explainLockedParts', 'workOpenings_', '_lpLog_', 'LP_LOG_HEADERS']);
  const { sandbox } = env;
  const ss = sandbox.SpreadsheetApp.create('Central Ledger');
  sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  const props = sandbox.PropertiesService.getScriptProperties();
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  props.setProperty('ADMIN_SS_ID', 'fake-admin-ss');
  props.setProperty('TEACHER_EMAIL', TEACHER);
  const ledger = ss.insertSheet('Ledger');
  ledger.appendRow(new Array(27).fill('h'));
  const sa = ss.insertSheet('StudentAssignments');
  sa.appendRow(['student_config_id', 'student_email', 'assignment_config_id']);
  const ev = ss.insertSheet('CompetencyEvidence');
  ev.appendRow(['evidence_id', 'student_email', 'competency_id', 'milestone_text', 'outcome', 'config_id', 'evaluated_at', 'student_file_id', 'archive_status']);
  const shared = [];
  sandbox.DriveApp.getFileById = (id) => ({ addEditor: (who) => shared.push([id, who]) });
  const add = (sid, who, n, status, submittedAt) => {
    const r = new Array(27).fill('');
    r[1] = who; r[2] = sid; r[3] = 'file-' + sid; r[8] = TEACHER; r[12] = status; r[13] = submittedAt || '';
    ledger.appendRow(r);
    sa.appendRow([sid, who, PART(n)]);
  };
  return Object.assign(env, { ss, ledger, ev, shared, add });
}
const statuses = (ledger) => ledger.getDataRange().getValues().slice(1).map((r) => r[12]);

test('parts are found by ConfigID, in order, each knowing the next', () => {
  const { exported } = setup();
  const p2 = exported.partOfConfigId_(PART(2));
  assert.equal(p2.lessonKey, KEY);
  assert.equal(p2.n, 2);
  assert.equal(p2.next.configId, PART(3));
  assert.equal(exported.partOfConfigId_(PART(5)).next, null);
  assert.equal(exported.partOfConfigId_('CAS-8175-L06'), null);
  assert.equal(exported.lessonPartsOf_('8175-L06'), null);
});

test('Part 2 unlocks when Part 1\'s latest check found its primary (8177-81) met; not before, and only Part 2', () => {
  const { exported, ledger, ev, shared, add, ss } = setup();
  add('VDOE-A1', '1234567@ccpsnet.net', 1, 'ACTIVE');
  add('VDOE-A2', '1234567@ccpsnet.net', 2, 'SCHEDULED');
  add('VDOE-A3', '1234567@ccpsnet.net', 3, 'SCHEDULED');
  add('VDOE-B2', '2345678@ccpsnet.net', 2, 'SCHEDULED');
  ev.appendRow(['e1', 's', '8177-81', 'm', 'PARTIALLY_MET', 'C', '2026-10-27T15:00:00Z', 'file-VDOE-A1', '']);
  assert.equal(exported.unlockReadyParts().unlocked, 0, 'not met yet');
  ev.appendRow(['e2', 's', '8177-81', 'm', 'MET', 'C', '2026-10-27T16:00:00Z', 'file-VDOE-A1', '']);
  assert.equal(exported.previewPartUnlocks().wouldUnlock, 1);
  assert.deepEqual(statuses(ledger), ['ACTIVE', 'SCHEDULED', 'SCHEDULED', 'SCHEDULED'], 'preview changes nothing');
  assert.equal(exported.unlockReadyParts().unlocked, 1);
  assert.deepEqual(shared, [['file-VDOE-A2', '1234567@ccpsnet.net']]);
  assert.deepEqual(statuses(ledger), ['ACTIVE', 'ACTIVE', 'SCHEDULED', 'SCHEDULED']);
  const log = ss.getSheetByName('PartUnlocks').getDataRange().getValues();
  assert.deepEqual(log[0], ['UnlockedAt', 'StudentConfigID', 'PartConfigID', 'By']);
  assert.deepEqual(log[1].slice(1), ['VDOE-A2', PART(2), 'PRIMARY_MET']);
  assert.equal(exported.unlockReadyParts().unlocked, 0, 'once');
});

// X1 audit defect 2: a student unenrolled from the course (52c's Unenrolled
// tab) keeps their rows, but their locked parts stay locked.
test('an unenrolled student\'s next part does not unlock, though its primary is met', () => {
  const { exported, ledger, ev, shared, add, ss } = setup();
  add('VDOE-A1', '1234567@ccpsnet.net', 1, 'ACTIVE');
  add('VDOE-A2', '1234567@ccpsnet.net', 2, 'SCHEDULED');
  ledger.getRange(2, 11, 2, 1).setValues([['8177 Sports Management'], ['8177 Sports Management']]);
  ev.appendRow(['e2', 's', '8177-81', 'm', 'MET', 'C', '2026-10-27T16:00:00Z', 'file-VDOE-A1', '']);
  const tab = ss.insertSheet('Unenrolled');
  tab.appendRow(['StudentAccount', 'Course', 'UnenrolledAt', 'By']);
  tab.appendRow(['1234567@ccpsnet.net', '8177', new Date(), TEACHER]);
  assert.equal(exported.unlockReadyParts().unlocked, 0);
  assert.deepEqual(shared, []);
  tab.deleteRow(2);
  assert.equal(exported.unlockReadyParts().unlocked, 1, 're-enrolled, it unlocks');
});

test('a later check that is no longer met does not unlock; an archived row does not count', () => {
  const { exported, ev, add } = setup();
  add('VDOE-A1', '1234567@ccpsnet.net', 1, 'ACTIVE');
  add('VDOE-A2', '1234567@ccpsnet.net', 2, 'SCHEDULED');
  ev.appendRow(['e1', 's', '8177-81', 'm', 'MET', 'C', '2026-10-27T15:00:00Z', 'file-VDOE-A1', 'ARCHIVED']);
  assert.equal(exported.unlockReadyParts().unlocked, 0);
  ev.appendRow(['e2', 's', '8177-81', 'm', 'MET', 'C', '2026-10-27T15:00:00Z', 'file-VDOE-A1', '']);
  ev.appendRow(['e3', 's', '8177-81', 'm', 'NOT_MET', 'C', '2026-10-27T17:00:00Z', 'file-VDOE-A1', '']);
  assert.equal(exported.unlockReadyParts().unlocked, 0, 'the latest check is the one that counts');
});

test('the teacher unlocks a student\'s earliest locked part; another teacher\'s student and a whole lesson are refused', () => {
  const { exported, ledger, add, ss, sandbox } = setup();
  add('VDOE-A1', '1234567@ccpsnet.net', 1, 'ACTIVE');
  add('VDOE-A2', '1234567@ccpsnet.net', 2, 'SCHEDULED');
  add('VDOE-A3', '1234567@ccpsnet.net', 3, 'SCHEDULED');
  const cfg = exported.getConfig_();
  const res = exported.unlockNextPart_(cfg, 'VDOE-A1', TEACHER);
  assert.deepEqual(JSON.parse(JSON.stringify(res)), { success: true, unlocked: 'Part 2' });
  assert.deepEqual(statuses(ledger), ['ACTIVE', 'ACTIVE', 'SCHEDULED']);
  assert.equal(ss.getSheetByName('PartUnlocks').getDataRange().getValues()[1][3], 'TEACHER');
  assert.equal(exported.unlockNextPart_(cfg, 'VDOE-A2', TEACHER).unlocked, 'Part 3');
  assert.match(exported.unlockNextPart_(cfg, 'VDOE-A1', TEACHER).error, /already open/);
  assert.match(exported.unlockNextPart_(cfg, 'VDOE-A1', 'other@ccpsnet.net').error, /Not your student/);
  ss.getSheetByName('StudentAssignments').appendRow(['VDOE-W', 'x', 'CAS-8175-L06']);
  assert.match(exported.unlockNextPart_(cfg, 'VDOE-W', TEACHER).error, /isn't part of a lesson in parts/);
});

// A part held by a failed check (audit #5, 2026-11-01): the furthest open
// part's last check timed out or couldn't be used, so the next part can't
// unlock on its own; flagged once a full school day (a weekday) has passed.
const MON = new Date(2026, 9, 26, 10, 0, 0);  // Monday 10/26
const WED = new Date(2026, 9, 28, 12, 0, 0);  // Wednesday 10/28
const FRI = new Date(2026, 9, 30, 10, 0, 0);  // Friday 10/30

test('school days held: weekdays fully passed since the failed submit', () => {
  const { exported } = setup();
  const days = (from, to) => exported.partHeldSchoolDays_(from.getTime(), to);
  assert.equal(days(MON, MON), 0, 'the same day');
  assert.equal(days(MON, new Date(2026, 9, 27, 15)), 0, 'the next day: none has fully passed');
  assert.equal(days(MON, WED), 1, 'Tuesday passed');
  assert.equal(days(FRI, new Date(2026, 10, 2, 9)), 0, 'Friday to Monday: only the weekend');
  assert.equal(days(FRI, new Date(2026, 10, 3, 9)), 1, 'Monday passed');
  assert.equal(exported.partHeldSchoolDays_(0, WED), 0, 'no submit time');
});

test('partsHeldByFailure_: counts a student whose open part failed a school day ago and whose next part is locked', () => {
  const { exported, add, ss } = setup();
  add('VDOE-A1', '1234567@ccpsnet.net', 1, 'ERROR_TIMEOUT', MON);   // held
  add('VDOE-A2', '1234567@ccpsnet.net', 2, 'SCHEDULED');
  add('VDOE-B1', '2345678@ccpsnet.net', 1, 'ERROR_EVALUATION', WED); // failed today: not yet
  add('VDOE-B2', '2345678@ccpsnet.net', 2, 'SCHEDULED');
  add('VDOE-C1', '3456789@ccpsnet.net', 1, 'ACTIVE', MON);          // not a failed check
  add('VDOE-C2', '3456789@ccpsnet.net', 2, 'SCHEDULED');
  add('VDOE-D1', '4567890@ccpsnet.net', 1, 'ERROR_TIMEOUT', MON);   // its next part is open already
  add('VDOE-D2', '4567890@ccpsnet.net', 2, 'ACTIVE');
  const held = exported.partsHeldByFailure_(ss, exported.getConfig_(), WED);
  assert.deepEqual({ students: held.students, parts: held.parts }, { students: 1, parts: 1 });
});

test('foldPartRows_: the Teacher Dashboard row carries the held flag, only when the next part is locked', () => {
  const { exported } = setup();
  const row = (n, status, ledgerStatus) => ({ googleId: 'a@x', assignmentId: 'L', part: { n: n, count: 3, title: 'P' + n },
    status: status, ledgerStatus: ledgerStatus, submittedAtMs: MON.getTime(), configId: 'C' + n });
  const held = exported.foldPartRows_([row(1, 'TIMED OUT', 'ERROR_TIMEOUT'), row(2, 'SCHEDULED', 'SCHEDULED')], WED)[0];
  assert.deepEqual(held.heldByFailure, { schoolDays: 1 });
  const fine = exported.foldPartRows_([row(1, 'EVALUATED', 'ACTIVE'), row(2, 'SCHEDULED', 'SCHEDULED')], WED)[0];
  assert.equal(fine.heldByFailure, null);
  const last = exported.foldPartRows_([row(1, 'TIMED OUT', 'ERROR_TIMEOUT')], WED)[0];
  assert.equal(last.heldByFailure, null, 'no next part to hold');
});

test('explainLockedParts: one reason per next locked part, with the turn-in code and the re-grade', () => {
  const { exported, ev, add, ss, sandbox } = setup();
  const logs = [];
  sandbox.Logger.log = (m) => logs.push(String(m));
  // A: Part 1 met, then the re-grade said PARTIALLY_MET; holds a code for Part 1.
  add('VDOE-A1', '1@ccpsnet.net', 1, 'ACTIVE'); add('VDOE-A2', '1@ccpsnet.net', 2, 'SCHEDULED');
  add('VDOE-A3', '1@ccpsnet.net', 3, 'SCHEDULED');
  ev.appendRow(['e1', 's', '8177-81', 'm', 'MET', 'C', '2026-11-12T15:00:00Z', 'file-VDOE-A1', '']);
  ev.appendRow(['e2', 's', '8177-81', 'm', 'PARTIALLY_MET', 'C', '2026-11-15T19:40:00Z', 'file-VDOE-A1', '']);
  const codes = ss.insertSheet('TurnInCodes');
  codes.appendRow(['Code', 'GoogleID', 'AssignmentID', 'StudentConfigID']);
  codes.appendRow(['X1', '1@ccpsnet.net', 'a', 'VDOE-A1']);
  // B: checked, but under another competency's ID.
  add('VDOE-B1', '2@ccpsnet.net', 1, 'ACTIVE'); add('VDOE-B2', '2@ccpsnet.net', 2, 'SCHEDULED');
  ev.appendRow(['e3', 's', '8177-99', 'm', 'MET', 'C', '2026-11-12T15:00:00Z', 'file-VDOE-B1', '']);
  // C: met: the job would open it.
  add('VDOE-C1', '3@ccpsnet.net', 1, 'ACTIVE'); add('VDOE-C2', '3@ccpsnet.net', 2, 'SCHEDULED');
  ev.appendRow(['e4', 's', '8177-81', 'm', 'MET', 'C', '2026-11-12T15:00:00Z', 'file-VDOE-C1', '']);
  // D: the check failed; E: not checked.
  add('VDOE-D1', '4@ccpsnet.net', 1, 'ERROR_TIMEOUT'); add('VDOE-D2', '4@ccpsnet.net', 2, 'SCHEDULED');
  add('VDOE-E1', '5@ccpsnet.net', 1, 'ACTIVE'); add('VDOE-E2', '5@ccpsnet.net', 2, 'SCHEDULED');

  const r = exported.explainLockedParts();
  const by = Object.fromEntries(r.items.map((x) => [x.row, x]));
  assert.equal(r.items.length, 5);
  assert.equal(r.behind, 1, "A's Part 3 waits on Part 2");
  assert.equal(by[3].reason, 'PRIMARY_NOT_MET');
  assert.equal(by[3].latest, 'PARTIALLY_MET');
  assert.equal(by[3].everMet, true);
  assert.equal(by[3].latestInRegrade, true);
  assert.equal(by[3].prevHasCode, true);
  assert.equal(by[6].reason, 'PRIMARY_NOT_IN_EVIDENCE');
  assert.deepEqual(by[6].seen, ['8177-99']);
  assert.equal(by[8].reason, 'READY');
  assert.equal(by[10].reason, 'PREVIOUS_CHECK_FAILED');
  assert.equal(by[12].reason, 'PREVIOUS_NOT_CHECKED');
  assert.ok(logs.some((l) => /Ledger row 3 .*PRIMARY_NOT_MET .*earlier check found it MET.*re-grade.*turn-in code/.test(l)), logs.join('\n'));
  assert.ok(logs.every((l) => !/@ccpsnet|file-VDOE/.test(l)), 'no address or file ID');
});

test('explainLockedParts: an open part whose next part has no Ledger row says NO_ROW and names the catch-up', () => {
  const { exported, ev, add, sandbox } = setup();
  const logs = [];
  sandbox.Logger.log = (m) => logs.push(String(m));
  // Parts 1 to 4 made and open; Part 5 (the last) was never made.
  [1, 2, 3, 4].forEach((n) => add('VDOE-F' + n, '6@ccpsnet.net', n, 'ACTIVE'));
  ev.appendRow(['e5', 's', '8177-81', 'm', 'MET', 'C', '2026-11-12T15:00:00Z', 'file-VDOE-F4', '']);
  // The whole lesson made: nothing to say about the last part.
  [1, 2, 3, 4, 5].forEach((n) => add('VDOE-G' + n, '7@ccpsnet.net', n, 'ACTIVE'));
  const r = exported.explainLockedParts();
  assert.equal(r.items.length, 1, JSON.stringify(r.items));
  const x = r.items[0];
  assert.equal(x.reason, 'NO_ROW');
  assert.equal(x.n, 5);
  assert.equal(x.row, 5, "the open part's row");
  assert.equal(x.lessonKey, KEY);
  assert.ok(logs.some((l) => /Part 5\): NO_ROW.*no Ledger row for Part 5: run applyLessonPartsCatchUp\('8177-market-research-survey-design'\)/.test(l)), logs.join('\n'));
  assert.ok(logs.every((l) => !/@ccpsnet|file-VDOE/.test(l)), 'no address or file ID');
});

test('unlock: a primary whose ID Sheets stored as a date (8177-7 as July 8177) still counts as MET', () => {
  const env = setup();
  const PITCH = '8177-product-pitch-financial-analysis';
  const P = (n) => 'CAS-' + PITCH.toUpperCase() + '-P' + n;
  const add = (sid, n, status) => {
    const r = new Array(27).fill('');
    r[1] = '8@ccpsnet.net'; r[2] = sid; r[3] = 'file-' + sid; r[8] = TEACHER; r[12] = status;
    env.ledger.appendRow(r);
    env.ss.getSheetByName('StudentAssignments').appendRow([sid, '8@ccpsnet.net', P(n)]);
  };
  add('VDOE-H1', 1, 'ACTIVE'); add('VDOE-H2', 2, 'SCHEDULED');
  env.ev.appendRow(['e1', 's', new Date(8177, 6, 1), 'm', 'MET', 'C', '2026-11-12T15:00:00Z', 'file-VDOE-H1', '']);
  assert.equal(env.exported.unlockReadyParts().unlocked, 1);
});

test('the cycle and the teacher opening parts at the same moment: both are in PartUnlocks', () => {
  const tried = atEveryMoment(() => {
    const { exported, sandbox, ss } = setup();
    ss.insertSheet('PartUnlocks').appendRow([...exported.LP_LOG_HEADERS]);
    const log = (id, by) => () => exported._lpLog_(ss, [[new Date(), id, PART(2), by]]);
    return { sandbox, ss, sameProject: false, first: log('VDOE-A2', 'PRIMARY_MET'), second: log('VDOE-B2', 'TEACHER') };
  }, (env, moment) => {
    assert.deepEqual(env.ss.getSheetByName('PartUnlocks').rows.slice(1).map((r) => r[1]).sort(), ['VDOE-A2', 'VDOE-B2'], 'moment ' + moment);
  });
  assert.ok(tried >= 1);
});

test('each part is logged as it opens, so a run cut off has logged the ones it opened', () => {
  const { exported, sandbox, ev, add, ss } = setup();
  [['A', '1234567@ccpsnet.net'], ['B', '2345678@ccpsnet.net']].forEach(([s, account]) => {
    add('VDOE-' + s + '1', account, 1, 'ACTIVE');
    add('VDOE-' + s + '2', account, 2, 'SCHEDULED');
    ev.appendRow(['e' + s, 's', '8177-81', 'm', 'MET', 'C', '2026-10-27T16:00:00Z', 'file-VDOE-' + s + '1', '']);
  });
  const logged = [];
  const open = sandbox.DriveApp.getFileById;
  sandbox.DriveApp.getFileById = (id) => { const t = ss.getSheetByName('PartUnlocks'); logged.push(t ? t.getLastRow() - 1 : 0); return open(id); };
  assert.equal(exported.unlockReadyParts().unlocked, 2);
  assert.deepEqual(logged, [0, 1], 'the first is in the log before the second is opened');
});

test('workOpenings_: a part opens at its unlock, a lesson at its first release after it was made', () => {
  const { exported, add, ss } = setup();
  add('VDOE-A1', '1234567@ccpsnet.net', 1, 'ACTIVE');
  add('VDOE-A2', '1234567@ccpsnet.net', 2, 'ACTIVE');
  add('VDOE-A3', '1234567@ccpsnet.net', 3, 'SCHEDULED');
  const unlocks = ss.insertSheet('PartUnlocks');
  unlocks.appendRow([...exported.LP_LOG_HEADERS]);
  unlocks.appendRow([new Date('2026-11-05T15:00:00Z'), 'VDOE-A2', PART(2), 'PRIMARY_MET']);
  const log = ss.insertSheet('RolloutLog');
  const release = (day, mode, count) => log.appendRow([new Date(day + 'T01:00:00Z'), mode, '8177', PART(1), 'RELEASE', count, '']);
  log.appendRow(['Timestamp', 'Mode', 'Course', 'Lesson', 'Step', 'Count', 'Detail']);
  release('2026-10-20', 'SHADOW', 30); release('2026-11-02', 'SHADOW', 30); release('2026-11-02', 'APPLY', 0); release('2026-11-03', 'APPLY', 30); release('2026-11-04', 'APPLY', 1);
  const opened = exported.workOpenings_(ss), made = new Date('2026-11-01T01:00:00Z');
  const iso = (id) => { const d = opened(id, made); return d && d.toISOString().slice(0, 10); };
  assert.deepEqual(['VDOE-A1', 'VDOE-A2', 'VDOE-A3', 'VDOE-X'].map(iso), ['2026-11-03', '2026-11-05', null, null]);
  assert.equal(opened('VDOE-A1', new Date('2026-11-03T02:00:00Z')), null, 'made after a release: open from the start, though others were released later');
  assert.equal(exported.workOpenings_(setup().ss)('VDOE-A1', made), null, 'before either tab is made');
});
