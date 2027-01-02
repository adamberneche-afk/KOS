'use strict';
// runSemanticSweeper() and sweepRootForExhaust() (6): which loose files at the
// top of My Drive are filed, where, and which are left exactly as they are.
// The catch-alls CE and KOS need their colon: an ordinary file whose name
// only starts with the word is not theirs to rename and move.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const KP = path.join(__dirname, '..', '..', 'kos-personal');
const FILES = ['1_Config_And_Deploy.gs', '5_Error_And_Utilities.gs', '6_Governance.gs'].map((f) => path.join(KP, f));
const DOC = 'application/vnd.google-apps.document';

function fakeFile(name, mime = DOC, broken = false) {
  const f = {
    name, mime, folder: 'root', renames: 0,
    getName: () => f.name,
    getUrl: () => 'url-of-' + name,
    setName: (n) => { if (broken) throw new Error('no access'); f.name = n; f.renames++; },
    moveTo: (folder) => { f.folder = folder.id; },
  };
  return f;
}

function iterator(items) {
  let i = 0;
  return { hasNext: () => i < items.length, next: () => items[i++] };
}

function setup(files, unset = []) {
  const env = loadGasFiles(FILES, ['runSemanticSweeper', 'sweepRootForExhaust']);
  const props = env.sandbox.PropertiesService.getScriptProperties();
  const ids = { ID_01_1_SCRIPTS: 'scripts', ID_06_1_LESSON_PLANS: 'lesson-plans', ID_00_RAW_EXHAUST: 'raw-exhaust' };
  for (const [k, v] of Object.entries(ids)) if (!unset.includes(k)) props.setProperty(k, v);
  const root = {
    getFiles: () => iterator(files.filter((f) => f.folder === 'root')),
    getFilesByType: (m) => iterator(files.filter((f) => f.folder === 'root' && f.mime === m)),
  };
  env.sandbox.MimeType = { GOOGLE_DOCS: DOC };
  env.sandbox.DriveApp = { getRootFolder: () => root, getFolderById: (id) => ({ id }) };
  const index = env.sandbox.SpreadsheetApp.create('BRAIN_TRUST_INDEX');
  env.sandbox._getSystemAsset = () => index;
  return { env, index, run: env.exported };
}

const LEFT_ALONE = ['KOS budget', 'KOS-main 109.zip', 'CE credits 2026', 'KOSMOS: notes', 'CE-PRDX: x',
  'ce-prd: lower case', 'Notes on CE-PRD: x', 'Family photos'];

for (const name of LEFT_ALONE) {
  test(`"${name}" is neither renamed nor moved by either job`, () => {
    const f = fakeFile(name);
    const { run } = setup([f]);
    run.runSemanticSweeper();
    run.sweepRootForExhaust();
    assert.deepEqual([f.name, f.folder, f.renames], [name, 'root', 0]);
  });
}

for (const [name, tag, folder] of [
  ['CE-PRD: Lesson 4 v1.2', 'CE-PRD', 'lesson-plans'],
  ['CE-PRD Lesson 4', 'CE-PRD', 'lesson-plans'],
  ['CE-CODE: Sensor', 'CE-CODE', 'scripts'],
  ['CE: loose thought', 'CE', 'raw-exhaust'],
  ['KOS: loose thought', 'KOS', 'raw-exhaust'],
]) {
  test(`"${name}" is filed as ${tag} and logged once`, () => {
    const f = fakeFile(name);
    const { run, index } = setup([f]);
    run.runSemanticSweeper();
    run.runSemanticSweeper();
    assert.equal(f.folder, folder);
    assert.equal(f.renames, 1);
    assert.match(f.name, /^\[UID_DOC_\d+\] /);
    assert.ok(f.name.endsWith(name), 'the whole old name is kept');
    const rows = index.getSheetByName('EXECUTION_LEDGER').getDataRange().getValues()
      .filter((r) => r[4] === 'ROUTED');
    assert.deepEqual(rows.map((r) => [r[2], r[3], r[4]]), [[tag, 'url-of-' + name, 'ROUTED']]);
  });
}

test('every tag in the map is found in its own "TAG: title" name', () => {
  const { _buildTagMap, _sweepTagOf_ } = loadGasFiles(FILES, ['_buildTagMap', '_sweepTagOf_']).exported;
  const map = _buildTagMap();
  for (const tag of Object.keys(map)) assert.equal(_sweepTagOf_(tag + ': x', map), tag);
});

test('a tag whose folder is not set, or a file that refuses, stops nothing else', () => {
  const noHome = fakeFile('CE-CODE: no folder');
  const refuses = fakeFile('CE-PRD: refuses', DOC, true);
  const fine = fakeFile('CE-PRD: fine');
  const { run } = setup([noHome, refuses, fine], ['ID_01_1_SCRIPTS']);
  run.runSemanticSweeper();
  assert.deepEqual([noHome.folder, noHome.renames, refuses.folder], ['root', 0, 'root']);
  assert.equal(fine.folder, 'lesson-plans');
});

test('the second job takes CE: and KOS: Docs only, and nothing when its folder is not set', () => {
  const doc = fakeFile('KOS: a Doc');
  const sheet = fakeFile('KOS: a Sheet', 'application/vnd.google-apps.spreadsheet');
  setup([doc, sheet], ['ID_00_RAW_EXHAUST']).run.sweepRootForExhaust();
  assert.deepEqual([doc.folder, doc.renames], ['root', 0]);
  setup([doc, sheet]).run.sweepRootForExhaust();
  assert.equal(doc.folder, 'raw-exhaust');
  assert.match(doc.name, /^\[UID_RAW_\d+\] KOS: a Doc$/);
  assert.deepEqual([sheet.folder, sheet.renames], ['root', 0]);
});
