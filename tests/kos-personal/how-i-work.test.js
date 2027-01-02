'use strict';
// kos-personal/40_HowIWork.gs ("How I work", meta/design/RTP_WORKING_PROFILE_DESIGN.md):
// switched off it makes no tab, doc or primer line whatever a log says, and it
// can't be turned on before its SMP is approved. On: a closeout's finding is
// one PROPOSED row, a named person or a finding with no evidence leaves only a
// LEFT_OUT row without the words, nothing reaches the RTP's doc until the
// operator confirms it, a review is due each quarter, and no finding is logged.
// The whole kos-personal project is loaded, as it runs.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');
const { likeSheets } = require('../harness/like-sheets');

const ROOT = path.join(__dirname, '..', '..');
const FILES = require('../../tools/gas-lint/project-map.json')['kos-personal'].files.map((f) => path.join(ROOT, f));
const DAY1 = '2027-01-11T06:00:00';

const log = (closeout, exchange = 'RTP: Three options, with one recommended.') =>
  'What should I do first?\n\nKOS SESSION LOG — 2027-01-10 — Planning\nHarness: Claude Project\n\n' +
  '[🧠 RTP — EXCHANGE 1]\nOPERATOR: Help me plan.\n' + exchange + '\nDECISION: none\n\n' +
  '[🧠 RTP — CLOSEOUT]\nDecisions made:\n- none\n' + closeout + '\nAlignment:\n- Status at close: GREEN\n';
const OPTIONS = 'Decides best from three options with a recommendation';
const LINE = '- HOW I WORK PROPOSED: ' + OPTIONS + ' (evidence: seen in 9 sessions since 11-02)';

function setup({ on = true } = {}) {
  const env = loadGasFiles(FILES, ['stageHowIWork_', 'howIWorkLines_', 'howIWorkLine_', 'howIWorkKeepUp_', 'turnOnHowIWork',
    'turnOffHowIWork', 'clearHowIWork', 'generateBriefingDocs_', 'generateDailyPrimer', 'submitSessionLog', 'CFG']);
  const { sandbox, exported: x } = env;
  const props = sandbox.PropertiesService.getScriptProperties();
  const ss = sandbox.SpreadsheetApp.create(x.CFG.INDEX_NAME);
  sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  const folder = sandbox.DriveApp.getRootFolder();
  props.setProperty('INDEX_ID', ss.getId());
  props.setProperty('ID_03_1_CURRENT_STATE', folder.getId());
  props.setProperty('ID_00_RAW_EXHAUST', folder.getId());
  props.setProperty('IDENTITY_KEY', 'k');
  props.setProperty(x.CFG.PROP.THESIS_VERIFIED, 'true');
  props.setProperty(x.CFG.PROP.RELATIONAL_TARGETS, 'Partner, my students');
  const printed = [];
  ['log', 'warn', 'error'].forEach((k) => { sandbox.console[k] = (...a) => printed.push(a.join(' ')); });
  const smp = ss.insertSheet('SMP_REGISTER');
  smp.appendRow(x.CFG.SMP_REGISTER_HEADERS);
  if (on) {
    smp.appendRow(['SMP-030', 'How I work: a confirmed profile', 'APPROVED', '', '', '', '', '', '']);
    assert.equal(x.turnOnHowIWork().success, true);
  }
  const rows = () => { const s = ss.getSheetByName('HOW_I_WORK'); return s ? s.getDataRange().getValues().slice(1) : null; };
  const mark = (i, status) => ss.getSheetByName('HOW_I_WORK').getRange(i + 2, 3).setValue(status);
  const morning = (iso) => x.generateBriefingDocs_(folder, new sandbox.Date(iso));
  const doc = () => {
    const id = props.getProperty('KOS_HOW_I_WORK_DOC_ID');
    return id ? sandbox.DocumentApp.openById(id).getBody().getText() : null;
  };
  const line = (iso) => x.howIWorkLine_(new sandbox.Date(iso));
  const stage = (closeout, iso = DAY1, exchange) => ({ ...x.stageHowIWork_('LOG-aaaa1111', log(closeout, exchange), new sandbox.Date(iso)) });
  return { x, sandbox, props, ss, smp, rows, mark, morning, doc, line, stage, printed };
}

test('switched off: a log with a finding, the morning run and the primer leave no tab, doc or line', () => {
  const t = setup({ on: false });
  assert.equal(t.x.submitSessionLog(log(LINE)).success, true);
  const primer = t.x.generateDailyPrimer();
  assert.equal(primer.success, true, primer.message);
  assert.doesNotMatch(primer.message, /HOW_I_WORK/);
  assert.equal(t.rows(), null);
  assert.equal(t.doc(), null);
  assert.equal(t.line(DAY1), '');
  const id = t.props.getProperty('KOS_LATEST_PRIMER_DOC_ID');
  assert.doesNotMatch(t.sandbox.DocumentApp.openById(id).getBody().getText(), /How I work/i);
});

test('it can\'t be turned on until its SMP is approved', () => {
  const t = setup({ on: false });
  assert.match(t.x.turnOnHowIWork().message, /^Still off: SMP_REGISTER has no approved SMP/);
  t.smp.appendRow(['SMP-030', 'How I work', 'PENDING', '', '', '', '', '', '']);
  assert.equal(t.x.turnOnHowIWork().success, false);
  assert.equal(t.rows(), null);
  t.smp.getRange(2, 3).setValue('APPROVED');
  assert.equal(t.x.turnOnHowIWork().success, true);
  assert.deepEqual(t.rows(), [], 'an empty tab');
});

test('from the log to the doc: proposed, then nothing until the operator confirms', () => {
  const t = setup();
  assert.equal(t.x.submitSessionLog(log(LINE)).success, true);
  const [r] = t.rows();
  assert.deepEqual([r[0], r[1], r[2]], [OPTIONS, 'seen in 9 sessions since 11-02', 'PROPOSED']);
  assert.equal(t.line(DAY1), 'How I work: 0 confirmed, 1 waiting for you in the HOW_I_WORK tab.');
  t.morning(DAY1);
  assert.match(t.doc(), /Nothing confirmed yet\. Treat this as "nothing confirmed", never as a finding\./);
  assert.doesNotMatch(t.doc(), /three options/);
  t.mark(0, 'confirmed');
  t.morning('2027-01-12T06:00:00');
  assert.match(t.doc(), new RegExp(OPTIONS + ' \\(confirmed 2027-01-12\\)'));
  assert.match(t.doc(), /What the operator asks for in the moment wins\./);
  assert.equal(t.line('2027-01-13T06:00:00'), 'How I work: 1 confirmed, 0 waiting for you in the HOW_I_WORK tab.');
  assert.equal(t.rows()[0][4], '2027-01-12', 'dated once');
  assert.ok(!t.printed.some((l) => /three options|9 sessions/.test(l)), 'no finding in any log');
});

test('the primer carries the counts', () => {
  const t = setup();
  t.stage(LINE);
  assert.equal(t.x.generateDailyPrimer().success, true);
  const text = t.sandbox.DocumentApp.openById(t.props.getProperty('KOS_LATEST_PRIMER_DOC_ID')).getBody().getText();
  assert.match(text, /How I work: 0 confirmed, 1 waiting for you/);
  assert.doesNotMatch(text, /three options/);
});

test('a finding is added once: not while it waits, is confirmed or was declined; again after it was retired', () => {
  const t = setup();
  assert.deepEqual(t.stage(LINE + '\n' + LINE), { proposed: 1, leftOut: 0, repeats: 1 });
  for (const s of ['CONFIRMED', 'DECLINED', 'REAFFIRMED']) {
    t.mark(0, s);
    assert.equal(t.stage(LINE.replace('Decides best', 'decides  best')).repeats, 1, s);
  }
  t.mark(0, 'RETIRED');
  assert.equal(t.stage(LINE).proposed, 1);
});

test('a person, an ID or no evidence: the words are dropped, and a row says one was left out', () => {
  const t = setup();
  const bad = ['Works best after talking with Marisol (evidence: 3 sessions)', 'Marisol sets the pace (evidence: 3 sessions)',
    'Wants to plan around my students first (evidence: 3 sessions)', 'Writes to a@example.com at night (evidence: 2 sessions)',
    'Wants short answers', 'Prefers mornings (evidence: said so to Marisol)'];
  assert.deepEqual(t.stage(bad.map((b) => '- HOW I WORK PROPOSED: ' + b).join('\n')), { proposed: 0, leftOut: 6, repeats: 0 });
  assert.ok(t.rows().every((r) => r[0] === '' && r[1] === '' && r[2] === 'LEFT_OUT'));
  assert.doesNotMatch(JSON.stringify(t.rows()) + t.printed.join('\n'), /Marisol|example\.com|short answers/);
  assert.match(t.line(DAY1), /0 waiting for you in the HOW_I_WORK tab, 6 left out \(may name a person, or no evidence\)\.$/);
  const good = ['Wants the context before the options (evidence: 6 sessions since 11-02)', 'Does deep work in the evening, often on Sunday (evidence: 4 sessions)',
    'Wants pushback stated once, not argued (evidence: sessions on 11-07 and 12-03)'];
  assert.equal(t.stage(good.map((b) => 'HOW I WORK PROPOSED: ' + b).join('\n')).proposed, 3, 'ordinary findings pass');
});

test('only the final closeout is read: not an exchange that quotes a line, not "none", not a log without one', () => {
  const t = setup();
  assert.deepEqual(t.stage('- HOW I WORK PROPOSED: none', DAY1, 'RTP: The line reads\nHOW I WORK PROPOSED: Likes lists (evidence: 1 session)'),
    { proposed: 0, leftOut: 0, repeats: 0 });
  assert.equal(t.x.howIWorkLines_('HOW I WORK PROPOSED: Likes lists (evidence: 1 session)').length, 0);
});

test('the words are stored as text: a cell that reads as a date or starts with "=" stays as written', () => {
  const t = setup();
  const sheet = likeSheets(t.ss.getSheetByName('HOW_I_WORK'));
  t.stage('- HOW I WORK PROPOSED: =1+1 is how the day should add up (evidence: 2026-11)');
  assert.deepEqual([sheet.getRange(2, 1).getValue(), sheet.getRange(2, 2).getValue()], ['=1+1 is how the day should add up', '2026-11']);
});

test('the review: due after a quarter; a reaffirmed finding is dated; one two reviews passed by is retired', () => {
  const t = setup();
  t.stage(LINE + '\n- HOW I WORK PROPOSED: Wants the context before the options (evidence: 6 sessions)');
  t.mark(0, 'CONFIRMED');
  t.mark(1, 'CONFIRMED');
  t.morning(DAY1);
  assert.doesNotMatch(t.line('2027-04-11T06:00:00'), /Review due/, '90 days');
  assert.match(t.line('2027-04-12T06:00:00'), /Review due: set each finding that is still true to REAFFIRMED, the rest to RETIRED\.$/);
  t.mark(0, 'REAFFIRMED');
  assert.doesNotMatch(t.line('2027-04-13T06:00:00'), /Review due/);
  assert.deepEqual([t.rows()[0][2], t.rows()[0][5], t.rows()[0][4]], ['CONFIRMED', '2027-04-13', '2027-01-11']);
  t.morning('2027-04-13T06:00:00');
  assert.match(t.doc(), /\(confirmed 2027-01-11, reaffirmed 2027-04-13\)/);
  t.morning('2027-07-10T06:00:00');
  assert.match(t.doc(), /context before the options/, '180 days');
  t.morning('2027-07-11T06:00:00');
  assert.doesNotMatch(t.doc(), /context before the options/);
  assert.match(t.doc(), /three options/);
  assert.deepEqual([t.rows()[1][2], t.rows()[1][0]], ['RETIRED', 'Wants the context before the options'], 'kept, not shown');
  assert.match(t.rows()[1][6], /Retired 2027-07-11: not reaffirmed at two reviews\./);
});

test('turning it off or clearing it says so when the doc could not be rewritten', () => {
  const t = setup();
  t.stage(LINE);
  t.mark(0, 'CONFIRMED');
  t.morning(DAY1);
  const open = t.sandbox.DocumentApp.openById;
  t.sandbox.DocumentApp.openById = () => { throw new Error('Service unavailable'); };
  for (const r of [t.x.clearHowIWork(), t.x.turnOffHowIWork()]) {
    assert.equal(r.success, false);
    assert.match(r.message, /could not be rewritten, so the RTP may still read the old findings/);
  }
  t.sandbox.DocumentApp.openById = open;
  t.morning('2027-01-12T06:00:00');
  assert.doesNotMatch(t.doc(), /three options/, 'the next morning clears it');
});

test('turning it off, or clearing it, takes the findings out of the doc at once; the tab stays', () => {
  const t = setup();
  t.stage(LINE);
  t.mark(0, 'CONFIRMED');
  t.morning(DAY1);
  assert.match(t.doc(), /three options/);
  t.x.turnOffHowIWork();
  assert.doesNotMatch(t.doc(), /three options/);
  assert.match(t.doc(), /Switched off\. There is nothing here to use\./);
  assert.equal(t.rows()[0][2], 'CONFIRMED');
  assert.equal(t.stage('- HOW I WORK PROPOSED: Likes lists (evidence: 1 session)').proposed, 0);
  assert.equal(t.x.turnOnHowIWork().success, true);
  t.morning(DAY1);
  assert.match(t.doc(), /three options/);
  assert.match(t.x.clearHowIWork().message, /^1 row\(s\) retired\./);
  assert.doesNotMatch(t.doc(), /three options/);
  assert.equal(t.rows()[0][2], 'RETIRED');
});
