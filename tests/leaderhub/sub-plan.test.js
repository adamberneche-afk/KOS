'use strict';
// The Sub Plan Generator (leader-hub/src/11b-sub-plan.html), run whole against
// the page's own bell schedules, school calendar and odd/even days. A
// substitute acts on this page, so: what the teacher typed is what prints,
// nothing is guessed, and a student's note is on the confidential page once and
// nowhere else.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { cutDeclarations } = require('../harness/cut-declarations');
const { loadGasFiles } = require('../harness/gas-sandbox');

const LH = path.join(__dirname, '..', '..', 'leader-hub');
const SRC = (f) => path.join(LH, 'src', f);
const F10 = SRC('10-command-engine-ai-and-widgets.html');
const F12 = SRC('12-integrations-pacing-subplan-brag.html');
const FORM = fs.readFileSync(SRC('13-markup-modals-tail.html'), 'utf8');
const plain = (x) => JSON.parse(JSON.stringify(x));

const MON_ODD = '2027-01-11', WED_ODD = '2027-01-13', TUE_EVEN = '2027-01-12', SATURDAY = '2027-01-09';
const CLASSES = {
  M100: { name: 'Marketing One', periods: { '3rd Odd': [] } },
  E200: { name: 'Events Two', periods: { '2nd Even': [{ name: 'x' }], '3rd Even': [] } },
};

// The page's own code, cut from the source files once: that takes seconds.
const PAGE = [
  cutDeclarations(F10, ['BELL_SCHEDULES_DEFAULT', 'SCHOOL_CALENDAR_YEAR', 'SCHEDULE_OVERRIDES_DEFAULT', 'NO_SCHOOL_DEFAULT',
    'DAY_SCHEDULE_RANGES_DEFAULT', 'DAY_SCHEDULE_MAP_DEFAULT', '_defaultDayMapFor']),
  'let BELL_SCHEDULES = BELL_SCHEDULES_DEFAULT, CCPS_NO_SCHOOL = new Set(NO_SCHOOL_DEFAULT), CCPS_SCHEDULE_OVERRIDES = SCHEDULE_OVERRIDES_DEFAULT, DAY_SCHEDULE_MAP = null;',
  cutDeclarations(F10, ['getScheduleTypeFor', '_schedTypeOptions']),
  cutDeclarations(F12, ['QUARTERS_DEFAULT']), 'let LP_QUARTERS = QUARTERS_DEFAULT;',
  cutDeclarations(F12, ['buildOddEvenMap', 'getSchoolDays', 'getCourseOddEven', 'getTodayLessonForCourse']),
  cutDeclarations(SRC('06-tasks-trips-and-modals-core.html'), ['escH']),
  cutDeclarations(SRC('07-events-email-members-goals.html'), ['lhEmailBlanks', 'lhEmailAddressList', 'lhCheckEmailBeforeSending', '_emailMailtoUrl']),
  fs.readFileSync(SRC('11b-sub-plan.html'), 'utf8'),
].join('\n');

// opts.bridge: what the server answers, or undefined for no server.
function load(opts = {}) {
  const store = opts.store || {};
  const els = {};
  const el = (id) => els[id] || (els[id] = { id, value: '', textContent: '', style: {}, checked: id === 'sp-odd',
    classList: { toggle() {} },
    // A <select> takes the value of its selected option.
    set innerHTML(h) { this.html = h; const m = /value="([^"]*)" selected/.exec(h); if (m) this.value = m[1]; },
    get innerHTML() { return this.html || ''; } });
  const sent = { calls: [], mail: [], printed: '', copied: [], toasts: [] };
  const ctx = vm.createContext({
    console, setTimeout: () => 0, structuredClone,
    document: { getElementById: el, querySelector: () => ({ value: el('sp-even').checked ? 'Even' : 'Odd' }) },
    window: { open: (url) => { if (url) { sent.mail.push(url); return null; }
      return { document: { write: (h) => { sent.printed = h; }, close() {} }, print() {} }; } },
    navigator: { clipboard: { writeText: async (t) => { sent.copied.push(t); } } },
    LS: { get: (k, d) => (k in store ? plain(store[k]) : d), set: (k, v) => { store[k] = plain(v); } },
    SCR_COURSES: CLASSES, ORGANIZATIONS: { deca: { name: 'DECA' } }, LESSON_PLANS: [
      { course: 'M100', q: 2, title: 'Guessed Lesson', subtitle: 'By counting' }],
    PROFILE: { name: 'A Teacher', classroomTitle: 'CTE', school: 'Test High', attendanceCoordEmail: 'desk@example.test', attendanceCoordFirstName: '' },
    _localDateStr_: () => MON_ODD, openModal() {}, refreshNextAction() {}, _undoToast() {}, _showToast: (m) => sent.toasts.push(m), _showConfirm: (m, ok) => { sent.toasts.push(m); ok(); },
    _lhBridgeAvailable_: () => opts.bridge !== undefined,
    callGAS: async (action, payload) => { sent.calls.push([action, plain(payload)]); if (opts.bridge instanceof Error) throw opts.bridge; return opts.bridge; },
  });
  vm.runInContext(PAGE, ctx);
  const radios = (day) => { el('sp-odd').checked = day === 'Odd'; el('sp-even').checked = day === 'Even'; };
  // The two radios are one group: setting one clears the other.
  [['sp-odd', 'sp-even'], ['sp-even', 'sp-odd']].forEach(([a, b]) => {
    let on = a === 'sp-odd';
    Object.defineProperty(el(a), 'checked', { get: () => on, set: (v) => { on = v; if (v && el(b).checked) el(b).checked = false; } });
  });
  const app = {
    ctx, el, store, sent, radios,
    open(date) { ctx.openSubPlanModal(); if (date) app.date(date); },
    date(d) { el('sp-date').value = d; ctx.onSubPlanDateChange(); },
    type(block, canvasUrl, instructions) { el('sp-canvas-' + block).value = canvasUrl; el('sp-instr-' + block).value = instructions; ctx.saveSubPeriodAssignment(block); },
    async plan() { await ctx.generateSubPlan(); return el('sp-preview-output').textContent; },
    status: () => el('sp-ai-status').textContent,
  };
  el('sp-reason').value = 'sick';
  return app;
}
const NOTE = { name: 'Jordan Example', note: 'extended time on all work' };
const times = (text, words) => text.split(words).length - 1;

test('what the teacher typed is what prints: instructions, Canvas link, where things are, context', async () => {
  const app = load();
  app.open(MON_ODD);
  app.type(3, 'https://canvas.example.test/a/1', 'Finish the poster.\nNo phones.');
  app.el('sp-loc-nurse').value = 'Room 12';
  app.el('sp-loc-aed').value = 'By the gym doors';
  app.el('sp-context').value = 'Fire drill at 10.';
  const text = await app.plan();
  assert.match(text, /Block 3, 11:10 AM–1:15 PM: Marketing One \(3rd Odd\)\nCanvas: https:\/\/canvas\.example\.test\/a\/1\nFinish the poster\.\nNo phones\./);
  assert.match(text, /Nurse: Room 12\nAED and emergency binder: By the gym doors/);
  assert.match(text, /GENERAL NOTES\n\nFire drill at 10\./);
  assert.match(text, /Date: Monday, January 11, 2027/);
  assert.match(text, /Reason: Sick Day/);
  assert.match(text, /Block 1, 8:30 AM–9:20 AM: Planning, no class/);
  assert.doesNotMatch(text, /undefined|null|\[object/);
});

test('each bell schedule prints its own name and times, whether the calendar or the teacher picked it', async () => {
  const app = load();
  app.open(MON_ODD);
  assert.match(await app.plan(), /Schedule: Schedule A, Odd day/);
  app.date(WED_ODD);
  assert.match(await app.plan(), /Schedule: Schedule B, Odd day[\s\S]*Block 3, 11:25 AM–1:25 PM/);
  for (const [key, name, block3] of [['ACT', 'Activity Day', '10:40 AM–12:20 PM'], ['DELAY2', '2-Hr Delay', '12:15 PM–1:50 PM'], ['EARLY3', '3-Hr Early Release', '10:05 AM–11:00 AM']]) {
    app.el('sp-schedule').value = key; // changed on the form after the date was set
    const text = await app.plan();
    assert.ok(text.includes(`Schedule: ${name}, Odd day`), key);
    assert.ok(text.includes(`Block 3, ${block3}: Marketing One`), key);
  }
});

test('the day typed on the form decides the classes, and the form redraws when the schedule or day changes', async () => {
  const app = load();
  app.open(TUE_EVEN);
  assert.match(await app.plan(), /Block 2, [^\n]*: Events Two \(2nd Even\)/);
  app.radios('Odd');
  const text = await app.plan();
  assert.match(text, /Odd day/);
  assert.doesNotMatch(text, /Events Two/);
  for (const id of ['sp-schedule', 'sp-odd', 'sp-even']) assert.match(FORM, new RegExp(`id="${id}" onchange="buildSubPlanPeriods\\(\\)"`), id);
});

test('instructions belong to their date and class: never another absence\'s, never another class\'s', async () => {
  const app = load({ store: { lh_sub_period_assignments: { 3: { canvasUrl: 'https://old.example.test', instructions: 'From an absence in October' } } } });
  app.open(MON_ODD);
  app.type(3, 'https://canvas.example.test/a/1', 'Monday only');
  assert.match(await app.plan(), /Monday only/);
  app.date(WED_ODD); // the same class, two days later
  assert.doesNotMatch(await app.plan(), /Monday only|canvas\.example|October|old\.example/);
  app.date(TUE_EVEN); // another class in the same block
  assert.doesNotMatch(await app.plan(), /Monday only|October/);
  app.date(MON_ODD);
  assert.match(await app.plan(), /Monday only/, 'and it is still there for its own date');
});

test('a student\'s note prints once, by name, in the confidential section, and nowhere else', async () => {
  const app = load({ store: { lh_sub_student_notes: [NOTE, { name: '', note: '' }] }, bridge: { ok: true, docUrl: 'https://docs.example.test/d/1' } });
  app.open(MON_ODD);
  const text = await app.plan();
  assert.ok(text.endsWith('STUDENT NOTES - CONFIDENTIAL\n\nJordan Example: extended time on all work'), text.slice(-120));
  assert.equal(times(text, NOTE.note), 1);
  assert.doesNotMatch(JSON.stringify(app.store.lh_sub_plan_log), /Jordan|extended time/, 'the saved log leaves it out');
  app.ctx.emailSubPlanToAttendance();
  const mail = decodeURIComponent(app.sent.mail[0]);
  assert.match(mail, /^mailto:desk@example\.test\?subject=Sub Plan — Sick Day — Monday, January 11, 2027/);
  assert.match(mail, /Marketing One/);
  assert.doesNotMatch(mail, /Jordan|extended time/);
  assert.match(mail, /Student notes are confidential, so they are in the printed plan and not in this email\./);
  app.ctx.printSubPlan();
  assert.match(app.sent.printed, /<pre class="own-page">STUDENT NOTES - CONFIDENTIAL/, 'its own page in print');
  assert.equal(times(app.sent.printed, NOTE.note), 1);
  assert.match(app.status(), /with the student notes on its last page/, 'sharing the Doc shares them, so it says so');
});

test('no notes: no confidential section, and the email doesn\'t mention one', async () => {
  const app = load();
  app.open(MON_ODD);
  assert.doesNotMatch(await app.plan(), /CONFIDENTIAL/);
  app.ctx.emailSubPlanToAttendance();
  assert.doesNotMatch(decodeURIComponent(app.sent.mail[0]), /confidential/i);
});

test('a place nobody filled in is a blank, not a guess: the sample rooms an earlier version saved don\'t print', async () => {
  const samples = { subfolder: 'Top drawer of teacher desk — red folder labeled SUB PLANS', seating: 'Inside sub folder — one seating chart per class, labeled by period',
    nurse: 'Room 100 — Main Office hallway (follow red emergency signs)', aed: 'Hallway outside Room 214 — mounted on wall in green cabinet' };
  const app = load({ store: { lh_sub_settings: samples } });
  app.open(MON_ODD);
  assert.equal(app.el('sp-loc-aed').value, '', 'the box is empty, so the teacher sees it needs an answer');
  const text = await app.plan();
  assert.doesNotMatch(text, /Room 214|Room 100|red folder|one seating chart/);
  assert.match(text, /Nurse: \[nurse location\]\nAED and emergency binder: \[AED location\]/);
  assert.match(app.status(), /Not filled in: Sub folder and materials, Seating charts, Nurse, AED and emergency binder/);
  app.ctx.emailSubPlanToAttendance();
  assert.match(app.sent.toasts.join(), /still has 4 blanks/, 'the email asks before it goes out with blanks');
});

test('the lesson guessed by counting class meetings is shown to the teacher and never printed', async () => {
  const app = load();
  // The quarter's first two days: one is this class's first meeting, where counting finds a lesson.
  const shown = [];
  app.open('2026-11-04');
  for (const d of ['2026-11-04', '2026-11-05']) {
    app.date(d);
    if (app.el('sp-period-cards').innerHTML.includes('Guessed Lesson: By counting')) shown.push(d);
    assert.doesNotMatch(await app.plan(), /Guessed Lesson/, d);
  }
  assert.equal(shown.length, 1, 'the card showed the guess on the day it applies');
});

test('a day with no school makes no plan and says why; the teacher can still pick a schedule', async () => {
  const app = load();
  app.open(SATURDAY);
  assert.equal(app.el('sp-schedule').value, '');
  assert.match(app.el('sp-oddeven-note').textContent, /doesn't say odd or even/);
  assert.match(await app.plan(), /No school on this date/);
  assert.equal(app.store.lh_sub_plan_log, undefined, 'nothing logged');
  app.el('sp-schedule').value = 'A';
  assert.match(await app.plan(), /Schedule: Schedule A/);
});

test('copy, email and print do nothing but say so until there is a plan', async () => {
  const app = load();
  app.open(MON_ODD);
  await app.ctx.copySubPlan();
  app.ctx.emailSubPlanToAttendance();
  app.ctx.printSubPlan();
  assert.deepEqual([app.sent.copied, app.sent.mail, app.sent.printed], [[], [], '']);
  assert.match(app.el('sp-copy-confirm').textContent, /Generate the plan first/);
});

test('typed text with quotes and tags stays text in the form and in print', async () => {
  const app = load({ store: { lh_sub_student_notes: [{ name: 'Jo "JJ" Example', note: 'seat <front> & "quiet"' }] } });
  app.open(MON_ODD);
  app.type(3, 'https://x.test/?a="1"', '</textarea><b>"hi"</b>');
  app.ctx.buildSubPlanPeriods();
  const cards = app.el('sp-period-cards').innerHTML, list = app.el('sp-student-note-list').innerHTML;
  assert.doesNotMatch(cards, /<b>|a="1"/);
  assert.ok(list.includes('value="Jo &quot;JJ&quot; Example"') && list.includes('value="seat &lt;front&gt; &amp; &quot;quiet&quot;"'));
  const text = await app.plan();
  assert.ok(text.includes('</textarea><b>"hi"</b>') && text.includes('Jo "JJ" Example: seat <front> & "quiet"'), 'the plan has the words as typed');
  app.ctx.printSubPlan();
  assert.doesNotMatch(app.sent.printed, /<b>|<front>/);
});

test('the Google Doc: made with the whole plan, and a failure is said, not left at "making"', async () => {
  const ok = load({ store: { lh_sub_student_notes: [NOTE] }, bridge: { ok: true, docUrl: 'https://docs.example.test/d/1' } });
  ok.open(MON_ODD);
  const text = await ok.plan();
  assert.equal(ok.sent.calls.length, 1);
  assert.deepEqual([ok.sent.calls[0][0], ok.sent.calls[0][1].plan], ['subPlan', text]);
  assert.match(ok.el('sp-doc-link').innerHTML, /href="https:\/\/docs\.example\.test\/d\/1"/);
  for (const bridge of [{ ok: false, error: 'x' }, new Error('down')]) {
    const bad = load({ bridge });
    bad.open(MON_ODD);
    await bad.plan();
    assert.match(bad.status(), /couldn't be made\. The plan below is complete/);
  }
});

test('the Google Doc writer: every section a heading, the student notes on their own page', () => {
  const app = load({ store: { lh_sub_student_notes: [NOTE] } });
  app.open(MON_ODD);
  return app.plan().then((text) => {
    const { exported, sandbox } = loadGasFiles([path.join(LH, 'EmailBridge.gs')], ['createSubPlanDoc_']);
    let doc = null;
    const create = sandbox.DocumentApp.create.bind(sandbox.DocumentApp);
    sandbox.DocumentApp.create = (n) => { doc = create(n); return doc; };
    assert.equal(exported.createSubPlanDoc_({ date: MON_ODD, plan: text }).ok, true);
    const ps = doc.getBody().paragraphs;
    const headings = ps.filter((p) => p.getHeading && String(p.getHeading()).includes('HEADING2')).map((p) => p.getText());
    assert.deepEqual(headings, ['SUBSTITUTE TEACHER PLAN', 'WHERE THINGS ARE', 'CLASSES', 'GENERAL NOTES', 'STUDENT NOTES - CONFIDENTIAL']);
    const at = ps.findIndex((p) => p.pageBreak);
    assert.equal(ps[at + 1].getText(), 'STUDENT NOTES - CONFIDENTIAL');
    assert.equal(ps.filter((p) => p.pageBreak).length, 1);
  });
});
