'use strict';
// 28_Module2Setup.js, the setup guide's step 6.1, run whole in a new install:
// the Unified Manual's wizard calling the Central Ledger's importers as a
// library. Pins: a library has no attached sheet, so the Ledger's code finds
// its own Ledger by the ID run.js built in; both phases finish; a course that
// comes with KOS is offered by the name the data uses, and another course
// keeps its own name; an import that wrote nothing is never reported as done.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const ROOT = path.join(__dirname, '..', '..');
const MAP = require('../../tools/gas-lint/project-map.json');
const files = (p) => MAP['cas-ccps:' + p].files.map((f) => path.join(ROOT, f));
const LIBRARY = ['importCompetencyRegistry', 'importPacingGuide', 'importCompetencyRubrics'];
// The names run.js builds into the Ledger, from its own list.
const LEDGER_VALUES = /'central-ledger': \[([^\]]*)\]/.exec(fs.readFileSync(path.join(ROOT, 'tools/clasp-sync/run.js'), 'utf8'))[1].match(/[A-Z_]+/g);

/** The Manual's project, and the Ledger's as its library: own Script Properties (none), no attached sheet, one Drive. */
function world({ courses, schedule, noFiles } = {}) {
  const env = loadGasFiles(files('unified-manual'), ['runModule2Setup', 'runModule2WarmUps']);
  const { SpreadsheetApp, DocumentApp, PropertiesService } = env.sandbox;
  const ss = SpreadsheetApp.create('Central Ledger');
  SpreadsheetApp._registry.set(ss.getId(), ss);
  const props = PropertiesService.getScriptProperties();
  props.setProperties({ SETUP_COMPLETE: 'true', CENTRAL_LEDGER_SS_ID: ss.getId(), ADMIN_SS_ID: ss.getId(), TEACHER_EMAIL: 'pat@example.invalid', TEACHER_NAME: 'Pat Example' });

  const lib = loadGasFiles(files('central-ledger'), LIBRARY);
  lib.sandbox.SpreadsheetApp.getActiveSpreadsheet = () => null;
  lib.sandbox.SpreadsheetApp.openById = (id) => SpreadsheetApp.openById(id);
  const known = { CENTRAL_LEDGER_SS_ID: ss.getId() };
  lib.sandbox.INSTALL_VALUES = Object.fromEntries(LEDGER_VALUES.filter((k) => known[k]).map((k) => [k, known[k]]));
  if (noFiles) ['CompetencyRegistry', 'CompetencyRubrics', 'PacingGuide_CAS_Context'].forEach((n) => { lib.sandbox.HtmlService._files[n] = null; });
  env.sandbox.CentralLedger = lib.exported;

  const doc = DocumentApp.create('CAS - Unified Manual'), ui = SpreadsheetApp.getUi(), asked = [];
  ui.prompt = (title, text) => { asked.push(title + '\n' + text);
    return { getSelectedButton: () => 'OK', getResponseText: () => (/^Your Course Names/.test(title) ? courses : schedule) || '' }; };
  DocumentApp.getUi = () => ui;
  DocumentApp.getActiveDocument = () => doc;
  const said = (title) => ui._calls.filter((c) => String(c.title).includes(title)).map((c) => c.message);
  return Object.assign(env, { ss, props, asked, said, rows: (t) => (ss.getSheetByName(t) ? ss.getSheetByName(t).getLastRow() - 1 : -1) });
}
const MARKETING = 'Sports Entertainment and Event Marketing';

test('a new install: both phases finish, with the Ledger\'s importers run as a library', () => {
  const w = world({ courses: MARKETING, schedule: '1:DAILY:' + MARKETING });
  w.exported.runModule2Setup();
  assert.deepEqual(w.said('Import Failed').concat(w.said('Setup Error')), []);
  assert.equal(w.props.getProperty('M2_REGISTRY_IMPORTED'), 'true');
  assert.equal(w.rows('CompetencyRegistry'), 322);
  // The names it offers are the ones the data uses, so a course typed as written is found.
  const offered = w.asked[0].match(/• (.+)/g).map((l) => l.slice(2));
  const reg = w.ss.getSheetByName('CompetencyRegistry').getDataRange().getValues();
  assert.deepEqual(offered.slice().sort(), [...new Set(reg.slice(1).map((r) => r[reg[0].indexOf('subject')]))].sort());
  assert.deepEqual(w.said('No Competencies for a Course Yet'), []);

  w.exported.runModule2WarmUps();
  assert.equal(w.props.getProperty('M2_SETUP_COMPLETE'), 'true', JSON.stringify(w.sandbox.SpreadsheetApp.getUi()._calls.slice(-1)));
  assert.equal(w.rows('PacingGuide'), 20);
  assert.equal(w.rows('CompetencyRubrics'), 322);
  assert.equal(w.rows('ClassSchedule'), 1);
  assert.match(w.said('Phase B Complete')[0], /✓ Pacing guide imported\n✓ Competency rubrics imported/);
});

test('another course: it is told its name is fine and where to start the course, and the schedule keeps the name', () => {
  const w = world({ courses: 'Finance 8120', schedule: '1:DAILY:Finance 8120' });
  w.exported.runModule2Setup();
  const alert = w.said('No Competencies for a Course Yet');
  assert.equal(alert.length, 1);
  assert.match(alert[0], /• Finance 8120\n[\s\S]*Is it another course\? Keep your name\. Setup is fine: start the course from the Teacher Dashboard/);
  w.exported.runModule2WarmUps();
  assert.equal(w.ss.getSheetByName('ClassSchedule').getDataRange().getValues()[1][3], 'Finance 8120');
  // Run again: it offers the name given, not the courses every Ledger holds.
  const prompts = w.asked.length;
  w.exported.runModule2Setup();
  assert.equal(w.asked.length, prompts, 'nothing typed again');
  assert.match(w.said('Courses Found in Configuration')[0], /• Finance 8120\n/);
  assert.equal(w.props.getProperty('M2_COURSES'), 'Finance 8120');
});

test('a push without the course files: neither phase says an import worked', () => {
  const w = world({ courses: MARKETING, schedule: '1:DAILY:' + MARKETING, noFiles: true });
  w.exported.runModule2Setup();
  assert.equal(w.props.getProperty('M2_REGISTRY_IMPORTED'), 'false');
  assert.match(w.said('Import Verification Failed')[0], /Push it again \(kos push\)/);
  w.props.setProperty('M2_REGISTRY_IMPORTED', 'true'); // past the gate, to the other two
  w.exported.runModule2WarmUps();
  assert.match(w.said('Pacing Guide Import Failed')[0], /The PacingGuide tab is still empty\. .*push it again \(kos push\)/);
  assert.match(w.said('Competency Rubrics Import Failed')[0], /The CompetencyRubrics tab is still empty/);
  assert.match(w.said('Phase B Complete')[0], /⚠ Pacing guide pending[\s\S]*⚠ Rubrics pending/);
});
