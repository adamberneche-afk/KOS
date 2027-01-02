'use strict';
// Lesson pacing (56_LessonPacing.js): a course's lesson dates from its start
// date and each lesson's length in school days, edited from the 📅 Lessons
// panel. The rule on its own (lessonPacing_), then the panel's writers on a
// sandboxed LessonSchedule tab.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const vm = require('vm');
const { loadGasFiles } = require('../harness/gas-sandbox');

const S = (f) => path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', f);
const FILES = [S('00_SharedConfig.js'), S('00c_CentralLedgerShared.js'), S('00d_TeacherDashboardShared.js'), S('00e_StudentDashboardShared.js'),
  S('80_WarmUpPoints.js'), S('07_TeacherDashboard.js'), S('84_ClassMap.js'), S('97_ClassSchedule.js'), S('57b_StudentRecords.js'), S('55b_LessonAssignmentData.js'), S('55c_Lessons.js'), S('56_LessonPacing.js')];
const EXPOSE = ['lessonPacing_', 'pacingWhatIf_', 'setCoursePacing', 'setLessonDays', 'setLessonStartDate', 'getLessonSchedule'];
const TEACHER = 'teacher@example.com';
const HOLIDAY = '2030-03-13'; // a Wednesday off

// Weekdays, without HOLIDAY.
const weekday = (d) => { const w = new Date(d + 'T12:00:00Z').getUTCDay(); return w !== 0 && w !== 6 && d !== HOLIDAY; };
const strip = (rows) => rows.map((r) => [r.key, r.start, r.days, r.source].join(' '));

function load() { return loadGasFiles(FILES, EXPOSE); }

test('turning pacing on: lengths from the dates set, those dates kept and marked PACING, an undated lesson dated', () => {
  const { exported } = load();
  const out = exported.lessonPacing_([
    { key: 'A', start: '2030-03-04' },
    { key: 'B', start: '2030-03-11' },            // A: 5 school days
    { key: 'C', start: '2030-03-19' },            // B: 5 (the holiday skipped)
    { key: 'D', start: '' },                      // C has no next date: the default 5
  ], weekday, {});
  assert.deepEqual(strip(out), [
    'A 2030-03-04 5 TYPED', 'B 2030-03-11 5 PACING', 'C 2030-03-19  PACING', 'D 2030-03-26  PACING']);
});

test('a date that does not follow from the one before stays TYPED; one out of order too', () => {
  const { exported } = load();
  const out = exported.lessonPacing_([
    { key: 'A', start: '2030-03-04', days: 3 },   // pacing says B starts 03-07
    { key: 'B', start: '2030-03-11' },
    { key: 'C', start: '2030-03-05' },            // before B: no length for B from it
  ], weekday, {});
  assert.deepEqual(strip(out), ['A 2030-03-04 3 TYPED', 'B 2030-03-11  TYPED', 'C 2030-03-05  TYPED']);
});

test('with pacing on, moving one date moves the PACING lessons after it and no TYPED one', () => {
  const { exported } = load();
  const rows = [
    { key: 'A', start: '2030-03-04', days: 5, source: 'TYPED' },
    { key: 'B', start: '2030-03-11', days: 5, source: 'TYPED' },  // B, set to 03-12 below
    { key: 'C', start: '2030-03-19', days: 5, source: 'PACING' },
    { key: 'D', start: '2030-04-01', days: 5, source: 'TYPED' },
    { key: 'E', start: '2030-04-08', days: 5, source: 'PACING' },
  ];
  rows[1].start = '2030-03-12';
  assert.deepEqual(strip(exported.lessonPacing_(rows, weekday, {})), [
    'A 2030-03-04 5 TYPED', 'B 2030-03-12 5 TYPED', 'C 2030-03-20 5 PACING', 'D 2030-04-01 5 TYPED', 'E 2030-04-08 5 PACING']);
});

test('a course start date re-dates every lesson from the first; a cleared date returns to the pacing', () => {
  const { exported } = load();
  const rows = [
    { key: 'A', start: '2030-03-04', days: 2, source: 'TYPED' },
    { key: 'B', start: '2030-03-25', days: 2, source: 'TYPED' },
    { key: 'C', start: '', days: '', source: 'TYPED' },
  ];
  assert.deepEqual(strip(exported.lessonPacing_(rows, weekday, { start: '2030-03-11' })), [
    'A 2030-03-11 2 TYPED', 'B 2030-03-14 2 PACING', 'C 2030-03-18  PACING']);
  // No first date: nothing to count from.
  assert.deepEqual(strip(exported.lessonPacing_([{ key: 'A', start: '' }, { key: 'B', start: '' }], weekday, {})),
    ['A   PACING', 'B   PACING']);
});

// ── The panel's writers on a sandboxed tab ──────────────────────────────

const HEADERS = ['course', 'lesson_key', 'lesson', 'start_date', 'config_id', 'notes', 'release'];

function setUp(opts) {
  const o = opts || {};
  const env = load();
  const ss = env.sandbox.SpreadsheetApp.create('Central Ledger');
  env.sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  const props = env.sandbox.PropertiesService.getScriptProperties();
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  props.setProperty('ADMIN_SS_ID', ss.getId());
  props.setProperty('TEACHER_EMAIL', o.teacher || TEACHER);
  props.setProperty('SCHOOL_YEAR_DAYS', '2029-08-20,2030-06-14'); // the made-up dates' school year (B.9)
  const off = ss.insertSheet('NoSchoolDays');
  off.appendRow(['date', 'note']);
  off.appendRow([HOLIDAY, 'made-up day off']);
  const ls = ss.insertSheet('LessonSchedule');
  ls.appendRow(HEADERS);
  [['8175', '8175-L01', 'Lesson 01', '2030-03-04'], ['8175', '8175-L02', 'Lesson 02', '2030-03-11'],
    ['8175', '8175-L03', 'Lesson 03', '2030-03-19'], ['8175', '8175-L04', 'Lesson 04', ''],
    ['8177', '8177-intro', 'Intro', '2030-03-04']]
    .forEach((r) => ls.appendRow(r.concat(['CAS-' + r[1], '', ''])));
  return Object.assign(env, { ls });
}

const tab = (env) => {
  const v = env.ls.getDataRange().getValues();
  const h = v[0];
  return Object.fromEntries(v.slice(1).map((r) => [r[1], { start: String(r[3]), days: String(r[h.indexOf('days')] ?? ''), source: String(r[h.indexOf('date_source')] ?? '') }]));
};

test('only the configured teacher can turn pacing on or set a length', () => {
  const env = setUp({ teacher: 'someone.else@example.com' });
  assert.deepEqual(env.exported.setCoursePacing('8175', '', true), { success: false, error: 'Not authorized.' });
  assert.deepEqual(env.exported.setLessonDays('8175-L01', 4), { success: false, error: 'Not authorized.' });
  assert.equal(env.ls.getDataRange().getValues()[0].length, HEADERS.length, 'no column added');
});

test('turning pacing on asks first, with what moves, and writes nothing until confirmed', () => {
  const env = setUp();
  const ask = env.exported.setCoursePacing('8175', '', false);
  assert.equal(ask.success, false);
  assert.match(ask.confirm, /Turn on pacing for 8175\?/);
  assert.match(ask.confirm, /1 lesson moves: Lesson 04 no date → 2030-03-26/);
  assert.equal(tab(env)['8175-L04'].start, '');
  const done = env.exported.setCoursePacing('8175', '', true);
  assert.equal(done.success, true);
  const t = tab(env);
  assert.deepEqual(t['8175-L01'], { start: '2030-03-04', days: '5', source: 'TYPED' });
  assert.deepEqual(t['8175-L02'], { start: '2030-03-11', days: '5', source: 'PACING' });
  assert.deepEqual(t['8175-L04'], { start: '2030-03-26', days: '', source: 'PACING' });
  assert.deepEqual(t['8177-intro'], { start: '2030-03-04', days: '', source: '' }, 'the other course is untouched');
  const c = done.courses.find((x) => x.code === '8175');
  assert.equal(c.pacing, true);
  assert.equal(c.lessons.find((l) => l.key === '8175-L02').source, 'PACING');
  assert.equal(done.courses.find((x) => x.code === '8177').pacing, false);
});

test('with pacing on, a new date asks first naming the lessons that follow, then moves them', () => {
  const env = setUp();
  env.exported.setCoursePacing('8175', '', true);
  const ask = env.exported.setLessonStartDate('8175-L02', '2030-03-12', '2030-03-11', false);
  assert.match(ask.confirm, /2 other lessons move: Lesson 03 2030-03-19 → 2030-03-20; Lesson 04 2030-03-26 → 2030-03-27/);
  assert.equal(tab(env)['8175-L03'].start, '2030-03-19');
  env.exported.setLessonStartDate('8175-L02', '2030-03-12', '2030-03-11', true);
  const t = tab(env);
  assert.deepEqual([t['8175-L02'].start, t['8175-L02'].source], ['2030-03-12', 'TYPED']);
  assert.equal(t['8175-L03'].start, '2030-03-20');
  assert.equal(t['8175-L04'].start, '2030-03-27');
});

test('without pacing, a new date moves only its own lesson, as before', () => {
  const env = setUp();
  const res = env.exported.setLessonStartDate('8175-L02', '2030-03-12', '2030-03-11', true);
  assert.equal(res.success, true);
  const t = tab(env);
  assert.equal(t['8175-L02'].start, '2030-03-12');
  assert.equal(t['8175-L03'].start, '2030-03-19');
  assert.equal(t['8175-L04'].start, '');
});

test('a lesson\'s length is checked, saved, and re-dates the course when pacing is on', () => {
  const env = setUp();
  assert.match(env.exported.setLessonDays('8175-L01', 0).error, /whole number of school days, 1 to 60/);
  assert.match(env.exported.setLessonDays('8175-L01', 2.5).error, /whole number/);
  assert.match(env.exported.setLessonDays('8175-L99', 3).error, /No lesson 8175-L99/);
  env.exported.setCoursePacing('8175', '', true);
  const ask = env.exported.setLessonDays('8175-L03', 2, false);
  assert.match(ask.confirm, /^Make Lesson 03 2 school days\? 1 lesson moves: Lesson 04 2030-03-26 → 2030-03-21\.$/);
  assert.deepEqual(tab(env)['8175-L03'], { start: '2030-03-19', days: '', source: 'PACING' }, 'nothing written before the confirm');
  env.exported.setLessonDays('8175-L03', 2, true);
  assert.deepEqual(tab(env)['8175-L03'].days, '2');
  assert.deepEqual(tab(env)['8175-L04'], { start: '2030-03-21', days: '', source: 'PACING' });
});

test('a length that moves no other lesson saves without asking; with pacing off, it never asks', () => {
  const env = setUp();
  assert.equal(env.exported.setLessonDays('8175-L02', 4).success, true, 'pacing off');
  assert.equal(tab(env)['8175-L02'].days, '4');
  const env2 = setUp();
  env2.exported.setCoursePacing('8175', '', true);
  assert.equal(env2.exported.setLessonDays('8175-L04', 3).success, true, 'the last lesson: nothing after it');
  assert.equal(tab(env2)['8175-L04'].days, '3');
});

test('audit run P3: after a day off is added, a length change asks, naming the earlier lessons it moves', () => {
  const env = setUp();
  env.exported.setCoursePacing('8175', '', true);
  env.ls.getParent().getSheetByName('NoSchoolDays').appendRow(['2030-03-06', 'snow day']);
  vm.runInContext('_schoolDaysOffCache_ = null', env.sandbox); // a new server call reads the tab afresh
  const before = tab(env);
  const ask = env.exported.setLessonDays('8175-L04', 3, false);
  assert.match(ask.confirm, /Lesson 02 2030-03-11 → 2030-03-12; Lesson 03 2030-03-19 → 2030-03-20; Lesson 04 2030-03-26 → 2030-03-27\. Lessons up to this one move too: a day off was added/);
  assert.deepEqual(tab(env), before, 'nothing written before the confirm');
  env.exported.setLessonDays('8175-L04', 3, true);
  assert.deepEqual(['8175-L02', '8175-L03', '8175-L04'].map((k) => tab(env)[k].start), ['2030-03-12', '2030-03-20', '2030-03-27']);
});

test('curriculum audit #2: a day off added later is shown as lessons out of step, and updating them asks first', () => {
  const env = setUp();
  const on = env.exported.setCoursePacing('8175', '', true);
  assert.equal(on.courses.find((x) => x.code === '8175').stale, '', 'in step: no note');
  assert.equal(on.courses.find((x) => x.code === '8177').stale, '', 'pacing off: no note');
  env.ls.getParent().getSheetByName('NoSchoolDays').appendRow(['2030-03-06', 'snow day']);
  vm.runInContext('_schoolDaysOffCache_ = null', env.sandbox);
  const before = tab(env);
  const c = env.exported.getLessonSchedule().courses.find((x) => x.code === '8175');
  assert.match(c.stale, /^3 lessons move: Lesson 02 2030-03-11 → 2030-03-12; Lesson 03 2030-03-19 → 2030-03-20; Lesson 04 2030-03-26 → 2030-03-27\.$/);
  assert.deepEqual(tab(env), before, 'loading the panel writes nothing');
  const ask = env.exported.setCoursePacing('8175', '', false);
  assert.match(ask.confirm, /^Update 8175's dates to the school calendar as it is now\? 3 lessons move: Lesson 02/);
  assert.deepEqual(tab(env), before, 'nothing written before the confirm');
  const done = env.exported.setCoursePacing('8175', '', true);
  assert.deepEqual(['8175-L02', '8175-L03', '8175-L04'].map((k) => tab(env)[k].start), ['2030-03-12', '2030-03-20', '2030-03-27']);
  assert.equal(done.courses.find((x) => x.code === '8175').stale, '', 'updated: the note goes');
});

test('re-dating from a course start date asks first, then moves every lesson from it', () => {
  const env = setUp();
  assert.match(env.exported.setCoursePacing('8175', '2030-3-1', true).error, /Not a date/);
  const ask = env.exported.setCoursePacing('8175', '2030-04-01', false);
  assert.match(ask.confirm, /Re-date 8175 from 2030-04-01\? .*4 lessons move/);
  env.exported.setCoursePacing('8175', '2030-04-01', true);
  const t = tab(env);
  assert.deepEqual(['8175-L01', '8175-L02', '8175-L03', '8175-L04'].map((k) => t[k].start),
    ['2030-04-01', '2030-04-08', '2030-04-15', '2030-04-22']);
});

// pacingWhatIf_ (7.7, X3): what a lost school day would move. 2027 weekdays,
// the year's last school day 2027-06-04 (the default SCHOOL_YEAR_DAYS).
const inYear = (d) => { const w = new Date(d + 'T12:00:00Z').getUTCDay(); return w !== 0 && w !== 6 && d <= '2027-06-04'; };
const moves = (out) => out.map((m) => [m.key, m.startFrom, m.startTo, m.dueFrom, m.dueTo, m.flags.join('+')].join(' '));

test('what-if, pacing on: the lessons up to the next TYPED date move a day; that one and those after stay', () => {
  const { exported } = load();
  const out = exported.pacingWhatIf_([
    { key: 'P-1', start: '2027-03-01', days: 3, source: 'TYPED' },
    { key: 'P-2', start: '2027-03-04', days: 2, source: 'PACING' },
    { key: 'P-3', start: '2027-03-08', days: 4, source: 'PACING' },
    { key: 'P-4', start: '2027-03-22', days: 3, source: 'TYPED' },
    { key: 'P-5', start: '2027-03-25', days: 2, source: 'PACING' },
  ], ['2027-03-02'], inYear);
  assert.deepEqual(moves(out), [
    'P-1 2027-03-01 2027-03-01 2027-03-03 2027-03-04 ',
    'P-2 2027-03-04 2027-03-05 2027-03-05 2027-03-08 ',
    'P-3 2027-03-08 2027-03-09 2027-03-19 2027-03-19 ']);
});

test('what-if, pacing off: no start moves; only the due day before the lost day does', () => {
  const { exported } = load();
  const out = exported.pacingWhatIf_([
    { key: 'X-L01', start: '2027-03-01' }, { key: 'X-L02', start: '2027-03-04' }, { key: 'X-L03', start: '2027-03-08' },
  ], ['2027-03-03'], inYear);
  assert.deepEqual(moves(out), ['X-L01 2027-03-01 2027-03-01 2027-03-03 2027-03-02 ']);
});

test('what-if: a one-day lesson whose own day is lost is flagged, its due day before its start', () => {
  const { exported } = load();
  const out = exported.pacingWhatIf_([{ key: 'T-A', start: '2027-03-15' }, { key: 'T-B', start: '2027-03-16' }],
    ['2027-03-15'], inYear);
  assert.deepEqual(moves(out), ['T-A 2027-03-15 2027-03-15 2027-03-15 2027-03-12 STARTS_ON_LOST_DAY+DUE_BEFORE_START']);
});

test('what-if: a lesson pushed past the year\'s last day is flagged OFF_THE_YEAR; a day that is not a school day, or after the last start, moves nothing', () => {
  const { exported } = load();
  const rows = [{ key: 'Y-1', start: '2027-06-01', days: 3, source: 'TYPED' }, { key: 'Y-2', start: '2027-06-04', days: 2, source: 'PACING' }];
  assert.deepEqual(moves(exported.pacingWhatIf_(rows, ['2027-06-02'], inYear)), [
    'Y-1 2027-06-01 2027-06-01 2027-06-03  ',
    'Y-2 2027-06-04    OFF_THE_YEAR']);
  const off = [{ key: 'X-L01', start: '2027-03-01' }, { key: 'X-L02', start: '2027-03-04' }];
  assert.deepEqual(exported.pacingWhatIf_(off, ['2027-03-06', '2027-03-10', ''], inYear), []);
  assert.deepEqual(exported.pacingWhatIf_(off, [], inYear), []);
});
