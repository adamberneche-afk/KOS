'use strict';
// Regression test for buildSessionContext()'s new "CORE FACTS" section
// (9_UI_Diagnostics.gs, KOS/CAS roadmap synthesis 2.3 — "value-consistency
// drift"). This is the actual delivery mechanism for the feature: the live
// ALIGNMENT persona (a Gemini Gem system prompt, not GAS code) has no feed
// of pinned Core facts otherwise — it only ever sees this chat's own
// context window (PERSONA_ALIGNMENT_V5_1.md §2.2 Threshold D's own note).
// buildSessionContext() assembles that window's starting content; this
// test verifies the new section actually lands in it, the same injection
// point Frequency Drift's own inputs (VECTOR_MATRIX, RELATIONAL TARGETS)
// already use.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const CONFIG_PATH = path.join(__dirname, '..', '..', 'kos-personal', '1_Config_And_Deploy.gs');
const UTILS_PATH  = path.join(__dirname, '..', '..', 'kos-personal', '5_Error_And_Utilities.gs');
const ONBOARDING_PATH = path.join(__dirname, '..', '..', 'kos-personal', '36_OnboardingCloseOut.gs');
const ROUTER_PATH = path.join(__dirname, '..', '..', 'kos-personal', '4_Vector_Router.gs');
const DIAG_PATH   = path.join(__dirname, '..', '..', 'kos-personal', '9_UI_Diagnostics.gs');

function load() {
  return loadGasFiles(
    [CONFIG_PATH, UTILS_PATH, ONBOARDING_PATH, ROUTER_PATH, DIAG_PATH],
    ['buildSessionContext', 'pinThemeToCore']
  );
}

function setUp(sandbox) {
  const ss = sandbox.SpreadsheetApp.create('BRAIN_TRUST_INDEX');
  sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  const props = sandbox.PropertiesService.getScriptProperties();
  props.setProperty('INDEX_ID', ss.getId());
  // Pass _coldEngineGate's TIER_2 check — buildSessionContext() is gated
  // the same as every other armed-only operator tool.
  props.setProperty('IDENTITY_KEY', 'fake-identity-key');
  props.setProperty('CORE_THESIS_VERIFIED', 'true');
  return ss;
}

// buildSessionContext() has no return value (menu-item style: creates a
// doc, shows a UI alert) — reach into the sandbox's DocumentApp registry
// for the doc it just created, the same "reach into the sandbox directly"
// pattern loadGasFiles()'s own header comment endorses.
function latestDocText(sandbox) {
  const docs = [...sandbox.DocumentApp._docs.values()];
  return docs[docs.length - 1].getBody().getText();
}

test('buildSessionContext: includes a CORE FACTS section listing every manually-pinned fact', () => {
  const { exported, sandbox } = load();
  setUp(sandbox);

  exported.pinThemeToCore('NO_WEEKEND_CALLS', "Operator will not take client calls on weekends.");
  exported.pinThemeToCore('DATA_STAYS_LOCAL', "Student data never leaves the operator's own Drive.");

  exported.buildSessionContext();

  const text = latestDocText(sandbox);
  assert.match(text, /## CORE FACTS \(Operator-Pinned — Do Not Contradict\)/);
  assert.match(text, /\[NO_WEEKEND_CALLS\] Operator will not take client calls on weekends\./);
  assert.match(text, /\[DATA_STAYS_LOCAL\] Student data never leaves the operator's own Drive\./);
});

test('buildSessionContext: omits the CORE FACTS section entirely when nothing is pinned', () => {
  const { exported, sandbox } = load();
  setUp(sandbox);

  exported.buildSessionContext();

  const text = latestDocText(sandbox);
  assert.doesNotMatch(text, /CORE FACTS/);
});

test('buildSessionContext: the vector primer lists theme columns only, not INCUBATOR_SIGNALS or CHECKSUM', () => {
  const { exported, sandbox } = load();
  const ss = setUp(sandbox);
  const matrix = ss.insertSheet('VECTOR_MATRIX');
  matrix.appendRow(['Session_UID', 'Timestamp', 'ARCHITECTURE', 'UI', 'INCUBATOR_SIGNALS', 'CHECKSUM']);
  matrix.appendRow(['LOG-1', 't', 0.5, 0.25, 0, 'abc123']);

  exported.buildSessionContext();

  const text = latestDocText(sandbox);
  assert.match(text, /ARCHITECTURE\s+0\.5/);
  assert.match(text, /UI\s+0\.25/);
  assert.doesNotMatch(text, /INCUBATOR_SIGNALS/);
  assert.doesNotMatch(text, /CHECKSUM/);
});

// The silent-catch review (2026-11-23): a matrix that can't be read used to
// drop the primer without a word; the RTP then couldn't tell "no data" from
// "not read".
test('buildSessionContext: an unreadable matrix says so in the context instead of vanishing', () => {
  const { exported, sandbox } = load();
  const ss = setUp(sandbox);
  const get = ss.getSheetByName.bind(ss);
  ss.getSheetByName = (n) => { if (n === 'VECTOR_MATRIX') throw new Error('Service Spreadsheets failed'); return get(n); };
  exported.buildSessionContext();
  assert.match(latestDocText(sandbox), /VECTOR_MATRIX — STARTUP CALIBRATION\nUnavailable this session: the matrix could not be read\./);
});
