'use strict';
// The steps after an update (35d_AfterUpdate.js), which run by themselves in
// a teacher's install. (The operator's own copy: after-push-steps.test.js.)
// Pins: nothing happens in an install built without a release; the watchdog's watch asks for one run, waits while one is going,
// and replaces a trigger that never fired; a run does Finish Setup's steps
// (35c) but the setup-only ones, writes each one down, carries on where the
// last stopped, and gives up on a step for the day after three tries; a
// one-time step runs once, when an install goes past its release; Finish
// Setup counts as the first run; the teacher hears only of an update that is
// stuck; and every scheduled job the Ledger can have is made by the steps or
// named here with why not.
// The whole Central Ledger project is loaded, as the trigger runs it.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadGasFiles, letScriptsMakeFiles } = require('../harness/gas-sandbox');

const ROOT = path.join(__dirname, '..', '..');
const PROJECT = require('../../tools/gas-lint/project-map.json')['cas-ccps:central-ledger'];
const FILES = PROJECT.files.map((f) => path.join(ROOT, f));
const STATE = 'KOS_AFTER_UPDATE', BUSY = 'KOS_AFTER_UPDATE_BUSY_UNTIL', FN = 'runAfterUpdate';
const MIN = 60 * 1000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const plain = (v) => JSON.parse(JSON.stringify(v));

// release: what the push built in; 0 is an install built without one.
function load(release = 5, files = {}) {
  const env = loadGasFiles(FILES, ['afterUpdateWatch_', 'runAfterUpdate', 'afterUpdateRun_', 'afterUpdateLine_', 'afterUpdateStatus_',
    'afterUpdateMade_', 'finishSetupRun_', 'finishSetupPrecheck_', 'finishSetupSummary_', 'LC_JOBS', 'SETUP_STATUS_TRIGGERS',
    'showSetupStatus', 'configChangeCheck_', 'configChangeLine_', 'morningCheck_', 'writeCasSignal_', 'LEDGER_HEADERS', 'FLOW_PROMPT_HEADERS']);
  const { sandbox } = env;
  const ss = sandbox.SpreadsheetApp.create('Central Ledger');
  sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  const props = sandbox.PropertiesService.getScriptProperties();
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  props.setProperty('ADMIN_SS_ID', ss.getId());
  props.setProperty('TEACHER_EMAIL', 'teacher@example.com');
  props.setProperty('TEACHER_NAME', 'Ms. Teacher');
  ss.insertSheet('Ledger').appendRow(env.exported.LEDGER_HEADERS);
  ss.insertSheet('_CONFIG').appendRow(['Key', 'Value']);
  letScriptsMakeFiles(sandbox, files);
  // The clock the script reads; the tests move it.
  const RealDate = Date, clock = { now: new RealDate(2026, 11, 28, 10, 0).getTime() };
  sandbox.Date = class extends RealDate { constructor(...a) { if (a.length) super(...a); else super(clock.now); } static now() { return clock.now; } };
  const x = env.exported;
  const to = (r) => { sandbox.INSTALL_VALUES = r ? { KOS_RELEASE: String(r) } : { TEACHER_EMAIL: 'teacher@example.com' }; };
  to(release);
  return Object.assign(env, { ss, props, clock, x, to,
    state: () => JSON.parse(props.getProperty(STATE) || '{}'),
    watch: () => x.afterUpdateWatch_(new RealDate(clock.now)),
    line: () => x.afterUpdateLine_(new RealDate(clock.now)),
    asked: () => sandbox.ScriptApp.getProjectTriggers().filter((t) => t.getHandlerFunction() === FN),
    handlers: () => sandbox.ScriptApp.getProjectTriggers().map((t) => t.getHandlerFunction()).sort(),
  });
}

// Made-up steps that note when they run. what: what each does, by key.
function steps(env, ran, what = {}) {
  return ['a', 'b', 'c'].map((key) => Object.assign({ key, step: 7, what: 'Step ' + key }, (what[key] && what[key].step) || {},
    { run: (ctx) => { ran.push(key); return what[key] && what[key].run ? what[key].run(ctx) : ''; } }));
}

test('an install with no release built in: nothing is asked for and nothing runs, the operator\'s steps least of all', () => {
  const env = load(0);
  assert.equal(env.watch(), '');
  assert.equal(env.x.runAfterUpdate(), null);
  assert.equal(env.props.getProperty(STATE), null);
  assert.equal(env.asked().length, 0);
  assert.equal(env.x.afterUpdateStatus_(), 'this install has no release number');
  assert.equal(env.line(), '');
  assert.equal(env.sandbox.ownPushLine_(new Date()), '');
  assert.equal(env.ss.getSheetByName('FlowPrompts'), null);
});

test('the watch asks for one run a minute ahead, waits for it, and replaces one that never came', () => {
  const env = load();
  assert.equal(env.watch(), 'asked');
  assert.equal(env.asked().length, 1);
  assert.deepEqual(plain(env.asked()[0].__calls).map((c) => [c.method, ...c.args]).filter((c) => c[0] === 'after'), [['after', MIN]]);
  const first = env.asked()[0].getUniqueId();
  env.clock.now += 10 * MIN;
  assert.equal(env.watch(), 'asked');
  assert.equal(env.asked()[0].getUniqueId(), first, 'the same one');
  env.clock.now += 25 * MIN;
  assert.equal(env.watch(), 'asked');
  assert.equal(env.asked().length, 1);
  assert.notEqual(env.asked()[0].getUniqueId(), first, 'a new one after half an hour');
});

test('the watch waits while a run, or Finish Setup, is going; the queue watchdog calls it', () => {
  const env = load();
  env.props.setProperty(BUSY, String(env.clock.now + MIN));
  assert.equal(env.watch(), 'busy');
  assert.equal(env.asked().length, 0);
  assert.equal(env.x.runAfterUpdate(), null, 'and a second run does nothing');
  assert.ok(env.props.getProperty(BUSY), 'nor clears the first one\'s mark');
  assert.match(env.x.finishSetupPrecheck_(), /setting itself up after an update\. Nothing is wrong: try again in ten minutes/);
  env.clock.now += 2 * MIN;
  assert.equal(env.x.finishSetupPrecheck_(), '');
  env.x.writeCasSignal_({}, new Date(env.clock.now));
  assert.equal(env.asked().length, 1);
});

test('one run after an update: the tabs, course data, every scheduled job, prompts, blank files, and a check; the teacher\'s choices stay', () => {
  const env = load();
  env.props.setProperty('M2_ENABLED', 'false');
  env.watch();
  const r = env.x.runAfterUpdate();
  assert.deepEqual(plain(r.results).filter((s) => s.status === 'FAILED'), []);
  assert.equal(r.finished, true);
  assert.equal(env.asked().length, 0, 'the one-off is gone');
  assert.equal(env.props.getProperty(BUSY), null);
  assert.deepEqual(env.handlers(), env.x.SETUP_STATUS_TRIGGERS.map((t) => t.fn).concat(['runLedgerCycle']).sort());
  assert.equal(env.ss.getSheetByName('CompetencyRubrics').rows.length - 1, 322);
  ['LessonContext', 'WarmUpQueue', 'LessonSchedule', 'FlowPrompts', 'FlowBuildSpec'].forEach((t) => assert.ok(env.ss.getSheetByName(t), t));
  const config = Object.fromEntries(env.ss.getSheetByName('_CONFIG').getDataRange().getValues());
  assert.equal(Object.keys(config).filter((k) => /^WORK_TEMPLATE_/.test(k)).length, 3);
  // Setup's own: not an update's to do.
  assert.equal(env.props.getProperty('M2_ENABLED'), 'false');
  ['TURN_IN_CODE_COURSES', 'ADMIN_NOTIFY_EMAIL'].forEach((k) => assert.equal(config[k], undefined, k));
  assert.ok(!r.results.some((s) => ['teacher', 'notify', 'warm-ups', 'turn-in-codes', 'fixtures'].includes(s.key)));
  assert.equal(r.results[r.results.length - 1].key, 'check');
  // Finished: nothing more is asked for until the next release.
  assert.equal(env.state().finished, 5);
  assert.equal(env.state().run, undefined);
  assert.equal(env.watch(), '');
  assert.equal(env.line(), '');
  assert.match(env.x.afterUpdateStatus_(), /^release 5's steps finished 2026-12-28$/);
  assert.match(env.x.showSetupStatus().lines.join('\n'), /After an update \(runAfterUpdate\), one-off: release 5's steps finished/);
  env.to(6);
  assert.equal(env.watch(), 'asked');
  assert.match(env.x.afterUpdateStatus_(), /^release 6's steps have not finished: 0 done today$/);
  env.x.runAfterUpdate();
  assert.equal(env.state().finished, 6);
  env.to(5); // back to the release before: its prompts and course data go back too
  assert.equal(env.watch(), 'asked');
});

test('the check at the end fails the update when a job is missing, and names it', () => {
  const env = load();
  env.sandbox.installAfternoonNoticeTrigger = () => {};
  const r = env.x.runAfterUpdate();
  const check = r.results.find((s) => s.key === 'check');
  assert.deepEqual([check.status, check.note], ['FAILED', 'not right yet: triggers']);
  assert.equal(r.finished, false);
});

test('a blank file Google won\'t make is a failed step, tried again; the others are made', () => {
  const env = load(5, { formFails: 'Service Forms failed' });
  const r = env.x.runAfterUpdate().results.find((s) => s.key === 'templates');
  assert.deepEqual([r.status, r.note], ['FAILED', '1 couldn\'t be made: Service Forms failed']);
  assert.equal(env.state().run.rows.length, 2);
});

test('a run out of time stops between steps; the next one carries on from there', () => {
  const env = load(), ran = [];
  const slow = steps(env, ran, { a: { run: () => { env.clock.now += 4 * MIN; return ''; } } });
  let r = env.x.afterUpdateRun_(slow);
  assert.deepEqual([r.finished, ran.join('')], [false, 'a']);
  assert.equal(env.watch(), 'asked');
  r = env.x.afterUpdateRun_(slow);
  assert.deepEqual([r.finished, ran.join('')], [true, 'abc']);
});

test('a step with more to do runs again as often as it gets somewhere; one that skips says so in the status', () => {
  const env = load(), ran = [];
  let left = 5;
  const list = steps(env, ran, { b: { run: () => (left-- ? 'MORE: ' + left + ' left' : '') }, c: { run: () => 'SKIPPED: no file' } });
  let runs = 0;
  while (!env.x.afterUpdateRun_(list).finished) assert.ok(++runs < 10);
  assert.equal(ran.join(''), 'abc' + 'b'.repeat(5), 'the others once');
  assert.match(env.x.afterUpdateStatus_(), /\(left out: Step c: no file\)$/);
});

test('a failing step doesn\'t hold up the rest, and gets three tries a day until it works', () => {
  const env = load(), ran = [], last = [];
  let broken = true;
  const list = steps(env, ran, { b: { run: (ctx) => { last.push(ctx.lastTry); if (broken) throw new Error('quota'); return ''; } } });
  env.x.afterUpdateRun_(list);
  assert.equal(ran.join(''), 'abc');
  assert.equal(env.watch(), 'asked');
  env.x.afterUpdateRun_(list);
  env.x.afterUpdateRun_(list);
  assert.equal(ran.join(''), 'abcbb');
  assert.deepEqual(last, [false, false, true]);
  env.sandbox.ScriptApp.getProjectTriggers().forEach((t) => env.sandbox.ScriptApp.deleteTrigger(t));
  assert.equal(env.watch(), 'tomorrow');
  assert.equal(env.asked().length, 0);
  assert.match(env.line(), /^The last update to KOS hasn't finished setting itself up \(Step b: quota\)\. It tries again by itself every day\./);
  assert.match(env.x.afterUpdateStatus_(), /not finished: 2 done today, the rest tried again tomorrow$/);
  env.clock.now += DAY;
  broken = false;
  assert.equal(env.watch(), 'asked');
  assert.equal(env.x.afterUpdateRun_(list).finished, true);
  assert.equal(ran.join(''), 'abcbbabc', 'a new day starts the list over');
  assert.equal(env.line(), '');
});

test('a step Google stops partway counts as a try, and says so', () => {
  const env = load(), ran = [];
  const seen = [];
  env.x.afterUpdateRun_(steps(env, ran, { a: { run: () => { seen.push(env.state()); return ''; } } }));
  assert.equal(seen[0].run.tries.a, 1, 'written down before the step');
  assert.equal(seen[0].run.why.a, 'Step a: stopped partway');
  // Three runs that never came back: that step is left, the others still run.
  const env2 = load(), ran2 = [];
  env2.watch();
  const s = env2.state();
  s.run.tries = { a: 3 };
  s.run.why = { a: 'Step a: stopped partway' };
  env2.props.setProperty(STATE, JSON.stringify(s));
  assert.equal(env2.x.afterUpdateRun_(steps(env2, ran2)).finished, false);
  assert.equal(ran2.join(''), 'bc');
  assert.match(env2.line(), /\(Step a: stopped partway\)/);
});

test('going back a release runs its steps though the newer one\'s never finished; the newer one then starts afresh', () => {
  const env = load(6), ran = [];
  env.props.setProperty(STATE, JSON.stringify({ finished: 5 }));
  const list = steps(env, ran, { c: { run: () => { if (env.sandbox.INSTALL_VALUES.KOS_RELEASE === '6') throw new Error('broken'); return ''; } } });
  env.watch();
  env.x.afterUpdateRun_(list);
  env.to(5);
  assert.equal(env.watch(), 'asked', 'its prompts and course data are release 6\'s');
  assert.match(env.x.afterUpdateStatus_(), /^release 5's steps have not finished/);
  assert.equal(env.x.afterUpdateRun_(list).finished, true);
  assert.equal(ran.join(''), 'abcabc');
  assert.deepEqual([env.state().finished, env.state().run, env.watch()], [5, undefined, '']);
  env.clock.now += 3 * DAY;
  env.to(6);
  env.watch();
  assert.equal(env.line(), '', 'only just asked for');
});

test('a run that finishes while the watch is looking isn\'t undone by it', () => {
  const env = load();
  env.watch();
  env.sandbox.ScriptApp.getProjectTriggers().forEach((t) => env.sandbox.ScriptApp.deleteTrigger(t));
  const get = env.props.getProperty.bind(env.props);
  env.props.getProperty = (k) => { const v = get(k); if (k === BUSY || k === STATE) env.props.setProperty(STATE, JSON.stringify({ finished: 5 })); return v; };
  assert.equal(env.watch(), '');
  assert.equal(env.asked().length, 0);
});

test('an update still going is mentioned only after half a day', () => {
  const env = load();
  env.watch();
  assert.equal(env.line(), '');
  env.clock.now += 11 * HOUR;
  assert.equal(env.line(), '');
  env.clock.now += 2 * HOUR;
  assert.match(env.line(), /\(it hasn't been able to start\)/);
  assert.ok(env.x.morningCheck_(new Date(env.clock.now)).lines.includes(env.line()), 'the morning notice has it');
  // The operator's morning line is about afterPush(); an install never sees it.
  assert.ok(!env.x.morningCheck_(new Date(env.clock.now)).lines.some((l) => /afterPush/.test(l)));
});

test('a one-time step runs once, for an install that goes from below its release to it or past it', () => {
  const go = (from, to, release) => {
    const env = load(to), ran = [];
    if (from) env.props.setProperty(STATE, JSON.stringify({ finished: from }));
    const list = steps(env, ran, { b: { step: { release } } });
    env.x.afterUpdateRun_(list);
    return ran.join('');
  };
  assert.equal(go(5, 6, 6), 'abc');
  assert.equal(go(3, 8, 6), 'abc', 'releases in between were skipped');
  assert.equal(go(0, 6, 6), 'abc', 'an install from before this script');
  assert.equal(go(6, 7, 6), 'ac', 'done before');
  assert.equal(go(5, 6, 7), 'ac', 'not this release\'s');
  assert.equal(go(7, 5, 6), 'ac', 'going back');
  // Once, though another step fails and the list starts over, and though the next release comes before this one is done.
  const env = load(6), ran = [];
  const list = steps(env, ran, { b: { step: { release: 6 } }, c: { run: () => { throw new Error('quota'); } } });
  env.x.afterUpdateRun_(list);
  env.clock.now += DAY;
  env.x.afterUpdateRun_(list);
  env.to(7);
  env.x.afterUpdateRun_(list);
  assert.equal(ran.join(''), 'abcacac');
});

test('every step has a key of its own, and a one-time step isn\'t also a new install\'s', () => {
  const list = load().sandbox.finishSetupSteps_();
  assert.equal(new Set(list.map((s) => s.key)).size, list.length);
  list.forEach((s) => {
    assert.ok(s.key && s.what && s.step, s.what);
    assert.ok([undefined, 'setup', 'update'].includes(s.when), s.key);
    if (s.release) assert.equal(s.when, 'update', s.key);
  });
});

test('Finish Setup is a new install\'s first run, unless something failed or an update is under way', () => {
  const ui = { ButtonSet: {}, Button: { OK: 'OK' }, prompt: () => ({ getSelectedButton: () => 'CANCEL', getResponseText: () => '' }) };
  let env = load();
  assert.equal(env.x.finishSetupRun_({ ui }).results.filter((r) => r.status === 'FAILED').length, 0);
  assert.equal(env.state().finished, 5);
  assert.equal(env.watch(), '', 'nothing is repeated');
  assert.equal(env.props.getProperty(BUSY), null);

  env = load();
  let during;
  env.sandbox.installLessonPlanTrigger = () => { during = env.watch(); throw new Error('quota'); };
  env.x.finishSetupRun_({ ui });
  assert.equal(during, 'busy', 'the watch waits for it');
  assert.equal(env.state().finished, undefined);
  assert.equal(env.watch(), 'asked', 'the steps carry on by themselves');

  env = load(6);
  env.props.setProperty(STATE, JSON.stringify({ finished: 5 }));
  env.x.finishSetupRun_({ ui });
  assert.equal(env.state().finished, 5, 'an update\'s own steps are still to do');

  env = load(); // set up before this script was in it: its jobs are there, and nothing is written down
  env.sandbox.ScriptApp.newTrigger('runLedgerCycle').timeBased().everyMinutes(1).create();
  env.x.finishSetupRun_({ ui });
  assert.equal(env.state().finished, undefined);
  assert.equal(env.watch(), 'asked');

  env = load(); // an update's run began while the teacher was asked
  env.props.setProperty(BUSY, String(env.clock.now + 6 * MIN));
  const taken = env.x.finishSetupRun_({ ui });
  assert.deepEqual([taken.results.length, env.handlers().length], [0, 0], 'nothing ran');
  assert.match(env.x.finishSetupSummary_(taken), /^KOS is setting itself up after an update\. Nothing is wrong/);
  assert.equal(env.props.getProperty(BUSY), String(env.clock.now + 6 * MIN), 'the update\'s mark stays');

  env = load(0);
  env.x.finishSetupRun_({ ui });
  assert.equal(env.props.getProperty(STATE), null);
  assert.equal(env.props.getProperty(BUSY), null);
});

test('what an update changed is credited to it in the change log, and isn\'t in the overnight email; a hand edit is', () => {
  const run = (release) => {
    const env = load(release);
    const now = new Date(env.clock.now);
    env.x.finishSetupRun_({});
    env.x.configChangeCheck_(env.ss, env.props, now); // the first look: what is there
    const tab = env.ss.getSheetByName('FlowPrompts');
    const at = env.x.FLOW_PROMPT_HEADERS.indexOf('prompt_text'), key = tab.rows[1][0], text = tab.rows[1][at];
    assert.ok(text.length > 50);
    const check = () => { const r = env.x.configChangeCheck_(env.ss, env.props, now); return { line: env.x.configChangeLine_(r), by: r.changes.map((c) => c.key + ' ' + c.by) }; };
    tab.rows[1][at] = 'typed over';
    const edit = check();
    tab.rows[1][at] = text; // as the update's prompt step does
    return { env, key, edit, check, update: check() };
  };
  const { env, key, edit, check, update } = run(5);
  assert.deepEqual(edit.by, [key + ' not recorded']);
  assert.match(edit.line, /1 change since the last check/);
  assert.deepEqual(update.by, [key + ' KOS update 5']);
  assert.equal(update.line, '');
  // A blank file's _CONFIG row the steps added, and one a person did.
  env.props.setProperty(STATE, JSON.stringify({ finished: 5, rows: ['WORK_TEMPLATE_NEW'] }));
  env.ss.getSheetByName('_CONFIG').appendRow(['WORK_TEMPLATE_NEW', 'x']);
  env.ss.getSheetByName('_CONFIG').appendRow(['HOME_LANGUAGE', 'es']);
  const rows = check();
  assert.deepEqual(rows.by.sort(), ['HOME_LANGUAGE not recorded', 'WORK_TEMPLATE_NEW KOS update 5']);
  assert.match(rows.line, /^Configuration: 1 change since the last check \(HOME_LANGUAGE added\)/);
  assert.deepEqual(run(0).update.by, [key + ' not recorded'], 'the operator\'s own Ledger as before');
});

// ── The promise: a new scheduled job reaches installs ────────────────────

// Jobs the steps don't make, and why. A line here for a job the steps do
// make, or that no longer exists, fails the test.
const NOT_BY_THE_STEPS = {
  runWeeklyParentReportPrep: 'the teacher turns it on in ⚙ Settings, in the Teacher Dashboard\'s project',
  runFlow2DriftProbe: 'a measurement the operator turns on',
  runFlow2ConsistencyProbe: 'a measurement the operator turns on',
  onLedgerChangeProbe: 'a measurement the operator turns on',
  runLessonRolloutCatchUp: 'a one-off the nightly rollout asks for',
  runAfterUpdate: 'the steps\' own one-off',
};
// newTrigger() with a name only the running code knows: where, and which names.
const NAMED_AT_RUN_TIME = {
  '24_WarmUpBridge.js: h.fn': ['updateAllStudentProfiles', 'runWarmUpEvaluation', 'buildWarmUpQueues'],
  '64_LedgerCycle.js: j.fn': 'LC_JOBS',
  '64_LedgerCycle.js: fn': 'LC_JOBS',
};

test('every scheduled job in the Ledger\'s project is made by the steps, or is named above with why not', () => {
  const env = load();
  env.x.runAfterUpdate();
  const made = new Set(env.handlers().concat(JSON.parse(env.props.getProperty('LEDGER_CYCLE_JOBS'))));
  const sources = FILES.filter((f) => f.endsWith('.js')).map((f) => ({ name: path.basename(f), text: fs.readFileSync(f, 'utf8') }));
  const constants = {};
  sources.forEach((s) => { for (const m of s.text.matchAll(/^const ([A-Z][A-Z0-9_]*) = ["']([^"']+)["'];/gm)) constants[m[1]] = m[2]; });
  const jobs = new Set(plain(env.x.LC_JOBS).map((j) => j.fn)), dynamic = new Set();
  sources.forEach((s) => s.text.split('\n').forEach((line) => {
    if (/^\s*(\/\/|\*)/.test(line)) return;
    for (const m of line.matchAll(/newTrigger\(\s*([^)]*?)\s*\)/g)) {
      const literal = /^["'](\w+)["']$/.exec(m[1]);
      if (literal) jobs.add(literal[1]);
      else if (constants[m[1]]) jobs.add(constants[m[1]]);
      else dynamic.add(s.name + ': ' + m[1]);
    }
  }));
  assert.deepEqual([...dynamic].sort(), Object.keys(NAMED_AT_RUN_TIME).sort(), 'a newTrigger() this test can\'t read: add its names above');
  Object.values(NAMED_AT_RUN_TIME).filter(Array.isArray).flat().forEach((fn) => jobs.add(fn));
  assert.ok(jobs.size > 20, 'found ' + jobs.size);
  const missing = [...jobs].filter((fn) => !made.has(fn) && !NOT_BY_THE_STEPS[fn]);
  assert.deepEqual(missing, [], 'no step makes these, so an install would never get them: add their installer to 35c\'s finishSetupSteps_()');
  const stale = Object.keys(NOT_BY_THE_STEPS).filter((fn) => made.has(fn) || !jobs.has(fn));
  assert.deepEqual(stale, [], 'no longer exceptions: take them off the list');
});
