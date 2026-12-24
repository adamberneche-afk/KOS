'use strict';
// More ▾ › Class schedule (97): the teacher's classes, picked from lists and
// written to the Ledger's ClassSchedule tab, so setup needs no script editor and
// no typing (audit finding 35). Pins: only the teacher; what 24 reads back is
// what was picked; only this teacher's active rows change, found by the header's
// names; nothing is written when a rule fails or the tab changed meanwhile; the
// first save turns lesson logging on in the dashboard's project, never over a
// value. Made-up people only.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { loadGasFiles } = require('../harness/gas-sandbox');

const ROOT = path.join(__dirname, '..', '..');
const files = (key) => require('../../tools/gas-lint/project-map.json')[key].files.map((f) => path.join(ROOT, f));
const plain = (x) => JSON.parse(JSON.stringify(x));
const ME = 'teacher@example.com';
const HEAD = ['teacher_email', 'period', 'day_type', 'course_name', 'active'];

// The whole Teacher Dashboard project, with a Ledger. rows: ClassSchedule's rows
// after the header; null for no tab.
function world(rows, opts = {}) {
  const env = loadGasFiles(files('cas-ccps:teacher-dashboard'), ['getClassSchedule', 'saveClassSchedule', 'LEDGER_HEADERS', 'LEDGER', 'TM_HEADERS', 'TM']);
  const ss = env.sandbox.SpreadsheetApp.create('Central Ledger');
  env.sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  const props = env.sandbox.PropertiesService.getScriptProperties();
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  props.setProperty('ADMIN_SS_ID', ss.getId());
  props.setProperty('TEACHER_EMAIL', opts.teacher || ME);
  if (opts.courses) props.setProperty('SCHOOL_COURSES', opts.courses);
  if (rows) {
    const tab = ss.insertSheet('ClassSchedule');
    tab.appendRow((opts.head || HEAD).slice());
    rows.forEach((r) => tab.appendRow(r.slice()));
  }
  const tab = () => ss.getSheetByName('ClassSchedule').rows.map((r) => r.map(String));
  const save = (classes, stamp) => plain(env.exported.saveClassSchedule(classes, stamp === undefined ? plain(env.exported.getClassSchedule()).stamp : stamp));
  return Object.assign(env, { ss, props, tab, save, get: () => plain(env.exported.getClassSchedule()) });
}
const C = (period, days, course) => ({ period, days, course });

test('a new install: no tab yet, the lists to pick from, and the first save makes the tab and turns lesson logging on', () => {
  const w = world(null);
  const d = w.get();
  assert.equal(d.success, true, d.error);
  assert.deepEqual(d.classes, []);
  assert.deepEqual(d.periods.map((p) => p.period), ['1', '2', '3', '4', '1-Odd', '1-Even', '2-Odd', '2-Even', '3-Odd', '3-Even', '4-Odd', '4-Even'],
    'the bell schedule\'s blocks, whole and in halves');
  assert.deepEqual(d.courses.map((c) => c.key), ['8110', '8175', '8177']);
  assert.match(d.courses[1].title, /\(8175\)$/);
  assert.equal(w.props.getProperty('M2_ENABLED'), null);

  const out = w.save([C('1', 'DAILY', '8175'), C('3-Odd', 'ODD', '8177')]);
  assert.equal(out.success, true, out.error);
  assert.equal(out.lessonsOn, true);
  assert.equal(w.props.getProperty('M2_ENABLED'), 'true', '+ Log today\'s lesson needs it in this project');
  const [head, ...rows] = w.tab();
  assert.deepEqual(head, HEAD);
  assert.deepEqual(rows.map((r) => [r[0], r[1], r[2], r[4]]), [[ME, '1', 'DAILY', 'TRUE'], [ME, '3-Odd', 'ODD', 'TRUE']]);
  assert.deepEqual(out.classes, [C('1', 'DAILY', '8175'), C('3-Odd', 'ODD', '8177')], 'read back as picked');
  assert.equal(w.save(out.classes, out.stamp).lessonsOn, false, 'only the save that turned it on says so');
});

test('what is saved is what the nightly warm-ups read', () => {
  const w = world([]);
  assert.equal(w.save([C('1', 'DAILY_HALF', '8175'), C('2', 'ODD', '8175'), C('2', 'ODD', '8177'), C('4-Even', 'EVEN', '8177')]).success, true);
  const ledger = loadGasFiles(files('cas-ccps:central-ledger'), ['getPeriodsForDay_', 'sharedPeriods_', 'courseCodeFromName_', 'lessonPeriodKey_']).exported;
  const data = w.ss.getSheetByName('ClassSchedule').rows;
  const met = plain(ledger.getPeriodsForDay_(data, ME, 'ODD'));
  assert.deepEqual(met.map((p) => [p.period, p.dayType, ledger.courseCodeFromName_(p.courseName)]),
    [['1', 'DAILY_HALF', '8175'], ['2', 'ODD', '8175'], ['2', 'ODD', '8177']]);
  assert.deepEqual([...ledger.sharedPeriods_(met)], ['2'], 'two courses in one room');
  assert.deepEqual(plain(ledger.getPeriodsForDay_(data, ME, 'EVEN')).map((p) => p.period), ['1', '4-Even']);
});

test('only this teacher\'s active rows change; a class kept keeps its row, its course name and added columns', () => {
  const head = ['room', 'active', 'course_name', 'day_type', 'period', 'teacher_email'];
  const w = world([
    ['B1', '', 'Sports Marketing 8175 (Block 1)', 'DAILY', 1, ME],
    ['B2', 'TRUE', '8177', 'ODD', 2, 'Teacher@Example.com'],
    ['B3', false, '8175', 'EVEN', 2, ME],
    ['B4', 'TRUE', '8175', 'EVEN', 2, 'other@example.com'],
    ['B5', 'TRUE', '8177', 'EVEN', 4, ME],
  ], { head });
  w.props.setProperty('M2_ENABLED', 'false');
  assert.deepEqual(w.get().classes, [C('1', 'DAILY', '8175'), C('2', 'ODD', '8177'), C('4', 'EVEN', '8177')]);
  const out = w.save([C('1', 'DAILY', '8175'), C('2', 'EVEN', '8177'), C('3', 'EVEN', '8175')]);
  assert.equal(out.success, true, out.error);
  const rows = w.tab().slice(1);
  assert.deepEqual(rows[0], ['B1', '', 'Sports Marketing 8175 (Block 1)', 'DAILY', '1', ME], 'untouched');
  assert.deepEqual(rows[1], ['B2', 'TRUE', '8177', 'EVEN', '2', 'Teacher@Example.com'], 'only its days');
  assert.deepEqual(rows[2], ['B3', 'false', '8175', 'EVEN', '2', ME], 'turned off by hand: left alone');
  assert.deepEqual(rows[3], ['B4', 'TRUE', '8175', 'EVEN', '2', 'other@example.com'], 'another teacher\'s: left alone');
  assert.equal(rows.length, 5, 'period 4 removed, period 3 added');
  assert.deepEqual([rows[4][0], rows[4][1], rows[4][3], rows[4][4], rows[4][5]], ['', 'TRUE', 'EVEN', '3', ME]);
  assert.equal(w.props.getProperty('M2_ENABLED'), 'false', 'turned off by hand: stays off');
  assert.equal(out.lessonsOn, false);
});

test('nothing is written when a rule fails, and the message says what to do', () => {
  const rows = [[ME, '1', 'DAILY', '8175', 'TRUE']];
  const refuse = (classes, re) => {
    const w = world(rows);
    const out = w.save(classes);
    assert.equal(out.success, false);
    assert.match(out.error, re);
    assert.deepEqual(w.tab(), [HEAD, ...rows]);
    assert.equal(w.props.getProperty('M2_ENABLED'), null);
  };
  refuse([C('', 'DAILY', '8175')], /Choose a period and a course/);
  refuse([C('1', 'DAILY', '')], /Choose a period and a course/);
  refuse([C('9', 'DAILY', '8175')], /Choose a period and a course/);
  refuse([C('1', 'DAILY', '9999')], /Choose a period and a course/);
  refuse([C('1', '', '8175')], /Choose the days period 1 meets/);
  refuse([C('1', 'MONDAY', '8175')], /Choose the days period 1 meets/);
  refuse([C('2-Odd', 'EVEN', '8175')], /Period 2-Odd meets on odd dates/);
  refuse([C('2', 'ODD', '8175'), C('2', 'ODD', '8175')], /on the list twice for the same course/);
  refuse([C('2', 'ODD', '8175'), C('2', 'EVEN', '8177')], /two different sets of days.*odd-dates and the even-dates half/);
});

test('it refuses when the tab changed after the panel was opened', () => {
  const w = world([[ME, '1', 'DAILY', '8175', 'TRUE']]);
  const { stamp } = w.get();
  w.ss.getSheetByName('ClassSchedule').appendRow([ME, '2', 'ODD', '8177', 'TRUE']);
  const before = w.tab();
  const out = w.save([C('1', 'DAILY', '8175')], stamp);
  assert.equal(out.success, false);
  assert.match(out.error, /changed after you opened it.*nothing was saved/);
  assert.deepEqual(w.tab(), before);
});

test('a class already in the tab whose period or course isn\'t on the lists is shown, and can stay', () => {
  const w = world([[ME, '7', 'DAILY', 'Homeroom', 'TRUE'], [ME, '1', 'DAILY', '8175', 'TRUE'], [ME, '1', 'DAILY', '8175 again', 'TRUE']]);
  const d = w.get();
  assert.ok(d.periods.some((p) => p.period === '7'));
  assert.deepEqual(d.courses.filter((c) => c.unknown), [{ key: '=Homeroom', title: 'Homeroom', unknown: true }]);
  assert.match(w.save(d.classes).error, /period 1 is on the list twice/i);
  assert.equal(w.save([d.classes[0], d.classes[1]]).success, true);
  assert.deepEqual(w.tab().slice(1).map((r) => r[3]), ['Homeroom', '8175'], 'the second row for one class is the one that goes');
});

test('a new class\'s course name always names its course, a course the teacher started included', () => {
  const courses = '8175=sports,8110=marketing,8120=finance';
  const w = world([], { courses });
  const started = w.ss.insertSheet('Courses'); // its title has neither its code nor its word
  started.appendRow(['code', 'word', 'title', 'status']);
  started.appendRow(['8120', 'finance', 'Money Skills', 'LIVE']);
  assert.equal(w.save([C('1', 'DAILY', '8175'), C('2', 'ODD', '8110'), C('3', 'EVEN', '8120')]).success, true);
  const x = loadGasFiles(files('cas-ccps:central-ledger'), ['schoolCourseOf_']);
  const own = x.sandbox.PropertiesService.getScriptProperties();
  own.setProperty('CENTRAL_LEDGER_SS_ID', x.sandbox.SpreadsheetApp.create('Ledger').getId());
  own.setProperty('SCHOOL_COURSES', courses);
  assert.deepEqual(w.tab().slice(1).map((r) => x.exported.schoolCourseOf_(r[3])), ['8175', '8110', '8120']);
  assert.equal(w.tab()[3][3], 'Money Skills 8120');
});

test('several classes taken off at once: only their own rows go', () => {
  const w = world(['1', '2', '3', '4'].map((p) => [ME, p, 'DAILY', '8175', 'TRUE']));
  assert.equal(w.save([C('2', 'DAILY', '8175'), C('4', 'DAILY', '8175')]).success, true);
  assert.deepEqual(w.tab().slice(1).map((r) => r[1]), ['2', '4']);
});

test('the schedule is the teacher\'s only', () => {
  const w = world([[ME, '1', 'DAILY', '8175', 'TRUE']], { teacher: 'someone.else@example.com' });
  const no = { success: false, error: 'Not authorized.' };
  assert.deepEqual(w.get(), no);
  assert.deepEqual(plain(w.exported.saveClassSchedule([], '[]')), no);
  assert.equal(w.tab().length, 2);
});

test('students are counted per period and course, never named', () => {
  const w = world([[ME, '1', 'DAILY', '8175', 'TRUE']]);
  w.sandbox.classMapRoster_ = () => [
    { email: 'a@example.invalid', name: 'Amy Example', course: '8175', period: '1' },
    { email: 'b@example.invalid', name: 'Ben Example', course: '8175', period: '1' },
    { email: 'e@example.invalid', name: 'Eve Example', course: '8177', period: '1' },
    { email: 'c@example.invalid', name: 'Cy Example', course: '8177', period: '3-Odd' },
    { email: 'd@example.invalid', name: 'Di Example', course: '8177', period: '' },
  ];
  const d = w.get();
  assert.deepEqual(d.students, [{ period: '1', course: '8175', count: 2 }, { period: '1', course: '8177', count: 1 }, { period: '3-Odd', course: '8177', count: 1 }]);
  assert.doesNotMatch(JSON.stringify(d), /Example|invalid/);
});

// ── The panel (97b) ──
function panel(data) {
  const html = fs.readFileSync(path.join(ROOT, 'cas-ccps/scripts/97b_ClassSchedulePanel.html'), 'utf8');
  const els = { 'csch-modal-body': { innerHTML: '' }, 'new-lesson-btn': { style: { display: 'none' } } };
  const ctx = {
    document: { getElementById: (id) => els[id] || null }, window: { confirm: (t) => { ctx.asked = t; return ctx.leave; }, addEventListener() {} },
    esc: (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
    _openPanel(id) { ctx.open = id; }, _closePanel() { ctx.open = null; }, _m2Enabled: false,
    google: { script: { run: { withSuccessHandler(f) { ctx.ok = f; return this; }, withFailureHandler(f) { ctx.fail = f; return this; },
      getClassSchedule() {}, saveClassSchedule(list, stamp) { ctx.sent = { list: plain(list), stamp }; } } } },
  };
  vm.runInNewContext(html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>')), ctx);
  ctx.body = () => els['csch-modal-body'].innerHTML;
  ctx.bar = () => ctx.body().slice(ctx.body().indexOf('setting-savebar')).replace(/<\/li>/g, '\n').replace(/<[^>]*>/g, '');
  ctx.els = els;
  ctx.openClassSchedule();
  if (data) ctx.ok(plain(data));
  return ctx;
}
const DATA = {
  success: true, stamp: 'S1', classes: [C('1', 'DAILY', '8175')],
  periods: [{ period: '1', split: '' }, { period: '2', split: '' }, { period: '2-Odd', split: 'ODD' }, { period: '2-Even', split: 'EVEN' }],
  courses: [{ key: '8175', title: 'Sports (8175)' }, { key: '8177', title: 'Events (8177)' }],
  days: [{ code: 'DAILY', label: 'Every school day' }, { code: 'ODD', label: 'Odd dates' }, { code: 'EVEN', label: 'Even dates' }],
  students: [{ period: '1', course: '8175', count: 21 }, { period: '2-Even', course: '8177', count: 1 }],
};

test('the panel: nothing to save at first, everything is picked from a list, and the roster\'s missing class is named', () => {
  const p = panel(DATA);
  assert.match(p.bar(), /All changes saved\./);
  assert.doesNotMatch(p.body(), /<input/, 'nothing is typed');
  assert.match(p.body(), /21 students on your roster/);
  assert.match(p.body(), /On your roster but not on this list: 1 student in period 2-Even, Events \(8177\)\. Without their class here they get no warm-ups, or another course's\./);
});

test('the panel: adding, changing and removing are listed, and Save sends the whole list with the stamp', () => {
  const p = panel(DATA);
  p.addClassRow();
  assert.match(p.bar(), /Not finished: choose the period for class 2/);
  p._cschSet(1, 'period', '2-Even');
  assert.match(p.body(), /Meets on even dates/, 'a half sets its own days');
  assert.match(p.bar(), /choose the course for class 2/);
  p._cschSet(1, 'course', '8177');
  assert.match(p.bar(), /Add Period 2, even dates, Events \(8177\)/);
  assert.doesNotMatch(p.body(), /On your roster but not on this list/);
  p._cschSet(1, 'period', '2');
  assert.match(p.bar(), /choose the days for class 2/, 'a whole period doesn\'t keep the half\'s days');
  p._cschSet(1, 'days', 'ODD');
  assert.match(p.bar(), /Add Period 2, Events \(8177\): odd dates/);
  p.removeClassRow(0);
  assert.match(p.bar(), /Remove Period 1, Sports \(8175\): its 21 students stay on your roster but get no new warm-ups for it/);
  p.saveClassScheduleChanges();
  assert.deepEqual(p.sent, { list: [C('2', 'ODD', '8177')], stamp: 'S1' });
  assert.match(p.bar(), /Saving…/);
  p.addClassRow();
  assert.equal((p.body().match(/<fieldset/g) || []).length, 1, 'no edits while it saves');

  p.ok({ success: false, error: 'The class schedule changed after you opened it.' });
  assert.match(p.bar(), /changed after you opened it[\s\S]*Not saved yet/, 'a refusal keeps the changes on screen');
  p.sent = null;
  p.saveClassScheduleChanges();
  assert.deepEqual(p.sent.list, [C('2', 'ODD', '8177')], 'and Save can be pressed again');
  p.ok(Object.assign({}, DATA, { classes: [C('2', 'ODD', '8177')], stamp: 'S2', lessonsOn: true }));
  assert.match(p.bar(), /Saved\. \+ Log today's lesson is now at the top of the page\.[\s\S]*All changes saved/);
  assert.equal(p.els['new-lesson-btn'].style.display, '');
});

test('the panel: closing with changes asks first; a half saved with the wrong days is put right', () => {
  const p = panel(Object.assign({}, DATA, { classes: [C('2-Odd', 'EVEN', '8175')] }));
  assert.match(p.bar(), /Period 2, odd dates, Sports \(8175\): odd dates/);
  p.leave = false; p.closeClassSchedule();
  assert.match(p.asked, /Leave Class schedule without saving\? 1 change will be lost\./);
  assert.equal(p.open, 'csch-modal-backdrop');
  p.discardClassSchedule();
  p.leave = true; p.closeClassSchedule();
  assert.equal(p.open, null);
});

test('the panel: a second row for one class can be removed; a failed load says so; names are escaped', () => {
  const p = panel(Object.assign({}, DATA, { classes: [C('1', 'DAILY', '8175'), C('1', 'DAILY', '8175')] }));
  assert.match(p.bar(), /All changes saved/);
  p.removeClassRow(1);
  assert.match(p.bar(), /Not saved yet:Remove Period 1, Sports \(8175\)\n/, 'and its students keep their warm-ups');
  const failed = panel();
  failed.fail();
  assert.match(failed.body(), /Could not load the class schedule/);
  const odd = panel(Object.assign({}, DATA, { courses: [{ key: '=<b>"x"', title: '<b>"x"', unknown: true }], classes: [C('1', 'DAILY', '=<b>"x"')] }));
  assert.doesNotMatch(odd.body(), /<b>/);
  assert.match(odd.body(), /value="=&lt;b&gt;&quot;x&quot;" selected/);
});
