'use strict';
// kos-personal/37_SessionHarness.gs (the RTP on any LLM, PR 4): which harness
// wrote each session log, read from its Harness: line (or an older Source:
// line), written to SESSION_LOG's Harness column at intake, and counted for
// the week in the primer. Made-up logs.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const KP = path.join(__dirname, '..', '..', 'kos-personal');
const FILES = ['1_Config_And_Deploy.gs', '5_Error_And_Utilities.gs', '31_SheetTimestamp.gs', '37_SessionHarness.gs'].map((f) => path.join(KP, f));

function load() {
  const env = loadGasFiles(FILES, ['sessionHarness_', 'sessionHarnessHeader_', 'harnessWeekLine_', 'CFG']);
  const ss = env.sandbox.SpreadsheetApp.create('BRAIN_TRUST_INDEX');
  return Object.assign(env, { ss, x: env.exported });
}

const log = (second) => 'KOS SESSION LOG — 2026-12-07 — Planning the week\n' + second + '\n\n[🧠 RTP — EXCHANGE 1]\nOPERATOR: hi';

test('the harness: the Harness: line, else read from a Source: line, else unknown; the last log in the paste', () => {
  const { x } = load();
  assert.equal(x.sessionHarness_(log('Harness: Gemini skills')), 'Gemini skills');
  assert.equal(x.sessionHarness_(log('Source: Claude Project (KOS Thinking Partner)')), 'Claude Project');
  assert.equal(x.sessionHarness_(log('Source: Gemini skill (KOS Thinking Partner)')), 'Gemini skills');
  assert.equal(x.sessionHarness_(log('Harness: Some Other LLM <script>')), 'Some Other LLM script', 'cleaned');
  assert.equal(x.sessionHarness_('a chat with no log'), 'unknown');
  assert.equal(x.sessionHarness_(log('Harness: Claude Project') + '\nlater...\n' + log('Harness: Gemini skills')), 'Gemini skills',
    'a quoted earlier draft does not count');
  assert.equal(x.sessionHarness_(log('nothing here') + '\nHarness: Claude Project'), 'unknown', 'only the log\'s header lines');
});

test('SESSION_LOG gains its Harness header once; the week line counts intake rows by harness', () => {
  const { x, ss } = load();
  const sheet = ss.insertSheet('SESSION_LOG');
  sheet.appendRow(['Session_UID', 'Timestamp', 'Session_Type', 'Cold_Start', 'RTP_Version', 'Session_Summary']);
  x.sessionHarnessHeader_(sheet);
  x.sessionHarnessHeader_(sheet);
  assert.equal(sheet.getRange(1, 7).getValue(), 'Harness');
  const now = new Date('2026-12-07T15:00:00Z');
  const row = (daysAgo, type, harness) => sheet.appendRow(['u', new Date(now.getTime() - daysAgo * 864e5), type, '', 'v', 's', harness]);
  assert.equal(x.harnessWeekLine_(ss, now), 'Session logs this week: none.');
  row(1, 'SENSOR_INTAKE', 'Claude Project');
  row(2, 'SENSOR_INTAKE', 'Gemini skills');
  row(3, 'SENSOR_INTAKE', 'Claude Project');
  row(4, 'SENSOR_INTAKE', '');
  row(9, 'SENSOR_INTAKE', 'Gemini skills');   // over a week ago
  row(1, 'CURATOR', 'Claude Project');        // a processed row, not an intake
  assert.equal(x.harnessWeekLine_(ss, now), 'Session logs this week: 4 (Claude Project 2, Gemini skills 1, unknown 1).');
});
