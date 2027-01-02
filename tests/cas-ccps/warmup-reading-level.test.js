// 41c_WarmUpReadingLevel.js: the Flesch-Kincaid grade of a warm-up and of
// each student's own answers, the writing grade Flow 3's prompt asks for
// (the student's, else the class's, else grade 9), and the log that
// compares them (numbers only).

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
  'rlWritingGradeOf_', 'RL_GAP_GRADES', 'RL_STUDENT_MIN', 'RL_STUDENT_LAST', 'RL_CLASS_MIN',
  'RL_DEFAULT_GRADE', 'WQ', 'schoolCourseOf_', 'rlFeedbackGradeFor_', 'RL_CACHE_KEY',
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

const COURSE = 'Sports & Entertainment Marketing';
const NOW = new Date('2026-11-28T12:00:00');
const EASY = 'I think the team should pick the brand that the fans like because they will buy more of it.';
const HARD = 'Considering promotional sponsorship opportunities, organizations evaluate demographic engagement ' +
  'alongside merchandising profitability before committing substantial institutional resources.';

function wqRow(ex, email, answer, date) {
  const r = [];
  r[ex.WQ.STUDENT_EMAIL] = email;
  r[ex.WQ.RESPONSE_TEXT] = answer;
  r[ex.WQ.LESSON_DATE] = new Date(date);
  r[ex.WQ.LESSON_CTX_SNAP] = JSON.stringify({ course_name: COURSE });
  return r;
}

test("each student's writing grade is their own: two students in one period, far apart", () => {
  const ex = load();
  const rows = [];
  for (let i = 0; i < ex.RL_STUDENT_MIN; i++) {
    rows.push(wqRow(ex, 'A@school.test', EASY, '2026-11-2' + i));
    rows.push(wqRow(ex, 'b@school.test', HARD, '2026-11-2' + i));
  }
  const g = ex.rlWritingGradesFromRows_(rows, NOW);
  assert.equal(g.students['a@school.test'].grade, ex.readingGrade_(EASY).grade, 'keyed by lower-cased email');
  assert.equal(g.students['b@school.test'].grade, ex.readingGrade_(HARD).grade);
  assert.ok(g.students['b@school.test'].grade - g.students['a@school.test'].grade > 4, 'the two stay apart');
  const a = ex.rlWritingGradeOf_(g, COURSE, 'a@school.test');
  assert.deepEqual([a.basis, a.answers], ['student', ex.RL_STUDENT_MIN]);
});

test("a student's grade uses only their most recent answers in the window, and needs enough of them", () => {
  const ex = load();
  const rows = [];
  for (let i = 0; i < ex.RL_STUDENT_LAST; i++) rows.push(wqRow(ex, 'c@school.test', EASY, '2026-11-' + (10 + i)));
  for (let i = 0; i < 5; i++) rows.push(wqRow(ex, 'c@school.test', HARD, '2026-10-0' + (1 + i))); // older: dropped
  rows.push(wqRow(ex, 'c@school.test', HARD, '2026-01-05')); // outside the window
  rows.push(wqRow(ex, 'c@school.test', 'Too short.', '2026-11-27'));
  const g = ex.rlWritingGradesFromRows_(rows, NOW);
  assert.equal(g.students['c@school.test'].grade, ex.readingGrade_(EASY).grade);
  assert.equal(g.students['c@school.test'].answers, ex.RL_STUDENT_LAST);
  const few = ex.rlWritingGradesFromRows_(rows.slice(0, ex.RL_STUDENT_MIN - 1), NOW);
  assert.equal(few.students['c@school.test'], undefined, 'too few answers: no grade of their own');
});

test('a student without enough answers falls back to the class, then to grade 9', () => {
  const ex = load();
  const rows = [];
  for (let i = 0; i < ex.RL_CLASS_MIN; i++) rows.push(wqRow(ex, 's' + i + '@school.test', EASY, '2026-11-20'));
  const g = ex.rlWritingGradesFromRows_(rows, NOW);
  const cls = ex.rlWritingGradeOf_(g, COURSE, 'new@school.test');
  assert.deepEqual([cls.basis, cls.grade, cls.answers], ['class', ex.readingGrade_(EASY).grade, ex.RL_CLASS_MIN]);
  const none = ex.rlWritingGradeOf_(ex.rlWritingGradesFromRows_([], NOW), COURSE, 'new@school.test');
  assert.deepEqual([none.basis, none.grade], ['default', ex.RL_DEFAULT_GRADE]);
});

test('assignment feedback is written at the same level, held to a grade a person can write at', () => {
  const at = (grades, course, student) => {
    const { exported: ex, sandbox } = loadGasFiles(FILES, EXPOSE);
    sandbox.CacheService.getScriptCache().put(ex.RL_CACHE_KEY, JSON.stringify(grades), 600);
    return ex.rlFeedbackGradeFor_(course, student);
  };
  const grades = { courses: { 8175: { grade: 7.6, answers: 40 } }, students: {
    'a@school.test': { grade: 5.4, answers: 6 }, 'short@school.test': { grade: -1.8, answers: 4 }, 'runon@school.test': { grade: 19.2, answers: 5 } } };
  assert.equal(at(grades, COURSE, 'A@school.test'), '5', 'their own');
  assert.equal(at(grades, COURSE, 'new@school.test'), '8', "else the course's");
  assert.equal(at({ courses: {}, students: {} }, COURSE, 'new@school.test'), '9', 'else grade 9');
  assert.equal(at(grades, COURSE, 'short@school.test'), '3', 'a few very short sentences measure below grade 1');
  assert.equal(at(grades, COURSE, 'runon@school.test'), '12', 'a run-on measures past grade 12');
});

test('the report: the spread of grades written for, how many by the student, how many over the gap', () => {
  const { rlReportFromRows_, RL_GAP_GRADES } = load();
  const d = new Date('2026-11-25');
  const lines = rlReportFromRows_([
    [d, 'Q1', '8175', 7.0, 6.0, 'student', 5, ''],
    [d, 'Q2', '8175', 12.5, 6.5, 'student', 4, 4],
    [d, 'Q3', '8175', 10.0, 11.0, 'class', 30, ''],
    [new Date('2026-10-01'), 'Q4', '8175', 14, 5, 'student', 5, 7], // older than 14 days
    [d, 'Q5', '8177', 8.0, 9, 'default', 0, ''],
  ], NOW);
  assert.deepEqual(lines, [
    '8175: 3 warm-ups, median grade 10; written for grades 6 to 11 (2 by the student\'s own writing); 1 more than ' +
      RL_GAP_GRADES + ' grades above their student',
    '8177: 1 warm-ups, median grade 8; written for grades 9 to 9 (0 by the student\'s own writing); 0 more than ' +
      RL_GAP_GRADES + ' grades above their student',
  ]);
});
