'use strict';
// A student edits their own work file but can't share it on
// (cas-ccps/scripts/68_LessonParts.js, shareWorkWithStudent_). The nightly
// step for files made earlier is in lesson-rollout.test.js.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadGasFiles, FakeDriveFile } = require('../harness/gas-sandbox');

const DIR = path.join(__dirname, '..', '..', 'cas-ccps', 'scripts');
const FILES = ['00_SharedConfig.js', '68_LessonParts.js'].map((f) => path.join(DIR, f));
const STUDENT = '1234567@ccpsnet.net';
const load = () => loadGasFiles(FILES, ['shareWorkWithStudent_', 'stopResharing_']);
const file = (type) => new FakeDriveFile('f-1', 'work', 'application/vnd.google-apps.' + type);

test('a doc, deck or sheet: the student edits it, and an editor can no longer share it', () => {
  const { exported } = load();
  ['document', 'presentation', 'spreadsheet'].forEach((type) => {
    const f = file(type);
    assert.equal(f.isShareableByEditors(), true, 'Drive\'s default');
    let offBeforeShare = false;
    const add = f.addEditor.bind(f);
    f.addEditor = (who) => { offBeforeShare = !f.isShareableByEditors(); return add(who); };
    exported.shareWorkWithStudent_(f, STUDENT);
    assert.equal(f._access(STUDENT), 'editor');
    assert.equal(f.isShareableByEditors(), false, type);
    assert.equal(offBeforeShare, true, 'off before the student has the file');
  });
});

test('a form keeps its sharing: a survey is sent to people who answer it', () => {
  const { exported } = load();
  const f = file('form');
  exported.shareWorkWithStudent_(f, STUDENT);
  assert.equal(f._access(STUDENT), 'editor');
  assert.equal(f.isShareableByEditors(), true);
  assert.equal(exported.stopResharing_(f), false);
});

test('a setting that fails never keeps the file from the student, and the log names nobody', () => {
  const { exported, sandbox } = load();
  const logged = [];
  sandbox.Logger.log = (m) => logged.push(String(m));
  const f = file('document');
  f.setShareableByEditors = () => { throw new Error('Service error: Drive'); };
  exported.shareWorkWithStudent_(f, STUDENT);
  assert.equal(f._access(STUDENT), 'editor');
  assert.equal(logged.length, 1);
  assert.doesNotMatch(logged[0], /1234567|f-1/);
});

test('a share that fails throws, as the callers count on', () => {
  const { exported } = load();
  const f = file('document');
  f.addEditor = () => { throw new Error('Invalid email'); };
  assert.throws(() => exported.shareWorkWithStudent_(f, STUDENT), /Invalid email/);
});

// A new share that skips the helper would let that student share the file on.
test('nothing else in cas-ccps gives edit access directly', () => {
  const allowed = {
    '02_Form1_IntakeAndWorkspaceGenerator.js': 1, // shareWithoutEmail_: the teacher, on a form
    '68_LessonParts.js': 1, // the helper
  };
  const found = {};
  fs.readdirSync(DIR).filter((n) => n.endsWith('.js')).forEach((n) => {
    const code = fs.readFileSync(path.join(DIR, n), 'utf8').split('\n').filter((l) => !l.trim().startsWith('//'));
    const hits = code.filter((l) => /\.addEditors?\(/.test(l)).length;
    if (hits) found[n] = hits;
  });
  assert.deepEqual(found, allowed);
});
