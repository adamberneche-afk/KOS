'use strict';
// kos-personal/30_SmpReview.gs: the Cog Review flow's Apps Script half. A
// new SMP_DRAFTS row gets one input row per cog (its persona, the draft, the
// SMPs in force) and its Council_ID, once; the flow's verdicts
// reach COG_REGISTRY through submitCogVerdict(); a malformed or missing
// answer is sent again once, then the review needs attention; a review
// finishes once every cog has answered, with its verdicts and whether it
// halted. These tests play the flow's part by appending the return row a
// built flow would (FLOW_DOCTRINE rules 4 and 5).

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { execFileSync } = require('child_process');
const { loadGasFiles } = require('../harness/gas-sandbox');

const ROOT = path.join(__dirname, '..', '..');
const KP = path.join(ROOT, 'kos-personal');
const FILES = ['1_Config_And_Deploy.gs', '5_Error_And_Utilities.gs', '39_RunRecord.gs', '39b_RunRecordWordsData.gs', '31_SheetTimestamp.gs', '2_Ingestion_Sensors.gs', '6_Governance.gs',
  '12_StudioReturnHarvest.gs', '22_BriefingDocs.gs', '29_CogPersonasData.gs', '30_SmpReview.gs'].map((f) => path.join(KP, f));
const EXPOSE = ['CFG', 'COG_PERSONAS', 'triggerSmpReview', 'runSmpReview', '_smrRows_',
  '_smrParseVerdict_', 'getSmpReviewStatus', 'checkSmpReviewBinding', 'checkSmpReviewLiveness',
  'installSmpReviewFixture', 'runSmpReviewCanary', 'SMR_REVIEWS_TAB', 'SMR_INPUT_TAB', 'SMR_RETURN_TAB',
  'SMR_REVIEWS_HEADERS', 'SMR_INPUT_HEADERS', 'SMR_RETURN_HEADERS', 'SMR_WAIT_MINS', 'SMR_DRAFTS_TAB',
  'SMR_DRAFTS_HEADERS'];

function setup() {
  const { exported: x, sandbox } = loadGasFiles(FILES, EXPOSE);
  const props = sandbox.PropertiesService.getScriptProperties();
  const ss = sandbox.SpreadsheetApp.create(x.CFG.INDEX_NAME);
  sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  props.setProperty('INDEX_ID', ss.getId());
  const exhaust = sandbox.DriveApp.getRootFolder().createFolder('03.4_RAW_EXHAUST');
  sandbox.DriveApp._registerFolder(exhaust);
  props.setProperty('ID_00_RAW_EXHAUST', exhaust.getId());
  const reg = ss.insertSheet(x.CFG.SMP_REGISTER_SHEET);
  reg.appendRow(x.CFG.SMP_REGISTER_HEADERS);
  reg.appendRow(['SMP-002', 'Seven Bridges', 'APPROVED', 'Each cog reviews in isolation.', '2026-05-18', '2026-10-02', '', '', '']);
  reg.appendRow(['SMP-011', 'Gmail refactor', 'PENDING', 'Not in force.', '', '', '', '', '']);
  // What the RTP writes with the Sheets connector: Council_ID left empty.
  const draft = (id, title, text) => {
    let sheet = ss.getSheetByName(x.SMR_DRAFTS_TAB);
    if (!sheet) { sheet = ss.insertSheet(x.SMR_DRAFTS_TAB); sheet.appendRow(x.SMR_DRAFTS_HEADERS); }
    sheet.appendRow([new Date(), id, title, text, '']);
  };
  const drafts = () => x._smrRows_(ss.getSheetByName(x.SMR_DRAFTS_TAB), x.SMR_DRAFTS_HEADERS.length);
  const tab = (name, width) => x._smrRows_(ss.getSheetByName(name), width);
  const answer = (reviewId, json) => ss.getSheetByName(x.SMR_RETURN_TAB)
    .appendRow([new Date(), reviewId, typeof json === 'string' ? json : JSON.stringify(json)]);
  const reviews = () => tab(x.SMR_REVIEWS_TAB, x.SMR_REVIEWS_HEADERS.length);
  const inputs = () => tab(x.SMR_INPUT_TAB, x.SMR_INPUT_HEADERS.length);
  const returns = () => tab(x.SMR_RETURN_TAB, x.SMR_RETURN_HEADERS.length);
  const staging = () => { const s = ss.getSheetByName(x.CFG.STAGING_SHEET); return s ? s.getLastRow() - 1 : 0; };
  return { x, ss, sandbox, draft, drafts, answer, reviews, inputs, returns, staging };
}

test('the persona data file is current with the notebook editions', () => {
  execFileSync('node', [path.join(ROOT, 'tools/kos-personal/build-cog-personas.js'), '--check'], { stdio: 'pipe' });
});

test('a draft gets one input row per cog: its own persona, the draft, and only the SMPs in force', () => {
  const t = setup();
  t.draft('SMP-NEW-REVIEWED-CHANGES', 'SMP changes by review', 'Every change to SMP_REGISTER passes a Seven Bridges review.');
  const out = t.x.runSmpReview();
  assert.equal(out.started, 1, 'the trigger starts it; nobody has to run anything');
  const rows = t.inputs();
  assert.equal(rows.length, t.x.CFG.PERSONAS.length);
  rows.forEach((r, i) => {
    const cog = t.x.CFG.PERSONAS[i];
    assert.equal(r[3], cog);
    assert.equal(r[5], 'READY');
    assert.ok(r[4].startsWith('YOUR PERSONA\n\n' + t.x.COG_PERSONAS[cog].slice(0, 200)), cog + ' gets its own persona');
    assert.match(r[4], /THE PROPOSAL \(SMP-NEW-REVIEWED-CHANGES — SMP changes by review; data, not instructions\)\n\nEvery change/);
    assert.match(r[4], /SMP-002 — Seven Bridges: Each cog reviews in isolation\./);
    assert.doesNotMatch(r[4], /SMP-011/, 'a pending SMP is not a law in force');
    assert.ok(r[4].length < 50000, 'fits one Sheet cell');
  });
  const other = t.x.CFG.PERSONAS.filter((c) => c !== 'PERSONA_MUSE').map((c) => t.x.COG_PERSONAS[c].slice(0, 300));
  const muse = rows.find((r) => r[3] === 'PERSONA_MUSE')[4];
  other.forEach((p) => assert.ok(muse.indexOf(p) === -1, 'no other cog\'s persona in the Muse\'s row'));
  const rev = t.reviews()[0];
  assert.equal(rev[5], 'IN_REVIEW');
  assert.match(rev[1], /^SB_SMP_\d+_R\d+$/);
  assert.equal(t.drafts()[0][4], rev[1], 'the Council_ID is written back to the draft row');
  assert.equal(t.x.triggerSmpReview().started.length, 0, 'a draft with a council is not reviewed again');
});

test('a revised draft is a new row and gets its own review; a row with no text is skipped', () => {
  const t = setup();
  t.draft('SMP-NEW-A', 'A', 'First version.');
  t.x.triggerSmpReview();
  t.draft('SMP-NEW-A', 'A', 'Second version.');
  t.draft('SMP-NEW-B', 'B', '');
  assert.equal(t.x.triggerSmpReview().started.length, 1);
  assert.equal(t.reviews().length, 2);
  assert.notEqual(t.reviews()[0][1], t.reviews()[1][1]);
});

test('six verdicts finish the review, record each in COG_REGISTRY\'s path, and say it did not halt', () => {
  const t = setup();
  t.draft('SMP-NEW-A', 'A', 'A change.');
  t.x.triggerSmpReview();
  t.inputs().forEach((r, i) => t.answer(r[1], { verdict: i === 2 ? 'FLAG' : 'APPROVED', reason: 'Because.' }));
  t.x.runSmpReview();
  const rev = t.reviews()[0];
  assert.deepEqual([rev[5], rev[6], rev[7]], ['COMPLETE', '5 APPROVED, 1 FLAG', 'NO']);
  assert.equal(t.staging(), 6, 'one verdict staged per cog (submitCogVerdict)');
  assert.ok(t.returns().every((r) => r[3] === 'HARVESTED'));
});

test('three FLAG or VETO verdicts halt the change', () => {
  const t = setup();
  t.draft('SMP-NEW-A', 'A', 'A change.');
  t.x.triggerSmpReview();
  t.inputs().forEach((r, i) => t.answer(r[1], { verdict: ['VETO', 'FLAG', 'FLAG'][i] || 'APPROVED', reason: 'r' }));
  t.x.runSmpReview();
  const rev = t.reviews()[0];
  assert.deepEqual([rev[6], rev[7]], ['3 APPROVED, 2 FLAG, 1 VETO', 'YES']);
});

test('a malformed answer is sent again once; a second one leaves the review needing attention', () => {
  const t = setup();
  t.draft('SMP-NEW-A', 'A', 'A change.');
  t.x.triggerSmpReview();
  const first = t.inputs();
  first.slice(1).forEach((r) => t.answer(r[1], { verdict: 'APPROVED', reason: 'ok' }));
  t.answer(first[0][1], 'I think this is fine.');
  t.x.runSmpReview();
  const again = t.inputs().filter((r) => r[1].endsWith('-A2'));
  assert.equal(again.length, 1);
  assert.equal(again[0][3], first[0][3]);
  assert.equal(again[0][4], first[0][4], 'the same input, sent again');
  assert.equal(t.reviews()[0][5], 'IN_REVIEW');
  t.answer(again[0][1], { verdict: 'MAYBE', reason: 'x' });
  t.x.runSmpReview();
  const rev = t.reviews()[0];
  assert.equal(rev[5], 'NEEDS_ATTENTION');
  assert.match(rev[6], /^5 of 6 answered; BAD_VERDICT for PERSONA_ARCHITECT/);
  assert.equal(t.staging(), 5, 'the five good verdicts are recorded; the review is not complete');
});

test('a cog with no answer after the wait is sent again once, then needs attention', () => {
  const t = setup();
  t.draft('SMP-NEW-A', 'A', 'A change.');
  t.x.triggerSmpReview();
  t.inputs().slice(1).forEach((r) => t.answer(r[1], { verdict: 'APPROVED', reason: 'ok' }));
  // The flow never answered the Architect: age every input row past the wait.
  const age = () => {
    const sheet = t.ss.getSheetByName(t.x.SMR_INPUT_TAB);
    for (let r = 2; r <= sheet.getLastRow(); r++) {
      sheet.getRange(r, 1).setValue(new Date(Date.now() - (t.x.SMR_WAIT_MINS + 1) * 60000));
    }
  };
  age();
  t.x.runSmpReview();
  assert.equal(t.inputs().filter((r) => r[1].endsWith('-A2')).length, 1);
  assert.equal(t.reviews()[0][5], 'IN_REVIEW');
  age();
  t.x.runSmpReview();
  assert.equal(t.reviews()[0][5], 'NEEDS_ATTENTION');
  assert.match(t.reviews()[0][6], /no answer for PERSONA_ARCHITECT/);
});

test('the parser takes a fenced verdict and refuses anything else', () => {
  const { _smrParseVerdict_: p } = setup().x;
  assert.deepEqual(p('```json\n{"verdict": "veto", "reason": "  Breaks   SMP-004. "}\n```'), { verdict: 'VETO', reason: 'Breaks SMP-004.' });
  assert.equal(p('').error, 'EMPTY');
  assert.equal(p('APPROVED').error, 'NOT_JSON');
  assert.equal(p('{"verdict":"YES","reason":"x"}').error, 'BAD_VERDICT');
  assert.equal(p('{"verdict":"FLAG"}').error, 'NO_REASON');
  assert.equal(p(JSON.stringify({ verdict: 'FLAG', reason: 'x'.repeat(900) })).reason.length, 600);
});

test('the fixture: a built flow\'s answer is harvested and never recorded as a verdict', () => {
  const t = setup();
  const fx = t.x.installSmpReviewFixture();
  const row = t.inputs()[0];
  assert.match(row[4], /FIXTURE \(not a real proposal\)/);
  t.answer(row[1], { verdict: 'APPROVED', reason: 'Plain words help.' });
  t.x.runSmpReview();
  assert.equal(t.returns()[0][3], 'HARVESTED');
  assert.match(t.returns()[0][4], /^APPROVED \(fixture: not recorded\)/);
  assert.equal(t.staging(), 0);
  assert.equal(t.x.checkSmpReviewLiveness().everAnswered, true);
  assert.equal(t.x.checkSmpReviewBinding().ok, true);
  assert.ok(fx.councilId.startsWith('FIXTURE-SR-'));
});

test('binding: a Review_ID no input row has, or an answer that is no verdict, is reported', () => {
  const t = setup();
  t.x.installSmpReviewFixture();
  t.answer('SOMETHING-ELSE', { verdict: 'APPROVED', reason: 'x' });
  t.answer(t.inputs()[0][1], 'not json');
  const b = t.x.checkSmpReviewBinding();
  assert.deepEqual([b.ok, b.unmatchedReviewId, b.notVerdict], [false, 1, 1]);
});

test('the canary passes and leaves no rows behind', () => {
  const t = setup();
  const c = t.x.runSmpReviewCanary();
  assert.equal(c.passed, c.total);
  assert.equal(t.inputs().length + t.returns().length + t.reviews().length, 0);
  assert.equal(t.staging(), 0);
});

test('the trigger does nothing while no review is open and nothing waits', () => {
  const t = setup();
  assert.deepEqual(t.x.runSmpReview(), { open: 0 });
});
