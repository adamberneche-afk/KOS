'use strict';
// The lesson designer (65d, tools/lesson-designer/build.js; phase 5 of
// meta/PLAN_COURSE_LIBRARY_2026-12.md): the kit is the builder's output, with
// the block format and the checker's rules from the code CAS runs; a block
// the kit describes reads back into the lesson editor's fields; the server
// refuses an email address and says when the block is for another course;
// the competencies file lists the course's tasks and the uncovered ones.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { loadGasFiles } = require('../harness/gas-sandbox');
const kit = require('../../tools/lesson-designer/build.js');

const ROOT = path.join(__dirname, '..', '..');
const S = (f) => path.join(ROOT, 'cas-ccps', 'scripts', f);

test('the kit is the builder\'s output, carrying the block format and the checker\'s rules', () => {
  execFileSync(process.execPath, [path.join(ROOT, 'tools', 'lesson-designer', 'build.js'), '--check']);
  const text = fs.readFileSync(kit.TARGETS.claude, 'utf8');
  const s = kit.slots();
  assert.ok(text.includes(s.BLOCK_TEMPLATE) && text.includes(s.TIER_RULE) && text.includes(s.EXAMPLES_RULE));
  assert.doesNotMatch(text, /\{\{[A-Z_]+\}\}/, 'every slot filled');
  assert.doesNotMatch(text, /@[a-z0-9-]+\.(net|com|org)/i, 'no address in the kit');
});

const BLOCK = [
  'Here is the lesson.', '```', '=== CAS LESSON ===', 'Course: 8175', 'Title: Stadium Sponsors',
  'Objective: Explain how a sponsor and a venue each gain.', 'Activity: Sort sponsor logos by what each sponsor wants.',
  '**Warm-up anchor:** Name a sponsor at a stadium near you.', 'Vocabulary: sponsorship, naming rights',
  'Primary competency: 8175-56', 'Secondary competencies: 8175-105, 8175-2', 'Tertiary competencies: none',
  'Student task:', 'Choose a stadium.', '', '1. The deal', '- Who pays whom?', 'Note: write in full sentences.',
  '=== END CAS LESSON ===', '```', 'Check the tiers in CAS.',
].join('\n');

function load() {
  const env = loadGasFiles([S('00_SharedConfig.js'), S('00c_CentralLedgerShared.js'), S('00d_TeacherDashboardShared.js'),
    S('32_CompetencyRubricImporter.js'), S('55b_LessonAssignmentData.js'), S('55c_Lessons.js'), S('55e_Courses.js'),
    S('00e_StudentDashboardShared.js'), S('07_TeacherDashboard.js'), S('65_LessonDrafts.js'), S('65d_LessonDesigner.js')],
  ['designerLessonParse_', 'readDesignerLesson', 'getDesignerCompetencies', 'designerBlockTemplate_']);
  const ss = env.sandbox.SpreadsheetApp.create('Central Ledger');
  env.sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  const props = env.sandbox.PropertiesService.getScriptProperties();
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  props.setProperty('TEACHER_EMAIL', 'teacher@example.com');
  const cr = ss.insertSheet('CompetencyRubrics');
  cr.appendRow(['competency_id', 'course', 'task_number', 'duty_area', 'competency_text', 'demonstration_standard',
    'demonstration_indicators', 'skill_questions', 'definition']);
  cr.appendRow(['8175-2', '8175', 2, 'Duty A', 'Explain sponsorship', 'Explain sponsorship.', '["names a sponsor"]', '["Why sponsor?"]', '']);
  cr.appendRow(['8175-900', '8175', 900, 'Duty B', 'A task in no lesson', 'A task in no lesson.', '[]', '[]', '']);
  return env.exported;
}

test('a block reads back into the editor\'s fields: the task keeps its own lines, the tiers become the competencies', () => {
  const r = load().designerLessonParse_(BLOCK);
  assert.equal(r.course, '8175');
  assert.equal(JSON.stringify(r.problems), '[]');
  const f = r.fields;
  assert.equal(f.title, 'Stadium Sponsors');
  assert.equal(f.warmupAnchor, 'Name a sponsor at a stadium near you.', 'Markdown bold around a label is read');
  assert.equal(f.promptText, 'Choose a stadium.\n\n1. The deal\n- Who pays whom?\nNote: write in full sentences.',
    'a label-like line inside the task stays in it; text after the end marker is left out');
  assert.equal(JSON.stringify([f.primary, f.secondary, f.tertiary, f.competencyIds]),
    JSON.stringify(['8175-56', ['8175-105', '8175-2'], [], ['8175-56', '8175-105', '8175-2']]));
});

test('the template the kit gives reads back with every line', () => {
  const x = load();
  const r = x.designerLessonParse_(x.designerBlockTemplate_());
  assert.equal(JSON.stringify(r.problems.filter((p) => /has no/.test(p))), '[]', 'every line found');
  assert.match(r.fields.promptText, /^<the task as students read it/);
});

test('the server: an email address is refused, another course is said, a paste with no block is refused', () => {
  const x = load();
  const ok = JSON.parse(JSON.stringify(x.readDesignerLesson(BLOCK, '8177')));
  assert.equal(ok.success, true);
  assert.match(ok.notes.join(' '), /for course 8175; it was put in this 8177 lesson/);
  const mail = x.readDesignerLesson(BLOCK.replace('Choose a stadium.', 'Email student@example.invalid.'), '8175');
  assert.equal(mail.success, false);
  assert.match(mail.error, /email address/);
  const none = x.readDesignerLesson('just some notes', '8175');
  assert.equal(none.success, false);
  assert.match(none.error, /No lesson block found/);
});

test('the competencies file lists the course\'s tasks by duty area and names the ones no lesson lists', () => {
  const res = load().getDesignerCompetencies('8175');
  assert.equal(res.success, true);
  assert.equal(res.name, 'CAS competencies 8175.md');
  assert.match(res.text, /^# 8175 Sports Entertainment and Event Marketing: competencies/);
  assert.match(res.text, /Tasks no lesson lists yet: [^\n]*8175-900/);
  assert.match(res.text, /## Duty A\n\n### 8175-2 Explain sponsorship\nStandard: Explain sponsorship\.\nShown by:\n- names a sponsor\nQuestions:\n- Why sponsor\?/);
});

test('the lesson editor offers the paste: the page script carries it, and the editor shows and handles it', () => {
  const page = fs.readFileSync(S('07_TeacherDashboardPage.html'), 'utf8');
  const server = fs.readFileSync(S('07_TeacherDashboard.js'), 'utf8');
  const client = fs.readFileSync(S('65d_LessonPasteScript.html'), 'utf8');
  assert.match(server, /pageScriptJs_\("65d_LessonPasteScript"\)/, 'in the page\'s main script');
  assert.match(page, /\+ ldPasteHtml\(data\); \/\/ 65d/, 'shown under the editor\'s buttons');
  assert.match(page, /if \(\/\^\(paste\|competencies\|canvas-preview\|canvas-make\)\$\/\.test\(act\)\) return ldPasteAction\(act\);/,
    'its buttons handled, the Canvas export\'s too (65e)');
  assert.match(client, /\.readDesignerLesson\(text, course\)/);
  assert.match(client, /\.getDesignerCompetencies\(course\)/);
  assert.match(client, /\.canvasCourseDrafts\(\{ course: course, name: file\.name, base64: b64, apply: act === "canvas-make" \}\)/);
});

test('a block from what the teacher has: a part left as a question pastes blank, its question beside the form', () => {
  const x = load();
  const partial = ['=== CAS LESSON ===', 'Course: 8175', 'Title: Mall Walk', 'Objective: ? What should students be able to do after it?',
    'Activity: Walk the mall map in pairs.', 'Warm-up anchor: ?', 'Vocabulary: ? Which terms should students use?',
    'Primary competency: ? Which task is this lesson for?', 'Secondary competencies: ?', 'Tertiary competencies: none',
    'Student task:', 'Visit three stores and note each layout.', '=== END CAS LESSON ==='].join('\n');
  const r = x.designerLessonParse_(partial);
  assert.equal(JSON.stringify(r.problems), '[]', 'every line is there, so nothing is "missing"');
  assert.equal(r.fields.objective, '');
  assert.equal(r.fields.vocabulary, '');
  assert.equal(r.fields.primary, '');
  assert.equal(JSON.stringify(r.fields.competencyIds), '[]');
  assert.equal(r.fields.promptText, 'Visit three stores and note each layout.');
  const res = JSON.parse(JSON.stringify(x.readDesignerLesson(partial, '8175')));
  assert.equal(res.success, true);
  assert.deepEqual(res.notes, [
    'Left blank for you: Objective (What should students be able to do after it?).',
    'Left blank for you: Warm-up anchor.',
    'Left blank for you: Vocabulary (Which terms should students use?).',
    'Left blank for you: Primary competency (Which task is this lesson for?).',
    'Left blank for you: Secondary competencies.',
  ]);
  // Only a title and questions: still a start the teacher can save.
  const thin = x.readDesignerLesson('=== CAS LESSON ===\nTitle: Pop-up Shops\nStudent task: ? What do students make?\n=== END CAS LESSON ===', '8175');
  assert.equal(thin.success, true);
});

test('the kit explains both ways to start, and its question mark is the one CAS reads', () => {
  const text = fs.readFileSync(kit.TARGETS.claude, 'utf8');
  assert.match(text, /## Work from what the teacher has/);
  assert.ok(text.includes('Vocabulary: ' + kit.slots().ASK_MARK + ' Which terms'), 'the example uses the mark');
});

test('the Gemini skill (C3): one skill from the same core, the RTP skills\' header, and its zip holding exactly it', () => {
  const { readZip } = require('../../tools/lib/zip.js');
  const skill = fs.readFileSync(kit.TARGETS.gemini, 'utf8');
  assert.match(skill, /^---\nname: design-cas-lesson\ndescription: [^\n]+\n---\n\n<!-- GENERATED/, 'name and description first');
  const claude = fs.readFileSync(kit.TARGETS.claude, 'utf8');
  const body = (t) => t.slice(t.indexOf('# CAS lesson designer'));
  const differ = body(skill).split('\n').filter((l, i) => l !== body(claude).split('\n')[i]);
  assert.equal(differ.length, 1, 'the two differ only in where the competencies file is');
  assert.match(differ[0], /attaches `CAS competencies <course>\.md` to the chat/);
  const zip = readZip(fs.readFileSync(kit.TARGETS.geminiZip));
  assert.deepEqual(Object.keys(zip), ['design-cas-lesson/SKILL.md'], 'the folder itself, zipped');
  assert.equal(zip['design-cas-lesson/SKILL.md'].toString('utf8'), skill);
  assert.doesNotMatch(skill, /@[a-z0-9-]+\.(net|com|org)/i, 'no address in the skill');
});
