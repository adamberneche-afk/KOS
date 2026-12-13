'use strict';
// The guardrails view (93_Guardrails.js, 93b_GuardrailsList.js; SPRINTS_2027-02
// 9.3): every guardrail has every field, and one missing a field fails; the
// value shown is the live one (a stubbed property, the code's own constants);
// the last change is the change log's newest row for that key; a guardrail
// marked in the code with no row, or a row with no marker, fails; the view
// opens from Admin Controls and writes nothing.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const ROOT = path.join(__dirname, '..', '..');
const SCRIPTS = path.join(ROOT, 'cas-ccps', 'scripts');
const MAP = require('../../tools/gas-lint/project-map.json');
const FILES = MAP['cas-ccps:central-ledger'].files.map((f) => path.join(ROOT, f));
const EXPOSE = ['GUARDRAILS', 'guardrailsReport_', 'guardrailsLines_', 'showGuardrails', 'CONFIG_AUDIT_PROP_KEYS',
  'SHARED_CONFIG_KEYS', 'FLOW_PAUSE_FLOWS', 'FLOW_PAUSED_STUDENT_LINE', 'flowPauseKey_'];

function setup(props) {
  const env = loadGasFiles(FILES, EXPOSE);
  const ss = env.sandbox.SpreadsheetApp.create('Central Ledger');
  const p = env.sandbox.PropertiesService.getScriptProperties();
  p.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  Object.entries(props || {}).forEach(([k, v]) => p.setProperty(k, v));
  return Object.assign(env, { ss, props: p });
}

const FIELDS = ['id', 'name', 'does', 'protects', 'code', 'settings'];
const SETTING_FIELDS = ['label', 'kind', 'name', 'unit', 'default'];

// Every problem with the list's fields, as sentences.
function fieldProblems(list) {
  const out = [];
  list.forEach((g, i) => {
    const at = g.id || 'row ' + (i + 1);
    FIELDS.forEach((f) => { if (g[f] === undefined || g[f] === '' || (f === 'settings' && !g[f].length)) out.push(at + ': no ' + f); });
    (g.settings || []).forEach((s, j) => {
      SETTING_FIELDS.forEach((f) => {
        if (s[f] === undefined || (s[f] === '' && !(f === 'unit' && s.kind === 'switch'))) out.push(at + ' setting ' + (j + 1) + ': no ' + f);
      }); // a switch is "running" or "paused": no unit
      if (s.kind && !['code', 'property', 'switch'].includes(s.kind)) out.push(at + ' setting ' + (j + 1) + ': kind ' + s.kind);
    });
  });
  return out;
}

const plain = (x) => JSON.parse(JSON.stringify(x));

test('every guardrail the design lists has every field, and a missing one fails', () => {
  const list = plain(setup().exported.GUARDRAILS);
  assert.deepEqual(list.map((g) => g.id), ['system-text-screen', 'warmup-shape-gate', 'low-agreement-hold', 'flow-pause']);
  assert.deepEqual(fieldProblems(list), []);
  const broken = plain(list);
  delete broken[1].protects;
  broken[2].settings[0].default = undefined;
  broken[0].settings[0].kind = 'sheet';
  assert.deepEqual(fieldProblems(broken), [
    'system-text-screen setting 1: kind sheet',
    'warmup-shape-gate: no protects',
    'low-agreement-hold setting 1: no default',
  ]);
});

test("each code setting's default is the value the code runs with", () => {
  const env = setup();
  const report = env.exported.guardrailsReport_(null, env.props);
  report.forEach((g) => g.settings.filter((s) => s.kind === 'code').forEach((s) => {
    assert.equal(s.value, s.default, g.id + ' ' + s.name);
    assert.match(s.lastChange, /HISTORY\.md/);
  }));
});

test('a property shows its live value, and its last change is the log\'s newest for that key', () => {
  const env = setup({ CONSISTENCY_MIN_AGREEMENT: '0.75' });
  const log = env.ss.insertSheet('ConfigChangeLog');
  log.appendRow(['When', 'Source', 'Key', 'Change', 'OldFingerprint', 'NewFingerprint', 'By']);
  const D = env.sandbox.Date;
  log.appendRow([new D('2026-12-01T12:00:00Z'), 'Script property', 'CONSISTENCY_MIN_AGREEMENT', 'ADDED', '', 'aa', 'not recorded']);
  log.appendRow([new D('2026-12-09T15:00:00Z'), 'Script property', 'CONSISTENCY_MIN_AGREEMENT', 'CHANGED', 'aa', 'bb', 'not recorded']);
  log.appendRow([new D('2026-12-03T12:00:00Z'), 'Script property', 'CONSISTENCY_MIN_AGREEMENT', 'CHANGED', 'bb', 'cc', 'not recorded']);
  log.appendRow([new D('2026-12-11T12:00:00Z'), '_CONFIG', 'CONSISTENCY_MIN_AGREEMENT', 'CHANGED', '', '', '']);
  log.appendRow([new D('2026-12-12T12:00:00Z'), 'Script property', 'OTHER_KEY', 'CHANGED', '', '', '']);

  const hold = (e) => e.exported.guardrailsReport_(e.ss, e.props).find((g) => g.id === 'low-agreement-hold').settings[0];
  const s = hold(env);
  assert.equal(s.value, 0.75);
  assert.equal(s.default, 0.8);
  assert.equal(s.state, 'set');
  assert.equal(s.lastChange, '2026-12-09, CHANGED (not recorded)');
  assert.match(s.who, /Project Settings › Script Properties/);

  const unset = hold(setup());
  assert.equal(unset.value, 0.8);
  assert.equal(unset.state, 'not set: the default applies');
  assert.equal(unset.lastChange, 'no change logged');

  const bad = hold(setup({ CONSISTENCY_MIN_AGREEMENT: '75' }));
  assert.equal(bad.value, 0.8);
  assert.match(bad.state, /"75", which isn't valid: the default applies/);
});

test('the pause switches (13.3): one per flow in 00k, the student line 00k\'s, the value and last change live', () => {
  const env = setup({ FLOW_2_PAUSED: 'all', FLOW_6_PAUSED: '8175' });
  const g = plain(env.exported.GUARDRAILS).find((x) => x.id === 'flow-pause');
  assert.deepEqual(g.settings.map((s) => [s.label, s.name]),
    plain(env.exported.FLOW_PAUSE_FLOWS).map((f) => [f.name, env.exported.flowPauseKey_(f.flow)]));
  assert.ok(g.does.includes(env.exported.FLOW_PAUSED_STUDENT_LINE), 'the student line, word for word');
  const log = env.ss.insertSheet('ConfigChangeLog');
  log.appendRow(['When', 'Source', 'Key', 'Change', 'OldFingerprint', 'NewFingerprint', 'By']);
  const D = env.sandbox.Date;
  log.appendRow([new D('2026-12-10T12:00:00Z'), 'Script property', 'FLOW_2_PAUSED', 'ADDED', '', 'aa', 'not recorded']);
  log.appendRow([new D('2026-12-12T12:00:00Z'), '_CONFIG', 'FLOW_2_PAUSED', 'CHANGED', 'aa', 'bb', 'a teacher']);
  const rows = env.exported.guardrailsReport_(env.ss, env.props).find((x) => x.id === 'flow-pause').settings;
  const by = Object.fromEntries(rows.map((s) => [s.name, s]));
  assert.equal(by.FLOW_2_PAUSED.value, 'paused');
  assert.equal(by.FLOW_2_PAUSED.state, 'set to "all"');
  assert.equal(by.FLOW_2_PAUSED.lastChange, '2026-12-12, CHANGED (a teacher)', 'the newest of _CONFIG and the property');
  assert.match(by.FLOW_2_PAUSED.who, /_CONFIG tab/);
  assert.equal(by.FLOW_3_PAUSED.value, 'running');
  assert.equal(by.FLOW_3_PAUSED.state, 'not set: running');
  assert.equal(by.FLOW_3_PAUSED.lastChange, 'no change logged');
  assert.equal(by.FLOW_6_PAUSED.value, 'running');
  assert.match(by.FLOW_6_PAUSED.state, /"8175", which doesn't pause: only "all" does/);
});

test('a guardrail marked in the code with no row, or a row with no marker, fails', () => {
  const env = setup();
  const list = plain(env.exported.GUARDRAILS);
  const deployed = new Set(Object.values(MAP).flatMap((p) => p.files || []).filter((f) => f.startsWith('cas-ccps/scripts/')));
  const markers = [];
  for (const f of deployed) {
    if (f.endsWith('93b_GuardrailsList.js')) continue;
    const text = fs.readFileSync(path.join(ROOT, f), 'utf8');
    for (const m of text.matchAll(/GUARDRAIL: ([a-z0-9-]+)/g)) markers.push({ id: m[1], file: path.basename(f) });
  }
  const ids = list.map((g) => g.id);
  assert.deepEqual(markers.filter((m) => !ids.includes(m.id)), [], 'a marker with no row in 93b');
  list.forEach((g) => {
    assert.deepEqual(markers.filter((m) => m.id === g.id).map((m) => m.file), [g.code], g.id + ': one marker, in its code file');
    g.settings.forEach((s) => {
      if (s.kind === 'code') {
        const file = s.file || g.code;
        assert.match(fs.readFileSync(path.join(SCRIPTS, file), 'utf8'), new RegExp('^const ' + s.name + ' = ', 'm'), g.id + ': ' + s.name + ' is declared in ' + file);
      }
      else if (s.kind === 'switch') assert.ok(env.exported.SHARED_CONFIG_KEYS.includes(s.name), s.name + ' is a shared key, read from _CONFIG and logged by 88');
      else assert.ok(env.exported.CONFIG_AUDIT_PROP_KEYS.includes(s.name), s.name + ' is watched by the change log (88b)');
    });
  });
});

test('the view opens from Admin Controls, shows every guardrail, escapes text and writes nothing', () => {
  const env = setup({ CONSISTENCY_MIN_AGREEMENT: '0.7' });
  const ui = env.sandbox.SpreadsheetApp.getUi();
  const shown = [];
  ui.showModalDialog = (out, title) => shown.push({ html: out.getContent(), title });
  const before = env.ss.getSheets().map((s) => s.getName()).join();
  const report = env.exported.showGuardrails();
  assert.equal(env.ss.getSheets().map((s) => s.getName()).join(), before, 'no tab written');
  assert.equal(shown.length, 1);
  assert.equal(shown[0].title, 'Guardrails');
  report.forEach((g) => assert.ok(shown[0].html.includes('<h3>' + g.name + '</h3>'), g.name));
  assert.ok(shown[0].html.includes('<b>0.7</b>'));
  assert.ok(!/<script/i.test(shown[0].html));
  const lines = env.exported.guardrailsLines_(report);
  assert.equal(lines.length, report.reduce((n, g) => n + 1 + g.settings.length, 0));

  const menu = fs.readFileSync(path.join(SCRIPTS, '10_AdminRecoveryPanel.js'), 'utf8');
  assert.match(menu, /\.addItem\("🛡 Guardrails",\s+"showGuardrails"\)/);
});
