'use strict';
// 16_UnifiedManualSetup.js, the setup guide's step 2, run whole. Pins what it
// leaves the person to read: one next step (the guide's step 3) with the line
// to paste, that the line is one run.js --bind takes, and none of the steps
// the guide's commands already do (pasting scripts, making the student
// template, copying the document, a trigger on a sheet with no code).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const ROOT = path.join(__dirname, '..', '..');
const PROJECT = require('../../tools/gas-lint/project-map.json')['cas-ccps:unified-manual'];
const FILES = PROJECT.files.map((f) => path.join(ROOT, f));
const link = (id) => 'https://docs.google.com/spreadsheets/d/' + id + '/edit';

// A new account: no Script Properties. Prompts answer in the wizard's order.
function world(answers) {
  const env = loadGasFiles(FILES, ['runSetupWizard', 'onOpen', 'openRubricForm', 'wizardBindLine_']);
  const { sandbox } = env, { SpreadsheetApp, DriveApp, DocumentApp } = sandbox;
  const doc = DocumentApp.create('CAS - Unified Manual'), ui = SpreadsheetApp.getUi(), menus = [];
  const asked = answers || ['admin@example.invalid', 'Example High', 'Pat Example', 'pat@example.invalid', 'Marketing'];
  ui.prompt = (title) => ({ title, getSelectedButton: () => 'OK', getResponseText: () => asked.shift() || '' });
  ui.createMenu = () => { const m = { addItem: (label, fn) => { menus.push([label, fn]); return m; }, addSeparator: () => m, addToUi: () => m }; return m; };
  DocumentApp.getUi = () => ui;
  DocumentApp.getActiveDocument = () => doc;
  // Sheets live in Drive: a file per spreadsheet, and a copy is one with the same tabs.
  const file = (id, name) => ({ getId: () => id, moveTo() { return this; }, getName: () => name,
    makeCopy: (title) => {
      const copy = SpreadsheetApp.create(title);
      SpreadsheetApp.openById(id).getSheets().forEach((s) => { if (!copy.getSheetByName(s.getName())) copy.insertSheet(s.getName()); });
      return file(copy.getId(), title);
    } });
  const realFile = DriveApp.getFileById.bind(DriveApp), forms = new Map();
  DriveApp.getFileById = (id) => (SpreadsheetApp._registry.has(id) || forms.has(id) ? file(id, 'file') : realFile(id));
  // A folder made inside another is found by its ID too, as in Drive.
  const find = (f, id) => (f.id === id ? f : f.children.map((c) => find(c, id)).find(Boolean));
  DriveApp.getFolderById = (id) => {
    const f = find(DriveApp.getRootFolder(), id);
    if (!f) throw new Error('Folder not found: ' + id);
    f.getUrl = () => 'https://drive.google.com/drive/folders/' + id;
    return f;
  };
  const chain = () => new Proxy({}, { get: (t, k) => (k === 'then' ? undefined : () => chain()) });
  sandbox.FormApp.DestinationType = { SPREADSHEET: 'SPREADSHEET' };
  sandbox.FormApp.create = () => {
    const form = { getId: () => 'form1', getPublishedUrl: () => 'https://docs.google.com/forms/d/e/form1/viewform' };
    ['setDescription', 'setCollectEmail', 'setDestination'].forEach((k) => { form[k] = () => form; });
    ['addTextItem', 'addParagraphTextItem', 'addMultipleChoiceItem'].forEach((k) => { form[k] = chain; });
    forms.set('form1', form);
    return form;
  };
  sandbox.FormApp.openById = (id) => { if (!forms.has(id)) throw new Error('no form ' + id); return forms.get(id); };
  const props = sandbox.PropertiesService.getScriptProperties();
  return Object.assign(env, { doc, ui, menus, props, text: () => doc.getBody().getText() });
}

const lastPage = (text) => text.slice(text.lastIndexOf('⚙️ Your Teacher Setup Details'));

test('the wizard ends on one next step: the guide, step 3, with this install\'s line to paste', () => {
  const w = world();
  w.exported.runSetupWizard();
  assert.equal(w.props.getProperty('SETUP_COMPLETE'), 'true', JSON.stringify(w.ui._calls.slice(-1)));
  const ledger = w.props.getProperty('CENTRAL_LEDGER_SS_ID'), rubric = w.props.getProperty('MASTER_RUBRIC_RESPONSE_SS_ID');
  assert.ok(ledger && rubric && ledger !== rubric);
  const page = lastPage(w.text());
  assert.ok(page.includes('\nkos bind central-ledger=' + link(ledger) + ' rubric-response-sheet=' + link(rubric) + '\n'));
  assert.match(page, /What to do next\nGo back to the setup guide and carry on from step 3\./);
  assert.ok(page.indexOf('What to do next') < page.indexOf('Your Forms'), 'before what it made');
  const done = w.ui._calls[w.ui._calls.length - 1];
  assert.match(done.message, /Setup isn't finished: this was step 2 of the setup guide\. Go back to the guide and carry on from step 3/);
});

test('nothing it writes repeats, or contradicts, what the guide\'s commands do', () => {
  const w = world();
  w.exported.runSetupWizard();
  const said = [w.text()].concat(w.ui._calls.map((c) => c.title + '\n' + c.message));
  w.sandbox.SpreadsheetApp._registry.forEach((ss) => ss.getSheets().forEach((s) => {
    assert.notEqual(s.getName(), 'SETUP INSTRUCTIONS', 'no second set of steps on ' + ss.getName());
    said.push(s.getDataRange().getValues().map((r) => r.join('\n')).join('\n'));
  }));
  const all = said.join('\n');
  assert.doesNotMatch(all, /ADMIN ACTION REQUIRED|Bind scripts|Scripts to bind|script files|Add Trigger|onTeacherRubricSubmit|one copy of THIS|Distribute|Create a new blank/i);
  assert.doesNotMatch(all, /\b\d\d_[A-Z]\w+\.js\b/, 'no script to paste is named');
  assert.match(all, /nothing to paste by hand, and no other document to make or copy/);
  assert.match(all, /Rubric Upload Form \(optional\)\nYou don't need this\./);
});

test('the line it gives is one the bind command takes', () => {
  const run = fs.readFileSync(path.join(ROOT, 'tools/clasp-sync/run.js'), 'utf8');
  const w = world();
  w.exported.runSetupWizard();
  const parts = w.exported.wizardBindLine_().split(' ');
  assert.deepEqual(parts.slice(0, 2), ['kos', 'bind']);
  const given = parts.slice(2).map((p) => /^([a-z-]+)=(\S+)$/.exec(p));
  given.forEach((m) => assert.ok(run.includes("'" + m[1] + "': { title: "), m[1] + ' is a project --bind knows'));
  // Every project --bind waits on the wizard for, less the optional sentinel.
  const waits = [...run.matchAll(/'([a-z-]+)': \{ title: '[^']*', wizard:/g)].map((m) => m[1]).filter((p) => p !== 'family-sentinel');
  assert.deepEqual(given.map((m) => m[1]).sort(), waits.sort());
  const guide = fs.readFileSync(path.join(ROOT, 'cas-ccps/docs/SETUP_GUIDE.md'), 'utf8');
  const step3 = guide.slice(guide.indexOf('## Step 3'), guide.indexOf('## Step 4'));
  given.forEach((m) => assert.ok(step3.includes(m[1] + '='), 'the guide\'s step 3 asks for ' + m[1]));
});

test('run again: it finds what it made, and the page says a working install needs nothing more', () => {
  const w = world();
  w.exported.runSetupWizard();
  const ledger = w.props.getProperty('CENTRAL_LEDGER_SS_ID'), made = w.sandbox.SpreadsheetApp._registry.size;
  const ui = w.ui, again = ['Pat Example', 'pat@example.invalid', 'Marketing'];
  ui.prompt = () => ({ getSelectedButton: () => 'OK', getResponseText: () => again.shift() || '' });
  w.exported.runSetupWizard();
  assert.equal(w.sandbox.SpreadsheetApp._registry.size, made, 'no second set of files');
  assert.equal(w.props.getProperty('CENTRAL_LEDGER_SS_ID'), ledger);
  assert.match(lastPage(w.text()), /on an install that already works\? Then there is nothing more to do\./);
});

test('the menu after setup doesn\'t offer the upload form as the way to make an assignment', () => {
  const w = world();
  w.exported.runSetupWizard();
  w.exported.onOpen();
  assert.deepEqual(w.menus.filter((m) => m[1] === 'openRubricForm').map((m) => m[0]), ['📝 Rubric Upload Form (optional)']);
  w.exported.openRubricForm();
  assert.match(w.ui._calls[w.ui._calls.length - 1].message, /does nothing until its flow is built; write lessons in the Teacher Dashboard's 📅 Lessons\.\n\nhttps:/);
});

test('the setup guide and checklist ask for the student template\'s ID, which the wizard leaves blank', () => {
  const w = world();
  w.exported.runSetupWizard();
  assert.equal(w.props.getProperty('MASTER_STUDENT_TEMPLATE_ID'), '');
  const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
  const guide = read('cas-ccps/docs/SETUP_GUIDE.md');
  assert.match(guide.slice(guide.indexOf('## Step 4'), guide.indexOf('## Step 5')), /`MASTER_STUDENT_TEMPLATE_ID`/);
  assert.match(read('cas-ccps/scripts/35_FlowPreflightAndCanary.js'), /\{ step: 4, key: "MASTER_STUDENT_TEMPLATE_ID"/);
});
