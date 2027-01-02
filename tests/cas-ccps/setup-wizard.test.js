'use strict';
// 16_UnifiedManualSetup.js, the setup guide's step 2, run whole. Pins what it
// leaves the person to read: one next step (the guide's step 3) with its two
// commands and nothing to copy, that run.js --bind finds the wizard's files in
// what it wrote, and none of the steps the guide's commands already do (pasting
// scripts, making the student template, copying the document, a trigger on a
// sheet with no code).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const ROOT = path.join(__dirname, '..', '..');
const PROJECT = require('../../tools/gas-lint/project-map.json')['cas-ccps:unified-manual'];
const FILES = PROJECT.files.map((f) => path.join(ROOT, f));
const { idsInManual, wizardFinished, WIZARD_FILES } = require('../../tools/clasp-sync/install-files.js');

// A new account: no Script Properties. Prompts answer in the wizard's order.
function world(answers) {
  const env = loadGasFiles(FILES, ['runSetupWizard', 'onOpen', 'openRubricForm', 'openTeacherDashboard']);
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

test('the wizard ends on one next step: back to the setup window, or by hand the guide\'s step 3; nothing to copy', () => {
  const w = world();
  w.exported.runSetupWizard();
  assert.equal(w.props.getProperty('SETUP_COMPLETE'), 'true', JSON.stringify(w.ui._calls.slice(-1)));
  const ledger = w.props.getProperty('CENTRAL_LEDGER_SS_ID'), rubric = w.props.getProperty('MASTER_RUBRIC_RESPONSE_SS_ID');
  assert.ok(ledger && rubric && ledger !== rubric);
  const page = lastPage(w.text());
  assert.ok(page.includes('\nkos bind\nkos push\n'), page);
  assert.doesNotMatch(w.text(), /central-ledger=|copy this/i, 'no line to paste');
  assert.match(page, /What to do next\nGo back to the KOS setup window: it carries on by itself\. If you closed it, double-click Set up KOS/);
  assert.match(page, /Setting up by hand\? Carry on from step 3 of the setup guide/);
  assert.ok(page.indexOf('What to do next') < page.indexOf('Your Forms'), 'before what it made');
  const done = w.ui._calls[w.ui._calls.length - 1];
  assert.match(done.message, /Setup isn't finished\. Click OK, then go back to the KOS setup window: it carries on by itself\.[\s\S]*Setting up by hand\? This was step 2/);
});

test('it sets up the Manual\'s own 6-hour report, once there is a Ledger to report to', () => {
  const w = world();
  const jobs = () => w.sandbox.ScriptApp.getProjectTriggers().map((t) => t.getHandlerFunction());
  const ask = w.ui.alert;
  w.ui.alert = () => 'CANCEL';
  w.exported.runSetupWizard();
  assert.deepEqual([w.props.getProperty('CENTRAL_LEDGER_SS_ID'), jobs()], [null, []], 'cancelled at the first question');
  w.ui.alert = ask;
  w.exported.runSetupWizard();
  assert.deepEqual(jobs(), ['reportDeployVersion']);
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

test('kos setup sees the wizard\'s last page, and not the one it writes before the teacher\'s questions', async () => {
  const finished = (w) => wizardFinished({ exportText: async () => w.text() }, 'DOC');
  const early = world(['admin@example.invalid', 'Example High']); // no name given: teacher setup stops
  early.exported.runSetupWizard();
  assert.match(early.text(), /Admin Setup Details/);
  assert.equal(early.props.getProperty('SETUP_COMPLETE'), null);
  assert.equal(await finished(early), false);
  const half = early.sandbox.SpreadsheetApp.openById(early.props.getProperty('CENTRAL_LEDGER_SS_ID'));
  assert.ok(half.getSheetByName('_CONFIG'), 'its Ledger is set up as far as the wizard got');
  const w = world();
  w.exported.runSetupWizard();
  assert.equal(await finished(w), true);
});

test('all its work is done before that page: a closing box nobody clicks leaves nothing out', async () => {
  const w = world();
  const ledgerHas = () => !!w.sandbox.SpreadsheetApp.openById(w.props.getProperty('CENTRAL_LEDGER_SS_ID')).getSheetByName('_CONFIG');
  const seen = {};
  const newTrigger = w.sandbox.ScriptApp.newTrigger.bind(w.sandbox.ScriptApp);
  w.sandbox.ScriptApp.newTrigger = (fn) => { seen.job = [ledgerHas(), /Teacher Folder ID:/.test(w.text())]; return newTrigger(fn); };
  const alert = w.ui.alert.bind(w.ui);
  w.ui.alert = (title, ...rest) => {
    if (/The Wizard Is Done/.test(title)) seen.box = [ledgerHas(), w.sandbox.ScriptApp.getProjectTriggers().length];
    return alert(title, ...rest);
  };
  w.exported.runSetupWizard();
  assert.deepEqual(seen, { job: [true, false], box: [true, 1] }, '_CONFIG, then the report, then the page');
});

test('run.js --bind finds the wizard\'s files in what the wizard wrote, the last run\'s when there are two', () => {
  const w = world();
  // Sheets with IDs as long as Drive's.
  const make = w.sandbox.SpreadsheetApp.create.bind(w.sandbox.SpreadsheetApp), reg = w.sandbox.SpreadsheetApp._registry;
  w.sandbox.SpreadsheetApp.create = (name) => {
    const ss = make(name), id = 'SHEETxxxxxxxxxxxxxxxx' + (reg.size + 1);
    reg.delete(ss.getId());
    ss.getId = () => id;
    reg.set(id, ss);
    return ss;
  };
  w.exported.runSetupWizard();
  assert.equal(w.props.getProperty('SETUP_COMPLETE'), 'true', JSON.stringify(w.ui._calls.slice(-1)));
  const want = { 'central-ledger': w.props.getProperty('CENTRAL_LEDGER_SS_ID'), 'rubric-response-sheet': w.props.getProperty('MASTER_RUBRIC_RESPONSE_SS_ID') };
  assert.match(want['central-ledger'], /^SHEETx/);
  assert.deepEqual(idsInManual(w.text()), want, 'not the teacher page\'s own "Rubric Response SS ID"');
  assert.deepEqual(idsInManual(w.text().replace(/\n/g, '\r\n')), want, 'as Drive exports a Doc');
  assert.deepEqual(idsInManual('Central Ledger SS ID:  OLDxxxxxxxxxxxxxxxxxxxx\n' + w.text()), want);
  assert.deepEqual(idsInManual('Central Ledger SS ID:  —\n'), {}, 'nothing made');
  // The names it falls back to are the names the wizard gives.
  const names = [...reg.values()].filter((ss) => Object.values(want).includes(ss.getId())).map((ss) => ss.getName());
  Object.values(WIZARD_FILES).forEach((f) => {
    assert.equal(names.filter((n) => n.endsWith(f.title)).length, 1, f.title + ' in ' + names.join(' | '));
    assert.ok(f.title.includes(f.words));
  });
  // Every project --bind waits on the wizard for is one this finds.
  const run = fs.readFileSync(path.join(ROOT, 'tools/clasp-sync/run.js'), 'utf8');
  const waits = [...run.matchAll(/'([a-z-]+)': \{ title: '[^']*', wizard: '[^']*', found: true/g)].map((m) => m[1]);
  assert.deepEqual(waits.sort(), Object.keys(WIZARD_FILES).sort());
});

test('its dashboard link: the address the push built in, a Script Property first, else how to get one', () => {
  const w = world();
  w.exported.runSetupWizard();
  const said = (fn) => { w.exported[fn](); return w.ui._calls[w.ui._calls.length - 1].message; };
  const fn = 'openTeacherDashboard';
  assert.match(said(fn), /There is no saved address yet\. The setup guide's step 3 makes it: run kos push/);
  w.sandbox.INSTALL_VALUES = { TEACHER_DASHBOARD_URL: 'https://built.example/exec' };
  assert.match(said(fn), /https:\/\/built\.example\/exec/);
  w.props.setProperty('TEACHER_DASHBOARD_URL', 'https://typed.example/exec');
  assert.match(said(fn), /https:\/\/typed\.example\/exec/);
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

test('the setup guide and checklist name the student template\'s ID, which the wizard leaves blank and run.js builds in', () => {
  const w = world();
  w.exported.runSetupWizard();
  assert.equal(w.props.getProperty('MASTER_STUDENT_TEMPLATE_ID'), '');
  const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
  const guide = read('cas-ccps/docs/SETUP_GUIDE.md');
  assert.match(guide.slice(guide.indexOf('## Step 4'), guide.indexOf('## Step 5')), /`MASTER_STUDENT_TEMPLATE_ID`/);
  assert.match(read('cas-ccps/scripts/35_FlowPreflightAndCanary.js'), /\{ step: 4, key: "MASTER_STUDENT_TEMPLATE_ID", fix: "kos push builds it in/);
});
