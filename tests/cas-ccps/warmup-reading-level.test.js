// 41c_WarmUpReadingLevel.js: the Flesch-Kincaid grade of a warm-up and of a
// class's answers, the writing grade Flow 3's prompt asks for, and the log
// that compares them (numbers only).

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const CC = path.join(__dirname, '..', '..', 'cas-ccps', 'scripts');
const FILES = [
  path.join(CC, '00_SharedConfig.js'), path.join(CC, '00c_CentralLedgerShared.js'),
  path.join(CC, '41c_WarmUpReadingLevel.js'),
];
const EXPOSE = [
  'readingGrade_', 'rlSyllables_', 'rlMedian_', 'rlWritingGradesFromRows_', 'rlReportFromRows_',
  'RL_GAP_GRADES', 'RL_MIN_ANSWERS', 'RL_DEFAULT_GRADE', 'WQ', 'schoolCourseOf_',
];
const load = () => loadGasFiles(FILES, EXPOSE).exported;

test('syllables: vowel groups, a silent final e, at least one', () => {
  const { rlSyllables_ } = load();
  assert.equal(rlSyllables_('the'), 1);
  assert.equal(rlSyllables_('sponsor'), 2);
  assert.equal(rlSyllables_('stadium'), 3);
  assert.equal(rlSyllables_('make'), 1);
  assert.equal(rlSyllables_('marketing'), 3);
  assert.equal(rlSyllables_('video'), 3);
  assert.equal(rlSyllables_('promotion'), 3);
  assert.equal(rlSyllables_('period'), 3);
});

test('the grade rises with long sentences and long words; short texts have none', () => {
  const { readingGrade_ } = load();
  const easy = readingGrade_('You run a team. The fans want a new shirt. You have one week. What do you make first?');
  const hard = readingGrade_('Considering the organizational ramifications of sponsorship diversification, ' +
    'how might a professional franchise evaluate competing promotional opportunities simultaneously?');
  assert.ok(easy.grade < 4, 'easy text: ' + easy.grade);
  assert.ok(hard.grade > 15, 'hard text: ' + hard.grade);
  assert.equal(readingGrade_('Too short to grade.'), null);
  assert.equal(readingGrade_('one two three four\nfive six seven eight').sentences, 2, 'a line break ends a sentence');
});

test("a class's writing grade: the median of its answers in the window, once there are enough", () => {
  const ex = load();
  const WQ = ex.WQ;
  const now = new Date('2026-11-28T12:00:00');
  const courseName = 'Sports & Entertainment Marketing';
  const code = ex.schoolCourseOf_(courseName);
  assert.ok(code, 'the fixture course name resolves to a course');
  const row = (answer, date) => {
    const r = [];
    r[WQ.RESPONSE_TEXT] = answer;
    r[WQ.LESSON_DATE] = new Date(date);
    r[WQ.LESSON_CTX_SNAP] = JSON.stringify({ course_name: courseName });
    return r;
  };
  const answer = 'I think the team should pick the brand that the fans already like because they will buy more stuff from it.';
  const rows = [];
  for (let i = 0; i < ex.RL_MIN_ANSWERS; i++) rows.push(row(answer, '2026-11-20'));
  rows.push(row('Too short.', '2026-11-20'));
  rows.push(row(answer + ' ' + answer, '2026-09-01')); // outside the window
  const grades = ex.rlWritingGradesFromRows_(rows, now);
  assert.equal(grades[code].answers, ex.RL_MIN_ANSWERS);
  assert.equal(grades[code].grade, ex.readingGrade_(answer).grade);
  assert.deepEqual(ex.rlWritingGradesFromRows_(rows.slice(1), now), {}, 'one answer short: no grade yet');
});

test('the report counts warm-ups more than the gap above their class', () => {
  const { rlReportFromRows_, RL_GAP_GRADES } = load();
  const now = new Date('2026-11-28T12:00:00');
  const d = new Date('2026-11-25');
  const lines = rlReportFromRows_([
    [d, 'Q1', '8175', 9.0, 7.0, 40, ''],
    [d, 'Q2', '8175', 11.5, 7.0, 40, 2.5],
    [new Date('2026-10-01'), 'Q3', '8175', 14, 7.0, 40, 5], // older than 14 days
    [d, 'Q4', '8177', 8.0, '', 0, ''],
  ], now);
  assert.deepEqual(lines, [
    '8175: 2 warm-ups, median grade 10.3; class writes at grade 7; 1 more than ' + RL_GAP_GRADES + ' grades above',
    '8177: 1 warm-ups, median grade 8; class writes at (too few answers yet); 0 more than ' + RL_GAP_GRADES + ' grades above',
  ]);
});
