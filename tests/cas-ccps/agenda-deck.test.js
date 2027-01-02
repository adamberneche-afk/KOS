'use strict';
// 67's agenda (archive/2026-27-Q1/meta/SPRINT_LESSON_DOCS_2026-11.md; one
// slide a day since 2026-11-19, the operator, with every course that meets
// on it): one deck per school year, a slide per day newest first, everything on it (the plan with each
// period's minutes, read from the lesson doc so the teacher's edits carry in,
// the bell schedule, what's due and the announcements, the learning
// targets); remade in place, keeping the teacher's speaker notes.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const S = (f) => path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', f);
const TEACHER = 'teacher@ccpsnet.net';

// SlidesApp, as far as 67 uses it. A deck is backed by a Drive file the Docs
// mock registers, so moveTo() into the Agendas folder works. A slide keeps
// its shapes' text and its speaker notes.
function fakeSlides(sandbox) {
  const decks = {};
  let n = 0;
  const textOf = (initial) => {
    const t = { s: initial || '' };
    const style = { setFontFamily() { return style; }, setFontSize() { return style; }, setBold() { return style; },
      setItalic() { return style; }, setForegroundColor() { return style; } };
    return Object.assign(t, {
      asString: () => t.s, setText: (x) => { t.s = String(x); },
      getRange: () => ({ getTextStyle: () => style }),
      getParagraphStyle: () => ({ setParagraphAlignment() {} }),
    });
  };
  const slideOf = (pres) => {
    const s = { id: 'slide-' + (++n), boxes: [], rects: 0, notes: textOf('') };
    s.getObjectId = () => s.id;
    s.remove = () => pres.slides.splice(pres.slides.indexOf(s), 1);
    s.insertShape = () => { s.rects++; return { getFill: () => ({ setSolidFill() {} }), getBorder: () => ({ setTransparent() {} }) }; };
    s.images = [];
    s.insertImage = (blob, x, y, w, h) => { s.images.push({ type: blob.getContentType(), bytes: blob.getBytes().length, x, y, w, h }); return {}; };
    s.insertTextBox = (text) => {
      const t = textOf(text);
      s.boxes.push(t);
      return { getText: () => t, getAutofit: () => ({ disableAutofit() {} }), setContentAlignment() {} };
    };
    s.getNotesPage = () => ({ getSpeakerNotesShape: () => ({ getText: () => s.notes }) });
    s.text = () => s.boxes.map((b) => b.s).join('\n');
    return s;
  };
  const api = {
    PredefinedLayout: { BLANK: 'BLANK' },
    ShapeType: { RECTANGLE: 'RECTANGLE' },
    ContentAlignment: { MIDDLE: 'MIDDLE', TOP: 'TOP' },
    ParagraphAlignment: { START: 'START', CENTER: 'CENTER', END: 'END' },
    create(title) {
      const id = sandbox.DocumentApp.create(title).getId();
      const pres = { title, slides: [], getId: () => id, saveAndClose() {} };
      pres.getSlides = () => pres.slides.slice();
      pres.insertSlide = (i) => { const s = slideOf(pres); pres.slides.splice(i, 0, s); return s; };
      pres.slides.push(slideOf(pres)); // a new deck's own title slide
      decks[id] = pres;
      return pres;
    },
    openById: (id) => decks[id],
  };
  return { api, decks };
}

function load() {
  const env = loadGasFiles([S('00_SharedConfig.js'), S('00c_CentralLedgerShared.js'), S('00d_TeacherDashboardShared.js'), S('00e_StudentDashboardShared.js'), S('22_LessonContextHandler.js'), S('26_CompetencyAlignmentLog.js'),
    S('23_StudentProfileManager.js'), S('27_LessonFrameGenerator.js'), S('32_CompetencyRubricImporter.js'), S('55b_LessonAssignmentData.js'), S('55c_Lessons.js'), S('00g_HeaderMap.js'), S('66_LessonDoc.js'), S('52f_PracticeAccounts.js'), S('00j_CasEmblemData.js'), S('67_AgendaDeck.js'), S('68_LessonParts.js')],
  ['makeOrRefreshLessonDoc_', 'makeAgendaDeck_', 'nextAgendaDay_', 'agendaSlideSpec_', 'agendaMissingDay_', 'getConfig_', '_agAnnouncements_',
    '_agClip_', '_agGoalCore_', '_agLines_', '_agBellLines_', 'AG_MIN_PT', 'AG_BELL_PT', 'AG_INSET', 'AG_LINE'],
  { Session: { getScriptTimeZone: () => 'America/New_York', getActiveUser: () => ({ getEmail: () => TEACHER }) } });
  const { sandbox } = env;
  const ss = sandbox.SpreadsheetApp.create('Central Ledger');
  sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  const props = sandbox.PropertiesService.getScriptProperties();
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  props.setProperty('ADMIN_SS_ID', 'fake-admin-ss');
  props.setProperty('TEACHER_EMAIL', TEACHER);
  const ls = ss.insertSheet('LessonSchedule');
  ls.appendRow(['course', 'lesson_key', 'lesson', 'start_date', 'config_id', 'notes']);
  ls.appendRow(['8175', '8175-L06', 'L06', '2026-10-26', 'CAS-8175-L06', '']);
  ls.appendRow(['8175', '8175-L07', 'L07', '2026-10-29', 'CAS-8175-L07', '']);
  const cs = ss.insertSheet('ClassSchedule');
  cs.appendRow(['teacher_email', 'period', 'day_type', 'course_name', 'active']);
  cs.appendRow([TEACHER, '1', 'DAILY_HALF', 'Sports and Entertainment Marketing', '']);
  cs.appendRow([TEACHER, '3-Odd', 'ODD', 'Sports and Entertainment Marketing', '']);
  cs.appendRow([TEACHER, '3-Even', 'EVEN', 'Sports and Entertainment Marketing', '']);
  cs.appendRow([TEACHER, '4', 'ODD', 'Entrepreneurship 8177', '']);
  const ns = ss.insertSheet('NoSchoolDays');
  ns.appendRow(['date', 'note']);
  ns.appendRow(['2026-10-27', 'a day off for the test']);
  const sa = ss.insertSheet('StudentAssignments');
  sa.appendRow(['student_config_id', 'student_email', 'assignment_config_id']);
  const ledger = ss.insertSheet('Ledger');
  ledger.appendRow(new Array(27).fill('h'));
  const at = (d) => new sandbox.Date(d);
  // [workspace, period, status, submitted, lastResult, firstPassed]
  [['W1', '1', 'ACTIVE', null, '', null], ['W2', '1', 'SUBMITTED', at('2026-10-27T15:00:00Z'), '', null],
    ['W3', '3-Odd', 'COMPLETE', at('2026-10-27T15:00:00Z'), 'PASSED', at('2026-10-27T16:00:00Z')],
    ['W4', '3-Odd', 'SCHEDULED', null, '', null], ['OTHER', '1', 'ACTIVE', null, '', null]].forEach(([w, p, st, sub, res, fp]) => {
    const r = new Array(27).fill('');
    r[1] = '1234567@ccpsnet.net'; r[2] = w; r[4] = 'Student'; r[8] = TEACHER; r[11] = p; r[12] = st;
    r[13] = sub || ''; r[24] = res; r[25] = fp || '';
    ledger.appendRow(r);
    sa.appendRow([w, '1234567@ccpsnet.net', w === 'OTHER' ? 'CAS-8175-L07' : 'CAS-8175-L06']);
  });
  const slides = fakeSlides(sandbox);
  sandbox.SlidesApp = slides.api;
  return Object.assign(env, { ss, decks: slides.decks });
}



const yearDeck = (decks) => Object.values(decks).find((d) => d.title === 'Agenda — 2026–27');

test('one deck a year, one slide a day: the plan with each period\'s minutes from the lesson doc, the bell, targets, notes', () => {
  const { exported, sandbox, ss, decks } = load();
  exported.makeOrRefreshLessonDoc_('8175-L06', { today: new sandbox.Date('2026-10-26T12:00:00Z') });
  const res = exported.makeAgendaDeck_('8175', '2026-10-28');
  assert.equal(res.success, true);
  assert.equal(res.created, true);
  const deck = yearDeck(decks);
  assert.ok(deck, 'the teacher\'s deck for the school year');
  assert.equal(deck.slides.length, 1, 'the new deck\'s blank slide removed');
  const t = deck.slides[0].text();
  assert.match(t, /^L06 · Skill Development Plan/m);
  assert.match(t, /Wednesday, October 28/);
  assert.match(t, /^Schedule B$/m);
  assert.match(t, /^Day 2 of 2 · last day$/m, 'Oct 26 and 28 (27 is off); L07 starts the 29th');
  assert.match(t, /^P1\nP3-Even$/m, 'a minutes column per period meeting');
  assert.match(t, /Skill Development Plan \(The "Soft Skills" Gap\)/);
  assert.match(t, /^30 min\n80 min$/m, 'the doc\'s 1st B and 3rd B columns for the task, each with its unit');
  assert.match(t, /1st {2}8:30–9:15 {2}· P1/);
  assert.match(t, /CM\/HR 9:20–9:45\n2nd/, 'in the day\'s order');
  assert.match(t, /Lunch waves: A 11:30/, 'the 3rd block meets');
  assert.match(t, /^Learning targets$/m);
  assert.match(t, /I can plan to grow professionally/);
  const notes = deck.slides[0].notes.asString();
  assert.match(notes, /^L06 Skill Development Plan.*: today's plan, in detail:\n• Warm-up/);
  assert.match(notes, /YOUR NOTES \(kept when this slide is remade\):\nHow did today go\?/);
  assert.match(res.deckUrl, /#slide=id\.slide-\d+$/, 'the link opens at the day');
  assert.equal(sandbox.DriveApp.getFileById(deck.getId()).getParents().next().getName(), 'Agendas');
  const reg = ss.getSheetByName('AgendaDecks').getDataRange().getValues();
  assert.equal(reg[0][5], 'slide_id');
  assert.deepEqual([reg[1][0], reg[1][1], reg[1][5]], ['all', '2026-10-28', deck.slides[0].id]);
  assert.deepEqual(res.courses, ['8175'], 'only 8175 is dated: its own layout');
});

test('a held next lesson still sets the due day, as the dashboard says, and the lesson doc and notes name the hold (the operator, 12-13)', () => {
  const { exported, sandbox, ss, decks } = load();
  const ls = ss.getSheetByName('LessonSchedule');
  ls.getRange(1, 7).setValue('release');
  ls.getRange(3, 7).setValue('HOLD'); // 8175-L07
  const doc = exported.makeOrRefreshLessonDoc_('8175-L06', { today: new sandbox.Date('2026-10-26T12:00:00Z') });
  const text = sandbox.DocumentApp.openById(doc.docId).getBody().getText();
  assert.match(text, /the next lesson starts Thu Oct 29 \(8175-L07 is on hold: its student docs aren't out yet\)\./);
  assert.match(text, /Due Wed Oct 28, 11:59 p\.m\./, 'the held lesson counts');
  assert.equal(exported.makeAgendaDeck_('8175', '2026-10-26').success, true);
  const slide = yearDeck(decks).slides[0];
  assert.match(slide.text() + '\n' + slide.notes.asString(), /L06 Skill Development Plan.* is due Wed, Oct 28, 11:59 p\.m\./);
  assert.match(slide.notes.asString(), /Next: 8175-L07 is on hold: its student docs aren't out yet\. Release it in 📅 Lessons/);
  assert.doesNotMatch(slide.text(), /on hold/, 'the hold is for the teacher\'s notes, not the projected slide');
});

test('a held lesson has no agenda: its days are skipped, and none is counted missing', () => {
  const { exported, ss, sandbox } = load();
  const ls = ss.getSheetByName('LessonSchedule');
  ls.getRange(1, 7).setValue('release');
  ls.getRange(3, 7).setValue('HOLD'); // 8175-L07, from Thu Oct 29
  const res = exported.makeAgendaDeck_('8175', '2026-10-29');
  assert.equal(res.success, false);
  assert.match(res.error, /8175-L07 is on hold in LessonSchedule: it has no agenda until you release it in 📅 Lessons/);
  assert.notEqual(exported.nextAgendaDay_('8175', '2026-10-28'), '2026-10-29', 'the next agenda day skips the held lesson');
  assert.equal(exported.agendaMissingDay_(ss, exported.getConfig_(), '2026-10-29', 1), '', 'the morning check does not make one');
});

test('a new day goes on top of the same deck; remaking a day replaces its slide and keeps the teacher\'s notes', () => {
  const { exported, sandbox, ss, decks } = load();
  const doc = exported.makeOrRefreshLessonDoc_('8175-L06', { today: new sandbox.Date('2026-10-26T12:00:00Z') });
  exported.makeAgendaDeck_('8175', '2026-10-26');
  exported.makeAgendaDeck_('8175', '2026-10-28');
  const deck = yearDeck(decks);
  assert.equal(Object.values(decks).length, 1, 'no new file a day');
  assert.deepEqual(deck.slides.map((s) => /Monday|Wednesday/.exec(s.text())[0]), ['Wednesday', 'Monday'], 'newest first');
  // The teacher writes how the 28th went, and edits the doc's itinerary.
  deck.slides[0].notes.setText(deck.slides[0].notes.asString().replace(/How did today go\?.*$/s, 'The task ran 10 minutes long.'));
  const table = sandbox.DocumentApp.openById(doc.docId).getBody().paragraphs.find((p) => p.getNumRows && p.getNumRows() > 0);
  table.rows[3].cells[3].paragraphs[0].text = '20'; // the task, 1st block on B
  const again = exported.makeAgendaDeck_('8175', '2026-10-28');
  assert.equal(again.created, false);
  assert.equal(deck.slides.length, 2, 'replaced, not added');
  assert.match(deck.slides[0].text(), /Wednesday/, 'in the same place');
  assert.match(deck.slides[0].text(), /^20 min\n/m, 'the doc\'s edit carries in');
  assert.match(deck.slides[0].notes.asString(), /YOUR NOTES \(kept when this slide is remade\):\nThe task ran 10 minutes long\.$/);
  assert.equal(ss.getSheetByName('AgendaDecks').getLastRow(), 3, 'one row per day');
});

test('announcements and what\'s due: by date range and course; the plan fitted with no doc; days refused; next class day', () => {
  const { exported, ss, decks } = load();
  const ann = ss.insertSheet('AgendaAnnouncements');
  ann.appendRow(['from', 'to', 'course', 'text']);
  ann.appendRow(['2026-10-26', '2026-10-30', 'all', 'Spirit week: wear green Friday.']);
  ann.appendRow(['2026-10-26', '', '8175', 'Only on the 26th.']);
  ann.appendRow(['2026-10-26', '2026-10-30', '8177', 'Not this course.']);
  const res = exported.makeAgendaDeck_('8175', '2026-10-26');
  assert.equal(res.success, true);
  const t = yearDeck(decks).slides[0].text();
  assert.match(t, /Monday, October 26/);
  assert.match(t, /^Schedule A$/m);
  assert.match(t, /^35 min\n85 min$/m, 'the plan fitted to period 1 and 3-Even on A (no Checkout Slip: the task takes its 5)');
  // 8.8 (U2): at the 10 pt floor the due line may move to "+1 more" and the speaker notes; it is never lost.
  const slideAndNotes = t + '\n' + yearDeck(decks).slides[0].notes.asString();
  assert.match(slideAndNotes, /L06 Skill Development Plan.* is due Wed, Oct 28, 11:59 p\.m\./, 'the school day before L07 starts');
  if (!/is due Wed, Oct 28/.test(t)) assert.match(t, /^\+1 more$/m, 'the slide says it is there');
  assert.match(t, /• Spirit week: wear green Friday\./);
  assert.match(t, /• Only on the 26th\./);
  assert.doesNotMatch(t, /Not this course/);
  const due = exported.makeAgendaDeck_('8175', '2026-10-28');
  const s28 = yearDeck(decks).slides[0];
  assert.match(s28.text() + '\n' + s28.notes.asString(), /Due tonight, 11:59 p\.m\.: L06 Skill Development Plan/, 'on the slide or, past the floor, in its notes');
  assert.doesNotMatch(yearDeck(decks).slides[0].text(), /Only on the 26th/);
  assert.equal(due.success, true);
  assert.equal(exported.makeAgendaDeck_('8175', '2026-10-27').success, false, 'a day off');
  assert.match(exported.makeAgendaDeck_('8177', '2026-10-28').error, /No 8177 lesson/);
  assert.equal(exported.nextAgendaDay_('8175', '2026-10-26'), '2026-10-28');
});

test('a missing agenda: the first class day without its slide; a day off, a weekend or a made day is not missing', () => {
  const { exported, ss } = load();
  const missing = (from, days) => exported.agendaMissingDay_(ss, exported.getConfig_(), from, days);
  assert.equal(missing('2026-10-26', 1), '2026-10-26', 'a class day with no slide (and no AgendaDecks tab yet)');
  assert.equal(ss.getSheetByName('AgendaDecks'), null, 'the check only reads');
  assert.equal(missing('2026-10-27', 1), '', 'a day off');
  assert.equal(missing('2026-10-24', 1), '', 'a Saturday');
  assert.equal(missing('2026-10-24', 7), '2026-10-26', 'from Saturday, the next class day');
  assert.equal(exported.makeAgendaDeck_('8175', '2026-10-26').success, true);
  assert.equal(missing('2026-10-26', 1), '');
  assert.equal(missing('2026-10-24', 7), '', 'the next class day has its slide');
});

test('the layout: every box inside the slide, text sized to fit, the long title on two lines', () => {
  const { exported } = load();
  const d = {
    lessonNo: 'L11', unitName: 'CHHS BRAND AUDIT (INTERNAL ANALYSIS)', courseName: '8175 Sports Entertainment and Event Marketing',
    dateLabel: 'Monday, November 23', scheduleLabel: 'Schedule A', day: { n: 2, of: 3 }, lastDay: false,
    rows: [{ mode: 'warmup', title: 'Warm-up' }, { mode: 'discuss', title: 'The Hook' },
      { mode: 'devices', title: 'CHHS Brand Audit (The Home Field Advantage)' }, { mode: 'write', title: 'Checkout Slip' }],
    periods: [{ period: '1', minutes: [5, 10, 30, 5] }, { period: '3-Odd', minutes: [5, 10, 80, 5] }],
    bell: [{ text: '1st  8:30–9:20  · P1', mine: true }, { text: '2nd  9:25–11:05', mine: false }],
    announcements: ['A '.repeat(600)], due: [], goals: ['I can ' + 'do a thing '.repeat(20), 'I can b', 'I can c'],
  };
  const spec = exported.agendaSlideSpec_(d);
  assert.equal(spec.width, 720);
  assert.equal(spec.height, 405);
  spec.elements.forEach((e) => {
    assert.ok(e.x >= 0 && e.y >= 0 && e.x + e.w <= 720.5 && e.y + e.h <= 405.5, JSON.stringify(e).slice(0, 80));
  });
  const texts = spec.elements.filter((e) => e.kind === 'text');
  const sizes = texts.flatMap((e) => e.paras.flat().map((r) => r.size));
  assert.ok(Math.min(...sizes) >= exported.AG_MIN_PT, 'nothing smaller than the floor (8.8, U2: 10 pt)');
  const ann = texts.find((e) => /^• A A/.test(e.paras[0][0].t));
  assert.match(ann.paras[0][0].t, /…$/, 'a long announcement is cut, not spilled');
  const long = texts.find((e) => /CHHS Brand Audit \(The Home Field Advantage\)/.test(e.paras[0][0].t));
  assert.ok(long, 'the long title whole, on two lines');
  assert.equal(long.paras.length, 1, 'no mode line under a two-line title');
});

// The operator's class notes (12-19): a warm-up whose itinerary cell holds two
// paragraphs ran out of its row, because the fitter counted the line break as
// a space. A line break starts a new line, and the row's text fits its row.
test('a row title with a line break is measured as two lines and fits its row', () => {
  const { exported: x } = load();
  assert.equal(x._agLines_('Warm-up\nWhat did you choose?', 14, 400), 2);
  assert.equal(x._agLines_('Warm-up What did you choose?', 14, 400), 1);
  assert.equal(x._agLines_('a\r\nb\vc', 14, 400), 3);
  const d = {
    lessonNo: 'L02', unitName: 'Economics Basics', courseName: '8110 Marketing', dateLabel: 'Monday, January 4',
    scheduleLabel: 'Schedule A', day: { n: 1, of: 2 }, lastDay: false,
    rows: [{ mode: 'warmup', title: 'Warm-up\nWhat did you choose?' }, { mode: 'discuss', title: 'The Hook' },
      { mode: 'devices', title: 'Parts 1 and 2' }, { mode: 'write', title: 'Exit ticket' }],
    periods: [{ period: '1', minutes: [5, 10, 30, 5] }],
    bell: [], announcements: [], due: [], goals: [],
  };
  const box = x.agendaSlideSpec_(d).elements.find((e) => e.kind === 'text' && /^Warm-up/.test(e.paras[0][0].t));
  assert.ok(box, 'the warm-up row is drawn');
  // Every paragraph in the box, as drawn (bold runs ~8% wider and taller).
  const need = box.paras.reduce((h, p) => {
    const r = p[0], sz = r.size * (r.bold ? 1.08 : 1);
    return h + x._agLines_(r.t, sz, box.w) * sz * x.AG_LINE;
  }, 0);
  assert.ok(need <= box.h + 2 * x.AG_INSET + 0.01, 'the warm-up text fits its row: ' + need.toFixed(1) + ' > ' + (box.h + 2 * x.AG_INSET).toFixed(1));
  assert.equal(box.paras.length, 1, 'no mode line under a title already on two lines');
});

// 5.14 (2026-12-05): no announcement vanishes. A course list matches each
// course in it; a row that can't be used is logged by row number and reason;
// the teacher's lines come first, at most two due lines; an overflow becomes
// "+N more" with the rest in the speaker notes.
test('announcements: a course list matches each course; unusable rows are logged by row, not dropped silently', () => {
  const { exported, sandbox, ss } = load();
  const logged = [];
  sandbox.Logger.log = (m) => logged.push(String(m));
  const ann = ss.insertSheet('AgendaAnnouncements');
  ann.appendRow(['from', 'to', 'course', 'text']);
  ann.appendRow(['2026-10-26', '2026-10-30', '8175, 8177', 'Both courses.']);   // row 2
  ann.appendRow(['2026-10-26', '', '8177', 'Only 8177.']);                       // row 3
  ann.appendRow(['2026-10-26', '2026-10-20', 'all', 'Backwards dates.']);        // row 4
  ann.appendRow(['soon', '', 'all', 'No date.']);                                // row 5
  ann.appendRow(['2026-10-26', '', '9999', 'Unknown course.']);                  // row 6
  ann.appendRow(['2026-10-26', '', 'all', '']);                                  // row 7
  ann.appendRow(['', '', '', '']);                                               // row 8, blank
  assert.deepEqual(exported._agAnnouncements_(ss, '8175', '2026-10-26'), ['Both courses.']);
  assert.deepEqual(exported._agAnnouncements_(ss, '8177', '2026-10-26'), ['Both courses.', 'Only 8177.']);
  const text = logged.join('\n');
  assert.match(text, /row\(s\) 4 not used: "to" before "from"/);
  assert.match(text, /row\(s\) 5 not used: no readable "from" date/);
  assert.match(text, /row\(s\) 6 not used: a course that isn't one of this school's/);
  assert.match(text, /row\(s\) 7 not used: no text/);
  assert.doesNotMatch(text, /row\(s\)[^\n]*\b8\b/, 'a blank row is not a problem');
});

test('announcements on the slide: the teacher\'s first, two due lines, then "+N more" with the rest in the notes', () => {
  const { sampleData, loadSpec } = require('../../tools/cas-ccps/render-agenda-slide.js');
  const x = loadSpec();
  const lines = (spec) => spec.elements.filter((e) => e.kind === 'text').flatMap((e) => e.paras.map((p) => p.map((r) => r.t).join('')));
  const d = sampleData(x, '8177-product-pitch-financial-analysis', '2026-11-19', ['4'], ['Picture day Friday.']);
  d.due = ['Due A', 'Due B', 'Due C'];
  let t = lines(x.agendaSlideSpec_(d));
  const at = (s) => t.findIndex((l) => l.indexOf(s) !== -1);
  assert.ok(at('Picture day Friday.') !== -1 && at('Picture day Friday.') < at('Due A'), 'the teacher\'s line first');
  assert.ok(at('Due B') !== -1);
  assert.equal(at('Due C'), -1, 'a third due line is counted, not shown');
  assert.ok(at('+1 more due') !== -1);

  d.due = [];
  d.announcements = Array.from({ length: 12 }, (_, i) => 'Announcement number ' + (i + 1) + ' with enough words to take a full line.');
  const spec = x.agendaSlideSpec_(d);
  t = lines(spec);
  const more = t.find((l) => /^\+\d+ more$/.test(l));
  assert.ok(more, 'the overflow is said on the slide');
  assert.equal(Number(more.slice(1).split(' ')[0]), spec.hidden.length);
  assert.ok(spec.hidden.length > 0 && spec.hidden.length < 12);
  assert.equal(spec.hidden[spec.hidden.length - 1], d.announcements[11], 'the hidden ones are the last');
  assert.ok(at('Announcement number 1 ') !== -1 || t.some((l) => /Announcement number 1 /.test(l)), 'the first always shows');
});

test('the speaker notes list the announcements the slide had no room for', () => {
  const { exported, ss, decks } = load();
  const ann = ss.insertSheet('AgendaAnnouncements');
  ann.appendRow(['from', 'to', 'course', 'text']);
  for (let i = 1; i <= 12; i++) ann.appendRow(['2026-10-26', '', 'all', 'Announcement number ' + i + ' with enough words to take a full line.']);
  assert.equal(exported.makeAgendaDeck_('8175', '2026-10-26').success, true);
  const notes = yearDeck(decks).slides[0].notes.asString();
  assert.match(notes, /Not shown on the slide \(no room\):\n• Announcement number \d+ /);
  assert.match(notes, /• Announcement number 12 with enough words/, 'the last one, in full');
  assert.match(notes, /YOUR NOTES \(kept when this slide is remade\)/, 'the teacher\'s notes section still follows');
});

test('the renderer draws the same spec: a box per element, in points', () => {
  const { specHtml, sampleData, loadSpec } = require('../../tools/cas-ccps/render-agenda-slide.js');
  const x = loadSpec();
  const spec = x.agendaSlideSpec_(sampleData(x, '8177-product-pitch-financial-analysis', '2026-11-19', ['4'], ['Picture day Friday.']));
  const html = specHtml(spec);
  assert.equal((html.match(/class="[rt]"/g) || []).length, spec.elements.length);
  assert.match(html, /width:720pt;height:405pt/);
  assert.match(html, /Picture day Friday\./);
  assert.match(html, /4th {2}1:30–3:00 {2}· P4/, 'Schedule B on a Thursday; period 4 marked');
});


test('both courses on the same slide: a column each, the bell marking the periods that meet; either course\'s button makes the one slide', () => {
  const { exported, ss, decks } = load();
  ss.getSheetByName('LessonSchedule').appendRow(['8177', '8177-product-pitch-financial-analysis', 'L06', '2026-10-26', '', '']);
  const res = exported.makeAgendaDeck_('8175', '2026-10-29'); // odd: 8175 P1 and P3-Odd, 8177 P4
  assert.equal(res.success, true);
  assert.deepEqual(res.courses, ['8175', '8177']);
  const deck = yearDeck(decks);
  assert.equal(deck.slides.length, 1);
  const t = deck.slides[0].text();
  assert.match(t, /^Thursday, October 29$/m);
  assert.match(t, /^8175\s+Day 1/m);
  assert.match(t, /^8177\s+Day \d+/m);
  assert.match(t, /The Venue Buyer's Product Pitch/);
  assert.match(t, /^1st {2}\S+ {2}· P1$/m, 'the bell shows the period and its times, not the course');
  assert.match(t, /^3rd {2}\S+ {2}· P3-Odd$/m);
  assert.match(t, /^4th {2}\S+ {2}· P4$/m);
  assert.doesNotMatch(t, /· 817[57] P/);
  assert.equal((t.match(/^Learning targets$/gm) || []).length, 2, 'each course\'s own');
  assert.match(deck.slides[0].notes.asString(), /^8175 · L07 .*: today's plan, in detail:[\s\S]*\n8177 · L06 The Venue Buyer's Product Pitch: today's plan/m);
  const again = exported.makeAgendaDeck_('8177', '2026-10-29');
  assert.equal(again.created, false, 'the same day\'s slide');
  assert.equal(deck.slides.length, 1);
  assert.match(exported.makeAgendaDeck_('8177', '2026-10-28').error, /No 8177 period meets on 2026-10-28/, 'period 4 meets odd days');
});

test('the bell marks a period once when both courses meet in it, with no course code', () => {
  const { exported: x } = load();
  const lines = x._agBellLines_('A', ['1', '2', '3-Even', '1', '2', '3-Even']).filter((l) => l.mine).map((l) => l.text);
  assert.deepEqual(lines.map((t) => t.replace(/^(\S+) {2}\S+/, '$1')), ['1st  · P1', '2nd  · P2', '3rd  · P3-Even']);
});

// 2026-12-05: a lesson doc made before the change still reads right: its
// "✏️ Warm-up" mode is the warm-up (shown with CAS's 💻, its 5 minutes
// kept), and its Checkout Slip row is left off the slide.
test('an older lesson doc: the old warm-up label still reads as the warm-up; its Checkout Slip row is left off', () => {
  const { exported, sandbox, decks } = load();
  const doc = exported.makeOrRefreshLessonDoc_('8175-L06', { today: new sandbox.Date('2026-10-26T12:00:00Z') });
  const table = sandbox.DocumentApp.openById(doc.docId).getBody().paragraphs.find((p) => p.getNumRows && p.getNumRows() > 0);
  table.rows[1].cells[1].paragraphs[0].text = '✏️ Warm-up';
  const width = table.rows[0].cells.length;
  const old = table.appendTableRow();
  old.appendTableCell('Checkout Slip');
  old.appendTableCell('✏️ Writing');
  for (let c = 2; c < width - 1; c++) old.appendTableCell('5');
  old.appendTableCell('Which era was hardest?');
  exported.makeAgendaDeck_('8175', '2026-10-28');
  const t = yearDeck(decks).slides[0].text();
  assert.match(t, /💻\nWarm-up\n5 min\n5 min/, 'the warm-up, with CAS\'s icon and its 5 minutes');
  assert.doesNotMatch(t, /Checkout/);
});

test('the emblem sits in the band on both layouts, as the PNG Slides can place', () => {
  const { exported } = load();
  const one = { lessonNo: 'L01', unitName: 'A Lesson', courseName: 'Course', dateLabel: 'Monday', scheduleLabel: 'Schedule A',
    plan: [], periods: [], bell: [], announcements: [], due: [], goals: [] };
  for (const spec of [exported.agendaSlideSpec_(one), exported.agendaSlideSpec_({ dateLabel: 'Monday', scheduleLabel: 'Schedule A', bell: [], announcements: [], due: [],
    courses: [Object.assign({ code: '8175' }, one), Object.assign({ code: '8177' }, one)] })]) {
    const img = spec.elements.filter((e) => e.kind === 'image');
    assert.equal(img.length, 1, 'one emblem');
    const band = spec.elements.find((e) => e.kind === 'rect' && e.y === 0);
    assert.ok(img[0].y >= 0 && img[0].y + img[0].h <= band.h, 'inside the band');
    assert.equal(Buffer.from(img[0].png.base64, 'base64').subarray(1, 4).toString(), 'PNG');
    const title = spec.elements.find((e) => e.kind === 'text' && e.y < band.h);
    assert.ok(title.x >= img[0].x + img[0].w, 'the title starts after the emblem');
  }
});

// 8.8 (U1, U2): no target cut mid-phrase, all three shown on two courses,
// the mode under a row when it fits, and the floors from the back of the room.
test('the clip ends at a sentence or clause; a goal\'s core is its "I can" part', () => {
  const { exported: x } = load();
  const long = 'I can figure out production costs by naming a real supplier with a link, listing each material\'s cost, minimum order and shipping.';
  const cut = x._agClip_([long], 10, 240, 40)[0];
  assert.match(cut, /…$/);
  assert.doesNotMatch(cut, /minimum…|order…|a…$/, 'not mid-phrase: ' + cut);
  assert.match(cut, /(link|cost)…$/, 'at a comma: ' + cut);
  assert.equal(x._agClip_(['CHHS Brand Audit (The Home Field Advantage)'], 12, 120, 30)[0], 'CHHS Brand Audit…', 'before a parenthesis');
  assert.equal(x._agGoalCore_('I can evaluate a school brand by explaining what the logo says'), 'I can evaluate a school brand…');
  assert.equal(x._agGoalCore_('I can calculate margin, profit and break-even'), 'I can calculate margin…');
  assert.equal(x._agGoalCore_('I can explain it'), 'I can explain it', 'no break: whole');
});

// The live two-course slide gave each block's title 48 pt beside three
// period columns ("Survey…", "The…"): the title now has the column's width,
// the minutes under it, grouped by period.
test('two courses: each block\'s title whole across its column, its minutes under it by period, a warm-up\'s question under its heading', () => {
  const { exported: x } = load();
  const one = (code, warm) => ({ code, lessonNo: 'L10', unitName: 'Survey Results Analysis & Management Decisions', day: { n: 1 },
    rows: [{ mode: 'warmup', title: warm }, { mode: 'devices', title: 'The "Data Dump"' }, { mode: 'devices', title: 'Finding the Story in the Data' },
      { mode: 'devices', title: 'The Executive Analysis Lab' }],
    periods: [{ period: '1', minutes: [5, 10, 10, 25] }, { period: '2', minutes: [5, 20, 20, 55] }, { period: '3-Even', minutes: [5, 20, 20, 55] }],
    goals: ['I can evaluate survey results.'] });
  const spec = x.agendaSlideSpec_({ dateLabel: 'Friday, December 18', scheduleLabel: 'Schedule A', announcements: [], due: [], bell: [],
    courses: [one('8175', 'Warm-up'), one('8177', 'Warm-up\nWhat makes a survey question biased?')] });
  const texts = spec.elements.filter((e) => e.kind === 'text').map((e) => e.paras.map((p) => p.map((r) => r.t).join('')).join('\n'));
  for (const t of ['The "Data Dump"', 'Finding the Story in the Data', 'The Executive Analysis Lab']) {
    assert.equal(texts.filter((s) => s.startsWith(t + '\n')).length, 2, t + ': whole, on both courses');
  }
  assert.ok(texts.includes('Warm-up\n5 min'), 'the same minutes in every period: once');
  assert.ok(texts.includes('The Executive Analysis Lab\n25 min P1  ·  55 min P2, P3-Even'), 'different minutes: each with its periods');
  assert.ok(texts.includes('Warm-up   5 min\nWhat makes a survey question biased?'), 'the question whole, under the heading and its minutes');
  assert.doesNotMatch(texts.join('\n'), /^P1$|…/m, 'no period column and nothing cut');
  const sizes = spec.elements.filter((e) => e.kind === 'text').flatMap((e) => e.paras.flat().map((r) => r.size));
  assert.ok(Math.min(...sizes) >= x.AG_MIN_PT);
});

test('two courses: three targets each, the mode under a row, the bell readable, nothing under the floor', () => {
  const { exported: x } = load();
  const goal = (w) => 'I can ' + w + ' a thing by doing several careful steps, each one written out in full with its reasons and examples.';
  const one = (code) => ({ code, lessonNo: 'L06', unitName: 'A Lesson', day: { n: 2, of: 3 },
    rows: [{ mode: 'warmup', title: 'Warm-up' }, { mode: 'discuss', title: 'The Buyer\'s Dilemma' }, { mode: 'devices', title: 'Lab' }],
    periods: [{ period: '4', minutes: [5, 10, 35] }], goals: [goal('plan'), goal('price'), goal('pitch')] });
  const spec = x.agendaSlideSpec_({ dateLabel: 'Monday', scheduleLabel: 'Schedule A', announcements: [], due: [],
    bell: [{ text: '1st  8:30–9:20  · P1', mine: true }, { text: '3rd  11:10–1:15  · P3-Odd', mine: true }],
    courses: [one('8175'), one('8177')] });
  const texts = spec.elements.filter((e) => e.kind === 'text');
  const all = texts.map((e) => e.paras.map((p) => p.map((r) => r.t).join('')).join('\n')).join('\n');
  for (const w of ['plan', 'price', 'pitch']) assert.equal((all.match(new RegExp('I can ' + w + ' a thing', 'g')) || []).length, 2, w + ' on both courses');
  assert.doesNotMatch(all, /\+\d+ more/, 'no target left out');
  assert.match(all, /The Buyer's Dilemma\n10 min {2}· {2}Discussion/, 'the mode after the minutes, under a one-line title');
  const sizes = texts.flatMap((e) => e.paras.flat().map((r) => r.size));
  assert.ok(Math.min(...sizes) >= x.AG_MIN_PT, 'nothing under ' + x.AG_MIN_PT + ' pt');
  const bell = texts.find((e) => /P3-Odd/.test(e.paras.map((p) => p[0].t).join(' ')));
  assert.ok(bell.paras[0][0].size >= x.AG_MIN_PT && bell.paras[0][0].size <= x.AG_BELL_PT);
});

