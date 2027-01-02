'use strict';
// The count of warm-ups sent after their lesson day and scored 0 with no
// answer (41h): which rows it counts, what full marks on them would change
// per marking period and course, and that no student appears in the log.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const ROOT = path.join(__dirname, '..', '..');
const PROJECT = require('../../tools/gas-lint/project-map.json')['cas-ccps:central-ledger'];
const FILES = PROJECT.files.map((f) => path.join(ROOT, f));
const TEACHER = 'teacher@example.com'; // the sandbox's default Session user
const NOW = new Date('2027-01-12T15:00:00Z'); // marking period 2 of 2026-27
const A = 'avery@example.com', B = 'blake@example.com';

// width: how many columns the queue tab has, 0 for no queue tab.
function setup(width) {
  const env = loadGasFiles(FILES, ['lateWarmUpZeros_', 'lwzQueue_', 'reportLateWarmUpZeros', 'runRecordScreen_', 'WQ', 'WQ_HEADERS', 'WR_HEADERS',
    'getConfig_', 'readWarmUpRegistryRows_', 'readWarmUpGoals_']);
  const x = env.exported, ss = env.sandbox.SpreadsheetApp.create('Central Ledger');
  env.sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  const props = env.sandbox.PropertiesService.getScriptProperties();
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  props.setProperty('ADMIN_SS_ID', ss.getId());
  props.setProperty('TEACHER_EMAIL', TEACHER);
  const cols = width === undefined ? x.WQ_HEADERS.length : width;
  const wq = cols ? ss.insertSheet('WarmUpQueue') : null, wr = ss.insertSheet('WarmUpRegistry');
  if (wq) wq.appendRow(Array.from(x.WQ_HEADERS).slice(0, cols));
  wr.appendRow(Array.from(x.WR_HEADERS));
  let n = 0;
  // One warm-up: its queue row and its registry row.
  const add = (o) => {
    const id = 'WUQ-' + (++n), q = new Array(x.WQ_HEADERS.length).fill('');
    q[x.WQ.QUEUE_ID] = id; q[x.WQ.STUDENT_EMAIL] = o.who; q[x.WQ.STUDENT_NAME] = 'Avery Testname'; q[x.WQ.LESSON_DATE] = o.day;
    q[x.WQ.STATUS] = o.status; q[x.WQ.RESPONSE_TEXT] = o.answer || ''; q[x.WQ.DELIVERED_AT] = o.sent || '';
    if (wq && !o.noQueue) wq.appendRow(q.slice(0, cols));
    wr.appendRow(['W' + n, id, 'L', o.day, o.who, 'Avery Testname', o.teacher || TEACHER, '', '', '', o.total, 0, o.term || '2627_MP2', '',
      o.course || '8175 Sports Marketing']);
  };
  const count = () => {
    const cfg = x.getConfig_();
    return JSON.parse(JSON.stringify(x.lateWarmUpZeros_(x.readWarmUpRegistryRows_(ss, cfg), x.lwzQueue_(ss, cfg), x.readWarmUpGoals_(ss), TEACHER, NOW)));
  };
  return Object.assign(env, { ss, add, count, x });
}
const at = (day, hour) => new Date(day + 'T' + (hour || '14') + ':00:00Z');

test('counts only a 0 with no answer, sent after its lesson day', () => {
  const fx = setup();
  fx.add({ who: A, day: '2026-12-09', sent: at('2026-12-10'), status: 'INCOMPLETE', total: 0 });               // the one
  fx.add({ who: A, day: '2026-12-09', sent: at('2026-12-09'), status: 'INCOMPLETE', total: 0 });               // sent on its day
  fx.add({ who: A, day: '2026-12-09', sent: at('2026-12-10', '03'), status: 'INCOMPLETE', total: 0 });         // 10 pm that day in Virginia
  fx.add({ who: A, day: '2026-12-10', sent: at('2026-12-11'), status: 'SCORED', total: 8, answer: 'I think so.' });
  fx.add({ who: A, day: '2026-12-10', sent: at('2026-12-11'), status: 'SCORED', total: 0, answer: 'no' });     // a real 0
  fx.add({ who: A, day: '2026-12-10', sent: at('2026-12-11'), status: 'SCORED', total: 10 });                  // the teacher's score
  fx.add({ who: A, day: '2026-12-10', sent: at('2026-12-11'), status: 'DELIVERED', total: '' });               // no score, no 0
  fx.add({ who: A, day: '2026-10-15', status: 'INCOMPLETE', total: 0, term: '2627_MP1' });                     // no sending time kept
  fx.add({ who: A, day: '2026-12-11', status: 'INCOMPLETE', total: 0, noQueue: true });                        // its queue row is gone
  fx.add({ who: A, day: '2026-12-09', sent: at('2026-12-10'), status: 'INCOMPLETE', total: 0, teacher: 'someone@else.net' });
  fx.add({ who: A, day: '2025-12-09', sent: at('2025-12-10'), status: 'INCOMPLETE', total: 0, term: '2526_MP2' });
  const r = fx.count();
  assert.deepEqual([r.late, r.zeros, r.answered, r.changed, r.noScore, r.unknown], [5, 1, 2, 1, 1, 2]);
  assert.deepEqual(r.days, { '2026-12-09|2026-12-10': 1 });
});

test('what full marks would change, per marking period and course, toward the goal', () => {
  const fx = setup();
  const goals = fx.ss.insertSheet('WarmUpGoals');
  goals.appendRow(['TeacherEmail', 'Term', 'Goal', 'SetAt']);
  goals.appendRow([TEACHER, '2627_MP2', 20, '']);
  const zero = (who, day, sent, course) => fx.add({ who, day, sent: at(sent), status: 'INCOMPLETE', total: 0, course });
  const scored = (who, day, total, course) => fx.add({ who, day, sent: at(day, '11'), status: 'SCORED', total, answer: 'x', course });
  // A: 8175 has 5, and two zeros take it past 20; 8177 has 20 already.
  scored(A, '2026-11-10', 5); zero(A, '2026-12-09', '2026-12-10'); zero(A, '2026-12-10', '2026-12-11');
  scored(A, '2026-11-10', 10, '8177 Sports Management'); scored(A, '2026-11-11', 10, '8177 Sports Management');
  zero(A, '2026-12-09', '2026-12-10', '8177 Sports Management');
  // B: 3 points and one zero: 13, still under 20.
  scored(B, '2026-11-10', 3); zero(B, '2026-12-09', '2026-12-10');
  const r = fx.count();
  assert.deepEqual(r.groups, [
    { term: '2627_MP2', course: '8175', zeros: 3, students: 2, most: 2, goal: 20, below: 2, reach: 1, back: 25, mostBack: 15 },
    { term: '2627_MP2', course: '8177', zeros: 1, students: 1, most: 1, goal: 20, below: 0, reach: 0, back: 0, mostBack: 0 },
  ]);
  assert.deepEqual(r.lines, [
    'Warm-ups sent after their lesson day, this school year: 4. Scored 0 with no answer: 4. Answered anyway: 0. Given a score by you: 0. No score, so no 0: 0.',
    'Marking period 2, 2026–27, 8175. Zeros: 3. Students: 2. Most for one student: 2.',
    '  Students under the goal of 20 now: 2. Would reach it with full marks on these: 1. Points the grades would gain: 25 in all, 15 at most for one student.',
    'Marking period 2, 2026–27, 8177. Zeros: 1. Students: 1. Most for one student: 1.',
    '  Students under the goal of 20 now: 0. Would reach it with full marks on these: 0. Points the grades would gain: 0 in all, 0 at most for one student.',
    '  Lesson of 2026-12-09, sent 2026-12-10: 3',
    '  Lesson of 2026-12-10, sent 2026-12-11: 1',
  ]);
});

test('says so when there is nothing to put right, with no queue tab too', () => {
  assert.deepEqual(setup().count().lines.slice(1), ['Nothing to put right.']);
  const none = setup(0);
  none.add({ who: A, day: '2026-12-09', sent: at('2026-12-10'), status: 'INCOMPLETE', total: 0 });
  const r = none.count();
  assert.deepEqual([r.zeros, r.unknown], [0, 1]);
});

test('a queue tab from before sending times were kept: every 0 is counted as unknown', () => {
  const fx = setup(21); // WQ_BASE_WIDTH
  fx.add({ who: A, day: '2026-12-09', sent: at('2026-12-10'), status: 'INCOMPLETE', total: 0 });
  const r = fx.count();
  assert.deepEqual([r.zeros, r.unknown], [0, 1]);
  assert.ok(r.lines.includes('Zeros with no sending time on record, so nobody can tell: 1.'));
});

test('run from the editor: it changes nothing, no student is in it, and the run record keeps every line', () => {
  const fx = setup();
  fx.add({ who: A, day: '2026-12-09', sent: at('2026-12-10'), status: 'INCOMPLETE', total: 0 });
  const all = () => JSON.stringify(['WarmUpQueue', 'WarmUpRegistry'].map((n) => fx.ss.getSheetByName(n).getDataRange().getValues()));
  const before = all(), r = JSON.parse(JSON.stringify(fx.x.reportLateWarmUpZeros()));
  assert.equal(all(), before);
  assert.doesNotMatch(JSON.stringify(r), /avery|blake|WUQ-/i);
  const screened = fx.x.runRecordScreen_(r.lines, { roster: new Set(['avery', 'testname', 'avery testname']) });
  assert.deepEqual([screened.kept.length, screened.left], [r.lines.length, 0]);
});
