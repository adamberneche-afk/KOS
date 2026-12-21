'use strict';
// The Registrar's two Studio flows (D14, 2026-11-01): 24_RegistrarFlows.gs
// with 11_Registrar_CogRelay.gs. Release writes a flat input row with the
// draft's text (no flow reads Drive); a flow answers by adding a
// REGISTRAR_RETURN row; runRegistrarProcessor harvests it into the ledger
// and validates it in the same pass. These tests play the flow's part by
// appending the return row a built flow would, and drive the fixture
// through every consumer (FLOW_DOCTRINE rules 4 and 5).

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const KP = path.join(__dirname, '..', '..', 'kos-personal');
const FILES = ['1_Config_And_Deploy.gs', '5_Error_And_Utilities.gs', '39_RunRecord.gs', '39b_RunRecordWordsData.gs', '31_SheetTimestamp.gs', '11_Registrar_CogRelay.gs', '33_ReasonCodes.gs',
  '12_StudioReturnHarvest.gs', '24_RegistrarFlows.gs'].map((f) => path.join(KP, f));
const EXPOSE = ['runRegistrarMicrobatch', 'runRegistrarProcessor', 'harvestRegistrarReturns',
  'installRegistrarFlowFixture', 'removeRegistrarFlowFixtures', 'checkRegistrarFlowBinding',
  'checkRegistrarFlowLiveness', 'runRegistrarFlowCanary', 'CFG', 'RG_STAGE1_TAB', 'RG_STAGE2_TAB',
  'RG_RETURN_TAB', 'RG_INPUT_HEADERS', 'RG_RETURN_HEADERS', 'RG_CELL_MAX', 'SR_GROUNDEDNESS_MIN_CHARS',
  '_rgRetryFeedback_', 'RG_FEEDBACK_MAX', '_rgCheckEvidence_', 'registrarEvidenceLine_', 'getRegistrarStatus'];

const STAGE1_OK = JSON.stringify({ doc_uid: '', intervention_triage: { human_intervention_required: false },
  architect_data: { topic: 'ticket pricing for a ballpark promoter' }, muse_data: {}, developer_data: {},
  aligner_data: {}, rtp_data: {} });
const STAGE2_OK = JSON.stringify({ schema_1_valid: true, dissonance_delta_score: 0.2, action_command: 'NO_ACTION_REQUIRED' });

function load() {
  const env = loadGasFiles(FILES, EXPOSE);
  const { exported, sandbox } = env;
  const ss = sandbox.SpreadsheetApp.create(exported.CFG.INDEX_NAME);
  sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  sandbox.PropertiesService.getScriptProperties().setProperty('INDEX_ID', ss.getId());
  const ledger = ss.insertSheet(exported.CFG.REGISTRAR_LEDGER_SHEET);
  ledger.appendRow(['File_ID', 'File_Name', 'Current_State', 'Cog_1_JSON_Output', 'Cog_2_JSON_Output',
    'Final_Human_Translation', 'Attempt_Tracker', 'Error_Log', 'Timestamp_Intake', 'Timestamp_Finalized']);
  return Object.assign(env, { ss, ledger, x: exported });
}

function queueDraft(env, text, opts) {
  const o = opts || {};
  const doc = env.sandbox.DocumentApp.create(o.name || 'Unit 3 draft');
  doc.getBody().setText(text);
  if (o.mime) env.sandbox.DriveApp.getFileById(doc.getId()).mimeType = o.mime;
  env.ledger.appendRow([doc.getId(), o.name || 'Unit 3 draft', 'QUEUED_FOR_COG_1', '', '', '', 0, '', '', '']);
  return doc.getId();
}

const rows = (sheet) => sheet.getDataRange().getValues();
const ledgerRow = (env, fileId) => rows(env.ledger).find((r) => r[0] === fileId);
const inputRows = (env, tab) => { const s = env.ss.getSheetByName(tab); return s ? rows(s).slice(1) : []; };
// What a built flow's last step does: add a row to REGISTRAR_RETURN.
// The tab exists by then: runRegistrarProcessor makes it on its first pass.
const flowAnswers = (env, releaseId, output) => {
  if (!env.ss.getSheetByName(env.x.RG_RETURN_TAB)) env.x.harvestRegistrarReturns();
  env.ss.getSheetByName(env.x.RG_RETURN_TAB).appendRow([new Date(), releaseId, output]);
};

test('the fixture, end to end: released with its text, answered, harvested, validated, never routed', () => {
  const env = load();
  const { fileId } = env.x.installRegistrarFlowFixture();
  env.x.runRegistrarProcessor(); // the first pass makes the three tabs, headers and all
  assert.deepEqual(rows(env.ss.getSheetByName(env.x.RG_STAGE1_TAB))[0], env.x.RG_INPUT_HEADERS);
  assert.deepEqual(rows(env.ss.getSheetByName(env.x.RG_STAGE2_TAB))[0], env.x.RG_INPUT_HEADERS);
  assert.deepEqual(rows(env.ss.getSheetByName(env.x.RG_RETURN_TAB))[0], env.x.RG_RETURN_HEADERS);

  env.x.runRegistrarMicrobatch();
  assert.equal(ledgerRow(env, fileId)[2], 'COG_1_ACTIVE');
  const [in1] = inputRows(env, env.x.RG_STAGE1_TAB);
  assert.match(in1[1], new RegExp('^' + fileId + '\\|1\\|\\d+$'));
  assert.match(in1[3], /minor-league ballpark/, 'the draft\'s text, so the flow reads no Drive');
  assert.equal(in1[4], 'READY');

  flowAnswers(env, in1[1], '```json\n' + STAGE1_OK + '\n```');
  env.x.runRegistrarProcessor();
  assert.equal(ledgerRow(env, fileId)[2], 'READY_FOR_COG_2', 'harvested and validated in one pass');
  assert.equal(ledgerRow(env, fileId)[3], STAGE1_OK, 'the fence is stripped');

  env.x.runRegistrarMicrobatch();
  const [in2] = inputRows(env, env.x.RG_STAGE2_TAB);
  assert.match(in2[3], /^SOURCE DOCUMENT \(the curriculum draft\):\n/);
  assert.match(in2[3], /STAGE 1 OUTPUT TO VERIFY[^\n]*\n\{"doc_uid"/);
  assert.match(in2[3], /MASTER VECTOR PRIMER[^\n]*\n\(No VECTOR_\* docs/);

  flowAnswers(env, in2[1], STAGE2_OK);
  env.x.runRegistrarProcessor();
  assert.equal(ledgerRow(env, fileId)[2], 'READY_FOR_TRANSLATION');
  env.x.runRegistrarProcessor();
  const done = ledgerRow(env, fileId);
  assert.equal(done[2], 'COMPLETELY_ROUTED');
  assert.equal(done[5], '(fixture: not routed)');

  assert.equal(env.x.checkRegistrarFlowLiveness().everAnswered, true);
  assert.equal(env.x.checkRegistrarFlowBinding().ok, true);
  env.x.removeRegistrarFlowFixtures();
  assert.equal(rows(env.ledger).length, 1);
});

test('an answer to an old release is set aside, never applied', () => {
  const env = load();
  const fileId = queueDraft(env, 'Draft about ticket pricing.');
  env.x.runRegistrarMicrobatch();
  flowAnswers(env, fileId + '|1|123', STAGE1_OK);
  const out = env.x.harvestRegistrarReturns();
  assert.equal(out.stale, 1);
  assert.equal(ledgerRow(env, fileId)[2], 'COG_1_ACTIVE');
  assert.equal(rows(env.ss.getSheetByName(env.x.RG_RETURN_TAB))[1][3], 'STALE');
});

test('a Stage 1 answer that shares nothing with the draft bounces it back, counted', () => {
  const env = load();
  const draft = ('The bullpen catcher logs every warm-up pitch in the Riverhawks scorebook, and the ' +
    'groundskeeper drags the infield between innings. ').repeat(6);
  const fileId = queueDraft(env, draft);
  env.x.runRegistrarMicrobatch();
  const [in1] = inputRows(env, env.x.RG_STAGE1_TAB);
  flowAnswers(env, in1[1], JSON.stringify({ doc_uid: '', intervention_triage: {}, architect_data: { x: 'photosynthesis chlorophyll' },
    muse_data: {}, developer_data: {}, aligner_data: {}, rtp_data: {} }));
  const out = env.x.harvestRegistrarReturns();
  assert.equal(out.notGrounded, 1);
  const r = ledgerRow(env, fileId);
  assert.equal(r[2], 'QUEUED_FOR_COG_1');
  assert.equal(r[6], 1);
  assert.match(r[7], /not grounded/);
});

// The first live fixture run (11-02) returned this: the schema with empty
// defaults, nothing from the draft. The fixture was then under
// SR_GROUNDEDNESS_MIN_CHARS, so the check was skipped and it was harvested.
const STAGE1_EMPTY_DEFAULTS = JSON.stringify({ doc_uid: '',
  intervention_triage: { human_intervention_required: false, target_entity: 'Student', friction_source: '', pedagogical_gap_identified: '' },
  architect_data: { structural_dependencies: [], external_apis_requested: [], data_models_defined: false, complexity_score: 1 },
  muse_data: { student_agency_level: 'moderate', relational_flow_metrics: [], ux_friction_points: [], rigid_constraints_detected: [] },
  developer_data: { required_workspace_apis: [], state_change_triggers: [], idempotency_risks: [], code_formatting_dod: true },
  aligner_data: { canonical_laws_cited: [], pedagogical_dissonance_flags: [], vector_weights: {} },
  rtp_data: { temporal_urgency: 'normal', suggested_rid_lead: '', hitl_firewall_status: true } });

test('the fixture is long enough to be grounding-checked: empty defaults bounce, an answer that read it passes', () => {
  const env = load();
  const { fileId } = env.x.installRegistrarFlowFixture();
  env.x.runRegistrarMicrobatch();
  const [first] = inputRows(env, env.x.RG_STAGE1_TAB);
  assert.ok(first[3].length >= env.x.SR_GROUNDEDNESS_MIN_CHARS, 'under the minimum, the check is skipped');
  flowAnswers(env, first[1], STAGE1_EMPTY_DEFAULTS);
  assert.equal(env.x.harvestRegistrarReturns().notGrounded, 1);
  assert.equal(ledgerRow(env, fileId)[2], 'QUEUED_FOR_COG_1');

  env.x.runRegistrarMicrobatch();
  const second = inputRows(env, env.x.RG_STAGE1_TAB)[1];
  const read = JSON.parse(STAGE1_EMPTY_DEFAULTS);
  read.doc_uid = 'BALLPARK-L07';
  read.developer_data.required_workspace_apis = ['Google Sheets', 'Google Forms', 'Google Classroom'];
  flowAnswers(env, second[1], JSON.stringify(read));
  assert.equal(env.x.harvestRegistrarReturns().harvested, 1);
});

test('an answer saying it could not read its source is not grounded, however short', () => {
  const env = load();
  const fileId = queueDraft(env, 'Short draft.');
  env.x.runRegistrarMicrobatch();
  const [in1] = inputRows(env, env.x.RG_STAGE1_TAB);
  flowAnswers(env, in1[1], 'I was unable to access the document. ' + STAGE1_OK);
  assert.equal(env.x.harvestRegistrarReturns().notGrounded, 1, 'the phrase list is 12\'s SR_NON_ACCESS_PHRASES');
  assert.equal(ledgerRow(env, fileId)[2], 'QUEUED_FOR_COG_1');
});

test('a file that is not a Google Doc fails at once, with what to do, and is never released', () => {
  const env = load();
  const fileId = queueDraft(env, 'x', { mime: 'application/pdf', name: 'scan.pdf' });
  env.x.runRegistrarMicrobatch();
  const r = ledgerRow(env, fileId);
  assert.equal(r[2], 'CRITICAL_FAILURE');
  assert.match(r[7], /not a Google Doc.*Save as Google Docs/);
  assert.equal(inputRows(env, env.x.RG_STAGE1_TAB).length, 0);
});

test('a Release_ID bound to the wrong column is marked, and the binding check says so', () => {
  const env = load();
  queueDraft(env, 'Draft.');
  env.x.runRegistrarMicrobatch();
  flowAnswers(env, 'Draft.', STAGE1_OK);
  assert.equal(env.x.harvestRegistrarReturns().badId, 1);
  const b = env.x.checkRegistrarFlowBinding();
  assert.equal(b.ok, false);
  assert.equal(b.badReleaseId, 1);
});

test('liveness: input rows with no answer yet, and no flow has ever answered', () => {
  const env = load();
  queueDraft(env, 'Draft.');
  env.x.runRegistrarMicrobatch();
  const l = env.x.checkRegistrarFlowLiveness();
  assert.equal(l.everAnswered, false);
  assert.equal(l.stages[1].inputs, 1);
  assert.equal(l.stages[1].answered, 0);
});

test('the primer: VECTOR_* docs by name, others left out, and the cell stays under the limit', () => {
  const env = load();
  const { sandbox } = env;
  const folder = sandbox.DriveApp.getRootFolder().createFolder('05_Vector_Repository');
  sandbox.DriveApp._registerFolder(folder);
  sandbox.PropertiesService.getScriptProperties().setProperty('ID_05_VECTOR_REPOSITORY', folder.getId());
  [['VECTOR_STUDENT_AGENCY', 'Choice and voice. '.repeat(2000)], ['VECTOR_ASSESSMENT', 'Evidence over points.'],
    ['NOTES', 'not a vector doc']].forEach(([name, body]) => {
    const d = sandbox.DocumentApp.create(name);
    d.getBody().setText(body);
    sandbox.DriveApp.getFileById(d.getId()).moveTo(folder);
  });
  const fileId = queueDraft(env, 'Ballpark draft. '.repeat(3000));
  env.ledger.getRange(2, 3, 1, 2).setValues([['READY_FOR_COG_2', STAGE1_OK]]);
  env.x.runRegistrarMicrobatch();
  const [in2] = inputRows(env, env.x.RG_STAGE2_TAB);
  const cell = in2[3];
  assert.ok(cell.length <= env.x.RG_CELL_MAX, cell.length + ' characters');
  assert.ok(cell.indexOf('### VECTOR_ASSESSMENT') < cell.indexOf('### VECTOR_STUDENT_AGENCY'), 'by name');
  assert.match(cell, /cut short: this doc is longer/);
  assert.doesNotMatch(cell, /not a vector doc/);
  assert.equal(ledgerRow(env, fileId)[2], 'COG_2_ACTIVE');
});

test('the canary passes with the flow stubbed, says so, and leaves no fixture behind', () => {
  const env = load();
  const c = env.x.runRegistrarFlowCanary();
  assert.equal(c.passed, c.total);
  assert.ok(c.steps.some((s) => /STUBBED/.test(s.name)));
  assert.equal(rows(env.ledger).length, 1);
});

// The Calibration Silo is a sheet (operator, 2026-11-23): one CALIBRATION_SILO
// row per persona block of a routed draft, not a JSON doc per draft per folder.
test('a routed draft adds one CALIBRATION_SILO row per persona block', () => {
  const env = load();
  const fileId = queueDraft(env, 'A real unit draft about pricing tickets for a minor-league ballpark promoter.');
  env.x.runRegistrarProcessor();
  env.x.runRegistrarMicrobatch();
  flowAnswers(env, inputRows(env, env.x.RG_STAGE1_TAB)[0][1], STAGE1_OK);
  env.x.runRegistrarProcessor();
  env.x.runRegistrarMicrobatch();
  flowAnswers(env, inputRows(env, env.x.RG_STAGE2_TAB)[0][1], STAGE2_OK);
  env.x.runRegistrarProcessor();
  env.x.runRegistrarProcessor();
  assert.equal(ledgerRow(env, fileId)[2], 'COMPLETELY_ROUTED');
  const silo = rows(env.ss.getSheetByName(env.x.CFG.CALIBRATION_SILO_SHEET));
  assert.deepEqual(silo[0], env.x.CFG.CALIBRATION_SILO_HEADERS);
  assert.deepEqual(silo.slice(1).map((r) => r[3]), ['ARCHITECT', 'MUSE', 'DEVELOPER', 'ALIGNER', 'RTP']);
  assert.ok(silo.slice(1).every((r) => r[1] === fileId && r[2] === 'Unit 3 draft'));
  assert.equal(silo[1][4], JSON.stringify({ topic: 'ticket pricing for a ballpark promoter' }));
});

// B.3 (Loud Checks C2): the rejection reaches the retry, behind
// REGISTRAR_RETRY_FEEDBACK (off by default).
const DRAFT = 'Unit 3: ticket pricing for a minor-league ballpark promoter.\nLesson 1 covers demand.';
const bounceAndRerelease = (env, on) => {
  if (on) env.sandbox.PropertiesService.getScriptProperties().setProperty('REGISTRAR_RETRY_FEEDBACK', 'true');
  const fileId = queueDraft(env, DRAFT);
  env.x.runRegistrarMicrobatch();
  const [first] = inputRows(env, env.x.RG_STAGE1_TAB);
  flowAnswers(env, first[1], '');
  env.x.runRegistrarProcessor();
  assert.equal(ledgerRow(env, fileId)[2], 'QUEUED_FOR_COG_1', 'bounced for no output');
  env.x.runRegistrarMicrobatch();
  const inputs = inputRows(env, env.x.RG_STAGE1_TAB);
  return { first: first[3], retry: inputs[inputs.length - 1][3] };
};

test('retry feedback off: a re-released row\'s input is exactly the first one', () => {
  const { first, retry } = bounceAndRerelease(load(), false);
  assert.equal(first, DRAFT);
  assert.equal(retry, DRAFT);
});

test('retry feedback on: the re-released row carries why it bounced, after its source', () => {
  const { first, retry } = bounceAndRerelease(load(), true);
  assert.equal(first, DRAFT, 'a first release has nothing to feed back');
  assert.equal(retry, DRAFT + '\n\nPREVIOUS ATTEMPT REJECTED (E_EMPTY): Stage 1 flow returned no output.');
});

test('retry feedback: only the last line, a retryable bounce to this stage\'s queue, never a stale one', () => {
  const env = load();
  const fb = env.x._rgRetryFeedback_;
  const line = (code, detail, to) => '[2026-12-05 10:00:00] ' + code + ': ' + detail + ' — bounced to ' + to + '.';
  assert.equal(fb(line('E_PARSE', 'Stage 1 JSON.parse failed: x', 'QUEUED_FOR_COG_1'), 1),
    '\n\nPREVIOUS ATTEMPT REJECTED (E_PARSE): Stage 1 JSON.parse failed: x');
  assert.equal(fb(line('E_CURATOR_REJECT', 'judged invalid', 'READY_FOR_COG_2'), 2),
    '\n\nPREVIOUS ATTEMPT REJECTED (E_CURATOR_REJECT): judged invalid');
  assert.equal(fb(line('E_PARSE', 'x', 'READY_FOR_COG_2'), 1), '', 'another stage\'s bounce');
  assert.equal(fb(line('E_STALE', 'Stale in COG_1_ACTIVE', 'QUEUED_FOR_COG_1'), 1), '', 'a stale release');
  assert.equal(fb(line('E_TRANSLATE', 'x', 'PENDING_VALIDATION_2'), 2), '', 'not a release');
  assert.equal(fb(line('E_PARSE', 'x', 'QUEUED_FOR_COG_1') + '\n[2026-12-05 11:00:00] E_UNREADABLE: gone — CRITICAL_FAILURE (no retry can fix this).', 1), '');
  assert.equal(fb('[2026-12-05 10:00:00] Stage 1 JSON.parse failed (before codes) — bounced to QUEUED_FOR_COG_1.', 1), '', 'uncoded');
  assert.equal(fb('', 1), '');
  const long = fb(line('E_MISSING_KEY', 'k'.repeat(1000), 'QUEUED_FOR_COG_1'), 1);
  assert.equal(long.length, env.x.RG_FEEDBACK_MAX);
  assert.ok(long.endsWith('…'));
});

test('retry feedback on, Stage 2: the section sits after the source, before Stage 1\'s output', () => {
  const env = load();
  env.sandbox.PropertiesService.getScriptProperties().setProperty('REGISTRAR_RETRY_FEEDBACK', 'true');
  const fileId = queueDraft(env, DRAFT);
  env.ledger.getRange(2, 3, 1, 2).setValues([['READY_FOR_COG_2', STAGE1_OK]]);
  env.ledger.getRange(2, 8).setValue('[2026-12-05 10:00:00] E_CURATOR_REJECT: Stage 2 judged Stage 1 invalid. — bounced to READY_FOR_COG_2.');
  env.x.runRegistrarMicrobatch();
  assert.equal(ledgerRow(env, fileId)[2], 'COG_2_ACTIVE');
  const [in2] = inputRows(env, env.x.RG_STAGE2_TAB);
  assert.ok(in2[3].includes(DRAFT + '\n\nPREVIOUS ATTEMPT REJECTED (E_CURATOR_REJECT): Stage 2 judged Stage 1 invalid.\n\nSTAGE 1 OUTPUT TO VERIFY'), in2[3].slice(0, 400));
  assert.ok(in2[3].length <= env.x.RG_CELL_MAX);
});

// 7.6 (Loud Checks C3): Stage 1 quotes its draft; the harvest checks each
// quote against the text the model was given. Made-up drafts.
const EV_DRAFT = 'Students price a minor-league ballpark ticket for opening night.\n' +
  'Each team writes a one-page plan that weighs “fan loyalty” against the cost of the promotion.   ' +
  'The teacher reviews the plan with the class on Friday.';

test('evidence: quotes verified against the draft; one shared word, a paraphrase or too few fail; a short draft needs one', () => {
  const { x } = load();
  const ok = { evidence: ['price a minor-league ballpark ticket', 'weighs "fan loyalty" against the cost'] };
  assert.deepEqual(JSON.parse(JSON.stringify(x._rgCheckEvidence_(EV_DRAFT, ok, 2))), { ok: true }, 'curly quotes and spacing still verify');
  const oneWord = x._rgCheckEvidence_(EV_DRAFT, { evidence: ['ballpark photosynthesis lesson', 'chlorophyll in the leaves'] }, 2);
  assert.deepEqual([oneWord.ok, oneWord.code], [false, 'E_EVIDENCE_UNVERIFIED'], 'sharing one word is not a quote');
  assert.match(oneWord.reason, /^evidence quote\(s\) 1, 2 of 2 not found/);
  assert.doesNotMatch(oneWord.reason, /ballpark|chlorophyll/, 'positions, never the text');
  const para = x._rgCheckEvidence_(EV_DRAFT, { evidence: ['students set a price for a ticket', 'teams write a short plan'] }, 2);
  assert.equal(para.code, 'E_EVIDENCE_UNVERIFIED', 'a paraphrase is not a quote');
  const missing = x._rgCheckEvidence_(EV_DRAFT, { architect_data: {} }, 2);
  assert.deepEqual([missing.code, missing.reason], ['E_EVIDENCE_MISSING', '0 evidence quote(s); 2 needed (no evidence key).']);
  assert.equal(x._rgCheckEvidence_(EV_DRAFT, { evidence: ['price a minor-league ballpark ticket'] }, 2).code, 'E_EVIDENCE_MISSING');
  assert.equal(x._rgCheckEvidence_('Price one ticket.', { evidence: ['Price one ticket'] }, 2).ok, true, 'a short draft needs one');
  assert.equal(x._rgCheckEvidence_(EV_DRAFT, { evidence: ['ticket', 'the plan'] }, 2).code, 'E_EVIDENCE_UNVERIFIED', 'under 12 characters');
  assert.equal(x._rgCheckEvidence_(null, {}, 2).ok, true, 'no input row: nothing to check');
});

function stage1(evidence) {
  return JSON.stringify({ doc_uid: '', evidence, intervention_triage: { human_intervention_required: false },
    architect_data: { topic: 'ticket pricing for a ballpark promoter, fan loyalty and a one-page plan' },
    muse_data: {}, developer_data: {}, aligner_data: {}, rtp_data: {} });
}

test('evidence, report mode (the default): nothing bounces; the week counts what enforce would', () => {
  const env = load();
  const fileId = queueDraft(env, EV_DRAFT);
  env.x.runRegistrarMicrobatch();
  const [in1] = inputRows(env, env.x.RG_STAGE1_TAB);
  flowAnswers(env, in1[1], stage1(['students set a price for a ticket', 'teams write a short plan']));
  env.x.runRegistrarProcessor();
  assert.equal(ledgerRow(env, fileId)[2], 'READY_FOR_COG_2', 'reported, not bounced');
  assert.match(env.x.registrarEvidenceLine_(), /^Evidence quotes \(report, week of \d{4}-\d{2}-\d{2}\): 1 Stage 1 output\(s\) checked; would bounce: E_EVIDENCE_UNVERIFIED 1\.$/);
  assert.match(JSON.stringify(env.x.getRegistrarStatus().evidence), /would bounce: E_EVIDENCE_UNVERIFIED 1/);
});

test('evidence, enforce: an unverified quote bounces the draft with its code; verified quotes go on; off checks nothing', () => {
  const env = load();
  const props = env.sandbox.PropertiesService.getScriptProperties();
  props.setProperty('REGISTRAR_EVIDENCE_MODE', 'enforce');
  const fileId = queueDraft(env, EV_DRAFT);
  env.x.runRegistrarMicrobatch();
  let [in1] = inputRows(env, env.x.RG_STAGE1_TAB);
  flowAnswers(env, in1[1], stage1(['students set a price for a ticket', 'teams write a short plan']));
  env.x.runRegistrarProcessor();
  const bounced = ledgerRow(env, fileId);
  assert.equal(bounced[2], 'QUEUED_FOR_COG_1');
  assert.match(bounced[7], /E_EVIDENCE_UNVERIFIED: Stage 1 evidence: evidence quote\(s\) 1, 2 of 2 not found/);
  assert.equal(rows(env.ss.getSheetByName(env.x.RG_RETURN_TAB))[1][3], 'NO_EVIDENCE');
  env.x.runRegistrarMicrobatch();
  in1 = inputRows(env, env.x.RG_STAGE1_TAB).slice(-1)[0];
  flowAnswers(env, in1[1], stage1(['price a minor-league ballpark ticket', 'The teacher reviews the plan with the class']));
  env.x.runRegistrarProcessor();
  assert.equal(ledgerRow(env, fileId)[2], 'READY_FOR_COG_2', 'verified quotes pass');

  const off = load();
  off.sandbox.PropertiesService.getScriptProperties().setProperty('REGISTRAR_EVIDENCE_MODE', 'off');
  const f2 = queueDraft(off, EV_DRAFT);
  off.x.runRegistrarMicrobatch();
  const [o1] = inputRows(off, off.x.RG_STAGE1_TAB);
  flowAnswers(off, o1[1], stage1([]));
  off.x.runRegistrarProcessor();
  assert.equal(ledgerRow(off, f2)[2], 'READY_FOR_COG_2');
  assert.equal(off.x.registrarEvidenceLine_(), '', 'off: nothing checked, nothing counted');
});

