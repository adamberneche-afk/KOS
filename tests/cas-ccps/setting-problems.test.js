'use strict';
// A school setting that can't be read as typed (87b_SettingProblems.js), and
// who a message sends the teacher to (SUPPORT_CONTACT, 00's supportLine_).
// Pins: the built-in settings, blank ones and "none" are never a problem; each
// typo is named with what KOS really does instead, checked against
// schoolProfile_ itself; the ID pattern and the domains are never quoted; the
// setup checklist, Finish Setup, the overnight check, checkConfigTab() and the
// Teacher Dashboard all say it, escaped on the page; and no message or teacher
// guide sends the reader to "your admin", who may be the reader.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const ROOT = path.join(__dirname, '..', '..');
const MAP = require('../../tools/gas-lint/project-map.json');
const filesOf = (p) => MAP[p].files.map((f) => path.join(ROOT, f));
const LEDGER = ['settingProblems_', 'settingProblemLine_', 'schoolProfile_', 'SCHOOL_DEFAULTS', 'DEFAULT_MARKING_PERIOD_ENDS',
  'checkConfigTab', '_onSetupChecks_', 'setupChecklist_', '_resolveConfigValues_', 'dataAxiomsReport_', 'supportLine_',
  'fsTeacher_', 'notifyTimeoutToTeacher_', 'notifyFailedCheckToTeacher_', 'refreshSharedConfig'];

function world(project, names, rows, props) {
  const env = loadGasFiles(filesOf(project), names);
  const ss = env.sandbox.SpreadsheetApp.create('Central Ledger');
  env.sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  const P = env.sandbox.PropertiesService.getScriptProperties();
  Object.entries(Object.assign({ CENTRAL_LEDGER_SS_ID: ss.getId(), ADMIN_SS_ID: ss.getId(), TEACHER_EMAIL: 'teacher@school.org' }, props))
    .forEach(([k, v]) => P.setProperty(k, v));
  const tab = ss.insertSheet('_CONFIG');
  [['Key', 'Value']].concat(rows || []).forEach((r) => tab.appendRow(r));
  const logged = [];
  env.sandbox.Logger.log = (m) => logged.push(String(m));
  return Object.assign(env, { ss, P, logged });
}
const ledger = (rows, props) => world('cas-ccps:central-ledger', LEDGER, rows, props);
const plain = (x) => JSON.parse(JSON.stringify(x));
const { exported: X } = ledger();
const check = (values) => plain(X.settingProblems_({ values, sources: {} }));

test('no problem: nothing set, the built-in values, another school\'s good ones, and a cleared list', () => {
  assert.deepEqual(check({}), []);
  assert.deepEqual(check({ SCHOOL_COURSES: '', STUDENT_ID_PATTERN: '  ', BELL_SCHEDULE: null }), [], 'blank means the built-in one');
  assert.deepEqual(check(Object.assign({}, X.SCHOOL_DEFAULTS, { MARKING_PERIOD_ENDS: X.DEFAULT_MARKING_PERIOD_ENDS })), []);
  assert.deepEqual(check({
    SCHOOL_COURSES: ' 8175 = marketing , 8110,', STUDENT_ID_PATTERN: '[A-Z]\\d{5,6}', STUDENT_EMAIL_DOMAIN: '@k12.example.org',
    STUDENT_MAIL_DOMAIN: 'students.example.org', STAFF_MAIL_DOMAIN: 'example-schools.org', SCHOOL_YEAR_DAYS: '8/24/2026, 6/4/2027',
    EARLY_RELEASE_DAYS: '2026-10-30', SCHOOL_DAYS_OFF: '2028-02-29', SCHEDULE_DAYS: '2026-11-05=delay',
    MARKING_PERIOD_ENDS: '2627_MP1=2026-10-30,2627_MP2=2027-01-22',
    BELL_SCHEDULE: '{"labels":{"A":"Monday"},"classMinutes":{"A":[45,45]},"rotation":[{"until":"","byDay":["A","A","A","A","A","A","A"]}]}',
  }), []);
  for (const none of ['none', '(none)', 'None']) {
    assert.deepEqual(check({ EARLY_RELEASE_DAYS: none, SCHOOL_DAYS_OFF: none, SCHEDULE_DAYS: none }), [], none + ': how a list is cleared');
  }
});

// [setting, typed, what it says, and what the profile really used]
const CODES = (p) => p.courses.map((c) => c.code).join();
const TYPOS = [
  ['SCHOOL_COURSES', '8175 marketing', /^No course in it can be read, so KOS is using its built-in courses \(8110, 8175, 8177\)\.$/, CODES, '8110,8175,8177'],
  ['SCHOOL_COURSES', '8175=marketing,8110 exploration', /^“8110 exploration” can't be read, so that course is left out\.$/, CODES, '8175'],
  ['SCHOOL_COURSES', '8175,81-10,8177: x', /^“81-10” and “8177: x” can't be read, so those courses are left out\.$/, CODES, '8175'],
  ['SCHOOL_COURSES', '8157=marketing', /^KOS has no course 8157\. If that's a new course, start it on the Teacher Dashboard/, CODES, '8157'],
  ['STUDENT_ID_PATTERN', '(\\d{7}', /^It can't be read, so KOS is using its built-in pattern, \\d\{7\}\.$/, (p) => p.studentIdPattern, '\\d{7}'],
  ['EARLY_RELEASE_DAYS', '2026-10-30,Nov 13', /^“Nov 13” isn't a date, so it is left out\.$/, (p) => p.earlyReleaseDays.join(), '2026-10-30'],
  ['SCHOOL_DAYS_OFF', '2026-12-4', /^“2026-12-4” isn't a date, so it is left out\.$/, (p) => p.daysOff.join(), ''],
  ['SCHOOL_DAYS_OFF', '2027-02-30', /^“2027-02-30” isn't a date/, null, null],
  ['SCHOOL_YEAR_DAYS', '2026-08-24', /^It needs two dates, so KOS is using its built-in school year, 2026-08-24 to 2027-06-04\.$/, (p) => p.yearDays.join(), '2026-08-24,2027-06-04'],
  ['SCHOOL_YEAR_DAYS', 'August 24 to June 4', /^It needs two dates/, (p) => p.yearDays.join(), '2026-08-24,2027-06-04'],
  ['SCHEDULE_DAYS', '2026-11-05=DELAY,2026-11-12=PEP RALLY', /^“2026-11-12=PEP RALLY” can't be read, so that day runs its usual schedule\.$/, null, null],
  ['MARKING_PERIOD_ENDS', 'MP1=2026-10-30', /^No marking period in it can be read, so KOS is using its built-in calendar, 2627_MP1=2026-10-30, /, null, null],
  ['MARKING_PERIOD_ENDS', '2627_MP1=2026-10-30,2627_MP2=1/22/2027', /^“2627_MP2=1\/22\/2027” can't be read, so that marking period is left out\.$/, null, null],
  ['BELL_SCHEDULE', '{"classMinutes": {"A": [50]}', /^It isn't valid JSON, so KOS is using its built-in bell schedule\.$/, (p) => p.bell.classMinutes.A.length, 4],
  ['BELL_SCHEDULE', '[1]', /^It isn't valid JSON/, null, null],
  ['BELL_SCHEDULE', '{"classMinutes":{"A":"50"},"rotations":[],"labels":{"A":"x"}}', /^Its “classMinutes” and “rotations” parts can't be read/, (p) => p.bell.labels.A, 'x'],
];
test('each typo is named, with what KOS really does instead', () => {
  for (const [key, typed, says, used, value] of TYPOS) {
    const got = check({ [key]: typed });
    assert.equal(got.length, 1, key + ' ' + typed);
    assert.equal(got[0].key, key);
    assert.match(got[0].problem, says);
    if (used) assert.equal(used(plain(X.schoolProfile_({ [key]: typed }))), value, key + ': the message matches what 00 used');
  }
  const long = check({ SCHOOL_DAYS_OFF: ['a', 'b', 'c', 'd', 'e'].map((x) => x.repeat(60)).join(',') })[0].problem;
  assert.match(long, /^“a{30}…”, “b{30}…”, “c{30}…” and 2 more aren't dates, so they are left out\.$/);
});

test('an ID pattern that fits no ID is named: a lost backslash, words, an address, one real ID, and the value is never quoted', () => {
  for (const typed of ['d{7}', '\\\\d{7}', '7 digits', '7', '1234567', '\\d{7}@school.org']) {
    const got = check({ STUDENT_ID_PATTERN: typed });
    assert.equal(got.length, 1, typed);
    assert.match(got[0].problem, /^It fits no student's ID/);
    assert.ok(!X.settingProblemLine_(got[0], 'Central Ledger project').includes('1234567'), 'a real ID typed there is not repeated');
  }
  for (const key of ['STUDENT_EMAIL_DOMAIN', 'STUDENT_MAIL_DOMAIN', 'STAFF_MAIL_DOMAIN']) {
    for (const typed of ['pat@school.org', 'school', 'school,org', 'school .org']) {
      const got = check({ [key]: typed });
      assert.equal(got.length, 1, key + ' ' + typed);
      assert.ok(!got[0].problem.includes(typed), 'an address typed there is not repeated');
    }
  }
});

test('a course this install started itself (a LIVE row of the Courses tab) is known', () => {
  const rows = [['SCHOOL_COURSES', '8175=marketing,9999=robotics']];
  const env = ledger(rows);
  assert.match(plain(env.exported.settingProblems_())[0].problem, /KOS has no course 9999/);
  const live = ledger(rows);
  const tab = live.ss.insertSheet('Courses');
  tab.appendRow(['code', 'word', 'title', 'doc_title', 'subject', 'persona', 'export_file', 'status', 'competencies', 'optional', 'updated_at', 'note']);
  tab.appendRow(['9999', 'robotics', 'Robotics', 'Robotics', '', '', '', 'LIVE', 10, 0, '', '']);
  assert.deepEqual(plain(live.exported.settingProblems_()), []);
});

test('the Ledger says it in checkConfigTab(), the overnight problems and the setup checklist, with where it was typed', () => {
  const env = ledger([['SCHOOL_COURSES', '8175=marketing,8110 exploration']], { EARLY_RELEASE_DAYS: 'Oct 30' });
  const course = "Course list (SCHOOL_COURSES, a row of the _CONFIG tab): “8110 exploration” can't be read, so that course is left out. " +
    'Type it like 8175=marketing,8177=management.';
  const early = "Early-release days (EARLY_RELEASE_DAYS, a Script Property of the Central Ledger project): “Oct 30” isn't a date, so it is left out. " +
    'Type it like 2026-10-30,2026-11-13.';
  assert.equal(env.exported.checkConfigTab().unread.length, 2);
  assert.ok(env.logged.includes("[S87] School settings that can't be read as typed: 2."));
  assert.ok(env.logged.includes('[S87]   ' + course));

  const night = plain(env.exported._onSetupChecks_(env.P, env.ss, new env.sandbox.Date())).problems;
  assert.ok(night.includes(course), 'the overnight email');
  assert.ok(night.includes(early));

  const list = plain(env.exported.setupChecklist_(env.P.getProperties(), env.exported._resolveConfigValues_(), [], []));
  const line = list.find((l) => l.item === 'SCHOOL_COURSES can be read');
  assert.deepEqual([line.step, line.ok, line.fix, line.optional], [4, false, course, false], 'Finish Setup lists it as still missing');
  assert.ok(!list.some((l) => l.item === 'The school settings can be read'));

  const clean = ledger();
  clean.exported.checkConfigTab();
  assert.ok(clean.logged.includes("[S87] School settings that can't be read as typed: none."));
  assert.ok(!plain(clean.exported._onSetupChecks_(clean.P, clean.ss, new clean.sandbox.Date())).problems.some((p) => /Type it like/.test(p)));
  const ok = plain(clean.exported.setupChecklist_(clean.P.getProperties(), clean.exported._resolveConfigValues_(), [], []))
    .find((l) => l.item === 'The school settings can be read');
  assert.deepEqual([ok.step, ok.ok], [4, true]);
});

test('called days cleared in ⚙ Settings ("(none)") break no data axiom', () => {
  const r = (v) => plain(X.dataAxiomsReport_(ledger().ss, { SCHEDULE_DAYS: v }, '2026-10-01')).axioms.find((a) => a.id === 'R3').violations.length;
  assert.equal(r('(none)'), 0);
  assert.equal(r('Thursday'), 1, 'a row that is not a day still does');
});

test('the Teacher Dashboard shows a strip above the students, escaped, and nothing when every setting reads', () => {
  const page = (rows, props) => {
    const env = world('cas-ccps:teacher-dashboard', ['buildDashboardHtml_'], rows, props);
    return env.exported.buildDashboardHtml_({ ledgerSsId: 'ledger-id' });
  };
  assert.doesNotMatch(page([]), /id="setting-problems"/);
  const one = page([['SCHOOL_COURSES', '8175=marketing,<img src=x>']]);
  const strip = one.slice(one.indexOf('<section id="setting-problems"'), one.indexOf('</section>', one.indexOf('<section id="setting-problems"')));
  assert.match(strip, />⚠ A school setting needs fixing<\/h2>/);
  assert.match(strip, /<strong>Course list<\/strong> \(SCHOOL_COURSES\): “&lt;img src=x&gt;” can't be read, so that course is left out\./);
  assert.match(strip, /Fix it on the _CONFIG tab of the <a href="https:\/\/docs\.google\.com\/spreadsheets\/d\/ledger-id\/edit"/);
  assert.doesNotMatch(strip, /<img|Script Properties|⚙ Settings/);
  assert.ok(one.indexOf('id="setting-problems"') < one.indexOf('id="wait-strip"') && one.indexOf('id="wait-strip"') < one.indexOf('id="main"'), 'above the students');

  const two = page([['MARKING_PERIOD_ENDS', 'MP1']], { STUDENT_ID_PATTERN: 'd{7}' });
  assert.match(two, />⚠ 2 school settings need fixing<\/h2>/);
  assert.match(two, /Marking period ends[\s\S]{0,400}Or set it in More ▾, ⚙ Settings\./);
  assert.match(two, /Student ID pattern[\s\S]{0,400}It is typed in this dashboard's Script Properties, not on the tab below\./);
});

test('supportLine_ names who helps, or nobody', () => {
  assert.equal(X.supportLine_('the code 7'), '');
  const env = ledger([['SUPPORT_CONTACT', 'helpdesk@school.org']]);
  assert.equal(env.exported.supportLine_(), " If that doesn't fix it, contact helpdesk@school.org.");
  assert.equal(env.exported.supportLine_('the code 7'), " If that doesn't fix it, contact helpdesk@school.org and give them the code 7.");
});

test('the two emails about a failed check give a next step, and a person only when one is named', () => {
  const mail = (rows) => {
    const env = ledger(rows);
    const sent = [];
    env.sandbox.MailApp.sendEmail = (m) => sent.push(m.body);
    env.exported.notifyTimeoutToTeacher_({}, 'teacher@school.org', 'file-0', 'CFG-1');
    env.exported.notifyFailedCheckToTeacher_({}, 'teacher@school.org', 'file-0', 'CFG-1');
    return sent;
  };
  const alone = mail([]);
  assert.equal(alone.length, 2);
  assert.match(alone[0], /Feedback checker light on your Teacher Dashboard[\s\S]*check\nthat it is turned on\.\n\n— Classroom/);
  assert.match(alone[1], /read and grade that one yourself\.\n\n— Classroom/);
  mail([['SUPPORT_CONTACT', 'the help desk']]).forEach((b) => assert.match(b, /contact the help desk and give them the code CFG-1\.\n\n— Classroom/));
});

test('Finish Setup asks who helps once, with the name; blank stays blank', () => {
  const run = (answers) => {
    const env = ledger();
    const asked = [];
    const ui = { ButtonSet: { OK_CANCEL: 1 }, Button: { OK: 'OK' },
      prompt: (t, m) => { asked.push(m); const a = answers.shift(); return { getSelectedButton: () => 'OK', getResponseText: () => a }; } };
    const notes = [env.exported.fsTeacher_({ ui }), env.exported.fsTeacher_({ ui })];
    return { notes, asked, saved: env.ss.getSheetByName('_CONFIG').getDataRange().getValues().filter((r) => r[0] === 'SUPPORT_CONTACT') };
  };
  const named = run(['Ms. Teacher', 'the help desk']);
  assert.deepEqual(named.notes, ['name and who helps set', 'already set']);
  assert.match(named.asked[1], /^Who helps you with KOS\?.*Leave it blank if you run it yourself\.$/);
  assert.deepEqual(plain(named.saved), [['SUPPORT_CONTACT', 'the help desk']]);
  const alone = run(['Ms. Teacher', ' ']);
  assert.deepEqual([alone.notes, alone.asked.length, alone.saved.length], [['name set', 'already set'], 2, 0]);
});

test('no message, and neither teacher guide, sends the reader to "your admin"', () => {
  const files = [...new Set(Object.keys(MAP).filter((k) => k.startsWith('cas-ccps:'))
    .flatMap((k) => MAP[k].files.concat(MAP[k].html || [])))]
    .concat(['cas-ccps/docs/12_TeacherQuickStartGuide.html', 'cas-ccps/docs/TEACHER_REFERENCE_GUIDE.html']);
  assert.ok(files.length > 150, files.length + ' files read');
  const hits = files.filter((f) => /\b(your|system) admin(istrator)?\b/i.test(fs.readFileSync(path.join(ROOT, f), 'utf8')));
  assert.deepEqual(hits, []);
});
