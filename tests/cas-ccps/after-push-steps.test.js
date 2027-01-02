'use strict';
// What follows a push in the operator's own copy (35e_AfterPushSteps.js, run
// by 35d's engine). Pins: the day's steps run by themselves, one time for
// each push; one email goes out, after them, and says what needs the
// operator; the grader's test is sent in one run, read in a later one, always
// cleared away, and a wrong answer is asked about, not tried again; the
// repairs of stored data count first, run only between 1:00 and 2:50 a.m. and
// only once ever; a failed step doesn't hold the rest up; and the morning
// notice says what is stuck and what the repairs did, then stops.
// The whole Central Ledger project is loaded, as the trigger runs it.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles, letScriptsMakeFiles } = require('../harness/gas-sandbox');

const ROOT = path.join(__dirname, '..', '..');
const PROJECT = require('../../tools/gas-lint/project-map.json')['cas-ccps:central-ledger'];
const FILES = PROJECT.files.map((f) => path.join(ROOT, f));
const MIN = 60 * 1000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const NIGHT_STEPS = ['competency-ids', 'warm-up-names'];
const RealDate = Date;

function load() {
  const env = loadGasFiles(FILES, ['afterUpdateWatch_', 'runAfterUpdate', 'ownPushLine_', 'ownPushSteps_', 'afterUpdateStatus_',
    'LEDGER_HEADERS', 'FI', 'FI_HEADERS', 'WFB_FLOW3_HEADERS']);
  const { sandbox } = env, x = env.exported;
  const ss = sandbox.SpreadsheetApp.create('Central Ledger');
  sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  const props = sandbox.PropertiesService.getScriptProperties();
  ['CENTRAL_LEDGER_SS_ID', 'ADMIN_SS_ID'].forEach((k) => props.setProperty(k, ss.getId()));
  props.setProperty('TEACHER_EMAIL', 'teacher@example.com');
  ss.insertSheet('Ledger').appendRow(x.LEDGER_HEADERS);
  ss.insertSheet('_CONFIG').appendRow(['Key', 'Value']);
  letScriptsMakeFiles(sandbox, {});
  const clock = { now: new RealDate(2027, 0, 4, 16, 0).getTime() }; // a Monday, after school
  sandbox.Date = class extends RealDate {
    constructor(...a) { if (a.length) super(...a); else super(clock.now); }
    static now() { return clock.now; }
    static [Symbol.hasInstance](d) { return d instanceof RealDate; }
  };
  const env2 = Object.assign(env, { x, ss, props, clock,
    mail: sandbox.MailApp.__sent,
    at: (...a) => { clock.now = new RealDate(...a).getTime(); },
    watch: () => x.afterUpdateWatch_(new RealDate(clock.now)),
    line: () => x.ownPushLine_(new RealDate(clock.now)),
    state: () => JSON.parse(props.getProperty('KOS_AFTER_UPDATE') || '{}'),
    // The watchdog's look, then the run it asked for: { key: status }.
    run() {
      const said = env2.watch();
      if (said !== 'asked') return said;
      const r = x.runAfterUpdate();
      return Object.fromEntries(r.results.map((s) => [s.key, s.status]));
    },
    // Studio's answer to the fixture row. received: what the AI says of the work.
    studio(received, text) {
      const fi = ss.getSheetByName('FlowInput'), v = fi.getDataRange().getValues();
      const i = v.findIndex((r) => String(r[x.FI.STAGING_ROW_REF]) === 'FIXTURE');
      const sent = /"run":"([^"]*)","prompt":"([^"]*)"/.exec(v[i][x.FI.PROMPT_TEXT]);
      fi.getRange(i + 1, x.FI.GEMINI_FULL_OUTPUT + 1).setValue((text || 'Your campaign names its demographic.') +
        '\n[RUN_INFO: ' + JSON.stringify({ run: sent[1], prompt: sent[2], model: 'm', received }) + ']');
      fi.getRange(i + 1, x.FI.READY_STATUS + 1).setValue('EVALUATED');
    },
    fixtures: () => (ss.getSheetByName('FlowInput') ? ss.getSheetByName('FlowInput').getDataRange().getValues() : [])
      .filter((r) => /^FIXTURE/.test(String(r[x.FI.STAGING_ROW_REF]))).length,
  });
  return env2;
}

test('a push: the day\'s steps run, the grader\'s test is read ten minutes later, and one email says so', () => {
  const env = load();
  const first = env.run();
  assert.deepEqual(first, { prompts: 'OK', grader: 'MORE', rubrics: 'OK', assignments: 'OK', lessons: 'OK', 'text-cells': 'OK',
    hold: 'OK', 'course-data': 'OK', 'late-zeros': 'OK', verdict: 'OK', mail: 'MORE' });
  assert.equal(env.ss.getSheetByName('CompetencyRubrics').rows.length - 1, 322);
  ['FlowPrompts', 'FlowBuildSpec'].forEach((t) => assert.ok(env.ss.getSheetByName(t), t));
  assert.equal(env.fixtures(), 1);
  assert.equal(env.mail.length, 0, 'the email waits for the grader');
  env.studio('YES');
  env.clock.now += 10 * MIN;
  assert.deepEqual(env.run(), { grader: 'OK', mail: 'OK' });
  assert.equal(env.fixtures(), 0, 'the test row is gone');
  assert.equal(env.mail.length, 1);
  const body = env.mail[0].body;
  assert.match(env.mail[0].subject, /^\[CAS\] CAS after the push — /);
  assert.match(body, /- The grader answered the test, and said it was given the work\./);
  assert.match(body, /- 322 rubrics written\./);
  assert.match(body, /TONIGHT, between 1 and 3 a\.m\.\n- The competency IDs stored as dates\. It counts first, then repairs\.\n- Students' names in old warm-up rows\./);
  assert.match(body, /which Claude Code reads/);
  env.clock.now += 10 * MIN;
  assert.equal(env.run(), 'later', 'what is left waits for the night');
  assert.equal(env.mail.length, 1);
  assert.match(env.x.afterUpdateStatus_(), /^the push of [0-9a-f]{7}'s steps have not finished: 11 done$/);
});

test('the email says what needs the operator first, and what doesn\'t', () => {
  const env = load();
  env.ss.insertSheet('Typed').appendRow(['=1+1']);
  env.run();
  env.studio('NO');
  env.clock.now += 10 * MIN;
  assert.deepEqual(env.run(), { grader: 'OK', mail: 'OK' }, 'a wrong answer isn\'t tried again');
  assert.equal(env.fixtures(), 0);
  const [needs, says] = env.mail[0].body.split('WHAT IT SAYS');
  assert.match(needs, /NEEDS YOU/);
  assert.match(needs, /- 1 Ledger tab\(s\) hold a formula\./);
  assert.match(needs, /- The grader's answer to the test was wrong, or it said it wasn't given the work\. Tell Claude Code before students submit\./);
  assert.match(needs, /- The after-push check found: .*Triggers/, 'nothing is installed on this Ledger');
  assert.match(says, /- 322 rubrics written\./);
  assert.match(env.mail[0].subject, /4 to look at$/);
  assert.match(needs, /- The course data has \d+ problem\(s\)\. Claude Code has the list\./);
  needs.split('\n').forEach((l) => assert.ok(l.length < 420, 'short lines: ' + l.length));
});

test('Studio never answers: asked about after forty minutes, and the test row is cleared', () => {
  const env = load();
  env.run();
  for (let i = 0; i < 3; i++) {
    env.clock.now += 10 * MIN;
    assert.deepEqual(env.run(), { grader: 'MORE', mail: 'MORE' });
  }
  env.clock.now += 10 * MIN;
  assert.deepEqual(env.run(), { grader: 'OK', mail: 'OK' });
  assert.equal(env.fixtures(), 0);
  assert.match(env.mail[0].body, /- The grader didn't answer the test in 40 minutes\. Check that Flow 2 is on in Studio\./);
});

test('Flow 2 paused: the test is left out, and the email says so', () => {
  const env = load();
  env.sandbox.flowPaused_ = (n) => n === 2;
  const r = env.run();
  assert.equal(r.grader, 'SKIPPED');
  assert.equal(r.mail, 'OK');
  assert.equal(env.fixtures(), 0);
  assert.match(env.mail[0].body, /- Left out: The test of the grader: Flow 2 is paused\./);
});

test('a step that fails is tried three times, the email names it, and the rest are done', () => {
  const env = load();
  env.sandbox.flowPaused_ = () => true;
  env.sandbox.importCompetencyRubrics_ = () => 0;
  assert.deepEqual([env.run().rubrics, env.mail.length], ['FAILED', 0]);
  env.clock.now += 10 * MIN;
  assert.deepEqual(env.run(), { rubrics: 'FAILED', mail: 'MORE' });
  env.clock.now += 10 * MIN;
  assert.deepEqual(env.run(), { rubrics: 'FAILED', mail: 'OK' });
  assert.match(env.mail[0].body, /- Not done yet, and tried again tomorrow: The rubrics: the rubrics file couldn't be read\./);
  assert.equal(env.watch(), 'later', 'no empty runs: its tries for the day are used');
  assert.equal(env.line().includes('Not done yet'), false, 'not in the notice until twelve hours have passed');
  env.at(2027, 0, 5, 6, 15);
  assert.match(env.line(), /Not done yet after the push of [0-9a-f]{7}: The rubrics: the rubrics file couldn't be read\. It is tried again every day/);
  assert.doesNotMatch(env.line(), /warm-up rows/, 'the night\'s repairs had one night: not late yet');
});

// A Ledger with something to repair, its day's steps done.
function overnight() {
  const env = load();
  env.sandbox.flowPaused_ = () => true;
  const ev = env.ss.insertSheet('CompetencyEvidence');
  ev.appendRow(['evidence_id', 'student_email', 'competency_id', 'milestone_text', 'outcome', 'config_id', 'evaluated_at', 'student_file_id', 'archive_status']);
  ev.appendRow(['e', '1111111@ccpsnet.net', new RealDate(8177, 6, 1), '', 'MET', 'C', new RealDate(2026, 10, 2), 'F', '']);
  const f3 = env.ss.insertSheet('Flow3Input'), H = env.x.WFB_FLOW3_HEADERS;
  f3.appendRow(H);
  f3.appendRow(H.map((h) => ({ Timestamp: new RealDate(2026, 11, 1), QueueID: 'Q1', Status: 'CONSUMED', LessonDate: '2026-12-01',
    StudentName: 'Alex Example', FirstName: 'Alex', StudentGoogleID: '1111111@ccpsnet.net' }[h] || '')));
  env.id = () => ev.getRange(2, 3).getValue();
  env.name = () => f3.getRange(2, H.indexOf('StudentName') + 1).getValue();
  env.run();
  assert.equal(env.mail.length, 1);
  return env;
}

test('the repairs run between 1:00 and 2:50, count first, and only once ever; the notice tells it once', () => {
  const env = overnight();
  env.props.setProperty('FERPA_FLOW3_FULL_NAME_OVERRIDE', 'true');
  [[4, 21, 0], [5, 0, 50], [5, 2, 50], [5, 3, 40]].forEach(([d, h, m]) => {
    env.at(2027, 0, d, h, m);
    assert.equal(env.run(), 'later', h + ':' + m);
  });
  assert.equal(env.name(), 'Alex Example');
  const order = [];
  ['previewCompetencyIdRepair', 'applyCompetencyIdRepair', 'previewWarmUpInputNameScrub'].forEach((n) => {
    const real = env.sandbox[n];
    env.sandbox[n] = (...a) => { order.push(n); return real(...a); };
  });
  env.at(2027, 0, 6, 1, 5);
  assert.deepEqual(env.run(), { 'competency-ids': 'OK', 'warm-up-names': 'OK' });
  assert.deepEqual(order, ['previewCompetencyIdRepair', 'applyCompetencyIdRepair', 'previewCompetencyIdRepair', 'previewWarmUpInputNameScrub']);
  assert.equal(env.id(), '8177-7');
  assert.equal(env.name(), '');
  assert.equal(env.props.getProperty('FERPA_FLOW3_FULL_NAME_OVERRIDE'), null);
  assert.equal(env.watch(), '', 'finished: nothing more until the next push');
  env.at(2027, 0, 6, 6, 15);
  const said = env.line();
  assert.match(said, /^Repaired overnight, after the push: Competency IDs: 1 cell\(s\) put right and 0 extra row\(s\) removed\. Old warm-up rows: the student's name taken out of 1\./);
  assert.doesNotMatch(said, /Alex|1111111/);
  assert.doesNotMatch(env.line(), /Repaired/, 'said once');

  // The next push: the steps again, but not the repairs or the one-time count.
  const state = env.state();
  state.finished = '0000000';
  env.props.setProperty('KOS_AFTER_UPDATE', JSON.stringify(state));
  env.at(2027, 0, 6, 16, 0);
  const r = env.run();
  assert.equal(r.rubrics, 'OK');
  assert.ok(!('late-zeros' in r));
  assert.doesNotMatch(env.mail[1].body, /TONIGHT/);
  assert.equal(env.watch(), '');
});

test('a count that fails: nothing is changed, and three nights later the notice says so', () => {
  const env = overnight();
  env.sandbox.previewCompetencyIdRepair = () => { throw new Error('can\'t read the tab'); };
  env.sandbox.applyCompetencyIdRepair = () => assert.fail('it repaired without a count');
  env.sandbox.previewWarmUpInputNameScrub = () => { throw new Error('can\'t read the tab'); };
  env.at(2027, 0, 5, 1, 5);
  assert.deepEqual(env.run(), { 'competency-ids': 'FAILED', 'warm-up-names': 'FAILED' });
  assert.equal(env.name(), 'Alex Example');
  env.at(2027, 0, 5, 6, 15);
  assert.doesNotMatch(env.line(), /Not done yet/);
  env.at(2027, 0, 8, 6, 15);
  assert.match(env.line(), /Not done yet after .*: The competency IDs stored as dates: can't read the tab; Students' names in old warm-up rows: can't read the tab\./);
});

test('a repair that didn\'t take is a failed step, not a done one', () => {
  const env = overnight();
  env.sandbox.applyCompetencyIdRepair = () => ({});
  env.at(2027, 0, 5, 1, 5);
  assert.equal(env.run()['competency-ids'], 'FAILED');
  assert.match(env.state().run.why['competency-ids'], /1 cell\(s\) and 0 extra row\(s\) are still there/);
  assert.doesNotMatch(env.line(), /Competency IDs:/, 'the notice doesn\'t claim it');
});

test('rows still waiting for Studio are left, and done another night', () => {
  const env = overnight();
  let waiting = 2;
  env.sandbox.scrubWarmUpInputNames_ = (o) => {
    assert.equal(o.apply, true);
    assert.ok(o.budgetMs > 0 && o.budgetMs <= 3.5 * MIN);
    return { cleared: 3, waiting, done: true, message: '' };
  };
  env.sandbox.previewWarmUpInputNameScrub = () => ({});
  env.at(2027, 0, 5, 1, 5);
  assert.equal(env.run()['warm-up-names'], 'MORE');
  waiting = 0;
  env.at(2027, 0, 6, 1, 5);
  assert.deepEqual(env.run(), { 'warm-up-names': 'OK' });
  assert.match(env.line(), /the student's name taken out of 6\./);
});

test('the notice: a check that needed attention is asked again each morning, and goes when it passes', () => {
  const env = overnight();
  env.at(2027, 0, 5, 6, 15);
  assert.match(env.line(), /The check after the push of [0-9a-f]{7} needs attention \(.*Triggers.*\)\. It is asked again every morning\./);
  const last = JSON.parse(env.props.getProperty('AFTER_PUSH_LAST'));
  env.sandbox.afterPush = () => env.props.setProperty('AFTER_PUSH_LAST', JSON.stringify(Object.assign(last, { verdict: 'PASS', attention: [] })));
  assert.equal(env.line(), '');
});

test('the notice: a push whose steps never started', () => {
  const env = load();
  assert.match(env.line(), /^The steps after the push of [0-9a-f]{7} haven't started\. The queue watchdog starts them within the hour\.$/);
});

test('the list: no two steps share a name, and only a repair waits for the night', () => {
  const steps = Array.from(load().sandbox.ownPushSteps_());
  assert.equal(new Set(steps.map((s) => s.key)).size, steps.length);
  assert.deepEqual(steps.filter((s) => s.ready).map((s) => s.key), NIGHT_STEPS);
  steps.filter((s) => s.ready).forEach((s) => assert.equal(s.once, true, s.key));
});
