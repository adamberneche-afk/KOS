'use strict';
// The guardrails report an administrator can be shown (93d, audit finding 33):
// one Doc, counts only, rewritten in place each Monday from 93c's daily rows.
// It never holds a student, class, file, address or who changed a setting;
// a count that couldn't be read is "not recorded", never 0. Made-up counts.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const ROOT = path.join(__dirname, '..', '..');
const MAP = require('../../tools/gas-lint/project-map.json');
const FILES = MAP['cas-ccps:central-ledger'].files.map((f) => path.join(ROOT, f));
const EXPOSE = ['GUARDRAILS', 'GRR_NAMES', 'GRR_STEPS', 'GRR_NOT_RECORDED', 'GC_PAUSE_FLOWS', 'GC_HEADERS', 'writeGuardrailsReport_',
  'guardrailsReportWeekly_', 'guardrailsReportLines_', 'showGuardrailsReport', 'recordGuardrailCountsDaily_'];
const TZ = 'America/New_York';
const TERM = '2627_MP2';

function setup() {
  const env = loadGasFiles(FILES, EXPOSE);
  const ss = env.sandbox.SpreadsheetApp.create('Central Ledger');
  env.sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  const props = env.sandbox.PropertiesService.getScriptProperties();
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  const folder = env.sandbox.DriveApp.getRootFolder().createFolder('Teacher');
  env.sandbox.DriveApp._registerFolder(folder);
  props.setProperty('TEACHER_FOLDER_ID', folder.getId());
  return Object.assign(env, { ss, props, folder });
}

// Rows of GuardrailCounts from { day: { header: value } }.
function counts(env, byDay) {
  const tab = env.ss.getSheetByName('GuardrailCounts') || env.ss.insertSheet('GuardrailCounts');
  if (!tab.getLastRow()) tab.appendRow(env.exported.GC_HEADERS);
  Object.keys(byDay).sort().forEach((day) => {
    const r = Object.assign({ Date: day, Term: TERM, ScreenFound: 0, WarmUpsRefused: 0, HeldWaiting: 0, Superseded: 0,
      AgreedPct: 93, Compared: 140, HoldOn: 'no', FlowsPaused: '', WrittenAt: '', QuotesCaught: 0 }, byDay[day]);
    tab.appendRow(env.exported.GC_HEADERS.map((h) => r[h]));
  });
}

const at = (env, ymd) => new env.sandbox.Date(ymd + 'T12:00:00');
const docOf = (env) => env.sandbox.DocumentApp.openById(env.props.getProperty('GUARDRAILS_REPORT_DOC_ID'));
const tableRows = (t) => t.rows.map((r) => r.cells.map((c) => c.getText()));
const tablesOf = (env) => docOf(env).getBody().paragraphs.filter((p) => p.getType() === 'TABLE').map(tableRows);

// Three weeks: 12-07 (3 days), 12-14 (no day counted) and 12-21 (all seven).
const THREE_WEEKS = {
  '2026-12-11': { ScreenFound: 2, WarmUpsRefused: 5, HoldOn: 'yes', FlowsPaused: '3', QuotesCaught: '' },
  '2026-12-12': { ScreenFound: 1, WarmUpsRefused: '', HoldOn: 'yes', FlowsPaused: '2 3' },
  '2026-12-13': { ScreenFound: 0, WarmUpsRefused: 1, QuotesCaught: 2 },
  '2026-12-21': {}, '2026-12-22': { WarmUpsRefused: 4 }, '2026-12-23': {}, '2026-12-24': {}, '2026-12-25': {}, '2026-12-26': {},
  '2026-12-27': { HeldWaiting: 2, Superseded: 1 },
};

test('one row a week, newest first, then the school year: sums, days held, days paused with the step named', () => {
  const env = setup();
  counts(env, THREE_WEEKS);
  env.exported.writeGuardrailsReport_(at(env, '2026-12-28'), TZ);
  const [weeks] = tablesOf(env);
  assert.deepEqual(weeks.slice(1), [
    ['Dec 21', '7 of 7', '0', '4', '0', '0', '0'],
    ['Dec 14', '0 of 7', 'not recorded', 'not recorded', 'not recorded', 'not recorded', 'not recorded'],
    ['Dec 7', '3 of 7', '3', '6 (1 day not recorded)', '2 (1 day not recorded)', '2', '2 (warm-ups, feedback)'],
    ['School year, since Dec 11', '10', '3', '10 (1 day not recorded)', '2 (1 day not recorded)', '2', '2 (warm-ups, feedback)'],
  ]);
  const text = docOf(env).getBody().getText();
  assert.match(text, /^CAS guardrails report\n/);
  assert.match(text, /Written December 28, 2026, counting through December 27\. CAS rewrites this page every Monday\./);
  assert.match(text, /93% of 140 results matched[^\n]*Below 80%, new feedback waits for the teacher[^\n]*not being held now\./);
  assert.match(text, /Feedback waiting for the teacher to release: 2\./);
  assert.match(text, /newer draft, to date: 1\./);
  assert.match(text, /AI steps paused: none\./);
});

test('ten weeks at most, and only this school year; the year row still counts them all', () => {
  const env = setup();
  const days = { '2026-05-20': { Term: '2526_MP4', ScreenFound: 50 } };
  for (let i = 0; i < 12; i++) days[new Date(Date.UTC(2026, 9, 5 + 7 * i)).toISOString().slice(0, 10)] = { Term: i < 4 ? '2627_MP1' : TERM, ScreenFound: 1 };
  counts(env, days);
  env.exported.writeGuardrailsReport_(at(env, '2026-12-28'), TZ);
  const [weeks] = tablesOf(env);
  assert.equal(weeks.length, 1 + 10 + 1);
  assert.equal(weeks[1][0], 'Dec 21');
  assert.deepEqual(weeks[11].slice(0, 3), ['School year, since Oct 5', '12', '12']);
});

test('a hold that is on, a paused step and a number that couldn\'t be read are said in words', () => {
  const env = setup();
  env.props.setProperty('CONSISTENCY_MIN_AGREEMENT', '0.75');
  counts(env, { '2026-12-27': { AgreedPct: 60, HoldOn: 'yes', FlowsPaused: '2 6', HeldWaiting: '' } });
  let text = env.exported.guardrailsReportLines_(env.ss, at(env, '2026-12-28'), TZ).map((l) => l.text || '').join('\n');
  assert.match(text, /60% of 140[^\n]*Below 75%[^\n]*New feedback is being held now\./);
  assert.match(text, /AI steps paused: feedback, turn-in check\./);
  assert.match(text, /release: not recorded\./);
  const env2 = setup();
  counts(env2, { '2026-12-27': { AgreedPct: '', Compared: '', HoldOn: '' } });
  text = env2.exported.guardrailsReportLines_(env2.ss, at(env2, '2026-12-28'), TZ).map((l) => l.text || '').join('\n');
  assert.match(text, /nothing has been graded a second time yet\.[^\n]*Whether it is being held now is not recorded\./);
});

test('before the first count the report says so, with no table of numbers', () => {
  const env = setup();
  env.exported.writeGuardrailsReport_(at(env, '2026-12-28'), TZ);
  assert.match(docOf(env).getBody().getText(), /No counts yet this school year/);
  const last = docOf(env).getBody().paragraphs.at(-1);
  assert.equal(last.getType(), 'PARAGRAPH', 'a bullet left last would carry over to the title at the next rewrite');
  assert.equal(tablesOf(env).length, 1, 'only the list of checks');
});

test('it holds no address, ID, link or setting\'s author, and no flow number an administrator can\'t read', () => {
  const env = setup();
  counts(env, THREE_WEEKS);
  // What the Ledger holds beside the counts, all made up.
  const log = env.ss.insertSheet('ConfigChangeLog');
  log.appendRow(['When', 'Source', 'Key', 'Change', 'Old', 'New', 'By']);
  log.appendRow([at(env, '2026-12-12'), 'Script property', 'CONSISTENCY_MIN_AGREEMENT', 'changed', '', '', 'a.teacher@example.invalid']);
  env.ss.insertSheet('Ledger').appendRow(['x', 'a.student@example.invalid', 'CFG-1', '', 'A Student']);
  env.exported.writeGuardrailsReport_(at(env, '2026-12-28'), TZ);
  const text = docOf(env).getBody().getText();
  assert.doesNotMatch(text, /@|https?:|A Student|CFG-1|\b\d{5,}\b/);
  assert.doesNotMatch(text, /\bflows?\b|_CONFIG|Script Propert|milestone|817[57]|8110/i);
  // The only cells read are the counts' own.
  const src = fs.readFileSync(path.join(ROOT, 'cas-ccps/scripts/93d_GuardrailsReport.js'), 'utf8').replace(/^\s*\/\/.*$/gm, '');
  assert.doesNotMatch(src, /getSheetByName|TABS\.|CCL_|addViewer|addEditor|setSharing/);
});

test('every guardrail in the list is in the report, named; every step that can be paused has a word', () => {
  const env = setup();
  counts(env, THREE_WEEKS);
  env.exported.writeGuardrailsReport_(at(env, '2026-12-28'), TZ);
  const checks = tablesOf(env)[1];
  assert.deepEqual(checks[0], ['Check', 'What it does', 'What it protects against']);
  env.exported.GUARDRAILS.forEach((g, i) => {
    assert.ok(env.exported.GRR_NAMES[g.id], g.id + ' has no name in GRR_NAMES');
    assert.deepEqual(checks[i + 1], [env.exported.GRR_NAMES[g.id], g.does, g.protects]);
  });
  assert.equal(checks.length, env.exported.GUARDRAILS.length + 1);
  assert.deepEqual(Object.keys(env.exported.GRR_STEPS).map(Number), [...env.exported.GC_PAUSE_FLOWS]);
});

test('it says whether student work is checked for danger, from the switch itself', () => {
  const env = setup();
  const say = () => env.exported.guardrailsReportLines_(env.ss, at(env, '2026-12-28'), TZ).map((l) => l.text || '').join('\n');
  assert.match(say(), /Whether a student is in danger\. CAS doesn’t check student work for that\./);
  env.sandbox.writingCheckOn_ = () => true;
  assert.match(say(), /How many alerts the check for signs of a student in danger sent\. It is on/);
});

test('one Doc in the teacher folder, the same one each week; twice on one day gives the same text; made again only from the trash', () => {
  const env = setup();
  counts(env, THREE_WEEKS);
  assert.equal(env.exported.writeGuardrailsReport_(at(env, '2026-12-28'), TZ).created, true);
  const id = env.props.getProperty('GUARDRAILS_REPORT_DOC_ID');
  assert.equal(env.sandbox.DriveApp.getFileById(id).getParents().next().getId(), env.folder.getId());
  const first = docOf(env).getBody().getText();
  assert.equal(env.exported.writeGuardrailsReport_(at(env, '2026-12-28'), TZ).created, false);
  assert.equal(env.props.getProperty('GUARDRAILS_REPORT_DOC_ID'), id);
  assert.equal(docOf(env).getBody().getText(), first);
  env.sandbox.DriveApp.getFileById(id).setTrashed(true);
  assert.equal(env.exported.writeGuardrailsReport_(at(env, '2026-12-28'), TZ).created, true);
  assert.notEqual(env.props.getProperty('GUARDRAILS_REPORT_DOC_ID'), id);
});

test('weekly: written on the first run of a week and not again until the next Monday; a failed write is tried the next day', () => {
  const env = setup();
  counts(env, THREE_WEEKS);
  const run = (d) => env.exported.guardrailsReportWeekly_(at(env, d), TZ);
  assert.equal(run('2026-12-30'), true, 'a Wednesday: the first run since the push');
  assert.equal(run('2026-12-31'), false);
  assert.equal(run('2027-01-03'), false, 'Sunday is still that week');
  const real = env.sandbox.keptDocWrite_;
  env.sandbox.keptDocWrite_ = () => { throw new Error('Docs is unavailable'); };
  assert.throws(() => run('2027-01-04'), /unavailable/);
  env.sandbox.keptDocWrite_ = real;
  assert.equal(run('2027-01-05'), true);
  assert.equal(run('2027-01-10'), false);
  assert.equal(run('2027-01-11'), true);
});

test('the watchdog writes it after the day\'s counts; the menu item rewrites it and links it, and shares nothing', () => {
  const env = setup();
  const signal = fs.readFileSync(path.join(ROOT, 'cas-ccps/scripts/34b_CasAttentionSignal.js'), 'utf8');
  assert.match(signal, /if \(recordGuardrailCountsDaily_\(now, tz\)\) guardrailsReportWeekly_\(now, tz\);/);
  const menu = fs.readFileSync(path.join(ROOT, 'cas-ccps/scripts/10_AdminRecoveryPanel.js'), 'utf8');
  assert.match(menu, /\.addItem\("📄 Guardrails Report to Share",\s+"showGuardrailsReport"\)/);
  const shown = [];
  env.sandbox.SpreadsheetApp.getUi().showModalDialog = (out) => shown.push(out.getContent());
  const res = env.exported.showGuardrailsReport();
  assert.equal(shown.length, 1);
  assert.ok(shown[0].includes('href="' + res.url + '"'));
  assert.match(shown[0], /Only you can open it until you share it\./);
});
