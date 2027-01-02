'use strict';
// 53's refresh (2026-10-19): an assignment already in the TeacherMatrix is
// brought up to the repo's criteria (milestones, Definition of Done,
// milestone competency IDs) and nothing else in the row changes. Also pins
// the generator fixes it carries: L07 no longer grades peer replies, its
// thin competencies use the state definition, and a milestone holding
// several competencies lists them all, each getting evidence (37b). A lesson's
// parts are refreshed like the lesson (2026-12-24); every row's criteria are
// written before any prompt doc is opened, and a run out of time carries on.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const S = (f) => path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', f);
const FILES = ['00_SharedConfig.js', '00r_RunRecord.js', '00c_CentralLedgerShared.js', '00d_TeacherDashboardShared.js', '00e_StudentDashboardShared.js', '22_LessonContextHandler.js', '23_StudentProfileManager.js',
  '31_PacingGuideManager.js', '32_CompetencyRubricImporter.js', '02_Form1_IntakeAndWorkspaceGenerator.js',
  '29_StudentContextAggregator.js', '53b_UnitAssignmentData.js', '53_AssignmentSeeder.js',
  '54_StudentAssignments.js', '55b_LessonAssignmentData.js', '55c_Lessons.js', '55_LessonSchedule.js', '68_LessonParts.js'].map(S);
const TEACHER = 'owner.teacher@ccpsnet.net';

function setup(opts) {
  const { exported, sandbox } = loadGasFiles(FILES,
    ['previewAssignmentRefresh', 'refreshAssignments', 'refreshAssignments_', 'LESSON_PARTS', 'casConfigId_', 'LESSON_ASSIGNMENTS', 'UNIT_ASSIGNMENTS', 'TM_HEADERS']);
  const props = sandbox.PropertiesService.getScriptProperties();
  const ledger = sandbox.SpreadsheetApp.create('Central Ledger');
  sandbox.SpreadsheetApp._registry.set(ledger.getId(), ledger);
  props.setProperty('CENTRAL_LEDGER_SS_ID', ledger.getId());
  props.setProperty('TEACHER_EMAIL', TEACHER);
  const matrix = sandbox.SpreadsheetApp.create('Teacher Matrix');
  sandbox.SpreadsheetApp._registry.set(matrix.getId(), matrix);
  const reg = ledger.insertSheet('MatrixRegistry');
  reg.appendRow(['TeacherName', 'TeacherEmail', 'MatrixSsId', 'Created']);
  reg.appendRow(['Mr. Owner', TEACHER, matrix.getId(), new Date()]);
  const tab = matrix.insertSheet('TeacherMatrix');
  tab.appendRow(exported.TM_HEADERS);
  // An L07 row as seeded before the fix, and a row the repo doesn't know.
  const old = ['CAS-8175-L07', 'L07 ETHICAL DILEMMAS DISCUSSION', 'Tier 1 Core', 'persona',
    'm1', 'm2', 'm3', 'm4', 'old definition with Peer Replies', TEACHER, new Date(), 'LIVE',
    (opts && opts.promptDoc) || 'tmpl', 'Marketing (CTE)', '8175 Sports Entertainment and Event Marketing',
    '8175-4', '8175-6', '8175-20', '8175-51', '8175-L07'];
  tab.appendRow(old);
  tab.appendRow(['VDOE-HANDMADE-2026', 'Teacher-made', 'Tier 1 Core', 'p', 'a', 'b', 'c', 'd', 'dod', TEACHER,
    new Date(), 'LIVE', 'x', 'Marketing (CTE)', 'c', '', '', '', '', '']);
  return { exported, tab, old, sandbox };
}

test('L07\'s repo criteria: no peer replies; an untiered milestone lists every competency it holds', () => {
  const { exported } = setup();
  const a = exported.LESSON_ASSIGNMENTS['8175-L07'];
  assert.doesNotMatch(a.definitionOfDone, /Peer Replies \(10 points\)/);
  assert.match(a.definitionOfDone, /graded by the teacher outside this document/);
  assert.doesNotMatch(a.definitionOfDone, /Evidence of Demonstrate conflict-resolution skills/);
  // Every lesson is tiered; the unit assignments (53b) are not. An untiered
  // milestone holding several competencies lists them all.
  assert.equal(exported.UNIT_ASSIGNMENTS['S0-U1_8175'].milestoneCompetencyIds[0],
    '8175-1, 8175-2, 8175-3, 8175-4, 8175-5');
  // A thin competency's criteria use the state definition (8175-6, untiered elsewhere).
  const thin = Object.values(exported.LESSON_ASSIGNMENTS).find((x) => /negotiating diplomatic solutions/.test(x.definitionOfDone));
  assert.ok(thin, 'some assignment carries 8175-6 or 8177-6 with its state definition');
});

// 2026-10-20: the criteria are judged against the task. The task text is in
// the Definition of Done, and a competency's indicators are examples.
test('L06 carries its task, and its indicators read as examples, not a checklist', () => {
  const { exported } = setup();
  const d = exported.LESSON_ASSIGNMENTS['8175-L06'].definitionOfDone;
  assert.match(d, /THE TASK \(what the student was asked to do\)\n[\s\S]*Write a 100-word plan/);
  assert.match(d, /- 8175-112 Describe the job interview process\.\n    Evidence can include \(examples, not all required\):/);
  assert.match(d, /a part of a competency the task does not ask for is never required/);
  assert.doesNotMatch(d, /shows evidence for each competency listed/);
});

test('preview names the stale row and changes nothing; refresh rewrites only its criteria', () => {
  const { exported, tab, old } = setup();
  const p = exported.previewAssignmentRefresh();
  assert.deepEqual(p.changed.map((c) => [c.configId, c.fields]),
    [['CAS-8175-L07', 'competencies and task requirements, definition of done, competency IDs, objectives']]);
  assert.equal(p.notInRepo, 1);
  assert.equal(tab.getRange(2, 9).getValue(), old[8], 'a preview writes nothing');

  exported.refreshAssignments();
  const a = exported.LESSON_ASSIGNMENTS['8175-L07'];
  const row = tab.getRange(2, 1, 1, 20).getValues()[0];
  assert.deepEqual(row.slice(4, 8), a.milestones);
  assert.equal(row[8], a.definitionOfDone);
  assert.deepEqual(row.slice(15, 19), a.milestoneCompetencyIds);
  assert.deepEqual([row[0], row[1], row[11], row[12], row[19]], [old[0], old[1], old[11], old[12], old[19]]);
  const objectives = JSON.parse(tab.getRange(2, 21).getValue());
  assert.equal(objectives[a.milestoneCompetencyIds[0]], a.objectives[a.milestoneCompetencyIds[0]]);
  assert.match(objectives[a.milestoneCompetencyIds[0]], /^I can /, 'the student\'s own objective, in column 21');
  assert.equal(tab.getRange(3, 9).getValue(), 'dod', 'a row the repo does not know is left alone');
  assert.equal(exported.previewAssignmentRefresh().changed.length, 0, 'a second run changes nothing');
});

test('a milestone listing two competencies writes evidence for each', () => {
  const env = loadGasFiles([S('00_SharedConfig.js'), S('00r_RunRecord.js'), S('00c_CentralLedgerShared.js'), S('00d_TeacherDashboardShared.js'), S('00e_StudentDashboardShared.js'), S('37b_Flow2Evidence.js')],
    ['writeCompetencyEvidenceFromFlow2_']);
  const ss = env.sandbox.SpreadsheetApp.create('Central Ledger');
  env.sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  env.sandbox.PropertiesService.getScriptProperties().setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  const ev = ss.insertSheet('CompetencyEvidence');
  const r = env.exported.writeCompetencyEvidenceFromFlow2_('s@x', 'CFG', 'file',
    { 1: '8175-4', 2: '', 3: '8175-20', 4: '8175-51, 8175-49' }, { 1: 'a', 2: 'b', 3: 'c', 4: 'd' },
    { 1: 'MET', 2: 'MET', 3: 'NOT_MET', 4: 'PARTIALLY_MET' });
  assert.deepEqual(r, { written: 4, skipped: 1 });
  const rows = ev.getRange(2, 1, ev.getLastRow() - 1, 9).getValues();
  assert.deepEqual(rows.map((x) => [x[2], x[4]]),
    [['8175-4', 'MET'], ['8175-20', 'NOT_MET'], ['8175-51', 'PARTIALLY_MET'], ['8175-49', 'PARTIALLY_MET']]);
});

test('a tiered assignment: primary, secondaries and tertiaries in the Definition of Done, milestones and the student task', () => {
  const { exported } = setup();
  const a = exported.LESSON_ASSIGNMENTS['8175-L16'];
  const tiers = JSON.parse(require('fs').readFileSync(path.join(__dirname, '..', '..', 'cas-ccps', 'curriculum',
    'lessons', 'COMPETENCY_TIERS.json'), 'utf8'))['8175-L16'];
  assert.equal(a.milestoneCompetencyIds[0], tiers.primary);
  assert.deepEqual(a.milestoneCompetencyIds.slice(1, 1 + tiers.secondary.length), tiers.secondary);
  assert.equal(a.milestones[3], 'Completes every part of the task the assignment asks for.');
  assert.deepEqual(a.tertiaryCompetencyIds, tiers.tertiary);
  assert.match(a.definitionOfDone, /PRIMARY COMPETENCY \(Competency 1; must be MET\)/);
  assert.match(a.definitionOfDone, /PASSING RULE: APPROVED when Competency 1/);
  tiers.tertiary.forEach((id) => assert.match(a.definitionOfDone, new RegExp('\\n- ' + id + ' ')));
  assert.match(a.promptText, /What your work needs to show:[\s\S]*\(required\)[\s\S]*You can also show:/);  // The checklist sits before a closing Submission: part, which the Canvas cartridge drops.
  const sub = a.promptText.search(/\n\nSubmission:/);
  if (sub !== -1) assert.ok(a.promptText.indexOf('What your work needs to show:') < sub);
});

// 2026-10-24: the task text lives in each row's prompt doc, which intake (02)
// copies into every new student doc. The refresh brings a stale one up to the
// repo, so a lesson seeded before the "I can" objectives shows them.
test('refresh rewrites a stale prompt doc with the repo task, "I can" objectives and all', () => {
  const env = setup({ promptDoc: '' });
  const doc = env.sandbox.DocumentApp.create('L07 prompt template');
  doc.getBody().setText('Old task\n\nWhat your work needs to show:\n\n- Demonstrate integrity (required)');
  env.tab.getRange(2, 13).setValue(doc.getId());
  const p = env.exported.previewAssignmentRefresh();
  assert.match(p.changed[0].fields, /task text$/);
  assert.match(doc.getBody().getText(), /^Old task/, 'a preview writes nothing');
  env.exported.refreshAssignments();
  const a = env.exported.LESSON_ASSIGNMENTS['8175-L07'];
  assert.equal(doc.getBody().getText().trim(), a.promptText.trim());
  assert.match(doc.getBody().getText(), /What your work needs to show:\n\n- I can /);
  assert.equal(env.exported.previewAssignmentRefresh().changed.length, 0, 'a second run changes nothing');
});

// An update's own steps (35d) run it with keepEdited: a teacher's edit is known
// by the mark KOS leaves in the doc's description.
test('an update keeps a prompt doc the teacher edited; one KOS wrote, or one with no mark, is rewritten; a run by hand writes over', () => {
  const env = setup({ promptDoc: '' });
  env.tab.getRange(2, 13).setValue('');
  const [a, b, c] = env.exported.LESSON_PARTS['8177-the-global-expansion'];
  const s = [a, b, c].map((p) => staleRow(env, env.exported.casConfigId_(p.key), p.key));
  const text = (i) => s[i].doc.getBody().getText().trim();
  const about = (i) => env.sandbox.DriveApp.getFileById(s[i].doc.getId()).getDescription();
  const update = () => env.exported.refreshAssignments_({ apply: true, keepEdited: true });
  assert.equal(update().docsKept, 0, 'seeded before the marks: taken as KOS\'s own');
  assert.deepEqual([0, 1, 2].map(text), [a, b, c].map((p) => p.promptText.trim()));
  assert.match(about(0), /^KOS made this document[\s\S]* An update to KOS leaves text you have edited here alone\. \[KOS text \d+\]$/);
  s[0].doc.getBody().setText('My own version of the task');
  s[1].doc.getBody().setText('An older release\'s task');
  env.sandbox._asMarkDoc_(s[1].doc.getId(), 'An older release\'s task');
  const r = update();
  assert.deepEqual([r.docsKept, r.docsFailed, r.docsLeft], [1, 0, 0]);
  assert.match(r.message, / 1 prompt doc\(s\) edited by hand kept their text\./);
  assert.equal(text(0), 'My own version of the task');
  assert.equal(text(1), b.promptText.trim());
  // One that already had the release's text gets its mark, so a later edit is known.
  env.sandbox._asMarkDoc_(s[1].doc.getId(), null);
  update();
  s[1].doc.getBody().setText('Mine too');
  assert.equal(update().docsKept, 2);
  assert.equal(text(1), 'Mine too');
  // Stopped while the text goes in: the next run doesn't take what is there for the teacher's.
  const third = s[2].doc.getBody(), write = third.setText;
  s[2].doc.getBody().setText('An older release\'s task');
  env.sandbox._asMarkDoc_(s[2].doc.getId(), 'An older release\'s task');
  let stop = true;
  s[2].doc.getBody = () => Object.assign(third, { setText(t) { write.call(third, stop ? 'Half' : t); if (stop) throw new Error('stopped'); } });
  assert.equal(update().docsFailed, 1);
  assert.equal(text(2), 'Half');
  stop = false;
  update();
  assert.equal(text(0), 'My own version of the task');
  assert.equal(text(2), c.promptText.trim());
  env.exported.refreshAssignments();
  assert.equal(text(0), a.promptText.trim(), 'run by hand, as before');
});

// A teacher's own version of a lesson is a Lessons row (55c); a failed read of
// that tab reads as none, and would put the built-in criteria over theirs.
test('the Lessons tab can\'t be read: nothing is checked or written, and it says so', () => {
  const env = setup();
  const ss = env.sandbox.SpreadsheetApp.openById(env.sandbox.PropertiesService.getScriptProperties().getProperty('CENTRAL_LEDGER_SS_ID'));
  const find = ss.getSheetByName.bind(ss);
  ss.getSheetByName = (n) => { if (n === 'Lessons') throw new Error('Service Spreadsheets failed'); return find(n); };
  assert.throws(() => env.exported.refreshAssignments(), /The Lessons tab couldn't be read, so no assignment was checked/);
  assert.equal(env.tab.getRange(2, 9).getValue(), env.old[8]);
  ss.getSheetByName = find;
  assert.equal(env.exported.refreshAssignments().changed.length, 1, 'and the next try reads it');
});

/** A row as an older push seeded it, with its own prompt doc. */
function staleRow(env, configId, key) {
  const doc = env.sandbox.DocumentApp.create(configId + ' prompt template');
  doc.getBody().setText('Old task');
  env.tab.appendRow([configId, 'name', 'Tier 1 Core', 'persona', 'm1', '', '', '', 'old definition', TEACHER,
    new Date(), 'LIVE', doc.getId(), 'subject', 'course', '8177-74', '', '', '', key, '']);
  return { doc, at: env.tab.getLastRow() };
}

test('a lesson\'s parts are refreshed like the lesson: each part\'s own criteria and task, never the whole lesson\'s', () => {
  const env = setup({ promptDoc: '' });
  const lesson = '8177-the-global-expansion';
  const parts = env.exported.LESSON_PARTS[lesson];
  const seeded = parts.map((a) => Object.assign({ a }, staleRow(env, env.exported.casConfigId_(a.key), a.key)));
  assert.equal(seeded.length, 4);
  const p = env.exported.previewAssignmentRefresh();
  assert.equal(p.notInRepo, 1, 'the handmade row only');
  assert.deepEqual(p.changed.map((c) => c.configId).slice(1), parts.map((a) => 'CAS-8177-THE-GLOBAL-EXPANSION-P' + a.part));
  env.exported.refreshAssignments();
  seeded.forEach(({ a, doc, at }) => {
    const row = env.tab.getRange(at, 1, 1, 21).getValues()[0];
    assert.deepEqual(row.slice(4, 8), a.milestones);
    assert.equal(row[8], a.definitionOfDone);
    assert.deepEqual(row.slice(15, 19), a.milestoneCompetencyIds);
    assert.deepEqual(JSON.parse(row[20]), a.objectives);
    assert.equal(doc.getBody().getText().trim(), a.promptText.trim());
  });
  assert.equal(env.exported.previewAssignmentRefresh().changed.length, 0, 'a second run changes nothing');
});

test('every part in the repo has the fields the refresh writes, under its own ConfigID', () => {
  const { exported } = setup();
  const ids = {};
  Object.values(exported.LESSON_PARTS).flat().forEach((a) => {
    const id = exported.casConfigId_(a.key);
    assert.ok(!ids[id], id + ' twice'); ids[id] = true;
    assert.equal(a.milestones.length, 4, id); assert.equal(a.milestoneCompetencyIds.length, 4, id);
    assert.ok(a.definitionOfDone && a.promptText, id);
  });
  assert.ok(Object.keys(ids).length >= 243);
});

test('out of time: every row\'s criteria are in, the docs carry on in the next run, and the message says so', () => {
  const env = setup({ promptDoc: '' });
  env.tab.getRange(2, 13).setValue(''); // the L07 row has no prompt doc
  const parts = env.exported.LESSON_PARTS['8177-the-global-expansion'];
  const seeded = parts.map((a) => Object.assign({ a }, staleRow(env, env.exported.casConfigId_(a.key), a.key)));
  const old = () => seeded.filter((s) => s.doc.getBody().getText() === 'Old task').length;
  const run = () => env.exported.refreshAssignments_({ apply: true, budgetMs: -1 }); // one doc a run
  const first = run();
  assert.equal(old(), 3);
  assert.equal(first.docsLeft, 3);
  assert.match(first.message, /Out of time with 3 prompt doc\(s\) not checked\. Run refreshAssignments\(\) again now: it carries on/);
  seeded.forEach(({ a, at }) => assert.equal(env.tab.getRange(at, 9).getValue(), a.definitionOfDone, 'criteria first'));
  assert.equal(run().docsLeft, 2);
  const dry = env.exported.refreshAssignments_({ apply: false, budgetMs: -1 });
  assert.deepEqual([dry.changed.length, dry.unchanged], [0, 2], 'the one it read and the one with no doc; not the ones it didn\'t reach');
  assert.match(dry.message, /DRY RUN[\s\S]*Out of time with 3 prompt doc\(s\) not checked\. refreshAssignments\(\) checks them all/);
  assert.deepEqual([run(), run()].map((r) => r.docsLeft), [1, 0], 'a preview between runs does not lose the place');
  assert.equal(old(), 0);
  assert.equal(run().docsLeft, 3, 'finished: the next run starts from the first doc again');
});

test('a prompt doc that can\'t be opened is counted, and the rest are still refreshed', () => {
  const env = setup({ promptDoc: '' });
  env.tab.getRange(2, 13).setValue(''); // the L07 row has no prompt doc
  const a = env.exported.LESSON_PARTS['8177-the-global-expansion'];
  const gone = staleRow(env, env.exported.casConfigId_(a[0].key), a[0].key);
  env.tab.getRange(gone.at, 13).setValue('no-such-doc');
  const next = staleRow(env, env.exported.casConfigId_(a[1].key), a[1].key);
  const r = env.exported.refreshAssignments();
  assert.equal(r.docsFailed, 1);
  assert.match(r.message, /1 prompt doc\(s\) could not be opened or changed \(see the lines above\); refreshAssignments\(\) run again tries them again\./);
  assert.equal(next.doc.getBody().getText().trim(), a[1].promptText.trim());
  assert.equal(env.tab.getRange(gone.at, 9).getValue(), a[0].definitionOfDone);
});

test('a doc that failed in one run is tried again in the next, and named until it opens', () => {
  const env = setup({ promptDoc: '' });
  env.tab.getRange(2, 13).setValue('');
  const seeded = env.exported.LESSON_PARTS['8177-the-global-expansion']
    .map((a) => Object.assign({ a }, staleRow(env, env.exported.casConfigId_(a.key), a.key)));
  const app = env.sandbox.DocumentApp, open = app.openById;
  let calls = 0, down = true;
  app.openById = (id) => {
    calls++;
    if (down && id === seeded[0].doc.getId()) throw new Error('Service Documents timed out');
    return open.call(app, id);
  };
  const run = () => { calls = 0; return env.exported.refreshAssignments(); };
  assert.equal(run().docsFailed, 1);
  const again = run();
  assert.deepEqual([calls, again.docsFailed], [1, 1], 'only the one that failed is opened');
  assert.match(again.message, /1 prompt doc\(s\) could not be opened/);
  assert.equal(again.unchanged, 4, 'the row whose doc failed is not called current');
  down = false;
  const last = run();
  assert.deepEqual([calls, last.docsFailed, last.changed.length], [1, 0, 1]);
  assert.equal(seeded[0].doc.getBody().getText().trim(), seeded[0].a.promptText.trim());
  run();
  assert.equal(calls, 4, 'finished: the next run checks them all');
});

test('a task that changes between two runs, or changes back, reaches a doc an earlier run had already done', () => {
  const env = setup({ promptDoc: '' });
  env.tab.getRange(2, 13).setValue('');
  const seeded = env.exported.LESSON_PARTS['8177-the-global-expansion']
    .map((a) => Object.assign({ a }, staleRow(env, env.exported.casConfigId_(a.key), a.key)));
  // The copy the code reads: `exported` hands back plain copies.
  const live = env.sandbox.__exported.LESSON_PARTS['8177-the-global-expansion'];
  const text = () => seeded[0].doc.getBody().getText().trim();
  const oneDoc = () => env.exported.refreshAssignments_({ apply: true, budgetMs: -1 });
  oneDoc();
  assert.equal(text(), seeded[0].a.promptText.trim());
  live.forEach((a) => { a.promptText += '\nOne more step.'; });
  oneDoc();
  assert.match(text(), /One more step\.$/);
  live.forEach((a, i) => { a.promptText = seeded[i].a.promptText; }); // the change taken back
  const r = env.exported.refreshAssignments();
  assert.equal(r.docsLeft, 0);
  seeded.forEach((s) => assert.equal(s.doc.getBody().getText().trim(), s.a.promptText.trim()));
});
