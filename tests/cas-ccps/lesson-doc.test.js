'use strict';
// 66's teacher doc, one per lesson (archive/2026-27-Q1/meta/SPRINT_LESSON_DOCS_2026-11.md): made
// once with the plan, an itinerary per day with minutes for each of the
// course's blocks on A and B, look-fors, each day it runs and a class status
// snapshot; a second call refreshes only the status. The lesson builder's
// rows make no per-period Lesson Frame any more.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const S = (f) => path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', f);
const TEACHER = 'teacher@ccpsnet.net';

function load() {
  const env = loadGasFiles([S('00_SharedConfig.js'), S('00c_CentralLedgerShared.js'), S('00d_TeacherDashboardShared.js'), S('00e_StudentDashboardShared.js'), S('22_LessonContextHandler.js'), S('26_CompetencyAlignmentLog.js'),
    S('23_StudentProfileManager.js'), S('27_LessonFrameGenerator.js'), S('32_CompetencyRubricImporter.js'), S('30c_CompetencyRows.js'), S('55b_LessonAssignmentData.js'), S('55c_Lessons.js'), S('00g_HeaderMap.js'), S('66_LessonDoc.js'), S('52f_PracticeAccounts.js'), S('68_LessonParts.js')],
  ['makeOrRefreshLessonDoc_', 'onLessonContextSubmit_', '_ldocClassStatus_', '_ldocCoursePeriods_', 'LESSON_ASSIGNMENTS'],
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
  return Object.assign(env, { ss });
}

const docText = (sandbox, id) => sandbox.DocumentApp.openById(id).getBody().getText();

test('the lesson doc: the plan, an itinerary with A and B minutes for the course\'s blocks, look-fors, each day it runs', () => {
  const { exported, sandbox, ss } = load();
  const res = exported.makeOrRefreshLessonDoc_('8175-L06', { today: new sandbox.Date('2026-10-26T12:00:00Z') });
  assert.equal(res.success, true);
  assert.equal(res.created, true);
  const doc = sandbox.DocumentApp.openById(res.docId);
  const text = doc.getBody().getText();
  assert.match(text, /^Lesson Plan — 8175 L06 Skill Development Plan/);
  assert.match(text, /Starts Mon Oct 26; the next lesson starts Thu Oct 29\./);
  assert.match(text, /Primary: 8175-20 Demonstrate professionalism\./);
  assert.match(text, /I can plan to grow professionally/);
  ['The plan', 'Itinerary', 'Look-fors', 'Each day it runs', 'Class status'].forEach((h) =>
    assert.ok(text.indexOf('\n' + h + '\n') !== -1, h));
  // Itinerary: the 1st and 3rd blocks (periods 1 and 3-Odd/3-Even), A and B each.
  const table = doc.getBody().paragraphs.find((p) => p.getNumRows && p.getNumRows() > 0);
  const head = table.rows[0].cells.map((c) => c.getText());
  assert.deepEqual(head, ['Block', 'Mode', '1st A (50)', '1st B (45)', '3rd A (100)', '3rd B (95)', 'What happens']);
  const task = table.rows[3].cells.map((c) => c.getText());
  assert.deepEqual(task.slice(1, 6), ['💻 Chromebooks out', '35', '30', '85', '80']);
  // Each day: Oct 26 (A) and Oct 28 (B); Oct 27 is off; Oct 29 is the next lesson.
  assert.match(text, /Mon Oct 26 · Schedule A · period 1, 3-Even/);
  assert.match(text, /Wed Oct 28 · Schedule B · period 1, 3-Even/);
  assert.doesNotMatch(text, /Oct 27 ·|Oct 29 ·/);
  const reg = ss.getSheetByName('LessonDocs').getDataRange().getValues();
  assert.deepEqual(reg[0], ['lesson_key', 'doc_id', 'doc_url', 'created_at', 'status_refreshed_at']);
  assert.equal(reg[1][0], '8175-L06');
  assert.equal(sandbox.DriveApp.getFileById(res.docId).getParents().next().getName(), 'Lesson Plans');
});

test('audit #4: a SCHOOL_DAYS_OFF day and a day past the year are no class meeting', () => {
  const { exported, sandbox } = load();
  const props = sandbox.PropertiesService.getScriptProperties();
  props.setProperty('SCHOOL_DAYS_OFF', '2026-10-28');
  let text = docText(sandbox, exported.makeOrRefreshLessonDoc_('8175-L06', { today: new sandbox.Date('2026-10-26T12:00:00Z') }).docId);
  assert.match(text, /Mon Oct 26 · Schedule A/);
  assert.doesNotMatch(text, /Oct 28 ·/, 'the district day off');
  const after = load();
  after.sandbox.PropertiesService.getScriptProperties().setProperty('SCHOOL_YEAR_DAYS', '2026-08-24,2026-10-26');
  text = docText(after.sandbox, after.exported.makeOrRefreshLessonDoc_('8175-L06', { today: new after.sandbox.Date('2026-10-26T12:00:00Z') }).docId);
  assert.match(text, /Mon Oct 26 · Schedule A/);
  assert.doesNotMatch(text, /Oct 28 ·/, 'after the year\'s last school day');
});

test('class status counts by period, for this lesson only; a second call refreshes it and keeps the rest', () => {
  const { exported, sandbox, ss } = load();
  const first = exported.makeOrRefreshLessonDoc_('8175-L06', { today: new sandbox.Date('2026-10-27T12:00:00Z') });
  let text = docText(sandbox, first.docId);
  const status = text.slice(text.lastIndexOf('Class status'));
  assert.match(status, /Period\nDocs made\nShared\nNot started\nSubmitted\nWaiting for feedback\nTo revise\nPassed\n1\n2\n2\n1\n1\n1\n0\n0\n3-Odd\n2\n1\n0\n1\n0\n0\n1/);
  assert.doesNotMatch(text, /1234567|2345678/, 'counts only');
  // A third student in period 1 submits; the teacher wrote a note above.
  const body = sandbox.DocumentApp.openById(first.docId).getBody();
  body.insertParagraph(3, 'My own note.');
  const r = new Array(27).fill('');
  r[1] = '2345678@ccpsnet.net'; r[2] = 'W5'; r[8] = TEACHER; r[11] = '1'; r[12] = 'SUBMITTED'; r[13] = new sandbox.Date('2026-10-28T15:00:00Z');
  ss.getSheetByName('Ledger').appendRow(r);
  ss.getSheetByName('StudentAssignments').appendRow(['W5', '2345678@ccpsnet.net', 'CAS-8175-L06']);
  const again = exported.makeOrRefreshLessonDoc_('8175-L06', { today: new sandbox.Date('2026-10-28T12:00:00Z') });
  assert.equal(again.created, false);
  assert.equal(again.docId, first.docId);
  text = docText(sandbox, first.docId);
  assert.match(text, /My own note\./, 'the teacher\'s edits stay');
  assert.equal(text.split('Class status').length, 2, 'one status section');
  assert.match(text.slice(text.lastIndexOf('Class status')), /\n1\n3\n3\n1\n2\n2\n0\n0\n/);
  assert.equal(ss.getSheetByName('LessonDocs').getLastRow(), 2, 'still one registry row');
});

test('class status for a lesson in parts: a row per period and part', () => {
  const { exported, sandbox, ss } = load();
  const L = 'CAS-8177-MARKET-RESEARCH-SURVEY-DESIGN';
  const add = (sid, period, status, part) => {
    const r = new Array(27).fill('');
    r[1] = sid + '@ccpsnet.net'; r[2] = sid; r[8] = TEACHER; r[11] = period; r[12] = status;
    ss.getSheetByName('Ledger').appendRow(r);
    ss.getSheetByName('StudentAssignments').appendRow([sid, sid + '@ccpsnet.net', L + '-P' + part]);
  };
  add('P1a', '3', 'ACTIVE', 1); add('P2a', '3', 'ACTIVE', 2); add('P3a', '3', 'SCHEDULED', 3);
  add('P1b', '3', 'ACTIVE', 1); add('P2b', '3', 'SCHEDULED', 2);
  const s = exported._ldocClassStatus_(ss, { tabs: { ledger: 'Ledger' }, teacherEmail: TEACHER }, '8177-market-research-survey-design');
  assert.deepEqual(Object.keys(s).sort(), ['3 · Part 1', '3 · Part 2', '3 · Part 3']);
  assert.equal(s['3 · Part 1'].docs, 2);
  assert.deepEqual([s['3 · Part 2'].docs, s['3 · Part 2'].shared], [2, 1]);
  assert.equal(s['3 · Part 3'].shared, 0);
  assert.equal(Object.keys(exported._ldocClassStatus_(ss, { tabs: { ledger: 'Ledger' }, teacherEmail: TEACHER }, '8175-L06'))
    .some(k => k.includes('Part')), false, 'a whole lesson has no part rows');
});

test('a multi-day 8177 lesson gets a table per day; an unknown lesson is refused', () => {
  const { exported, sandbox } = load();
  const res = exported.makeOrRefreshLessonDoc_('8177-game-day-takeover', { today: new sandbox.Date('2026-10-26T12:00:00Z') });
  const text = docText(sandbox, res.docId);
  assert.match(text, /\nDay 1: The Plan\n/);
  assert.match(text, /\nDay 2: The Follow-Up\n/);
  assert.match(text, /4th A \(100\)\n4th B \(90\)/);
  assert.match(text, /Not dated in LessonSchedule yet/);
  assert.match(text, /No class meetings found/);
  assert.equal(exported.makeOrRefreshLessonDoc_('8175-L99').success, false);
});

test('the lesson builder\'s rows make no per-period Lesson Frame; a hand-logged lesson still does', () => {
  const src = require('fs').readFileSync(S('51_CourseYearBuilder.js'), 'utf8');
  assert.match(src, /noFrame: true/);
  const handler = require('fs').readFileSync(S('22_LessonContextHandler.js'), 'utf8');
  assert.match(handler, /if \(alignResult\.success && payload\.noFrame\) return \{ success: true, lessonId: lessonId, frameDocUrl: null \};/);
});


// The audit (2026-11-19, the operator: support the teacher in supporting
// students). The doc now says when the lesson is due and links to the
// dashboard and agenda; a lesson in parts lists each part, the checks Submit
// makes and what opens it; it says what the feedback grades against,
// including the teacher's grading notes; and Class status counts who hasn't
// started, who is revising, and which goals the class hasn't shown yet.
test('the doc: due date and links; what the feedback checks, with the grading notes; the goals not shown yet', () => {
  const { exported, sandbox, ss } = load();
  sandbox.PropertiesService.getScriptProperties().setProperty('TEACHER_DASHBOARD_URL', 'https://example.invalid/td');
  const ev = ss.insertSheet('CompetencyEvidence');
  ev.appendRow(['evidence_id', 'student_id', 'competency_id', 'outcome', 'config_id', 'evaluated_at', 'student_file_id', 'archive_status']);
  const L = ss.getSheetByName('Ledger').getDataRange().getValues();
  // Files for W1-W3 (this lesson): W1's best shows 8175-20 not yet; W2 not yet, then met; W3 met. 8175-112 not yet for two.
  const fileOf = {};
  L.slice(1).forEach((r, i) => { fileOf[r[2]] = 'F' + (i + 1); ss.getSheetByName('Ledger').getRange(i + 2, 4).setValue('F' + (i + 1)); });
  [['W1', '8175-20', 'NOT_MET'], ['W2', '8175-20', 'NOT_MET'], ['W2', '8175-20', 'MET'], ['W3', '8175-20', 'MET'],
    ['W1', '8175-112', 'PARTIALLY_MET'], ['W2', '8175-112', 'NOT_MET'], ['W3', '8175-112', 'MET'],
    ['OTHER', '8175-20', 'NOT_MET']].forEach(([w, c, o], i) => ev.appendRow(['e' + i, 's', c, o, 'x', '', fileOf[w], '']));
  const d = exported.makeOrRefreshLessonDoc_('8175-L06', { today: new sandbox.Date('2026-10-27T12:00:00Z') });
  const text = docText(sandbox, d.docId);
  assert.match(text, /Due Wed Oct 28, 11:59 p\.m\. \(the school day before the next lesson/, 'L07 starts the 29th');
  assert.match(text, /^Open: Teacher Dashboard \(who needs what\)$/m);
  assert.match(text, /^The goals \("I can"\)$/m);
  assert.match(text, /^What the feedback checks$/m);
  assert.match(text, /^The work needs to show$/m);
  assert.match(text, /^Your grading notes$/m, 'the lesson\'s Quick Grading Tip');
  assert.match(text, /^Passing: the first goal listed must be fully shown/m);
  const nsy = text.slice(text.indexOf('Not shown yet'));
  const g = exported.LESSON_ASSIGNMENTS['8175-L06'].objectives;
  assert.match(nsy, new RegExp('^2 of 3: ' + g['8175-112'].slice(0, 30).replace(/[()]/g, '.'), 'm'), 'the most not-yet first');
  assert.match(nsy, new RegExp('^1 of 3: ' + g['8175-20'].slice(0, 30).replace(/[()]/g, '.'), 'm'), 'W2 met it later: best counts; OTHER is another lesson');
  assert.doesNotMatch(text, /1234567|F1|W1/, 'counts only');
});

test('a lesson in parts: each part, its work, the checks Submit makes and what opens it', () => {
  const { exported, sandbox, ss } = load();
  ss.getSheetByName('LessonSchedule').appendRow(['8177', '8177-market-research-survey-design', 'L08', '2026-11-02', '', '']);
  const d = exported.makeOrRefreshLessonDoc_('8177-market-research-survey-design', { today: new sandbox.Date('2026-11-02T12:00:00Z') });
  const text = docText(sandbox, d.docId);
  assert.match(text, /^Parts$/m);
  assert.match(text, /^Part 1: .+ \(their doc\)$/m);
  assert.match(text, /^Part 2: .+ \(Google Form\)$/m);
  assert.match(text, /Submit checks first: at least 3 questions; question types: Checkboxes, Linear scale, Short answer; email collection off\./);
  assert.match(text, /^Open from the start\.$/m);
  assert.match(text, /^Opens when Part 1's main goal is met, or when you open it\.$/m);
  assert.match(text, /^Also needs to show:$|Part 1: /m);
});

test('a doc made before the audit gets Parts and What the feedback checks on its next refresh, before Class status', () => {
  const { exported, sandbox, ss } = load();
  ss.getSheetByName('LessonSchedule').appendRow(['8177', '8177-market-research-survey-design', 'L08', '2026-11-02', '', '']);
  const d = exported.makeOrRefreshLessonDoc_('8177-market-research-survey-design', { today: new sandbox.Date('2026-11-02T12:00:00Z') });
  const body = sandbox.DocumentApp.openById(d.docId).getBody();
  // Strip the new sections, as a doc from before 2026-11-19 has none.
  const kids = () => body.paragraphs || [];
  const titleAt = (t) => { for (let i = 0; i < body.getNumChildren(); i++) { const c = body.getChild(i); if (String(c.getType()) === 'PARAGRAPH' && c.getText() === t) return i; } return -1; };
  const from = titleAt('Parts'), to = titleAt('Each day it runs');
  for (let i = to - 1; i >= from; i--) body.removeChild(body.getChild(i));
  assert.equal(titleAt('Parts'), -1);
  assert.ok(kids());
  exported.makeOrRefreshLessonDoc_('8177-market-research-survey-design', { today: new sandbox.Date('2026-11-03T12:00:00Z') });
  const text = docText(sandbox, d.docId);
  assert.ok(text.indexOf('\nParts\n') !== -1 && text.indexOf('\nParts\n') < text.indexOf('\nClass status'), 'added before Class status');
  assert.equal(text.split('\nWhat the feedback checks\n').length, 2, 'once');
  assert.equal(text.split('\nClass status\n').length, 2, 'one status section');
  exported.makeOrRefreshLessonDoc_('8177-market-research-survey-design', { today: new sandbox.Date('2026-11-04T12:00:00Z') });
  assert.equal(docText(sandbox, d.docId).split('\nParts\n').length, 2, 'not added twice');
});

// B.6 (Resilience P1): ClassSchedule by header name, so a reordered or
// widened tab gives the same periods, and a renamed header says so.
test('the course\'s periods come from ClassSchedule by header name, whatever the column order', () => {
  const { exported, sandbox } = load();
  const ss = sandbox.SpreadsheetApp.create('Reordered Ledger');
  const cs = ss.insertSheet('ClassSchedule');
  cs.appendRow(['active', 'course_name', 'notes', 'day_type', 'period', 'teacher_email']);
  cs.appendRow(['', 'Sports and Entertainment Marketing', 'x', 'ODD', '3-Odd', TEACHER]);
  cs.appendRow(['FALSE', 'Sports and Entertainment Marketing', 'x', 'EVEN', '3-Even', TEACHER]);
  cs.appendRow(['', 'Entrepreneurship 8177', 'x', 'ODD', '4', TEACHER]);
  const cfg = { teacherEmail: TEACHER };
  assert.deepEqual(JSON.parse(JSON.stringify(exported._ldocCoursePeriods_(ss, cfg, '8175'))), [{ period: '3-Odd', dayType: 'ODD' }]);
  assert.deepEqual(JSON.parse(JSON.stringify(exported._ldocCoursePeriods_(ss, cfg, '8177'))), [{ period: '4', dayType: 'ODD' }]);
  cs.getRange(1, 4).setValue('days');
  assert.throws(() => exported._ldocCoursePeriods_(ss, cfg, '8175'), /ClassSchedule is missing "day_type"/);
});
