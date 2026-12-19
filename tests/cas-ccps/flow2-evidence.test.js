'use strict';
// Flow 2's result reader and evidence writer (37b_Flow2Evidence.js): the
// milestone-outcomes line, the whole parse with 04's compliance and score
// readers, and the CompetencyEvidence rows written from it. Loaded with
// 00 (getConfig_), 15b (FLOW_2_SYSTEM_PROMPT) and 04, all in
// cas-ccps:central-ledger (tools/gas-lint/project-map.json).

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles, FakeSheet } = require('../harness/gas-sandbox');

const SHARED_CONFIG_PATH = path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', '00_SharedConfig.js');
// 00's per-project shares (structure audit 4.6): load with 00, as 00 held them.
const SHARED_CONFIG_PATH_PARTS = [path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', '00c_CentralLedgerShared.js'), path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', '00d_TeacherDashboardShared.js'), path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', '00e_StudentDashboardShared.js')];
const FLOW2_PROMPT_PATH = path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', '15b_StudioFlowPrompts_Flow2_Revised.js');
const TURNIN_GATE_PATH = path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', '04_Form2_TurnInGate.js');
const SERVICE_PATH = path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', '37b_Flow2Evidence.js');

function load(exposeNames, extraGlobals) {
  return loadGasFiles(
    [SHARED_CONFIG_PATH, ...SHARED_CONFIG_PATH_PARTS, FLOW2_PROMPT_PATH, TURNIN_GATE_PATH, SERVICE_PATH],
    exposeNames,
    extraGlobals,
  );
}

test('_parseFlow2MilestoneOutcomes_: parses a well-formed line into all 4 milestones', () => {
  const { exported } = load(['_parseFlow2MilestoneOutcomes_']);
  const text = 'blah blah\n[MILESTONE_OUTCOMES: {"1":"MET","2":"NOT_MET","3":"PARTIALLY_MET","4":"MET"}]';
  assert.deepEqual(exported._parseFlow2MilestoneOutcomes_(text), {
    '1': 'MET', '2': 'NOT_MET', '3': 'PARTIALLY_MET', '4': 'MET',
  });
});

test('_parseFlow2MilestoneOutcomes_: an out-of-vocabulary value for one milestone becomes null, not silently accepted', () => {
  const { exported } = load(['_parseFlow2MilestoneOutcomes_']);
  const text = '[MILESTONE_OUTCOMES: {"1":"MET","2":"kinda","3":"MET","4":"MET"}]';
  const result = exported._parseFlow2MilestoneOutcomes_(text);
  assert.equal(result['1'], 'MET');
  assert.equal(result['2'], null);
});

test('_parseFlow2MilestoneOutcomes_: no matching line at all returns null (not an object of nulls)', () => {
  const { exported } = load(['_parseFlow2MilestoneOutcomes_']);
  assert.equal(exported._parseFlow2MilestoneOutcomes_('no machine-readable line here'), null);
});

test('_parseFlow2MilestoneOutcomes_: malformed JSON inside the brackets returns null rather than throwing', () => {
  const { exported } = load(['_parseFlow2MilestoneOutcomes_']);
  assert.equal(exported._parseFlow2MilestoneOutcomes_('[MILESTONE_OUTCOMES: {not valid json}]'), null);
});

// ── _parseFlow2Response_ — full structured read ─────────────────────────────

test('_parseFlow2Response_: an approved response with an SCR rating and outcomes parses all three fields', () => {
  const { exported } = load(['_parseFlow2Response_']);
  const response = [
    '1. OVERALL ASSESSMENT\nMeets the DOD.\n',
    '[SYSTEM: APPROVED]',
    '[SCR_RATING: 2]',
    '[MILESTONE_OUTCOMES: {"1":"MET","2":"MET","3":"MET","4":"MET"}]',
  ].join('\n');
  const parsed = exported._parseFlow2Response_(response);
  assert.equal(parsed.complianceStatus, 'APPROVED');
  assert.equal(parsed.scrRating, 2);
  assert.deepEqual(parsed.milestoneOutcomes, { '1': 'MET', '2': 'MET', '3': 'MET', '4': 'MET' });
  assert.equal(parsed.rawResponse, response);
});

test('_parseFlow2Response_: a revision-required response has no SCR rating, per the prompt\'s own rule', () => {
  const { exported } = load(['_parseFlow2Response_']);
  const response = [
    '[SYSTEM: REVISION_REQUIRED]',
    '[MILESTONE_OUTCOMES: {"1":"NOT_MET","2":"MET","3":"MET","4":"MET"}]',
  ].join('\n');
  const parsed = exported._parseFlow2Response_(response);
  assert.equal(parsed.complianceStatus, 'REVISION_REQUIRED');
  assert.equal(parsed.scrRating, null);
});

test('_parseFlow2Response_: an older result\'s [SUGGESTED_SCORE: N] (5 the highest) is read on the SCR scale, as 6 - N', () => {
  const { exported } = load(['_parseFlow2Response_']);
  const rated = (line) => exported._parseFlow2Response_('[SYSTEM: APPROVED]\n' + line + '\n[MILESTONE_OUTCOMES: {"1":"MET"}]').scrRating;
  assert.deepEqual([2, 3, 4].map((n) => rated('[SUGGESTED_SCORE: ' + n + ']')), [4, 3, 2]);
  assert.deepEqual([2, 3, 4].map((n) => rated('[SCR_RATING: ' + n + ']')), [2, 3, 4]);
  assert.equal(rated('[SCR_RATING: 1]'), null, 'the AI never gives 1 or 5');
  assert.equal(rated('[SCR_RATING: 5]'), null);
});

// ── writeCompetencyEvidenceFromFlow2_ ───────────────────────────────────────

function setUpLedgerFixture(sandbox) {
  const ss = sandbox.SpreadsheetApp.create('Central Ledger');
  sandbox.PropertiesService.getScriptProperties().setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  sandbox.PropertiesService.getScriptProperties().setProperty('ADMIN_SS_ID', 'fake-admin-ss');
  return ss;
}

// CompetencyEvidence columns (widened to 8 in Step 3 to match
// cas-ccps/studio-steps/CommitStudentEvaluationStep.gs's own writer —
// see that function's header for why the two must match exactly):
// evidence_id=0, student_email=1, competency_id=2, milestone_text=3,
// outcome=4, config_id=5, evaluated_at=6, student_file_id=7.

test('writeCompetencyEvidenceFromFlow2_: writes one row per milestone with both a competency ID and a valid outcome', () => {
  const { exported, sandbox } = load(['writeCompetencyEvidenceFromFlow2_']);
  const ss = setUpLedgerFixture(sandbox);
  const evidenceSheet = ss.insertSheet('CompetencyEvidence');

  const result = exported.writeCompetencyEvidenceFromFlow2_(
    'student@ccpsnet.net', 'VDOE-ABC-2026', 'file-1',
    { '1': 'CAS-M5-1', '2': 'CAS-M5-2', '3': 'CAS-M5-3', '4': 'CAS-M5-4' },
    { '1': 'Milestone one text', '2': 'Milestone two text', '3': 'Milestone three text', '4': 'Milestone four text' },
    { '1': 'MET', '2': 'NOT_MET', '3': 'PARTIALLY_MET', '4': 'MET' },
  );
  assert.deepEqual(result, { written: 4, skipped: 0 });

  const rows = evidenceSheet.getRange(2, 1, 4, 8).getValues();
  assert.deepEqual(rows.map((r) => [r[1], r[2], r[3], r[4], r[5], r[7]]), [
    ['student@ccpsnet.net', 'CAS-M5-1', 'Milestone one text', 'MET', 'VDOE-ABC-2026', 'file-1'],
    ['student@ccpsnet.net', 'CAS-M5-2', 'Milestone two text', 'NOT_MET', 'VDOE-ABC-2026', 'file-1'],
    ['student@ccpsnet.net', 'CAS-M5-3', 'Milestone three text', 'PARTIALLY_MET', 'VDOE-ABC-2026', 'file-1'],
    ['student@ccpsnet.net', 'CAS-M5-4', 'Milestone four text', 'MET', 'VDOE-ABC-2026', 'file-1'],
  ]);
  // evidence_id (col 0) matches the shared "EVD-yyyyMMdd-XXXXXX" shape.
  rows.forEach((r) => assert.match(r[0], /^EVD-\d{8}-[A-Z0-9]{6}$/));
  // evaluated_at (col 6) is a real Date, not a formatted string. (Built
  // inside the vm sandbox's own realm, so `instanceof Date` against the
  // host's Date would false-negative -- Object.prototype.toString is the
  // cross-realm-safe check.)
  rows.forEach((r) => assert.equal(Object.prototype.toString.call(r[6]), '[object Date]'));
  // Header row self-healed on a genuinely empty sheet, byte-identical to
  // CommitStudentEvaluationStep.gs's own header.
  assert.deepEqual(evidenceSheet.getRange(1, 1, 1, 8).getValues()[0], [
    'evidence_id', 'student_email', 'competency_id', 'milestone_text',
    'outcome', 'config_id', 'evaluated_at', 'student_file_id',
  ]);
});

test('writeCompetencyEvidenceFromFlow2_: skips a milestone with a blank competency ID (pre-Module-5 assignment), never guesses', () => {
  const { exported, sandbox } = load(['writeCompetencyEvidenceFromFlow2_']);
  const ss = setUpLedgerFixture(sandbox);
  const evidenceSheet = ss.insertSheet('CompetencyEvidence');

  const result = exported.writeCompetencyEvidenceFromFlow2_(
    'student@ccpsnet.net', 'VDOE-ABC-2026', 'file-1',
    { '1': 'CAS-M5-1', '2': '', '3': 'CAS-M5-3', '4': '' },
    { '1': 'T1', '2': 'T2', '3': 'T3', '4': 'T4' },
    { '1': 'MET', '2': 'MET', '3': 'MET', '4': 'MET' },
  );
  assert.deepEqual(result, { written: 2, skipped: 2 });
  assert.equal(evidenceSheet.getLastRow(), 3); // header + 2 written rows
});

test('writeCompetencyEvidenceFromFlow2_: skips a milestone with no valid outcome (parse failure), never writes a garbage row', () => {
  const { exported, sandbox } = load(['writeCompetencyEvidenceFromFlow2_']);
  const ss = setUpLedgerFixture(sandbox);
  ss.insertSheet('CompetencyEvidence');

  const result = exported.writeCompetencyEvidenceFromFlow2_(
    'student@ccpsnet.net', 'VDOE-ABC-2026', 'file-1',
    { '1': 'CAS-M5-1', '2': 'CAS-M5-2', '3': 'CAS-M5-3', '4': 'CAS-M5-4' },
    { '1': 'T1', '2': 'T2', '3': 'T3', '4': 'T4' },
    { '1': 'MET', '2': null, '3': 'MET', '4': null },
  );
  assert.deepEqual(result, { written: 2, skipped: 2 });
});

test('writeCompetencyEvidenceFromFlow2_: a missing CompetencyEvidence tab returns zeros rather than throwing', () => {
  const { exported, sandbox } = load(['writeCompetencyEvidenceFromFlow2_']);
  setUpLedgerFixture(sandbox); // no CompetencyEvidence sheet inserted
  const result = exported.writeCompetencyEvidenceFromFlow2_(
    'student@ccpsnet.net', 'VDOE-ABC-2026', 'file-1',
    { '1': 'CAS-M5-1' }, { '1': 'T1' }, { '1': 'MET' },
  );
  assert.deepEqual(result, { written: 0, skipped: 0 });
});

test('writeCompetencyEvidenceFromFlow2_: a given check time stamps every row, so a check\'s two writes share one evaluated_at', () => {
  const { exported, sandbox } = load(['writeCompetencyEvidenceFromFlow2_']);
  const ss = setUpLedgerFixture(sandbox);
  const evidenceSheet = ss.insertSheet('CompetencyEvidence');
  const at = new sandbox.Date('2026-10-25T10:00:00Z');
  exported.writeCompetencyEvidenceFromFlow2_('student@example.invalid', 'C', 'file-1',
    { '1': 'CAS-1' }, { '1': 'Milestone one text' }, { '1': 'NOT_MET' }, at);
  exported.writeCompetencyEvidenceFromFlow2_('student@example.invalid', 'C', 'file-1',
    { '1': 'CAS-9' }, { '1': 'Also shown (tertiary competency)' }, { '1': 'MET' }, at);
  const times = evidenceSheet.getRange(2, 7, 2, 1).getValues().map((r) => r[0].getTime());
  assert.deepEqual(times, [at.getTime(), at.getTime()]);
});
