'use strict';
// The rubric importer (tools/cas-ccps/import-cartridge-rubrics.js, D20): a
// course's rubrics from the CTE Resource Center's Canvas export, in the
// schema 32's importer reads. A tiny made-up export stands in for the real
// one; the 8110 file in the repo is checked for its shape.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { writeZip, readZip } = require('../../tools/lib/zip');
const imp = require('../../tools/cas-ccps/import-cartridge-rubrics');

// As the export writes a page: the task in <title>, the definition in the body.
const page = (title, body) => '<html><head><title>' + title + '</title><style>p{color:red}</style></head><body>' + body + '</body></html>';
const MANIFEST = '<manifest><organizations><organization><item identifier="root">' +
  '<item identifier="m1"><title>Learning about Marketing</title>' +
  '<item identifier="i1" identifierref="r1"><title>Define marketing.</title></item>' +
  '<item identifier="i2" identifierref="r2"><title>(Optional) Identify current marketing trends.</title></item>' +
  '<item identifier="i9" identifierref="r9"><title>A poster</title></item>' +
  '</item><item identifier="m2"><title>Addressing Elements of Student Life</title>' +
  '<item identifier="i3" identifierref="r3"><title>Identify the purposes and goals of the student organization.</title></item>' +
  '</item></item></organization></organizations><resources>' +
  '<resource identifier="r1" href="wiki_content/define.html"/><resource identifier="r2" href="wiki_content/trends.html"/>' +
  '<resource identifier="r3" href="wiki_content/cso.html"/><resource identifier="r9" href="web_resources/poster.pdf"/>' +
  '</resources></manifest>';

function exportFiles() {
  return readZip(writeZip([
    ['imsmanifest.xml', MANIFEST],
    ['wiki_content/define.html', page('Define marketing.', '<p>Definition should emphasize that marketing is the process of creating &amp; satisfying customers&rsquo; needs.</p><p>Process/Skill Questions:</p><ul><li>How do businesses determine what consumers want?</li><li>Why is marketing dynamic?</li></ul>')],
    ['wiki_content/trends.html', page('(Optional) Identify current marketing trends.', '<p>Identification should include</p><ul><li>social media marketing.</li><li>influencers</li></ul><p>Process/Skill Questions:</p><ul><li>What is a trend?</li></ul><p>Suggested Learning Activities:</p><p>Trends: a scavenger hunt</p><ul><li>Copy for each student of a worksheet</li></ul><p>Teacher Resource:</p><ul><li>A worksheet</li></ul>')],
    // A body that repeats the title keeps it once.
    ['wiki_content/cso.html', page('Identify the purposes and goals of the student organization.', '<h2>Identify the purposes and goals of the student organization.</h2><p>Identification should include the purposes of DECA.</p>')],
    ['web_resources/poster.pdf', 'not a page'],
  ]));
}

test('each task page becomes a rubric in task order, with its duty area, indicators and questions', () => {
  const r = imp.rubricsFromExport(exportFiles(), '8110');
  assert.deepEqual(r.map((x) => [x.competency_id, x.task_number, x.duty_area, x.required]), [
    ['8110-1', 1, 'Learning about Marketing', 'R'], ['8110-2', 2, 'Learning about Marketing', 'O'],
    ['8110-3', 3, 'Addressing Elements of Student Life', 'R']], 'a PDF in a module is not a task');
  assert.equal(r[0].competency_text, 'Define marketing');
  assert.equal(r[0].demonstration_standard, 'Define marketing.');
  assert.deepEqual(r[0].demonstration_indicators, ['Definition should emphasize that marketing is the process of creating & satisfying customers’ needs'], 'a paragraph, entities decoded, when there is no list');
  assert.deepEqual(r[0].skill_questions, ['How do businesses determine what consumers want?', 'Why is marketing dynamic?']);
  assert.equal(r[1].competency_text, 'Identify current marketing trends', '"(Optional)" leaves the text');
  assert.deepEqual(r[1].demonstration_indicators, ['social media marketing', 'influencers'], 'the list, periods trimmed');
  assert.deepEqual(r[1].skill_questions, ['What is a trend?'], 'a learning activity or teacher resource is not a question');
  assert.match(r[1].definition, /^Identification should include\nsocial media marketing\./);
  assert.deepEqual(r[2].skill_questions, []);
});

test('a task with no questions takes the same VDOE task\'s questions from another course, marked', () => {
  const r = imp.fillQuestions(imp.rubricsFromExport(exportFiles(), '8110'), [
    { competency_id: '8175-31', competency_text: 'Identify the purposes and goals of the student organization', skill_questions: ['What is a CTSO for?'] },
    { competency_id: '8175-39', competency_text: 'Define marketing', skill_questions: ['Not used: the page has its own'] }]);
  assert.deepEqual(r[2].skill_questions, ['What is a CTSO for?']);
  assert.equal(r[2].skill_questions_from, '8175-31');
  assert.equal(r[0].skill_questions_from, undefined);
  assert.equal(r[0].skill_questions.length, 2);
});

const DATA = path.join(__dirname, '..', '..', 'cas-ccps', 'data');

test('8110 in the library: the schema 32 reads, every competency complete, and its registry rows', () => {
  const f = JSON.parse(fs.readFileSync(path.join(DATA, 'CompetencyRubrics.json'), 'utf8'));
  const rows = f.competency_rubrics.filter((r) => r.course === '8110');
  assert.equal(rows.length, 101);
  assert.equal(f.metadata['8110_count'], 101);
  assert.equal(f.metadata.total, f.competency_rubrics.length);
  assert.deepEqual(rows.filter((r) => r.required === 'O').map((r) => r.task_number), [36, 38, 48, 49]);
  const reg = fs.readFileSync(path.join(DATA, 'CompetencyRegistry.csv'), 'utf8').split(/\r?\n/).filter((l) => l.startsWith('8110-'));
  assert.equal(reg.length, 101);
  assert.equal(reg[0], '8110-1,Demonstrate creativity and innovation.,Marketing Exploration,9-12,Demonstrating Personal Qualities and Abilities,,TRUE');
  rows.forEach((r, i) => {
    assert.equal(r.competency_id, '8110-' + (i + 1));
    ['duty_area', 'competency_text', 'demonstration_standard'].forEach((k) => assert.ok(r[k], r.competency_id + ' ' + k));
    assert.ok(r.demonstration_indicators.length && r.skill_questions.length, r.competency_id + ' has indicators and questions');
  });
});

test('merging a course replaces only its own rows and metadata, leaving the rest byte for byte', () => {
  const lib = fs.readFileSync(path.join(DATA, 'CompetencyRubrics.json'), 'utf8');
  const rows = JSON.parse(lib).competency_rubrics.filter((r) => r.course === '8110');
  // The same rows again: nothing changes.
  const note = JSON.parse(lib).metadata.note_8110;
  const source = JSON.parse(lib).metadata.sources.find((s) => s.indexOf('Course 8110 ') !== -1);
  assert.equal(imp.mergeLibrary(lib, '8110', rows, source, note), lib);
  // One row fewer: only 8110's count, the total and its rows change.
  const out = imp.mergeLibrary(lib, '8110', rows.slice(0, 100), source, note);
  const a = JSON.parse(lib), b = JSON.parse(out);
  assert.equal(b.metadata['8110_count'], 100);
  assert.equal(b.metadata.total, a.metadata.total - 1);
  assert.deepEqual(b.competency_rubrics.filter((r) => r.course !== '8110'), a.competency_rubrics.filter((r) => r.course !== '8110'));
  // JSON.parse would move "8177" ahead of "8177_foundation"; the merge keeps the file's order.
  assert.ok(out.indexOf('"8177_foundation"') !== -1 && out.indexOf('"8177_foundation"') < out.indexOf('"8177": "108 competencies'), 'metadata key order kept');
  const reg = fs.readFileSync(path.join(DATA, 'CompetencyRegistry.csv'), 'utf8');
  assert.equal(imp.mergeRegistry(reg, '8110', rows, 'Marketing Exploration'), reg);
});

test('merging a new course adds its count after the total and its note before note_fixes', () => {
  const lib = fs.readFileSync(path.join(DATA, 'CompetencyRubrics.json'), 'utf8');
  const row = Object.assign({}, JSON.parse(lib).competency_rubrics.find((r) => r.course === '8110'), { competency_id: '9999-1', course: '9999' });
  const out = imp.mergeLibrary(lib, '9999', [row], 'Course 9999 test', 'one made-up row');
  const m = JSON.parse(out).metadata;
  assert.equal(m['9999_count'], 1);
  assert.equal(m.note_9999, 'one made-up row');
  assert.equal(m.total, JSON.parse(lib).metadata.total + 1);
  assert.deepEqual(m.courses, ['8110', '8175', '8177', '9999']);
  assert.ok(out.indexOf('"total": ') < out.indexOf('"9999_count": 1') && out.indexOf('"9999_count": 1') < out.indexOf('"8110_count"'));
  assert.ok(out.indexOf('"note_9999"') < out.indexOf('"note_fixes"'));
});
