'use strict';
// cas-ccps/docs/BLIND_GRADING_CHECK.md tells a teacher what to set, what to
// look for and how to work out a result by hand. This holds those to the
// code: the pause switch and what a student sees, the pass rule, the daily
// test's threshold and size, the marking periods, and the ranges it quotes.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, 'cas-ccps', f), 'utf8');
const script = (f) => read('scripts/' + f);
const paper = read('docs/BLIND_GRADING_CHECK.md');
const says = (s) => assert.ok(paper.includes(s), 'the paper says: ' + s);

test('the pause, and the words on both dashboards while it is on', () => {
  const pause = script('00k_FlowPause.js');
  assert.match(pause, /\{ flow: 2, name: "Flow 2, feedback on submitted work" \}/);
  assert.match(pause, /return "FLOW_" \+ n \+ "_PAUSED"/);
  says('set `FLOW_2_PAUSED` to `all`');
  says(pause.match(/FLOW_PAUSED_STUDENT_LINE = "([^"]+)"/)[1]);
  assert.match(script('07b_WaitStripPanel.html'), /Paused on purpose/); says('"Paused on purpose"');
  assert.match(script('07_TeacherDashboardPage.html'), /NOT_CHECKED: "⚪ Not checked yet"/); says('"Not checked yet"');
  assert.match(script('02_Form1_IntakeAndWorkspaceGenerator.js'), /"What your work needs to show:"/); says('"What your work needs to show"');
  assert.match(script('37_FlowInputBuilder.js'), /"CAS feedback \(AI\), "/); says('"CAS feedback (AI)"');
});

test('the teacher works out a result by the rule the AI is given', () => {
  const { loadGasFiles } = require('../harness/gas-sandbox');
  const passes = loadGasFiles([path.join(ROOT, 'cas-ccps/scripts/37_FlowInputBuilder.js')], ['_fiTierRulePasses_']).exported._fiTierRulePasses_;
  const marks = ['MET', 'PARTIALLY_MET', 'NOT_MET'];
  marks.forEach((a) => marks.forEach((b) => marks.forEach((c) => marks.forEach((d) =>
    assert.equal(passes({ 1: a, 2: b, 3: c, 4: d }), a === 'MET' && ![b, c, d].includes('NOT_MET'), [a, b, c, d].join())))));
  says('Passed if the required goal is Shown and the next answer is No. Otherwise Revise.');
});

test('its numbers: the daily test’s bar and size, the marking periods, and what 20 pieces can show', () => {
  const bar = Number(script('39e_ConsistencyProbe.js').match(/CP_DEFAULT_MIN_AGREEMENT = ([\d.]+)/)[1]);
  assert.equal(bar * 20, 16);
  says('| 16 or more |'); says('the same ' + bar * 100 + '% bar');

  const vm = require('node:vm');
  const cases = vm.runInNewContext(script('39f_ConsistencyCaseData.js') + ';CONSISTENCY_VARIANTS');
  says('has ' + Object.keys(cases).length * 4 + ' marks to compare');

  const ends = script('00_SharedConfig.js').match(/2627_MP2=(\S+?),2627_MP3=(\S+?),2627_MP4=([\d-]+)/).slice(1);
  ends.forEach((ymd, i) => {
    const day = new Date(ymd + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
    says('| Marking period ' + (i + 2) + ' | ' + day + ' |');
  });

  // The 95% Wilson interval, in whole percents.
  const range = (k, n) => {
    const z = 1.96, p = k / n, d = 1 + z * z / n, mid = (p + z * z / (2 * n)) / d;
    const half = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d;
    return 'about ' + Math.round(100 * (mid - half)) + '% to ' + Math.round(100 * (mid + half)) + '%';
  };
  says(range(16, 20)); says(range(48, 60));
  assert.equal(paper.split('\n').filter((l) => /^\| \d+ \|( \|){7}$/.test(l)).length, 20, 'a row for each piece on the mark sheet');
});
