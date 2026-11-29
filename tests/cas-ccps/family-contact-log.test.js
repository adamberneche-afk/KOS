'use strict';
// The family contact log (83_FamilyContactLog.js, Sprint 3.1): the teacher
// logs each contact with a family from a student's page, in the Ledger's
// FamilyContactLog tab. Only this teacher's students this year; each teacher
// reads only their own contacts; the typed text is checked and made safe for
// the sheet. Made-up students only.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const S = (f) => path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', f);
const FILES = ['00_SharedConfig.js', '00c_CentralLedgerShared.js', '00d_TeacherDashboardShared.js', '00e_StudentDashboardShared.js',
  '80_WarmUpPoints.js', '07_TeacherDashboard.js', '29_StudentContextAggregator.js', '83_FamilyContactLog.js'].map(S);
const TEACHER = 'teacher@example.com'; // the sandbox's signed-in user
const AMY = ['1234567', 'example.invalid'].join('@');
const BEN = ['7654321', 'example.invalid'].join('@');

function setUp(opts) {
  const o = opts || {};
  const env = loadGasFiles(FILES, ['getFamilyContacts', 'logFamilyContact', 'LEDGER', 'LEDGER_COL_COUNT', 'FCL', 'FCL_HEADERS'], o.globals);
  const { sandbox, exported } = env;
  const ss = sandbox.SpreadsheetApp.create('Central Ledger');
  const props = sandbox.PropertiesService.getScriptProperties();
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  props.setProperty('TEACHER_EMAIL', TEACHER);
  const L = exported.LEDGER;
  const ledger = ss.insertSheet('Ledger');
  ledger.appendRow(new Array(exported.LEDGER_COL_COUNT).fill('h'));
  const row = (email, teacher) => {
    const r = new Array(exported.LEDGER_COL_COUNT).fill('');
    r[L.TIMESTAMP] = new sandbox.Date(); r[L.GOOGLE_ID] = email; r[L.TEACHER_EMAIL] = teacher;
    r[L.COURSE_NAME] = 'Sports & Entertainment Marketing'; r[L.STUDENT_NAME] = 'Made Up';
    return r;
  };
  ledger.appendRow(row(AMY, TEACHER));
  ledger.appendRow(row(BEN, 'someone.else@example.com'));
  return Object.assign(env, { ss, iso: (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') });
}

test('a logged contact is one row in FamilyContactLog and comes back newest first', () => {
  const { exported, ss, iso } = setUp();
  const today = new Date();
  const lastWeek = new Date(today.getTime() - 7 * 86400000);
  assert.deepEqual(JSON.parse(JSON.stringify(exported.getFamilyContacts(AMY))).contacts, [], 'none yet, and no tab needed to read');
  let res = exported.logFamilyContact(AMY, { date: iso(lastWeek), how: 'Phone call', guardian: 'mother', note: 'Talked about the project.' });
  assert.equal(res.success, true);
  res = exported.logFamilyContact(AMY.toUpperCase(), { date: iso(today), how: 'Email', guardian: '', note: '=SUM(A1) is not a formula' });
  assert.equal(res.success, true);
  const rows = ss.getSheetByName('FamilyContactLog').getDataRange().getValues();
  assert.deepEqual(rows[0], exported.FCL_HEADERS);
  assert.equal(rows.length, 3);
  const F = exported.FCL;
  assert.equal(rows[1][F.STUDENT_EMAIL], AMY);
  assert.equal(rows[1][F.TEACHER_EMAIL], TEACHER);
  assert.equal(rows[1][F.GUARDIAN], 'mother');
  const isDate = (d) => Object.prototype.toString.call(d) === '[object Date]'; // the sandbox's Date, another realm
  assert.ok(isDate(rows[1][F.LOGGED_AT]) && isDate(rows[1][F.CONTACT_DATE]));
  assert.equal(rows[2][F.NOTE], "'=SUM(A1) is not a formula", 'typed text is made safe for the sheet');
  assert.deepEqual(res.contacts.map((c) => c.how), ['Email', 'Phone call'], 'newest contact first');
  assert.equal(res.contacts[1].guardian, 'mother');
});

test('a contact is checked before it is saved', () => {
  const { exported, ss, iso } = setUp();
  const today = new Date();
  const ok = { date: iso(today), how: 'Phone call', guardian: 'mother', note: 'Fine.' };
  const err = (c) => exported.logFamilyContact(AMY, Object.assign({}, ok, c)).error;
  assert.equal(err({ date: '' }), 'Choose the date of the contact.');
  assert.equal(err({ date: '2026-02-30' }), 'Choose the date of the contact.');
  assert.equal(err({ date: iso(new Date(today.getTime() + 2 * 86400000)) }), 'The date is in the future.');
  assert.equal(err({ date: iso(new Date(today.getTime() - 400 * 86400000)) }), 'The date is more than a year ago.');
  assert.equal(err({ how: 'Carrier pigeon' }), 'Choose how you made contact.');
  assert.equal(err({ note: '   ' }), 'Write a short note on what was said.');
  assert.match(err({ note: 'x'.repeat(2001) }), /over 2000 characters/);
  assert.match(err({ guardian: 'x'.repeat(121) }), /over 120 characters/);
  assert.equal(ss.getSheetByName('FamilyContactLog'), null, 'nothing was written');
});

test("only this teacher's students, and only this teacher's contacts", () => {
  const { exported, ss, iso } = setUp();
  const c = { date: iso(new Date()), how: 'Email', guardian: '', note: 'Hello.' };
  assert.equal(exported.logFamilyContact(BEN, c).error, 'Not one of your students this year.');
  assert.equal(exported.getFamilyContacts(BEN).error, 'Not one of your students this year.');
  exported.logFamilyContact(AMY, c);
  const F = exported.FCL;
  const other = new Array(exported.FCL_HEADERS.length).fill('');
  other[F.STUDENT_EMAIL] = AMY; other[F.TEACHER_EMAIL] = 'someone.else@example.com'; other[F.NOTE] = 'Not yours.';
  other[F.CONTACT_DATE] = new Date(); other[F.LOGGED_AT] = new Date(); other[F.HOW] = 'Email';
  ss.getSheetByName('FamilyContactLog').appendRow(other);
  const notes = exported.getFamilyContacts(AMY).contacts.map((x) => x.note);
  assert.deepEqual(notes, ['Hello.'], "another teacher's contact is not shown");
});

test('anyone but the dashboard teacher gets nothing', () => {
  const session = { getActiveUser() { return { getEmail() { return 'someone@example.com'; } }; },
    getEffectiveUser() { return { getEmail() { return TEACHER; } }; }, getScriptTimeZone() { return 'America/New_York'; } };
  const { exported, ss } = setUp({ globals: { Session: session } });
  assert.equal(exported.getFamilyContacts(AMY).success, false);
  assert.equal(exported.logFamilyContact(AMY, { date: '2026-11-20', how: 'Email', note: 'x' }).success, false);
  assert.equal(ss.getSheetByName('FamilyContactLog'), null);
});
