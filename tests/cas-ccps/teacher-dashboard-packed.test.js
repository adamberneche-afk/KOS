'use strict';
// The Teacher Dashboard's roster, packed (07c): getDashboardDataPacked sends
// what getDashboardData returns as gzipped JSON, and the page's reader
// (07c_DashboardPackScript.html) hands loadData that same object; a browser
// that can't unzip, or a copy that won't open, asks getDashboardData itself.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { loadGasFiles } = require('../harness/gas-sandbox');

const ROOT = path.join(__dirname, '..', '..');
const TEACHER = 'teacher@example.com'; // the sandbox's default signed-in user
const PROJECT_FILES = require('../../tools/gas-lint/project-map.json')['cas-ccps:teacher-dashboard'].files
  .map((f) => path.join(ROOT, f));

function load(teacher) {
  const { sandbox, exported } = loadGasFiles(PROJECT_FILES, ['getDashboardData', 'getDashboardDataPacked', 'LEDGER']);
  const L = exported.LEDGER;
  const ss = sandbox.SpreadsheetApp.create('Central Ledger');
  const props = sandbox.PropertiesService.getScriptProperties();
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  props.setProperty('TEACHER_EMAIL', teacher || TEACHER);
  const ledger = ss.insertSheet('Ledger');
  ledger.appendRow(new Array(28).fill('h'));
  for (let i = 0; i < 40; i++) {
    const row = new Array(28).fill('');
    row[L.TIMESTAMP] = new Date(); row[L.GOOGLE_ID] = 's' + i + '@example.invalid'; row[L.CONFIG_ID] = 'VDOE-' + i;
    row[L.FILE_ID] = 'f' + i; row[L.STUDENT_NAME] = 'Student ' + i + ' — Ñandú'; row[L.TEACHER_EMAIL] = TEACHER;
    row[L.COURSE_NAME] = '8175 Marketing'; row[L.PERIOD] = '1'; row[L.STATUS] = 'ACTIVE';
    ledger.appendRow(row);
  }
  return { sandbox, exported };
}

// The page's reader, run with a google.script.run that answers from the server.
function reader(server, opts) {
  const html = fs.readFileSync(path.join(ROOT, 'cas-ccps/scripts/07c_DashboardPackScript.html'), 'utf8');
  const t = html.trim(), open = '<script>', close = '</script>';
  assert.ok(t.startsWith(open) && t.endsWith(close), 'one <script> block, as 07c\'s dashPackClientJs_ requires');
  const js = t.slice(open.length, t.length - close.length);
  const asked = [];
  const run = () => {
    let ok, fail;
    const r = new Proxy({}, { get: (_, name) => {
      if (name === 'withSuccessHandler') return (f) => { ok = f; return r; };
      if (name === 'withFailureHandler') return (f) => { fail = f; return r; };
      return (...args) => { asked.push(name); setTimeout(() => { try { ok(server[name](...args)); } catch (e) { fail(e); } }, 0); };
    } });
    return r;
  };
  const ctx = { atob, Blob, Response, Uint8Array, JSON, setTimeout,
    google: { script: { get run() { return run(); } } } };
  if (!(opts && opts.noUnzip)) ctx.DecompressionStream = DecompressionStream;
  vm.createContext(ctx);
  vm.runInContext(js, ctx);
  const get = (term) => new Promise((resolve, reject) => ctx._dashRun().withSuccessHandler(resolve).withFailureHandler(reject).getDashboardData(term));
  return { get, asked };
}

test('the packed roster opens to the same object getDashboardData returns', async () => {
  const { exported } = load();
  const plain = exported.getDashboardData('');
  assert.equal(plain.students.length, 40);
  const packed = exported.getDashboardDataPacked('');
  assert.deepEqual(Object.keys(packed), ['packed']);
  assert.ok(packed.packed.length < JSON.stringify(plain).length / 3, 'smaller than the plain answer');
  const page = reader({ getDashboardDataPacked: exported.getDashboardDataPacked, getDashboardData: exported.getDashboardData });
  const got = await page.get('');
  assert.deepEqual(JSON.parse(JSON.stringify(got)), JSON.parse(JSON.stringify(plain)));
  assert.ok(got.students.every((s) => /^Student \d+ — Ñandú$/.test(s.name)), 'text beyond ASCII survives');
  assert.deepEqual(page.asked, ['getDashboardDataPacked']);
});

test('someone else gets the refusal as before, not a packed copy', async () => {
  const { exported } = load('someone.else@example.invalid');
  const res = exported.getDashboardDataPacked('');
  assert.match(res.error, /only available to the teacher/);
  const page = reader({ getDashboardDataPacked: exported.getDashboardDataPacked });
  assert.match((await page.get('')).error, /only available to the teacher/);
});

test('a browser that cannot unzip, or a copy that will not open, asks getDashboardData itself', async () => {
  const { exported } = load();
  const noUnzip = reader({ getDashboardData: exported.getDashboardData }, { noUnzip: true });
  assert.equal((await noUnzip.get('')).students.length, 40);
  assert.deepEqual(noUnzip.asked, ['getDashboardData']);
  const broken = reader({ getDashboardDataPacked: () => ({ packed: 'bm90IGd6aXA=' }), getDashboardData: exported.getDashboardData });
  assert.equal((await broken.get('')).students.length, 40);
  assert.deepEqual(broken.asked, ['getDashboardDataPacked', 'getDashboardData']);
});
