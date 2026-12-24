'use strict';
// Competency ratings (95, 95b): the work behind each suggestion, a decision
// that records what the page showed, changing a rating or taking it back
// with the log kept whole, which decision every reader counts (00's
// latestScrDecisions_), and the panel, whose cards stay in place.
// Who may decide at all is in teacher-dashboard-scr-review.test.js.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { loadGasFiles } = require('../harness/gas-sandbox');
const { likeSheets } = require('../harness/like-sheets');

const ROOT = path.join(__dirname, '..', '..');
const MAP = require('../../tools/gas-lint/project-map.json');
const files = (project) => MAP['cas-ccps:' + project].files.map((f) => path.join(ROOT, f));
const plain = (x) => JSON.parse(JSON.stringify(x));
const TEACHER = 'teacher@example.com'; // the sandbox's default signed-in user
const OTHER = 'other.teacher@example.com';
const AMY = '1234567@ccpsnet.net';
const BO = '7654321@ccpsnet.net';
const EXPOSE = ['getScrReviewQueue', 'getRatingsGiven', 'teacherConfirmScrRating', 'teacherOverrideScrRating', 'teacherChangeScrRating',
  'readLatestScrRatings_', 'latestScrDecisions_', 'getConfig_', 'buildDashboardHtml_', 'SCR_GIVEN_LIMIT', 'getStudentDetail', '_recordOutsideRating_', '_tdOutsideCompetencies_', 'getDashboardData'];

// Amy's three checked assignments (W1 to W3) and one in another teacher's
// class (X1); Bo's three (B1 to B3).
function setUp(o) {
  const opts = Object.assign({ evidence: null, scr: null, year: new Date() }, o);
  const { exported, sandbox } = loadGasFiles(files('teacher-dashboard'), EXPOSE);
  const ss = sandbox.SpreadsheetApp.create('Central Ledger');
  sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  const props = sandbox.PropertiesService.getScriptProperties();
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  props.setProperty('ADMIN_SS_ID', ss.getId());
  props.setProperty('TEACHER_EMAIL', opts.teacher || TEACHER);
  const tab = (name, rows) => { const s = ss.insertSheet(name); rows.forEach((r) => s.appendRow(r)); return s; };
  const work = (id, email, name, teacher, kind) => {
    const r = new Array(23).fill('');
    r[0] = new Date(); r[1] = email; r[2] = id; r[3] = 'file-' + id; r[4] = name; r[5] = 'Marketing'; r[6] = 'Marketing'; r[8] = teacher || TEACHER; r[11] = '3'; r[13] = 'EVALUATED';
    r[17] = 'https://docs.google.com/' + (kind || 'document') + '/d/file-' + id + '/edit';
    return r;
  };
  const L = sandbox.__exported && loadGasFiles(files('teacher-dashboard'), ['LEDGER']).exported.LEDGER;
  const ledger = tab('Ledger', [new Array(23).fill('h'), work('W1', AMY, 'Amy Made-Up'), work('W2', AMY, 'Amy Made-Up', '', 'presentation'), work('W3', AMY, 'Amy Made-Up'), work('X1', AMY, 'Amy Made-Up', OTHER),
    work('B1', BO, 'Bo Made-Up'), work('B2', BO, 'Bo Made-Up'), work('B3', BO, 'Bo Made-Up')]);
  // The link's own column, wherever the Ledger keeps it.
  for (let i = 2; i <= ledger.getLastRow(); i++) {
    const r = ledger.getRange(i, 1, 1, 23).getValues()[0], url = r[17];
    ledger.getRange(i, 18).setValue('');
    ledger.getRange(i, L.ADMIN_FILE_URL + 1).setValue(url);
  }
  tab('StudentAssignments', [['config_id', 'student_email', 'assignment_id'], ['W1', AMY, 'LES-1'], ['W2', AMY, 'LES-2'], ['W3', AMY, 'LES-3'], ['X1', AMY, 'LES-9']]);
  tab('LessonSchedule', [['course', 'lesson', 'start_date', 'config_id'], ['8177', 'Price it right', '2026-09-01', 'LES-1'], ['8177', 'Pitch <deck>', '2026-09-08', 'LES-2'], ['8177', 'Secret chemistry lesson', '2026-09-08', 'LES-9']]);
  const ev = tab('CompetencyEvidence', [['evidence_id', 'student_email', 'competency_id', 'milestone_text', 'outcome', 'config_id', 'evaluated_at', 'student_file_id', 'archive_status']]
    .concat((opts.evidence || [[AMY, '8177-60', 'MET', 'W1'], [AMY, '8177-60', 'PARTIALLY_MET', 'W2'], [AMY, '8177-60', 'NOT_MET', 'W2'], [AMY, '8177-60', 'PARTIALLY_MET', 'W3'],
      [BO, '8177-60', 'MET', 'B1'], [BO, '8177-60', 'MET', 'B2'], [BO, '8177-60', 'MET', 'B3'],
      [BO, '8177-61', 'MET', 'B1'], [BO, '8177-61', 'NOT_MET', 'B2'], [BO, '8177-61', 'NOT_MET', 'B3']]).map((e) => ['e', e[0], e[1], '', e[2], e[3], new Date(), 'file-' + e[3], e[4] || ''])));
  // As the weekly run left them; 8177-60 is Amy's 3, Bo's 2; 8177-61 is Bo's 3.
  const scr = tab('SCRSuggestions', [['student_email', 'competency_id', 'suggested_rating', 'met_count', 'not_met_count', 'partial_count', 'status', 'last_computed_at', 'confirmed_rating', 'confirmed_at', 'confirmed_by']]
    .concat(opts.scr || [[AMY, '8177-60', 3, 1, 0, 2, 'SUGGESTED', new Date(), '', '', ''], [BO, '8177-60', 2, 3, 0, 0, 'SUGGESTED', new Date(), '', '', ''], [BO, '8177-61', 3, 1, 2, 0, 'SUGGESTED', new Date(), '', '', '']]));
  const log = tab('SCRDecisionLog', [['decision_id', 'student_email', 'competency_id', 'suggested_rating', 'final_rating', 'decision_type', 'decided_at', 'decided_by', 'evidence_snapshot', 'archive_status']]);
  tab('CompetencyRegistry', [['competency_id', 'course', 'task_number', 'duty_area', 'competency_text'], ['8177-60', '8177', 60, 'd', 'Set a price'], ['8177-61', '8177', 61, 'd', 'Close a sale']]);
  const env = { x: exported, sandbox, ss, scr, log, ev, ledger, cfg: exported.getConfig_() };
  env.rows = (sheet) => plain(sheet.getDataRange().getValues().slice(1));
  env.latest = (email, by) => plain((exported.readLatestScrRatings_(ss, env.cfg, by || '').get(email) || []).map((r) => [r.competencyId, r.rating]));
  env.row = (email, comp) => env.rows(scr).find((r) => r[0] === email && r[1] === comp);
  return env;
}

// ── The work behind it ──────────────────────────────────────────────────────

test('each card lists the work its suggestion counts: once per assignment at its best, with a link to the teacher\'s own', () => {
  const env = setUp();
  env.ev.appendRow(['e', AMY, '8177-60', '', 'MET', 'X1', new Date(), 'file-X1', '']);
  const q = plain(env.x.getScrReviewQueue());
  const amy = q.suggestions.find((s) => s.studentEmail === AMY);
  const shown = amy.work.map(([i, outcome]) => [q.works[i].name, outcome, q.works[i].url]);
  assert.deepEqual(shown.map((w) => w.slice(0, 2)), [['Price it right', 'MET'], ['Pitch <deck>', 'PARTIALLY_MET'], ['LES-3', 'PARTIALLY_MET'], ['Work in another teacher’s class', 'MET']]);
  assert.match(shown[0][2], /^https:\/\/docs\.google\.com\/document\/d\/file-W1\//);
  assert.match(shown[1][2], /^https:\/\/docs\.google\.com\/presentation\/d\/file-W2\//);
  assert.equal(shown[3][2], '', 'no link into another teacher\'s class');
  assert.doesNotMatch(JSON.stringify(q), /chemistry|file-X1/, 'nor its lesson');
  assert.deepEqual([amy.metCount, amy.partialCount, amy.notMetCount, amy.suggestedRating], [2, 2, 0, 2], 'the suggestion counts the pieces listed');
  assert.equal(q.works.length, 7, 'a document counted twice is sent once');
});

test('work whose result the teacher changed says so', () => {
  const env = setUp();
  const headers = loadGasFiles(files('teacher-dashboard'), ['RESULT_CORRECTIONS_HEADERS']).exported.RESULT_CORRECTIONS_HEADERS;
  env.sandbox.isCorrectedRow_ = (standing, row) => row[2] === 'W1';
  assert.ok(headers.length);
  const q = plain(env.x.getScrReviewQueue());
  assert.deepEqual(q.works.filter((w) => w.changed).map((w) => w.name), ['Price it right']);
});

// ── A decision records what was shown ───────────────────────────────────────

test('Confirm saves the suggestion the card showed, and refuses when the evidence has changed since', () => {
  const env = setUp();
  env.ev.appendRow(['e', AMY, '8177-60', '', 'MET', 'W4', new Date(), 'file-W4', '']); // now 2, the row still says 3
  const stale = env.x.teacherConfirmScrRating(AMY, '8177-60', 3);
  assert.equal(stale.success, false);
  assert.match(stale.error, /now SCR 2/);
  assert.equal(env.log.getLastRow(), 1, 'nothing logged');
  assert.equal(env.row(AMY, '8177-60')[6], 'SUGGESTED');
  assert.deepEqual(plain(env.x.teacherConfirmScrRating(AMY, '8177-60', 2)), { success: true, finalRating: 2, decisionType: 'CONFIRMED' });
  assert.deepEqual(env.rows(env.log)[0].slice(1, 6), [AMY, '8177-60', 2, 2, 'CONFIRMED']);
  assert.equal(env.rows(env.log)[0][8], 'MET:2 NOT_MET:0 PARTIALLY_MET:2');
  assert.deepEqual(env.row(AMY, '8177-60').slice(2, 7), [2, 2, 0, 2, 'CONFIRMED'], 'the row carries what was confirmed');
});

test('a second click logs nothing more, and a busy lock saves nothing', () => {
  const env = setUp();
  assert.equal(env.x.teacherConfirmScrRating(AMY, '8177-60', 3).success, true);
  assert.match(env.x.teacherConfirmScrRating(AMY, '8177-60', 3).error, /already been decided/);
  assert.equal(env.rows(env.log).length, 1);
  env.sandbox.LockService.getScriptLock = () => ({ tryLock: () => false, releaseLock() {} });
  const busy = env.x.teacherConfirmScrRating(BO, '8177-60', 2);
  assert.equal(busy.success, false);
  assert.equal(env.rows(env.log).length, 1);
});

test('the decision goes on this student\'s row even when rows move while it is saved', () => {
  const env = setUp();
  const append = env.log.appendRow.bind(env.log);
  env.log.appendRow = (r) => { append(r); env.scr.deleteRow(2); }; // Amy's row goes as Bo's is logged
  assert.equal(env.x.teacherConfirmScrRating(BO, '8177-61', 3).success, true);
  assert.equal(env.row(BO, '8177-61')[6], 'CONFIRMED');
  assert.equal(env.row(BO, '8177-60')[6], 'SUGGESTED');
});

// ── Changing one, and taking it back ────────────────────────────────────────

test('a rating can be changed, with a reason: both decisions stay in the log and the newest counts', () => {
  const env = setUp();
  env.x.teacherConfirmScrRating(AMY, '8177-60', 3);
  assert.deepEqual(plain(env.x.teacherChangeScrRating(AMY, '8177-60', 3, 1, 'NEWER_WORK')), { success: true, finalRating: 1, decisionType: 'CHANGED' });
  const log = env.rows(env.log);
  assert.deepEqual(log.map((r) => [r[4], r[5]]), [[3, 'CONFIRMED'], [1, 'CHANGED']]);
  assert.match(log[1][8], /^MET:1 NOT_MET:0 PARTIALLY_MET:2 \(previous rating: 3; reason: NEWER_WORK\)$/);
  assert.deepEqual(env.row(AMY, '8177-60').slice(6, 9).filter((v, i) => i !== 1), ['OVERRIDDEN', 1]);
  assert.deepEqual(env.latest(AMY), [['8177-60', 1]]);
  env.x.teacherChangeScrRating(AMY, '8177-60', 1, 3, 'MISTAKE');
  assert.equal(env.row(AMY, '8177-60')[6], 'CONFIRMED', 'back to the suggestion is a confirmed one');
  assert.deepEqual(env.latest(AMY), [['8177-60', 3]]);
});

test('taking one back removes the rating everywhere, keeps the log, and puts it back in the queue from today\'s evidence', () => {
  const env = setUp();
  env.x.teacherConfirmScrRating(AMY, '8177-60', 3);
  env.ev.appendRow(['e', AMY, '8177-60', '', 'MET', 'W4', new Date(), 'file-W4', '']);
  const back = plain(env.x.teacherChangeScrRating(AMY, '8177-60', 3, null, ''));
  assert.deepEqual([back.success, back.finalRating, back.decisionType, back.item.suggestedRating], [true, null, 'WITHDRAWN', 2]);
  assert.deepEqual(env.rows(env.log).map((r) => [r[4], r[5]]), [[3, 'CONFIRMED'], ['', 'WITHDRAWN']]);
  assert.match(env.rows(env.log)[1][8], /\(previous rating: 3\)$/);
  assert.deepEqual(env.row(AMY, '8177-60').slice(2, 7), [2, 2, 0, 2, 'SUGGESTED']);
  assert.deepEqual(env.row(AMY, '8177-60').slice(8), ['', '', '']);
  assert.deepEqual(env.latest(AMY), []);
  assert.deepEqual(env.latest(AMY, TEACHER), []);
  assert.ok(env.x.getScrReviewQueue().suggestions.some((s) => s.studentEmail === AMY));
  assert.deepEqual(plain(env.x.getRatingsGiven(AMY).ratings), []);
  assert.equal(env.x.teacherConfirmScrRating(AMY, '8177-60', 2).success, true, 'and it can be rated again');
  assert.deepEqual(env.latest(AMY), [['8177-60', 2]]);
});

test('a change is refused: not theirs, not rated, changed since, the same rating, a bad one, or no reason', () => {
  const env = setUp();
  const no = (args, why) => { const r = env.x.teacherChangeScrRating(...args); assert.equal(r.success, false); assert.match(r.error, why); };
  no([AMY, '8177-60', 3, 2, 'MISTAKE'], /no rating on file/);
  env.x.teacherConfirmScrRating(AMY, '8177-60', 3);
  no([AMY, '8177-60', 4, 2, 'MISTAKE'], /changed since you opened it/);
  no([AMY, '8177-60', 4, null, ''], /changed since you opened it/);
  no([AMY, '8177-60', 3, 3, 'MISTAKE'], /rating it has now/);
  no([AMY, '8177-60', 3, 6, 'MISTAKE'], /integer from 1 to 5/);
  no([AMY, '8177-60', 3, 2, ''], /Choose a reason/);
  no([AMY, '8177-60', 3, 2, 'constructor'], /Choose a reason/);
  no(['nobody@ccpsnet.net', '8177-60', 3, 2, 'MISTAKE'], /not on your roster/);
  env.scr.getRange(2, 11).setValue(OTHER);
  no([AMY, '8177-60', 3, 2, 'MISTAKE'], /no rating on file/);
  no([AMY, '8177-60', 3, null, ''], /no rating on file/);
  assert.deepEqual(plain(env.x.getRatingsGiven('').ratings), [], 'nor listed');
  assert.equal(env.rows(env.log).length, 1);
  const out = setUp({ teacher: OTHER });
  for (const [fn, ...a] of [['getRatingsGiven', ''], ['teacherChangeScrRating', AMY, '8177-60', 3, 2, 'MISTAKE']]) assert.match(out.x[fn](...a).error, /Not authorized/);
});

test('a competency no lesson measures: taking it back leaves it unrated on the student\'s page, out of the queue', () => {
  const env = setUp();
  const outside = Object.keys(loadGasFiles(files('teacher-dashboard'), ['COMPETENCIES_OUTSIDE_LESSONS']).exported.COMPETENCIES_OUTSIDE_LESSONS).find((id) => id.startsWith('8177-'));
  env.scr.appendRow([AMY, outside, '', 0, 0, 0, 'OVERRIDDEN', new Date(), 2, new Date(), TEACHER]);
  env.log.appendRow(['SCD-x', AMY, outside, '', 2, 'OVERRIDDEN', new Date(), TEACHER, 'OUTSIDE_LESSONS: DECA', '']);
  assert.deepEqual(env.latest(AMY), [[outside, 2]]);
  const back = plain(env.x.teacherChangeScrRating(AMY, outside, 2, null, ''));
  assert.deepEqual([back.success, back.item], [true, null]);
  assert.equal(env.row(AMY, outside)[6], '');
  assert.deepEqual(env.latest(AMY), []);
  assert.ok(!env.x.getScrReviewQueue().suggestions.some((s) => s.competencyId === outside));
  const rated = env.x._tdOutsideCompetencies_(env.ss, env.cfg, AMY, ['8177']).find((c) => c.id === outside);
  assert.equal(rated.rating, null);
});

test('Ratings you gave: newest first, one student\'s when asked, capped when not, each with its work', () => {
  const many = Array.from({ length: 52 }, (_, i) => [BO, '8177-' + (40 + i), 3, 1, 0, 2, 'CONFIRMED', new Date(), 3, new Date(2026, 9, 1, 0, i), TEACHER]);
  const env = setUp({ scr: many.concat([[AMY, '8177-60', 3, 1, 0, 2, 'OVERRIDDEN', new Date(), 1, new Date(2026, 10, 1), TEACHER]]) });
  const all = plain(env.x.getRatingsGiven(''));
  assert.deepEqual([all.total, all.ratings.length], [53, 50]);
  assert.deepEqual([all.ratings[0].studentName, all.ratings[0].rating, all.ratings[0].suggestedRating], ['Amy Made-Up', 1, 3]);
  assert.equal(all.ratings[1].competencyId, '8177-91');
  assert.deepEqual(all.students.map((s) => s.name), ['Amy Made-Up', 'Bo Made-Up']);
  const bo = plain(env.x.getRatingsGiven(BO.toUpperCase()));
  assert.deepEqual([bo.total, bo.ratings.length], [52, 52]);
  assert.deepEqual(plain(env.x.getRatingsGiven(AMY)).ratings[0].work.map((w) => w[1]), ['MET', 'PARTIALLY_MET', 'PARTIALLY_MET']);
});

test('a competency ID Sheets stored as a date is read as its ID, listed once, and logged as text', () => {
  const env = setUp({ evidence: [1, 2, 3].map((n) => [BO, '8177-5', 'MET', 'B' + n]),
    scr: [1, 2].map(() => [BO, new Date(8177, 4, 1), 2, 3, 0, 0, 'SUGGESTED', new Date(), '', '', '']) });
  likeSheets(env.log);
  const q = plain(env.x.getScrReviewQueue()).suggestions;
  assert.deepEqual(q.map((s) => s.competencyId), ['8177-5'], 'one card, though the weekly run added a second row');
  assert.equal(env.x.teacherConfirmScrRating(BO, '8177-5', 2).success, true);
  assert.equal(env.rows(env.log)[0][2], '8177-5');
  env.scr.appendRow([BO, new Date(8177, 4, 1), 2, 3, 0, 0, 'SUGGESTED', new Date(), '', '', '']); // the next weekly run's
  assert.deepEqual(plain(env.x.getScrReviewQueue().suggestions), [], 'the other rows do not bring it back');
  assert.equal(env.x.getRatingsGiven('').ratings.length, 1);
});

// ── Which decision counts ───────────────────────────────────────────────────

test('taking a rating back leaves another teacher\'s: each teacher\'s newest, then the newest of those', () => {
  const env = setUp();
  const at = (n) => new Date(2026, 9, n);
  const put = (rating, type, by, when, arch) => env.log.appendRow(['SCD', AMY, '8177-60', 3, rating, type, when, by, '', arch || '']);
  put(4, 'CONFIRMED', OTHER, at(1));
  put(2, 'CONFIRMED', TEACHER, at(2));
  assert.deepEqual(env.latest(AMY), [['8177-60', 2]]);
  put('', 'WITHDRAWN', TEACHER, at(3));
  assert.deepEqual(env.latest(AMY), [['8177-60', 4]]);
  assert.deepEqual(env.latest(AMY, TEACHER), []);
  put(1, 'OVERRIDDEN', TEACHER, at(3)); // the same moment: the later row
  assert.deepEqual(env.latest(AMY), [['8177-60', 1]]);
  put(5, 'OVERRIDDEN', TEACHER, at(4), 'ARCHIVED');
  assert.deepEqual(env.latest(AMY), [['8177-60', 1]], 'an archived row never counts');
});

test('the audit export and the student\'s page both read the decisions through the same rule', () => {
  const src = (f) => fs.readFileSync(path.join(ROOT, 'cas-ccps/scripts', f), 'utf8');
  assert.match(src('30_SCRSuggestionEngine.js'), /latestScrDecisions_\(decisionLogSheet\.getDataRange\(\)/);
  const { exported } = loadGasFiles(files('student-dashboard'), ['latestScrDecisions_', 'readLatestScrRatings_']);
  const row = (rating, type, day) => ['SCD', AMY, '8177-60', 3, rating, type, new Date(2026, 9, day), TEACHER, '', ''];
  assert.equal(exported.latestScrDecisions_([row(3, 'CONFIRMED', 1), row('', 'WITHDRAWN', 2)]).length, 0);
  assert.equal(exported.latestScrDecisions_([row(3, 'CONFIRMED', 1), row(2, 'CHANGED', 2)])[0].rating, 2);
});

// ── The panel ───────────────────────────────────────────────────────────────

function panel(answers) {
  const html = fs.readFileSync(path.join(ROOT, 'cas-ccps/scripts/95b_CompetencyRatingsPanel.html'), 'utf8');
  const els = {}, calls = [], waiting = [];
  const el = (id) => (els[id] = els[id] || { id, value: '', innerHTML: '', textContent: '', className: '', focus() {}, querySelector: () => (els[id + ' msg'] = els[id + ' msg'] || { focus() {} }) });
  const google = { script: { get run() {
    let ok = null, no = null;
    const h = new Proxy({}, { get: (t, k) => (k === 'withSuccessHandler' ? (f) => { ok = f; return h; } : k === 'withFailureHandler' ? (f) => { no = f; return h; }
      : (...a) => { calls.push([k, ...a]); waiting.push({ ok: (v) => ok(v), no: (e) => no(e) }); if (answers && answers[k]) waiting.pop().ok(answers[k](...a)); }) });
    return h;
  } } };
  const ctx = vm.createContext({ google, _openPanel() {}, _closePanel() {}, _loadStudentDetail(k) { calls.push(['detail', k]); }, _studentDetail: null,
    safeDocUrl: (u) => u || '', escNum: (n) => String(n), scrLabel: (n) => String(n), workTypeShort: (t) => (t === 'slides' ? 'slides' : ''),
    esc: (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'), document: { getElementById: el, querySelector: () => ({ focus() {} }) } });
  vm.runInContext(html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>')), ctx);
  return { ctx, el, calls, waiting, cr: () => vm.runInContext('_cr', ctx) };
}
const card = (name, comp, rating) => ({ studentEmail: name + '@x', studentName: name, competencyId: comp, competencyText: 'T', suggestedRating: rating, metCount: 1, notMetCount: 0, partialCount: 0, work: [[0, 'PARTIALLY_MET']] });
const QUEUE = () => ({ success: true, works: [{ name: 'Price <b>', url: 'https://docs.google.com/x', type: 'slides', changed: true }], retries: [], suggestions: [card('amy', 'C1', 3), card('bo', 'C2', 2), card('cy', 'C3', 4)] });

test('two quick confirms each mark their own card, whichever answer comes first, and no card moves', () => {
  const p = panel({ getScrReviewQueue: QUEUE });
  p.ctx.openScrReviewModal();
  p.ctx.submitScrConfirm(0); p.ctx.submitScrConfirm(1);
  p.ctx.submitScrConfirm(0); // again, while it saves
  assert.deepEqual(plain(p.calls.slice(1)), [['teacherConfirmScrRating', 'amy@x', 'C1', 3], ['teacherConfirmScrRating', 'bo@x', 'C2', 2]], 'a second click sends nothing');
  assert.match(p.el('cr-q-0').innerHTML, /disabled>Confirm/);
  p.waiting[1].ok({ success: true, finalRating: 2 });
  p.waiting[0].ok({ success: true, finalRating: 3 });
  assert.match(p.el('cr-q-0').innerHTML, /amy[\s\S]*Recorded: SCR 3[\s\S]*undoScrDecision\(0\)/);
  assert.match(p.el('cr-q-1').innerHTML, /bo[\s\S]*Recorded: SCR 2[\s\S]*undoScrDecision\(1\)/);
  assert.equal(p.cr().queue.length, 3);
  assert.match(p.el('cr-count').textContent, /^1 competency waiting/);
  p.ctx.submitScrConfirm(2);
  assert.equal(p.calls[3][1], 'cy@x');
});

test('Undo takes the rating back and the card asks again, with the suggestion as it is now', () => {
  const p = panel({ getScrReviewQueue: QUEUE, teacherConfirmScrRating: () => ({ success: true, finalRating: 3 }),
    teacherChangeScrRating: () => ({ success: true, finalRating: null, item: { suggestedRating: 2, metCount: 3 } }) });
  p.ctx.openScrReviewModal();
  p.ctx.submitScrConfirm(0);
  p.ctx.undoScrDecision(0);
  assert.deepEqual(plain(p.calls[2]), ['teacherChangeScrRating', 'amy@x', 'C1', 3, null, '']);
  assert.match(p.el('cr-q-0').innerHTML, /Confirm SCR 2<[\s\S]*Undone/);
  assert.match(p.el('cr-count').textContent, /^3 competencies waiting/);
});

test('a card shows the work, its result, the teacher\'s own change and a link, all escaped; a refusal is said on the card', () => {
  const p = panel({ getScrReviewQueue: QUEUE, teacherConfirmScrRating: () => ({ success: false, error: 'The suggestion is now SCR 2.' }) });
  p.ctx.openScrReviewModal();
  const html = p.el('scr-review-modal-body').innerHTML;
  assert.match(html, /Price &lt;b&gt; · <strong>partially met<\/strong> \(you changed this result\) · <a href="https:\/\/docs\.google\.com\/x"[^>]*>Open slides ↗/);
  assert.match(html, /The AI judged each piece of work/);
  p.ctx.submitScrConfirm(0);
  assert.match(p.el('cr-q-0').innerHTML, /cr-msg bad[^>]*>The suggestion is now SCR 2\./);
  assert.doesNotMatch(p.el('cr-q-0').innerHTML, /disabled/);
  p.el('scr-override-1').value = '7'; p.ctx.submitScrOverride(1);
  assert.equal(p.calls.length, 2, 'a bad number is never sent');
  assert.match(p.el('cr-q-1 msg').textContent, /whole number from 1 to 5/);
});

test('Ratings you gave: a change needs a new rating and a reason, and the student\'s page is read again on closing', () => {
  const given = { success: true, total: 1, reasons: [{ key: 'MISTAKE', label: 'wrong' }], students: [{ email: 'amy@x', name: 'amy' }], works: [],
    ratings: [{ studentEmail: 'amy@x', studentName: 'amy', competencyId: 'C1', competencyText: 'T', rating: 3, suggestedRating: 3, decidedAt: 'Dec 1', work: [] }] };
  const p = panel({ getRatingsGiven: () => plain(given), teacherChangeScrRating: (e, c, from, to) => ({ success: true, finalRating: to, item: to ? undefined : {} }) });
  p.ctx._studentDetail = { key: 'amy@x' };
  p.ctx.openRatingsGiven('AMY@x');
  assert.deepEqual(plain(p.calls[0]), ['getRatingsGiven', 'amy@x']);
  p.ctx.openGivenRating(0);
  p.ctx.changeGivenRating(0);
  assert.equal(p.calls.length, 1, 'nothing chosen, nothing sent');
  p.el('cr-to-0').value = '2'; p.el('cr-why-0').value = 'MISTAKE';
  p.ctx.changeGivenRating(0);
  assert.deepEqual(plain(p.calls[1]), ['teacherChangeScrRating', 'amy@x', 'C1', 3, 2, 'MISTAKE']);
  assert.match(p.el('cr-given').innerHTML, /You gave <strong>SCR 2[\s\S]*Changed from SCR 3 to SCR 2/);
  p.ctx.openGivenRating(0); p.ctx.takeBackRating(0);
  assert.deepEqual(plain(p.calls[2]), ['teacherChangeScrRating', 'amy@x', 'C1', 2, null, '']);
  assert.match(p.el('cr-given').innerHTML, /Taken back: not rated/);
  p.ctx.closeScrReviewModal();
  assert.deepEqual(p.calls[3], ['detail', 'amy@x']);
});

test('the served page holds the panel once, with every function its buttons call', () => {
  const env = setUp();
  const html = String(env.x.buildDashboardHtml_());
  assert.equal(html.split('id="scr-review-modal-backdrop"').length, 2);
  const src = fs.readFileSync(path.join(ROOT, 'cas-ccps/scripts/95b_CompetencyRatingsPanel.html'), 'utf8');
  for (const [, fn] of src.matchAll(/on(?:click|change)="(\w+)\(/g)) if (fn !== 'if') assert.ok(html.includes('function ' + fn + '('), fn);
  // crSave takes the server function's name, where no static check sees it.
  for (const [, fn] of src.matchAll(/"(teacher\w+)"/g)) assert.equal(typeof env.x[fn], 'function', fn);
  assert.match(html, /onclick="openRatingsGiven\(/);
});
