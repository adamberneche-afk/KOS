'use strict';
// Student-data access policy, rule 2 (only the student edits, and only
// before submission) and rule 3 (feedback comes from the assigning
// teacher): cas-ccps/scripts/04_Form2_TurnInGate.js's _lockDocAfterSubmission_(),
// and the retired Turn-In Form's dispatcher path (P0-04).

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles, makeDriveAdvancedMock } = require('../harness/gas-sandbox');

const S = (f) => path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', f);

function fileWith(sandbox, perms) {
  const doc = sandbox.DocumentApp.create('Unit 1 — Alice');
  const file = sandbox.DriveApp.getFileById(doc.getId());
  (perms.editors || []).forEach((e) => file.addEditor(e));
  (perms.commenters || []).forEach((e) => file.addCommenter(e));
  return file;
}

test('_lockDocAfterSubmission_: a student Drive won\'t make a viewer is reported and still opens their work', () => {
  const Drive = makeDriveAdvancedMock({ failUpdate: (email) => email === '1234567@ccpsnet.net' && 'Rate limit exceeded: sharing' });
  const { exported, sandbox } = loadGasFiles([S('00_SharedConfig.js'), S('04_Form2_TurnInGate.js'), S('02_Form1_IntakeAndWorkspaceGenerator.js')], ['_lockDocAfterSubmission_'], { Drive });
  const file = fileWith(sandbox, { editors: ['1234567@ccpsnet.net', '2345678@ccpsnet.net'] });
  const res = exported._lockDocAfterSubmission_(file.getId(), 'teacher@ccpsnet.net');
  assert.deepEqual(JSON.parse(JSON.stringify(res)), { locked: ['2345678@ccpsnet.net'], failed: [{ email: '1234567@ccpsnet.net', error: 'Rate limit exceeded: sharing' }] });
  assert.equal(file._access('1234567@ccpsnet.net'), 'editor');
});

test('lowerFileRole_: finds the person past the first page of a long sharing list; someone not on it is an error', () => {
  const Drive = makeDriveAdvancedMock();
  const { exported, sandbox } = loadGasFiles([S('00_SharedConfig.js'), S('02_Form1_IntakeAndWorkspaceGenerator.js')], ['lowerFileRole_'], { Drive });
  const file = fileWith(sandbox, { editors: Array.from({ length: 250 }, (_, i) => 'e' + i + '@ccpsnet.net') });
  exported.lowerFileRole_(file, 'E240@ccpsnet.net', 'reader');
  assert.equal(file._access('e240@ccpsnet.net'), 'viewer');
  assert.equal(file.getEditors().length, 249);
  assert.throws(() => exported.lowerFileRole_(file, 'nobody@ccpsnet.net', 'reader'), /aren't on the file's own sharing list/);
});

test('_lockDocAfterSubmission_: every editor becomes a viewer, the assigning teacher a commenter', () => {
  const { exported, sandbox } = loadGasFiles([S('00_SharedConfig.js'), S('04_Form2_TurnInGate.js'), S('02_Form1_IntakeAndWorkspaceGenerator.js')], ['_lockDocAfterSubmission_'], { Drive: makeDriveAdvancedMock() });
  const file = fileWith(sandbox, { editors: ['1234567@ccpsnet.net', 'Teacher@ccpsnet.net'] });

  const res = exported._lockDocAfterSubmission_(file.getId(), 'teacher@ccpsnet.net');

  assert.deepEqual(res.failed, []);
  assert.equal(file._access('1234567@ccpsnet.net'), 'viewer');
  assert.equal(file._access('teacher@ccpsnet.net'), 'commenter');
  assert.equal(file.getEditors().length, 0, 'no one edits a submitted doc');
});

test('_lockDocAfterSubmission_: an unopenable file is reported, never thrown', () => {
  const { exported } = loadGasFiles([S('00_SharedConfig.js'), S('04_Form2_TurnInGate.js'), S('02_Form1_IntakeAndWorkspaceGenerator.js')], ['_lockDocAfterSubmission_']);
  const res = exported._lockDocAfterSubmission_('no-such-file', 'teacher@ccpsnet.net');
  assert.equal(res.failed.length, 1);
});

// P0-04 retired the Turn-In Form; the intake form followed on 2026-12-13
// (no one used it; the Canvas roster import enrolls students). The Ledger
// project keeps no form-submit handler: _lockDocAfterSubmission_ above stays
// for 25's warm-ups.
test('the central-ledger project has no form-submit handler left', () => {
  // The whole central-ledger project, as GAS loads it.
  const files = require('../../tools/gas-lint/project-map.json')['cas-ccps:central-ledger'].files
    .map((f) => path.join(__dirname, '..', '..', f));
  const { sandbox } = loadGasFiles(files, []);
  ['onTurnInSubmit', 'dispatchFormSubmit', 'onFormSubmit_Intake', 'installFormSubmitTrigger']
    .forEach((fn) => assert.equal(typeof sandbox[fn], 'undefined', fn + ' is gone'));
});

test('the setup wizard no longer creates or advertises a Turn-In Form or a Student Registration form', () => {
  const src = require('fs').readFileSync(S('16_UnifiedManualSetup.js'), 'utf8');
  assert.doesNotMatch(src, /Assignment Turn-In"/, 'no form is created');
  assert.doesNotMatch(src, /TURNIN_FORM_URL\s*:|turninFormUrl\s*:|Turn-In Form",|Turn-In Form:\\n/,
    'no property, summary link or alert line points at one');
  assert.doesNotMatch(src, /Student Registration|INTAKE_FORM_URL|intakeForm|openIntakeForm/,
    'no intake form, property, menu item or summary line');
});

test('shared config no longer carries Turn-In Form fields', () => {
  const src = require('fs').readFileSync(S('00_SharedConfig.js'), 'utf8');
  assert.doesNotMatch(src, /turninFormUrl|turninResponseSsId|TURNIN_FORM_URL|TURNIN_RESPONSE_SS_ID/);
});
