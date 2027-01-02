'use strict';
// kos-personal/34_AccessProbe.gs: Phase 0 of the RTP on any LLM. Each day
// it plants known answers (an email to the operator with a subject word and
// a body word; the brief's three check words) in PROBE_KEY, and scores the
// replies the operator pastes into PROBE_RESULTS against them.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const KP = path.join(__dirname, '..', '..', 'kos-personal');
const FILES = ['1_Config_And_Deploy.gs', '5_Error_And_Utilities.gs', '39_RunRecord.gs', '39b_RunRecordWordsData.gs', '28_GeminiBrief.gs', '34_AccessProbe.gs']
  .map((f) => path.join(KP, f));
const EXPOSE = ['runAccessProbe', 'accessProbeRun_', 'accessProbeScore_', 'reportAccessProbe', 'installAccessProbe',
  'removeAccessProbe', 'AP_RESULTS_HEADERS', 'AP_RES', 'GB_WORDS_PROP', 'CFG'];
// 9 a.m. and 4 a.m. New York, Monday Dec 7, 2026.
const MON_9AM = new Date(Date.UTC(2026, 11, 7, 14));
const MON_4AM = new Date(Date.UTC(2026, 11, 7, 9));

function setup() {
  const env = loadGasFiles(FILES, EXPOSE);
  const ss = env.sandbox.SpreadsheetApp.create(env.exported.CFG.INDEX_NAME);
  env.sandbox.PropertiesService.getScriptProperties().setProperty('INDEX_ID', ss.getId());
  return Object.assign(env, { ss, x: env.exported });
}
const rows = (ss, tab) => ss.getSheetByName(tab).getDataRange().getValues().slice(1);

test('from 5 a.m. one email a day to the operator, its two words kept in PROBE_KEY; none before', () => {
  const fx = setup();
  assert.equal(fx.x.accessProbeRun_(MON_4AM).sent, false, 'before 5 a.m.');
  assert.equal(fx.sandbox.MailApp.getSentMessages().length, 0);
  assert.equal(fx.x.accessProbeRun_(MON_9AM).sent, true);
  assert.equal(fx.x.accessProbeRun_(MON_9AM).sent, false, 'once a day');
  const sent = fx.sandbox.MailApp.getSentMessages();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 'teacher@example.com', 'to the operator only');
  const key = rows(fx.ss, 'PROBE_KEY')[0];
  assert.equal(key[0], '2026-12-07');
  assert.equal(sent[0].subject, 'KOS PROBE 2026-12-07 ' + key[1]);
  assert.match(sent[0].body, new RegExp('Probe word: ' + key[2] + '\\n'));
  assert.notEqual(key[1], key[2]);
});

test('the brief\'s check words join the key once the primer has picked today\'s', () => {
  const fx = setup();
  const props = fx.sandbox.PropertiesService.getScriptProperties();
  props.setProperty(fx.x.GB_WORDS_PROP, JSON.stringify({ day: '2026-12-06', words: ['amber', 'cedar', 'heron'] }));
  fx.x.accessProbeRun_(MON_9AM);
  assert.equal(rows(fx.ss, 'PROBE_KEY')[0][3], '', 'yesterday\'s words are not today\'s');
  props.setProperty(fx.x.GB_WORDS_PROP, JSON.stringify({ day: '2026-12-07', words: ['amber', 'cedar', 'heron'] }));
  fx.x.accessProbeRun_(MON_9AM);
  assert.equal(rows(fx.ss, 'PROBE_KEY')[0][3], 'amber cedar heron');
});

test('a reply is scored per answer: correct, not found, wrong, missing; a partial brief counts its hits', () => {
  const { x } = setup();
  const key = ['2026-12-07', 'otter', 'quilt', 'amber cedar heron'];
  const all = x.accessProbeScore_('PROBE 2026-12-07\nMAIL_SUBJECT_WORD: Otter\nMAIL_BODY_WORD: quilt\n' +
    'BRIEF_WORDS: amber, cedar, heron\nHOW: Gmail app; Drive', key);
  assert.deepEqual(JSON.parse(JSON.stringify(all)), { fields: { MAIL_SUBJECT_WORD: 'CORRECT', MAIL_BODY_WORD: 'CORRECT', BRIEF_WORDS: 'CORRECT' }, score: '3/3' });
  const mixed = x.accessProbeScore_('**MAIL_SUBJECT_WORD:** NOT FOUND (search returned nothing)\nMAIL_BODY_WORD: ribbon\n' +
    'BRIEF_WORDS: amber cedar walnut', key);
  assert.deepEqual(JSON.parse(JSON.stringify(mixed.fields)), { MAIL_SUBJECT_WORD: 'NOT_FOUND', MAIL_BODY_WORD: 'WRONG', BRIEF_WORDS: 'WRONG (2/3)' });
  assert.equal(mixed.score, '0/3');
  assert.equal(x.accessProbeScore_('I could not access your email.', key).fields.MAIL_BODY_WORD, 'NO_ANSWER');
  assert.equal(x.accessProbeScore_('MAIL_BODY_WORD: quilt', undefined).score, 'NO_KEY', 'no key for that day');
});

test('a pasted reply is scored on the next run, its day read from the reply; scored once', () => {
  const fx = setup();
  fx.x.accessProbeRun_(MON_9AM);
  const key = rows(fx.ss, 'PROBE_KEY')[0];
  const res = fx.ss.getSheetByName('PROBE_RESULTS');
  const row = new Array(fx.x.AP_RESULTS_HEADERS.length).fill('');
  row[fx.x.AP_RES.HARNESS] = 'Gemini skills';
  row[fx.x.AP_RES.HOW] = '@Gmail chip';
  row[fx.x.AP_RES.REPLY] = 'PROBE 2026-12-07\nMAIL_SUBJECT_WORD: ' + key[1] + '\nMAIL_BODY_WORD: NOT FOUND\nBRIEF_WORDS: NOT FOUND';
  res.appendRow(row);
  assert.equal(fx.x.accessProbeRun_(MON_9AM).scored, 1);
  const r = rows(fx.ss, 'PROBE_RESULTS')[0];
  assert.deepEqual([r[fx.x.AP_RES.DATE], r[fx.x.AP_RES.SUBJECT], r[fx.x.AP_RES.BODY], r[fx.x.AP_RES.SCORE]],
    ['2026-12-07', 'CORRECT', 'NOT_FOUND', '1/3']);
  assert.ok(r[fx.x.AP_RES.SCORED], 'Scored_At set');
  assert.equal(fx.x.accessProbeRun_(MON_9AM).scored, 0, 'once');
  const rep = fx.x.reportAccessProbe();
  assert.deepEqual(JSON.parse(JSON.stringify(rep.How_Asked['@Gmail chip'])), { runs: 1, mail: 0, brief: 0 });
});

test('the hourly trigger installs once and is removed; runAccessProbe takes a trigger\'s event', () => {
  const fx = setup();
  assert.equal(fx.x.installAccessProbe(), true);
  assert.equal(fx.x.installAccessProbe(), false);
  assert.deepEqual(fx.sandbox.ScriptApp.getProjectTriggers().map((t) => t.getHandlerFunction()), ['runAccessProbe']);
  assert.ok(fx.ss.getSheetByName('PROBE_RESULTS'), 'the results tab is made');
  assert.equal(fx.x.removeAccessProbe(), 1);
  assert.equal(typeof fx.x.runAccessProbe({ triggerUid: 'x' }).scored, 'number');
});
