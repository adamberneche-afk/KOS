'use strict';
// The Ledger's Script Property review (88d_ScriptPropertyReview.js): every
// key is used by name, in a run-time family, in a dead family, or left from
// removed code; the review counts them and names only the unused ones; the
// clean-up deletes only those, never a key in use. Made-up keys and values.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const ROOT = path.join(__dirname, '..', '..');
const PROJECT = require('../../tools/gas-lint/project-map.json')['cas-ccps:central-ledger'];
const FILES = PROJECT.files.map((f) => path.join(ROOT, f));

function setup(keys) {
  const env = loadGasFiles(FILES, ['reviewScriptProperties', 'deleteUnusedScriptProperties', 'LEDGER_PROPERTY_KEYS_IN_CODE']);
  const props = env.sandbox.PropertiesService.getScriptProperties();
  Object.keys(keys).forEach((k) => props.setProperty(k, keys[k]));
  return Object.assign(env, { props });
}

const KEYS = {
  TEACHER_EMAIL: 'teacher@example.org',           // a 00 setting
  LEDGER_CYCLE_TIMING: '{}',                      // the cycle's state
  FEEDBACK_AS_COMMENT: 'all',                     // a dashboard setting set here (34c flags it)
  M2_SHADOW_NOTIFIED_pat_lee_example_org_U1: 'x', // a run-time family, counted not named
  M2_SHADOW_NOTIFIED_sam_ray_example_org_U2: 'x',
  M2_PACING_UNIT_U1: '{}',                        // the old pacing cache (CacheService now)
  M2_STAGE1_LAST_RUN_ALERTED: 'x',
  M2_RUBRIC_8110_C01: '{}',                       // the dead cache
  M2_RUBRIC_8110_C02: '{}',
  WORK_TEMPLATE_8177_MADE_UP_PART_P2: 'made-up-id', // a part's template: built from lesson data
  CAS_ALERT_NTFY_TOPIC: 'kos-cas-made-up',        // left from removed code
  OLD_EXPERIMENT_FLAG: 'true',
};

test('the generated list holds the Ledger\'s own state and 00\'s settings', () => {
  const x = setup({}).exported;
  ['LEDGER_CYCLE_TIMING', 'CAS_SIGNAL_STATE', 'CENTRAL_LEDGER_SS_ID', 'TEACHER_EMAIL'].forEach((k) =>
    assert.ok(x.LEDGER_PROPERTY_KEYS_IN_CODE.includes(k), k));
  assert.ok(!x.LEDGER_PROPERTY_KEYS_IN_CODE.includes('CAS_ALERT_NTFY_TOPIC'), 'removed with the ntfy notices');
});

test('the review counts each kind, names only the unused keys, and changes nothing', () => {
  const env = setup(KEYS);
  const r = JSON.parse(JSON.stringify(env.exported.reviewScriptProperties()));
  assert.equal(r.total, 12);
  assert.deepEqual(r.used, ['FEEDBACK_AS_COMMENT', 'LEDGER_CYCLE_TIMING', 'TEACHER_EMAIL']);
  assert.deepEqual(r.families.map((f) => f.count).sort(), [1, 1, 2]);
  assert.deepEqual(r.movable, ['FEEDBACK_AS_COMMENT', 'WORK_TEMPLATE_8177_MADE_UP_PART_P2'], 'a _CONFIG row would do; TEACHER_EMAIL must stay here');
  assert.deepEqual(r.dead.map((d) => d.keys.join(' ')), ['M2_PACING_UNIT_U1', 'M2_RUBRIC_8110_C01 M2_RUBRIC_8110_C02']);
  assert.deepEqual(r.unused, ['CAS_ALERT_NTFY_TOPIC', 'OLD_EXPERIMENT_FLAG']);
  const log = env.sandbox.Logger.getLog ? env.sandbox.Logger.getLog() : '';
  assert.doesNotMatch(String(log), /pat_lee|sam_ray|kos-cas-made-up|example\.org/, 'no student key or value logged');
  assert.equal(Object.keys(env.props.getProperties()).length, 12);
});

test('the clean-up deletes the unused keys and the dead caches, never a key in use', () => {
  const env = setup(KEYS);
  assert.equal(env.exported.deleteUnusedScriptProperties(), 5);
  assert.deepEqual(Object.keys(env.props.getProperties()).sort(), ['FEEDBACK_AS_COMMENT', 'LEDGER_CYCLE_TIMING',
    'M2_SHADOW_NOTIFIED_pat_lee_example_org_U1', 'M2_SHADOW_NOTIFIED_sam_ray_example_org_U2',
    'M2_STAGE1_LAST_RUN_ALERTED', 'TEACHER_EMAIL', 'WORK_TEMPLATE_8177_MADE_UP_PART_P2'], 'a part\'s template is never deleted');
  assert.equal(env.exported.deleteUnusedScriptProperties(), 0, 'a second run finds nothing');
});
