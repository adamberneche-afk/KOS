'use strict';
// New-lesson drafts from a teacher's Canvas course export (65e): one per
// assignment, its title and its description as the student task, the rest
// left for the designer; a quiz or discussion, an assignment that is already
// a lesson or open draft, one with an email address are left out and said;
// a preview writes nothing.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadGasFiles, zipBase64 } = require('../harness/gas-sandbox');

const ROOT = path.join(__dirname, '..', '..');
const PROJECT = require('../../tools/gas-lint/project-map.json')['cas-ccps:teacher-dashboard'];
const FILES = PROJECT.files.filter((f) => /\.js$/.test(f)).map((f) => path.join(ROOT, f));
const plain = (o) => JSON.parse(JSON.stringify(o));

function load() {
  const env = loadGasFiles(FILES, ['canvasCourseDrafts', 'canvasCourseAssignments_', 'LD_HEADERS', 'LESSON_ASSIGNMENTS',
    'LESSON_ORDER']);
  const ss = env.sandbox.SpreadsheetApp.create('Central Ledger');
  env.sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  const props = env.sandbox.PropertiesService.getScriptProperties();
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  props.setProperty('TEACHER_EMAIL', 'teacher@example.com');
  return Object.assign(env, { ss });
}

// Canvas's own export form: a folder per assignment, assignment_settings.xml
// and the description's page.
const canvasAssignment = (id, title, html, types) => [
  { name: id + '/assignment_settings.xml', text: '<?xml version="1.0"?>\n<assignment identifier="' + id +
    '" xmlns="http://canvas.instructure.com/xsd/cccv1p0">\n  <title>' + title + '</title>\n  <submission_types>' +
    (types || 'online_text_entry') + '</submission_types>\n</assignment>\n' },
  { name: id + '/' + id + '-page.html', text: '<html>\n<head><title>Assignment: ' + title + '</title></head>\n<body>' + html + '</body>\n</html>' },
];
const EXPORT = [{ name: 'imsmanifest.xml', text: '<manifest><organizations>gB2 gA1 gC3 gD4 gE5</organizations></manifest>' }]
  .concat(canvasAssignment('gA1', 'Mall Walk &amp; Map', '<p>Walk the mall map.</p><ol><li>Pick three stores.</li><li>Sketch each layout.</li></ol>'))
  .concat(canvasAssignment('gB2', 'Pop-up Shop Pitch', '<p>Pitch a pop-up shop for the school store.</p>'))
  .concat(canvasAssignment('gC3', 'Unit 2 Quiz', '<p>Answer each question.</p>', 'online_quiz'))
  .concat(canvasAssignment('gD4', 'Contact Card', '<p>Email it to ms.teacher@school.example.org.</p>'))
  .concat(canvasAssignment('gE5', 'Empty One', ''));

test('Canvas\'s export form reads in the manifest\'s order, each description as lines, and says what it can\'t use', () => {
  const env = load();
  const files = {};
  EXPORT.forEach((e) => { files[e.name] = e.text; });
  const list = plain(env.exported.canvasCourseAssignments_(files));
  assert.deepEqual(list.map((a) => [a.title, a.skip]), [
    ['Pop-up Shop Pitch', ''], ['Mall Walk & Map', ''], ['Unit 2 Quiz', 'a quiz or discussion'],
    ['Contact Card', 'it holds an email address'], ['Empty One', 'no description']]);
  assert.equal(list[1].text, 'Walk the mall map.\n- Pick three stores.\n- Sketch each layout.');
});

test('a preview writes nothing; making them writes one NEW draft per assignment with its title and task, the rest blank', () => {
  const env = load();
  const x = env.exported;
  const b64 = zipBase64(EXPORT);
  const preview = plain(x.canvasCourseDrafts({ course: '8177', name: 'my-course-export.imscc', base64: b64 }));
  assert.equal(preview.success, true);
  assert.equal(preview.made, 0);
  assert.deepEqual(preview.drafts.map((d) => d.title), ['Pop-up Shop Pitch', 'Mall Walk & Map']);
  assert.deepEqual(preview.skipped.map((s) => s.title), ['Unit 2 Quiz', 'Contact Card', 'Empty One']);
  assert.equal(env.ss.getSheetByName('LessonDrafts'), null, 'nothing written');

  const made = plain(x.canvasCourseDrafts({ course: '8177', name: 'my-course-export.imscc', base64: b64, apply: true }));
  assert.equal(made.made, 2);
  const rows = env.ss.getSheetByName('LessonDrafts').getDataRange().getValues();
  const H = x.LD_HEADERS;
  assert.deepEqual(rows[0], H);
  const at = (r, h) => r[H.indexOf(h)];
  const mall = rows.find((r) => at(r, 'lesson_key') === '8177-mall-walk-map');
  assert.ok(mall, 'the key the editor would give a new 8177 lesson of that title');
  assert.equal(at(mall, 'kind'), 'NEW');
  assert.equal(at(mall, 'status'), 'DRAFT');
  assert.equal(at(mall, 'reason'), 'From the Canvas course export my-course-export.imscc');
  const f = JSON.parse(at(mall, 'fields_json'));
  assert.equal(f.title, 'Mall Walk & Map');
  assert.equal(f.promptText, 'Walk the mall map.\n- Pick three stores.\n- Sketch each layout.');
  assert.equal(f.objective, '');
  assert.deepEqual(f.competencyIds, []);
  assert.match(at(mall, 'missing'), /Objective is empty/);

  // Again: both are open drafts now, so nothing is made twice.
  const again = plain(x.canvasCourseDrafts({ course: '8177', name: 'my-course-export.imscc', base64: b64, apply: true }));
  assert.equal(again.made, 0);
  assert.deepEqual(again.skipped.filter((s) => /^already a lesson/.test(s.why)).map((s) => s.title).sort(),
    ['Mall Walk & Map', 'Pop-up Shop Pitch']);
});

test('CAS\'s own 8177 cartridge (Common Cartridge form): every assignment is already a lesson, so no draft', () => {
  const env = load();
  const b64 = fs.readFileSync(path.join(ROOT, 'cas-ccps', 'curriculum', 'canvas-cartridges', '8177.imscc')).toString('base64');
  const res = plain(env.exported.canvasCourseDrafts({ course: '8177', name: '8177.imscc', base64: b64 }));
  assert.equal(res.success, true);
  assert.equal(res.drafts.length, 0, res.drafts.map((d) => d.title).join(', '));
  assert.equal(res.skipped.length, env.exported.LESSON_ORDER['8177'].length);
  assert.ok(res.skipped.every((s) => /^already a lesson/.test(s.why)));
});

test('only the teacher; a file that isn\'t an export, or is too big, is refused', () => {
  const env = load();
  const x = env.exported;
  env.sandbox.PropertiesService.getScriptProperties().setProperty('TEACHER_EMAIL', 'someone.else@example.com');
  assert.equal(x.canvasCourseDrafts({ course: '8177', name: 'a.imscc', base64: 'AA==' }).error, 'Not authorized.');
  env.sandbox.PropertiesService.getScriptProperties().setProperty('TEACHER_EMAIL', 'teacher@example.com');
  assert.match(x.canvasCourseDrafts({ course: '8177', name: 'notes.txt', base64: 'AA==' }).error, /Choose the Canvas course export/);
  assert.match(x.canvasCourseDrafts({ course: '8177', name: 'a.imscc', base64: 'A'.repeat(30 * 1024 * 1024) }).error, /over 20 MB/);
  assert.match(x.canvasCourseDrafts({ course: '8177', name: 'a.imscc', base64: zipBase64([{ name: 'x.txt', text: 'hi' }]) }).error,
    /no assignments/);
  assert.match(x.canvasCourseDrafts({ course: '9999', name: 'a.imscc', base64: 'AA==' }).error, /No course 9999/);
});
