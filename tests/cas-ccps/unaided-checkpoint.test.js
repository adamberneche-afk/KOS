'use strict';
// cas-ccps/docs/UNAIDED_CHECKPOINT.md asks a teacher to give a task, mark it
// and work out a gap by hand. This holds it to the code: the lessons it
// compares with, the words on the Teacher Dashboard, when Part 4 opens, the
// dates, and its arithmetic.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const ROOT = path.join(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const script = (f) => read('cas-ccps/scripts/' + f);
const paper = read('cas-ccps/docs/UNAIDED_CHECKPOINT.md');
const says = (s) => assert.ok(paper.includes(s), 'the paper says: ' + s);
const row = (start) => {
  const line = paper.split('\n').find((l) => l.startsWith(start));
  assert.ok(line, 'a row starting ' + start);
  return line.split('|').slice(1, -1).map((c) => c.trim());
};

test('both lessons ask for the skill the task tests, under the names it gives', () => {
  const { LESSON_ASSIGNMENTS: whole, LESSON_PARTS: parts } = loadGasFiles(
    ['00_SharedConfig.js', '55b_LessonAssignmentData.js'].map((f) => path.join(ROOT, 'cas-ccps/scripts', f)),
    ['LESSON_ASSIGNMENTS', 'LESSON_PARTS']).exported;
  const l8175 = whole['8175-L31'], l8177 = whole['8177-survey-results-analysis'];
  const [, two, three, four] = parts['8177-survey-results-analysis'];
  says('- **8175:** ' + l8175.unitName);
  says('- **8177:** ' + l8177.unitName + ', Part 2: ' + two.partTitle + ' and Part 3: ' + three.partTitle);
  assert.ok(four && parts['8177-survey-results-analysis'].length === 4, 'Part 4 is the last');

  // The required goal in each is critical thinking, on a change backed by the survey's numbers.
  assert.match(l8175.milestones[0], /^8175-2 Demonstrate critical thinking/);
  [two, three].forEach((p) => assert.match(p.milestones[0], /^8177-2 Demonstrate critical thinking/));
  assert.match(l8175.objectives['8175-2'], /one concrete suggestion .* based on what the survey feedback shows/);
  assert.match(l8175.objectives['8175-103'], /citing specific numbers/);
  assert.match(two.objectives['8177-2'], /one specific change/);
  assert.match(three.objectives['8177-2'], /supports your recommendation, using its numbers/);
  says('critical thinking (8175-2, 8177-2)');
});

test('the dashboard’s words, and what opens Part 4', () => {
  const page = script('07_TeacherDashboardPage.html');
  assert.match(page, /<label for="lesson-view">Showing<\/label>/); says('beside **Showing**');
  assert.match(page, /PASSED: "✅ Passed", PASSED_BEFORE: "↩️ Passed before · latest needs revision"/); says('"Passed" or "Passed before"');
  assert.match(page, /NOT_PASSING: "✏️ Checked · not passing yet", NOT_CHECKED: "⚪ Not checked yet"/);
  says('"Checked · not passing yet"'); says('"Not checked yet"');
  assert.match(page, /<b>Part ' \+ s\.part\.n \+ ' of ' \+ s\.part\.count \+ '<\/b>/); says('"Part 4 of 4"');
  assert.match(script('68_LessonParts.js'), /const primary = cur\.info\.part\.a\.milestoneCompetencyIds\[0\];[\s\S]{0,200}o\.outcome === "MET"/);
});

test('each round ends when the plan says, inside its marking period', () => {
  const long = (ymd) => new Date(ymd + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  const ends = script('00_SharedConfig.js').match(/2627_MP2=(\S+?),2627_MP3=(\S+?),2627_MP4=([\d-]+)/).slice(1);
  assert.equal(row('| 1 |')[1], long(ends[0]));
  assert.equal(row('| 2 |')[1], long(ends[1]));
  const sprint15 = read('meta/SPRINTS_2027-02.md').match(/^## Sprint 15: .*\(May \d+–(\d+)\)$/m)[1];
  assert.equal(row('| 3 |')[1], long('2027-05-' + sprint15));
  assert.ok('2027-05-' + sprint15 < ends[2]);
});

test('every student gets each case once, and every round uses all three', () => {
  const grid = ['| First third |', '| Second third |', '| Last third |'].map((r) => row(r).slice(1));
  const all = 'Case A,Case B,Case C';
  grid.forEach((r) => assert.equal([...r].sort().join(), all));
  [0, 1, 2].forEach((i) => assert.equal(grid.map((r) => r[i]).sort().join(), all));
});

test('its arithmetic: points against papers, and what chance alone can do', () => {
  assert.equal(row('| 15 points or less |')[1], '6 or fewer');
  assert.equal(row('| Over 15, up to 25 |')[1], '7 to 10');
  assert.equal(row('| Over 25 points |')[1], '11 or more');
  const points = (papers) => (100 * papers) / 40;
  assert.ok(points(6) <= 15 && points(7) > 15 && points(10) <= 25 && points(11) > 25);

  // The 95% range of a gap between two counts of the same students, in papers.
  const range = (lost, gained, n) => {
    const gap = lost - gained, half = 1.96 * Math.sqrt(lost + gained - gap * gap / n);
    return [Math.max(0, Math.round(gap - half)), Math.round(gap + half)];
  };
  assert.deepEqual(range(5, 1, 20), [0, 8]); says('On 20 papers, a gap of 4 could really be anything from none to about 8.');
  assert.deepEqual(range(10, 2, 40), [2, 14]); says('On 40, a gap of 8 could be about 2 to 14.');
});

test('the sample case adds up, its answers follow the marking guide, and the real cases stay out', () => {
  const sample = paper.slice(paper.indexOf('## A sample case'), paper.indexOf('## Mark sheet'));
  const results = sample.split('\n').filter((l) => l.includes(' · '));
  assert.equal(results.length, 4);
  results.forEach((l) => assert.equal(l.split('|')[2].match(/\d+(?= ·| \|?$|$)/g).reduce((a, n) => a + Number(n), 0), 100, l));
  const answers = sample.split('\n').filter((l) => /^\| "/.test(l)).map((l) => l.split('|').slice(1, -1).map((c) => c.trim()));
  assert.equal(answers.length, 4);
  answers.forEach(([, change, reason, mark]) =>
    assert.equal(mark, ['Not shown yet', 'Partly shown', 'Shown'][(change === '✓') + (reason === '✓')]));
  // Anyone can read this repository, students included.
  says('The three cases are not in this repository');
  assert.doesNotMatch(paper, /^#+ Case [ABC]\b/m);
  assert.equal(paper.split('\n').filter((l) => /^\| \d+ \|( \|){6}$/.test(l)).length, 40, 'a row for each paper on the mark sheet');
});
