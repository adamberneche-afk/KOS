'use strict';
// The teacher's confirmation form (08, built by 16) names its four items
// "Competency 1" to "Competency 4", with "Competency N — SCR task" for each
// one's dropdown. A form made before that answers under its "Milestone"
// titles, and 08 reads either into the same TeacherMatrix row.
//
// All files below are cas-ccps:teacher-matrix-sheet (tools/gas-lint/project-map.json).

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const S = (f) => path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', f);
const FILES = ['00_SharedConfig.js', '08_TeacherConfirmationStep.js', '19_ClonedSheetConfig.js',
  '47_DeployVersionMarker_TeacherMatrixSheet.js'].map(S);

function setUp() {
  const env = loadGasFiles(FILES, ['onTeacherConfirmSubmit', 'TM', 'DU08', 'TABS']);
  const { sandbox, exported } = env;
  const ss = sandbox.SpreadsheetApp.create('Teacher Matrix');
  sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  sandbox.SpreadsheetApp.getActiveSpreadsheet = () => ss;
  ss.insertSheet(exported.TABS.config).appendRow(['TEACHER_MATRIX_SS_ID', ss.getId()]);
  ss.insertSheet('ConfirmationResponses');
  const draft = new Array(19).fill('');
  draft[exported.DU08.DRAFT_ID] = 'D-1';
  draft[exported.DU08.CONFIG_ID] = 'CFG-1';
  draft[exported.DU08.INSTRUCTOR] = 'teacher@example.invalid';
  draft[exported.DU08.STATUS] = 'AWAITING_REVIEW';
  const drafts = ss.insertSheet(exported.TABS.draftUnits);
  drafts.appendRow(new Array(19).fill('h'));
  drafts.appendRow(draft);
  const matrix = ss.insertSheet(exported.TABS.teacherMatrix);
  matrix.appendRow(new Array(21).fill('h'));
  const row = new Array(21).fill('');
  row[exported.TM.CONFIG_ID] = 'CFG-1';
  matrix.appendRow(row);
  return Object.assign(env, { matrix });
}

const answers = (titles) => {
  const r = { 'Draft ID': ['D-1'], 'Assignment Name': ['Pitch'], 'AI Coach Persona': ['Coach'],
    'Passing Standard': ['All four.'], 'Email Address': ['teacher@example.invalid'], 'Lesson Unit': ['U1'] };
  [1, 2, 3, 4].forEach((n) => {
    r[titles.text(n)] = ['Item ' + n + ' text'];
    r[titles.id(n)] = ['8175-' + n];
  });
  return r;
};

const read = (env) => {
  const TM = env.exported.TM;
  const row = env.matrix.getDataRange().getValues()[1];
  return [row[TM.MILESTONE_1], row[TM.MILESTONE_4], row[TM.MILESTONE_1_COMPETENCY_ID], row[TM.MILESTONE_4_COMPETENCY_ID]];
};

test('a form made now and one made before the titles changed confirm the same row', () => {
  const now = setUp();
  now.exported.onTeacherConfirmSubmit({ namedValues: answers({
    text: (n) => 'Competency ' + n, id: (n) => 'Competency ' + n + ' — SCR task' }) });
  const before = setUp();
  before.exported.onTeacherConfirmSubmit({ namedValues: answers({
    text: (n) => 'Milestone ' + n, id: (n) => 'Competency — Milestone ' + n }) });
  const want = ['Item 1 text', 'Item 4 text', '8175-1', '8175-4'];
  assert.equal(JSON.stringify(read(now)), JSON.stringify(want));
  assert.equal(JSON.stringify(read(before)), JSON.stringify(want));
});
