'use strict';
// cas-ccps/scripts/68b_WorkTemplates.js: the blank template each Form,
// Slides or Sheet part needs. Preview names every such part and whether its
// template is set and opens as the right type, and changes nothing; make
// creates a blank file of the part's type only where none is set and adds
// its _CONFIG row; a set key (a Script Property or a _CONFIG row) is never
// replaced, even when its file is wrong; a failure writes no row; a second
// run makes nothing; no file ID reaches the log.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles, FakeDriveFile } = require('../harness/gas-sandbox');

const ROOT = path.join(__dirname, '..', '..');
const PROJECT = require('../../tools/gas-lint/project-map.json')['cas-ccps:central-ledger'];
const FILES = PROJECT.files.map((f) => path.join(ROOT, f));
const EXPOSE = ['previewWorkTemplates', 'makeMissingWorkTemplates', 'workTemplateParts_'];

const FORM = 'WORK_TEMPLATE_8177_MARKET_RESEARCH_SURVEY_DESIGN_P2';
const DECK = 'WORK_TEMPLATE_8177_PRODUCT_PITCH_FINANCIAL_ANALYSIS_P6';
const SHEET = 'WORK_TEMPLATE_8177_THE_BACK_ROOM_P2';
const MIME = {
  form: 'application/vnd.google-apps.form',
  slides: 'application/vnd.google-apps.presentation',
  sheet: 'application/vnd.google-apps.spreadsheet',
  doc: 'application/vnd.google-apps.document',
};

// The Ledger with these _CONFIG rows, and Drive, Slides and Sheets fakes that
// register what they make. opts.formFails: FormApp.create throws that message.
function setup(rows, opts = {}) {
  const made = [];
  let n = 0;
  let driveApp = null;
  const register = (name, mime) => {
    const f = new FakeDriveFile('made-' + (++n), name, mime);
    driveApp._registerFile(f);
    made.push(f);
    return f;
  };
  const forms = [];
  const globals = {
    SlidesApp: { create: (title) => { const f = register(title, MIME.slides); return { getId: () => f.getId() }; } },
    FormApp: {
      create: (title) => {
        if (opts.formFails) throw new Error(opts.formFails);
        const f = register(title, MIME.form);
        const form = { collectEmail: true, getId: () => f.getId(), setCollectEmail(v) { this.collectEmail = v; return this; } };
        forms.push(form);
        return form;
      },
    },
  };
  const env = loadGasFiles(FILES, EXPOSE, globals);
  driveApp = env.sandbox.DriveApp;
  const ss = env.sandbox.SpreadsheetApp.create('Central Ledger');
  const props = env.sandbox.PropertiesService.getScriptProperties();
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  const tab = ss.insertSheet('_CONFIG');
  tab.appendRow(['Key', 'Value']);
  rows.forEach((r) => tab.appendRow(r));
  // A new sheet is a Drive file too.
  const createSheet = env.sandbox.SpreadsheetApp.create.bind(env.sandbox.SpreadsheetApp);
  env.sandbox.SpreadsheetApp.create = (name) => {
    const s = createSheet(name);
    const f = new FakeDriveFile(s.getId(), name, MIME.sheet);
    driveApp._registerFile(f);
    made.push(f);
    return s;
  };
  const logged = [];
  env.sandbox.Logger.log = (m) => logged.push(String(m));
  const file = (id, mime) => { const f = new FakeDriveFile(id, 'existing', mime); driveApp._registerFile(f); return f; };
  const configRows = () => tab.getDataRange().getValues().slice(1).filter((r) => r[0]);
  return { x: env.exported, props, made, logged, file, configRows, forms };
}

test('the parts that need a template are PARTS.json\'s form, slides and sheet parts', () => {
  const parts = setup([]).x.workTemplateParts_();
  assert.deepEqual(parts.map((p) => [p.templateKey, p.type]).sort(),
    [[FORM, 'form'], [DECK, 'slides'], [SHEET, 'sheet']].sort());
  parts.forEach((p) => assert.doesNotMatch(p.lessonName, / — Part /));
});

test('preview names each part\'s state and changes nothing', () => {
  const t = setup([[FORM, 'form-id'], [DECK, 'a-doc-id']]);
  t.file('form-id', MIME.form);
  t.file('a-doc-id', MIME.doc);
  const before = t.configRows().length;
  const r = t.x.previewWorkTemplates();
  const by = Object.fromEntries(r.rows.map((x) => [x.templateKey, x]));
  assert.equal(by[FORM].state, 'OK');
  assert.equal(by[FORM].where, '_CONFIG');
  assert.equal(by[DECK].state, 'WRONG_TYPE');
  assert.equal(by[SHEET].state, 'UNSET');
  assert.deepEqual([r.parts, r.ok, r.unset, r.problems], [3, 1, 1, 1]);
  assert.equal(t.made.length, 0);
  assert.equal(t.configRows().length, before);
  assert.doesNotMatch(t.logged.join('\n'), /form-id|a-doc-id/, 'no file ID in the log');
});

test('a missing or trashed file is named, and a Script Property counts as set', () => {
  const t = setup([[FORM, 'gone-id']]);
  t.file('trashed-id', MIME.slides).setTrashed(true);
  t.props.setProperty(DECK, 'trashed-id');
  t.file('prop-sheet', MIME.sheet);
  t.props.setProperty(SHEET, 'prop-sheet');
  const by = Object.fromEntries(t.x.previewWorkTemplates().rows.map((x) => [x.templateKey, x]));
  assert.equal(by[FORM].state, 'MISSING');
  assert.equal(by[DECK].state, 'TRASHED');
  assert.deepEqual([by[SHEET].state, by[SHEET].where], ['OK', 'Script Property']);
});

test('make creates a blank file of each unset part\'s type and adds its _CONFIG row', () => {
  const t = setup([]);
  const r = t.x.makeMissingWorkTemplates();
  assert.deepEqual(r.made.slice().sort(), [FORM, DECK, SHEET].sort());
  assert.deepEqual([r.skipped, r.failed.length], [0, 0]);
  const rows = Object.fromEntries(t.configRows());
  const mimeOf = (id) => t.made.find((f) => f.getId() === id).getMimeType();
  assert.equal(mimeOf(rows[FORM]), MIME.form);
  assert.equal(mimeOf(rows[DECK]), MIME.slides);
  assert.equal(mimeOf(rows[SHEET]), MIME.sheet);
  const deck = t.made.find((f) => f.getId() === rows[DECK]);
  assert.equal(deck.getName(), "The Venue Buyer's Product Pitch — your deck");
  assert.match(deck.getDescription(), /^CAS template for 8177-product-pitch-financial-analysis-P6\. Blank on purpose/);
  assert.match(t.made.find((f) => f.getId() === rows[FORM]).getDescription(), /email collection off/);
  assert.deepEqual(t.forms.map((f) => f.collectEmail), [false], 'the form made with FormApp, email collection off');
  // Now every part previews as set and right.
  const p = t.x.previewWorkTemplates();
  assert.deepEqual([p.ok, p.unset, p.problems], [3, 0, 0]);
  assert.doesNotMatch(t.logged.join('\n'), /made-\d/, 'no file ID in the log');
});

test('a set key is never replaced, even when its file is wrong; a second run makes nothing', () => {
  const t = setup([[DECK, 'a-doc-id']]);
  t.file('a-doc-id', MIME.doc);
  t.file('prop-form', MIME.form);
  t.props.setProperty(FORM, 'prop-form');
  const r = t.x.makeMissingWorkTemplates();
  assert.deepEqual(r.made, [SHEET]);
  assert.equal(r.skipped, 2);
  const rows = t.configRows();
  assert.deepEqual(rows.filter((x) => x[0] === DECK), [[DECK, 'a-doc-id']], 'the wrong row left as it was');
  assert.equal(rows.filter((x) => x[0] === FORM).length, 0, 'a Script Property is not copied into the tab');
  const again = t.x.makeMissingWorkTemplates();
  assert.deepEqual([again.made.length, again.skipped], [0, 3]);
  assert.equal(t.configRows().length, rows.length);
});

test('a form that can\'t be made fails with its reason and gets no row; the others are made', () => {
  const t = setup([], { formFails: 'Authorization is required to perform that action.' });
  const r = t.x.makeMissingWorkTemplates();
  assert.deepEqual(r.made.slice().sort(), [DECK, SHEET].sort());
  assert.deepEqual(r.failed.map((f) => [f.templateKey, f.reason]), [[FORM, 'Authorization is required to perform that action.']]);
  assert.equal(t.configRows().filter((x) => x[0] === FORM).length, 0);
  assert.match(t.logged.join('\n'), /FAILED WORK_TEMPLATE_8177_MARKET_RESEARCH_SURVEY_DESIGN_P2: Authorization is required/);
});
