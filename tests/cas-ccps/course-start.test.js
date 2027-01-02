'use strict';
// Starting a course in the Ledger (51c_CourseStart.js, phase 4 of
// meta/PLAN_COURSE_LIBRARY_2026-12.md): a Courses row names the course and
// its CTE Resource Center export in Drive; the preview reads the export (51b)
// and writes nothing; the start replaces the course's CompetencyRubrics and
// CompetencyRegistry rows, adds it to SCHOOL_COURSES and marks the row LIVE.
// A LIVE row is the course's settings for every reader (55e's courseInfo_).
//
// All files below are in cas-ccps:central-ledger (tools/gas-lint/project-map.json).

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles, zipBase64 } = require('../harness/gas-sandbox');

const S = (f) => path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', f);
const FILES = ['00_SharedConfig.js', '00r_RunRecord.js', '00b_ScriptOwnerGuard.js', '00c_CentralLedgerShared.js', '00h_SharedConfigWrite.js',
  '22b_CompetencyRegistryImporter.js', '31_PacingGuideManager.js', '32_CompetencyRubricImporter.js', '40_FlowPrompts.js', '51b_CourseExport.js', '51c_CourseStart.js', '55e_Courses.js'].map(S);
const EXPOSE = ['previewStartCourses', 'startCourses', 'courseInfo_', 'coursesTabForget_', 'flowCourseTitle_',
  'schoolCourseCodes_', 'COURSES_TAB_HEADERS', 'CR_HEADERS', 'importCompetencyRubrics', 'importCompetencyRegistry'];

// A made-up export: two duty areas, three task pages, one optional.
const page = (title, body) => '<html><head><title>' + title + '</title></head><body>' + body + '</body></html>';
const EXPORT = [
  { name: 'imsmanifest.xml', text: '<manifest><organizations><organization><item identifier="root">' +
    '<item identifier="m1"><title>Learning about Retail</title>' +
    '<item identifier="i1" identifierref="r1"><title>Define retailing.</title></item>' +
    '<item identifier="i2" identifierref="r2"><title>(Optional) Identify retail trends.</title></item>' +
    '</item><item identifier="m2"><title>Selling</title>' +
    '<item identifier="i3" identifierref="r3"><title>Explain the selling process.</title></item>' +
    '</item></item></organization></organizations><resources>' +
    '<resource identifier="r1" href="wiki_content/define.html"/><resource identifier="r2" href="wiki_content/trends.html"/>' +
    '<resource identifier="r3" href="wiki_content/selling.html"/></resources></manifest>' },
  { name: 'wiki_content/define.html', text: page('Define retailing.', '<p>Definition should include</p><ul><li>selling to consumers</li></ul><p>Process/Skill Questions:</p><ul><li>Who is a retailer?</li></ul>') },
  { name: 'wiki_content/trends.html', text: page('(Optional) Identify retail trends.', '<p>Identification should include online shopping.</p>') },
  { name: 'wiki_content/selling.html', text: page('Explain the selling process.', '<p>Explanation should include the steps of a sale.</p>') },
];
const EXPORT_NAME = 'Retail Course.imscc';

function setUp(opts) {
  const o = opts || {};
  const env = loadGasFiles(FILES, EXPOSE);
  const sb = env.sandbox;
  const ss = sb.SpreadsheetApp.create('Central Ledger');
  sb.SpreadsheetApp._registry.set(ss.getId(), ss);
  const props = sb.PropertiesService.getScriptProperties();
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  props.setProperty('TEACHER_EMAIL', 'teacher@example.com');
  const folder = sb.DriveApp.getRootFolder();
  props.setProperty('TEACHER_FOLDER_ID', folder.getId());
  if (!o.noExport) {
    folder.createFile(sb.Utilities.newBlob(sb.Utilities.base64Decode(zipBase64(EXPORT)), 'application/octet-stream', EXPORT_NAME));
  }
  const cr = ss.insertSheet('CompetencyRubrics');
  cr.appendRow(env.exported.CR_HEADERS.slice());
  cr.appendRow(['8175-1', '8175', 1, 'Duty', 'Define retailing', 'Define retailing.', '[]', '["Why do stores exist?"]', '']);
  cr.appendRow(['8199-1', '8199', 1, 'Old', 'An old row', 'An old row.', '[]', '[]', '']);
  const reg = ss.insertSheet('CompetencyRegistry');
  reg.appendRow(['competency_id', 'competency_text', 'subject', 'grade_band', 'strand', 'teacher_email', 'active']);
  reg.appendRow(['8175-1', 'Define retailing.', 'Sports Entertainment and Event Marketing', '9-12', 'Duty', '', 'TRUE']);
  reg.appendRow(['8199-1', 'An old row.', 'Retail', '9-12', 'Old', '', 'TRUE']);
  const courses = ss.insertSheet('Courses');
  courses.appendRow(env.exported.COURSES_TAB_HEADERS.slice());
  (o.rows || [['8199', 'retail', 'Retail Marketing', '', 'CTE Marketing', '', EXPORT_NAME, 'NEW']]).forEach((r) => courses.appendRow(r));
  return Object.assign(env, { ss });
}

const rows = (ss, tab) => ss.getSheetByName(tab).getDataRange().getValues();
const col = (ss, tab, name) => rows(ss, tab)[0].indexOf(name);

test('the preview reads the export and writes nothing', () => {
  const env = setUp();
  const before = ['CompetencyRubrics', 'CompetencyRegistry', 'Courses'].map((t) => JSON.stringify(rows(env.ss, t)));
  const out = env.exported.previewStartCourses();
  assert.equal(JSON.stringify(out.courses.map((c) => [c.code, c.competencies, c.optional, c.dutyAreas, c.problem])),
    JSON.stringify([['8199', 3, [2], 2, '']]));
  assert.deepEqual(['CompetencyRubrics', 'CompetencyRegistry', 'Courses'].map((t) => JSON.stringify(rows(env.ss, t))), before);
  assert.equal(env.ss.getSheetByName('_CONFIG'), null, 'no setting written');
});

test('starting a course replaces its rubric and registry rows, keeps the others, adds it to SCHOOL_COURSES and marks it LIVE', () => {
  const env = setUp();
  env.exported.startCourses();
  const cr = rows(env.ss, 'CompetencyRubrics').slice(1);
  assert.equal(JSON.stringify(cr.map((r) => r[0])), JSON.stringify(['8175-1', '8199-1', '8199-2', '8199-3']), 'the old 8199 row is gone, 8175 kept');
  const first = cr[1];
  assert.equal(JSON.stringify(first.slice(0, 6)), JSON.stringify(['8199-1', '8199', 1, 'Learning about Retail', 'Define retailing', 'Define retailing.']));
  assert.equal(first[6], JSON.stringify(['selling to consumers']));
  assert.equal(first[7], JSON.stringify(['Who is a retailer?']));
  assert.equal(cr[2][7], JSON.stringify([]), 'no other course has the task: no questions');
  const reg = rows(env.ss, 'CompetencyRegistry').slice(1);
  assert.equal(JSON.stringify(reg.map((r) => r[0])), JSON.stringify(['8175-1', '8199-1', '8199-2', '8199-3']));
  assert.equal(JSON.stringify(reg[3]), JSON.stringify(['8199-3', 'Explain the selling process.', 'Retail Marketing', '9-12', 'Selling', '', 'TRUE']));
  const course = rows(env.ss, 'Courses')[1];
  const c = (h) => course[col(env.ss, 'Courses', h)];
  assert.equal(c('status'), 'LIVE');
  assert.equal(c('competencies'), 3);
  assert.equal(String(c('optional')), '2');
  const setting = rows(env.ss, '_CONFIG').filter((r) => r[0] === 'SCHOOL_COURSES')[0];
  assert.equal(setting[1], '8110=exploration,8175=marketing,8177=management,8199=retail');
});

// Finish Setup says "Safe to run again", and every install's push now carries
// the file, so a second run must not cost a teacher the course they started.
test('a course tab is written over, never emptied first, and one that already matches isn\'t written', () => {
  const env = setUp();
  const write = env.sandbox.courseTabWrite_, tab = env.ss.insertSheet('T');
  [['a', 'b', 'gone'], [1, 'x', 'y'], [2, 'x', 'y'], [3, 'x', 'y']].forEach((r) => tab.appendRow(r));
  const did = [], range = tab.getRange.bind(tab);
  ['clear', 'clearContents'].forEach((f) => { tab[f] = () => { throw new Error('emptied'); }; });
  tab.getRange = (...a) => { const g = range(...a); const set = g.setValues.bind(g);
    g.setValues = (v) => { did.push('write ' + a.join(',')); return set(v); };
    g.clearContent = () => { did.push('clear ' + a.join(',')); set(Array.from({ length: a[2] }, () => new Array(a[3]).fill(''))); return g; };
    return g; };
  assert.equal(write(tab, ['a', 'b'], [[1, 'x'], [2, 'new']], []), true);
  assert.deepEqual(did, ['write 1,1,3,2', 'clear 4,1,1,3', 'clear 1,3,3,1'], 'the new rows first, then what is left over');
  assert.deepEqual(rows(env.ss, 'T').map((r) => r.join('|').replace(/\|+$/, '')).filter(Boolean), ['a|b', '1|x', '2|new']);
  did.length = 0;
  tab.rows = tab.rows.slice(0, 3).map((r) => r.slice(0, 2));
  assert.equal(write(tab, ['a', 'b'], [['1', 'x'], [2, 'new']], []), false, 'Sheets keeps "1" as a number');
  assert.deepEqual(did, []);
  assert.equal(write(tab, ['a', 'b'], [[1, 'x'], [2, 'new'], [3, 'z']], []), true);
});

test('importing the rubrics again keeps a course started here, and rewrites the built-in ones', () => {
  const env = setUp();
  env.exported.startCourses();
  const cr = env.ss.getSheetByName('CompetencyRubrics');
  const own = rows(env.ss, 'CompetencyRubrics').slice(1).filter((r) => r[1] === '8199').map((r) => r.slice());
  assert.equal(own.length, 3);
  cr.appendRow(['8175-999', '8175', 999, 'Duty', 'Gone from the file', '', '[]', '[]', '']);
  cr.appendRow([new Date(8199, 11, 1), '8199', 12, 'Duty', 'Stored as a date', '', '[]', '[]']); // Sheets, on "8199-12"; an older 8-column row
  const file = { competency_rubrics: [1, 2].map((n) => ({ competency_id: '8175-' + n, course: '8175', task_number: n,
    duty_area: 'Duty', competency_text: 'From the file ' + n, demonstration_indicators: ['x'], skill_questions: ['q'] })) };
  env.sandbox.HtmlService._files.CompetencyRubrics = JSON.stringify(file);
  for (const run of ['first', 'second']) {
    env.exported.importCompetencyRubrics();
    const got = rows(env.ss, 'CompetencyRubrics');
    assert.deepEqual([...got[0]], [...env.exported.CR_HEADERS]);
    assert.deepEqual(got.slice(1).map((r) => r[0]), ['8175-1', '8175-2', '8199-1', '8199-2', '8199-3', '8199-12'], run + ' run');
    assert.equal(got[1][4], 'From the file 1', 'a built-in course is rewritten');
    assert.equal(JSON.stringify(got.slice(3, 6)), JSON.stringify(own), 'the started course as it was');
    assert.ok(got.every((r) => r.length === 9 && r.every((v) => v !== undefined)));
  }
  // A tab from before the definition column: the kept rows gain an empty one.
  cr.rows = cr.rows.map((r) => r.slice(0, 8));
  const written = [];
  const range = cr.getRange.bind(cr);
  cr.getRange = (...a) => { const g = range(...a), set = g.setValues.bind(g); g.setValues = (v) => { written.push(...v); return set(v); }; return g; };
  env.exported.importCompetencyRubrics();
  const kept = written.filter((r) => r[1] === '8199');
  assert.equal(kept.length, 4);
  assert.ok(kept.every((r) => r.length === 9 && r[8] === ''), JSON.stringify(kept.map((r) => r[8])));

  // A built-in course with the same code as one started here: the started one's rows stay (55e).
  env.sandbox.HtmlService._files.CompetencyRubrics = JSON.stringify({ competency_rubrics: file.competency_rubrics
    .concat([1, 2, 3, 4].map((n) => Object.assign({}, file.competency_rubrics[0], { competency_id: '8199-' + n, course: '8199' }))) });
  env.exported.importCompetencyRubrics();
  assert.deepEqual(rows(env.ss, 'CompetencyRubrics').slice(1).map((r) => [r[0], r[4]]).filter((r) => /^8199/.test(r[0])),
    [['8199-1', 'Define retailing'], ['8199-2', 'Identify retail trends'], ['8199-3', 'Explain the selling process'], ['8199-12', 'Stored as a date']]);

  // And its registry rows: the built-in list's other numbers aren't added to it.
  env.sandbox.HtmlService._files.CompetencyRegistry = 'competency_id,competency_text,subject,grade_band,strand,teacher_email,active\n' +
    ['8199-3', '8199-4', '8175-2'].map((id) => id + ',From the file,Retail,9-12,Duty,,TRUE').join('\n');
  env.exported.importCompetencyRegistry();
  assert.deepEqual(rows(env.ss, 'CompetencyRegistry').slice(1).map((r) => r[0]), ['8175-1', '8199-1', '8199-2', '8199-3', '8175-2']);

  // The Courses tab can't be read: that isn't "no course was started here", so nothing is written.
  const before = ['CompetencyRubrics', 'CompetencyRegistry'].map((t) => JSON.stringify(rows(env.ss, t)));
  const find = env.ss.getSheetByName.bind(env.ss);
  env.ss.getSheetByName = (n) => { if (n === 'Courses') throw new Error('Service Spreadsheets failed'); return find(n); };
  for (const run of ['importCompetencyRubrics', 'importCompetencyRegistry']) {
    env.exported.coursesTabForget_();
    assert.throws(() => env.exported[run](), /The Courses tab couldn't be read, so this wasn't imported/);
  }
  env.ss.getSheetByName = find;
  assert.deepEqual(['CompetencyRubrics', 'CompetencyRegistry'].map((t) => JSON.stringify(rows(env.ss, t))), before);
  env.exported.coursesTabForget_();
  env.exported.importCompetencyRubrics();
  assert.equal(JSON.stringify(rows(env.ss, 'CompetencyRubrics')), before[0]);

  // A build without the file: said in the log, and the tab is left alone.
  env.sandbox.HtmlService._files.CompetencyRubrics = null;
  env.exported.importCompetencyRubrics();
  assert.equal(rows(env.ss, 'CompetencyRubrics').length, 7);
});

test('a task the export gives no questions takes the same VDOE task\'s from a course already in the tab', () => {
  const env = setUp();
  env.ss.getSheetByName('CompetencyRubrics').appendRow(['8175-9', '8175', 9, 'Duty', 'Explain the selling process', 'Explain the selling process.', '[]', '["What comes first?"]', '']);
  env.exported.startCourses();
  const r = rows(env.ss, 'CompetencyRubrics').filter((x) => x[0] === '8199-3')[0];
  assert.equal(r[7], JSON.stringify(['What comes first?']));
});

test('a row that can\'t start is named and nothing is written for it', () => {
  const env = setUp({ rows: [
    ['8175', 'marketing', 'Built in', '', '', '', EXPORT_NAME, ''],
    ['8199', 'retail', 'Retail Marketing', '', '', '', 'Missing.imscc', 'NEW'],
    ['81x', 'retail', 'Bad code', '', '', '', EXPORT_NAME, ''],
    ['8198', '', 'No word', '', '', '', EXPORT_NAME, ''],
  ] });
  const out = env.exported.startCourses();
  assert.equal(JSON.stringify(out.courses.map((c) => c.problem)), JSON.stringify([
    'the course is built in: run importCourseData() for it', 'no file of yours named Missing.imscc in Drive; if someone shared it with you, make a copy',
    "the code isn't four digits", 'the word (the word a class\'s course name uses for it) is missing or not letters']));
  assert.equal(JSON.stringify(rows(env.ss, 'CompetencyRubrics').slice(1).map((r) => r[0])), JSON.stringify(['8175-1', '8199-1']));
  assert.equal(env.ss.getSheetByName('_CONFIG'), null);
});

test('outside the teacher folder, only an export the account owns is used, whatever its name', () => {
  const name = "Retail '26 \\ Course.imscc";
  const env = setUp({ noExport: true, rows: [['8199', 'retail', 'Retail Marketing', '', '', '', name, 'NEW']] });
  const sb = env.sandbox;
  const plant = (entries) => {
    const f = sb.DriveApp.getRootFolder().createFolder('Elsewhere').createFile(
      sb.Utilities.newBlob(sb.Utilities.base64Decode(zipBase64(entries)), 'application/octet-stream', name));
    sb.DriveApp._registerFile(f);
    return f;
  };
  plant([{ name: 'imsmanifest.xml', text: '<manifest/>' }]).sharedWithMe = true;
  assert.match(env.exported.previewStartCourses().courses[0].problem, /^no file of yours named /);
  plant(EXPORT);
  const c = env.exported.previewStartCourses().courses[0];
  assert.deepEqual([c.problem, c.competencies], ['', 3]);
});

test('a LIVE Courses row is the course\'s settings; a built-in course keeps the table\'s', () => {
  const env = setUp({ rows: [
    ['8199', 'retail', 'Retail Marketing', 'Retail Marketing I', 'CTE Marketing', 'A retail teacher.', EXPORT_NAME, 'LIVE', 3],
    ['8198', 'other', 'Not started', '', '', '', EXPORT_NAME, 'NEW'],
  ] });
  const x = env.exported;
  assert.equal(JSON.stringify(x.courseInfo_('8199')), JSON.stringify({ code: '8199', word: 'retail', title: 'Retail Marketing',
    docTitle: 'Retail Marketing I', subject: 'CTE Marketing', persona: 'A retail teacher.', competencies: 3 }));
  assert.equal(x.courseInfo_('8198'), null, 'a row not yet started is not a course');
  assert.equal(x.courseInfo_('8175').docTitle, 'Sports, Entertainment, and Event Marketing');
  assert.equal(x.courseInfo_('9999'), null);
});

test('the warm-up prompts name a started course by its own title', () => {
  const env = setUp({ rows: [['8199', 'retail', 'Retail Marketing', 'Retail Marketing I', '', '', EXPORT_NAME, 'NEW']] });
  env.exported.startCourses();
  env.exported.coursesTabForget_();
  assert.equal(env.exported.flowCourseTitle_('Retail Sales - P3'), 'Retail Marketing I');
});
