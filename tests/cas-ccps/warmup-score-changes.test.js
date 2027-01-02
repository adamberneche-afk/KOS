'use strict';
// The teacher changes one warm-up's score (80d, 80e; audit finding 12). A
// score is stored twice, in WarmUpRegistry (what the points count) and in
// WarmUpQueue (what the student's card shows): a change sets both, is logged
// before it is made with the AI's points and a reason, can be put back, and
// neither the nightly scoring (25) nor the Flow 4 harvest (41) writes over it.
// Made-up students only. The last test runs the panel in a real browser
// (GitHub's browser-tests job; tests/harness/browser.js).

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const vm = require('node:vm');
const { loadGasFiles } = require('../harness/gas-sandbox');
const { NEEDS_BROWSER } = require('../harness/browser');

const ROOT = path.join(__dirname, '..', '..');
const MAP = require('../../tools/gas-lint/project-map.json');
const files = (project) => MAP['cas-ccps:' + project].files.filter((f) => f.endsWith('.js')).map((f) => path.join(ROOT, f));
const TEACHER = 'teacher@example.com', AMY = 'amy@ccpsnet.net', BEN = 'ben@ccpsnet.net';
const plain = (v) => JSON.parse(JSON.stringify(v));
const day = (n) => new Date(Date.now() - n * 86400000).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });

const session = (viewer) => ({ Session: { getActiveUser: () => ({ getEmail: () => viewer }), getEffectiveUser: () => ({ getEmail: () => TEACHER }),
  getScriptTimeZone: () => 'America/New_York' } });
// The Central Ledger's nightly job and harvest: 25 and 41, over the same sheets.
const ledgerJobs = (() => { let env = null; return () => (env = env || loadGasFiles(files('central-ledger'),
  ['_selectWarmUpsToScore_', '_recheckExtraCredit_', 'wfbApplyReturn_', 'wfbApplyFlow4_', 'wfbFindQueueRow_', 'buildWarmupData_'], session(TEACHER))); })();

// Each warm-up: [queue ID, student, days ago, status, parts [length, grammar, engagement], extra credit, opts].
// opts: { registry, queue } a total other than the sum; { teacher, term, course }; { doc } its Google Doc's ID.
const WARM_UPS = [
  ['WUQ-1', AMY, 6, 'SCORED', [3, 0, 0], 0, { answer: 'They sell tickets.' }],
  ['WUQ-2', AMY, 5, 'SCORED', [6, 1, 1], 1, { answer: 'Because the brand pays for the name.' }],
  ['WUQ-3', AMY, 4, 'INCOMPLETE', [0, 0, 0], 0, {}],
  ['WUQ-4', AMY, 3, 'EVAL_ERROR', [6, '', ''], 0, { registry: '', queue: '', answer: 'A long answer.' }],
  ['WUQ-5', AMY, 1, 'PENDING_EVAL', [6, '', ''], 0, { registry: '', queue: '', answer: 'Another.' }],
  ['WUQ-6', AMY, 0, 'DELIVERED', ['', '', ''], '', { registry: '', queue: '' }],
  ['WUQ-7', BEN, 6, 'SCORED', [6, 1, 3], 0, {}],
  ['WUQ-8', AMY, 6, 'SCORED', [6, 1, 3], 0, { teacher: 'someone@else.net' }],
  ['WUQ-9', AMY, 6, 'SCORED', [6, 1, 3], 0, { term: '2021_MP1' }],
];

function setUp(viewer, warmUps) {
  const env = loadGasFiles(files('teacher-dashboard'), ['getWarmUpScores', 'saveWarmUpScore', 'getWarmUpPoints', 'buildDashboardHtml_', 'currentTerm_',
    'WQ', 'WQ_HEADERS', 'WTB_HEADERS', 'WSC', 'LEDGER', 'LEDGER_COL_COUNT'], session(viewer || TEACHER));
  const x = env.exported, ss = env.sandbox.SpreadsheetApp.create('Central Ledger');
  const props = env.sandbox.PropertiesService.getScriptProperties();
  Object.entries({ CENTRAL_LEDGER_SS_ID: ss.getId(), ADMIN_SS_ID: ss.getId(), TEACHER_EMAIL: TEACHER }).forEach(([k, v]) => props.setProperty(k, v));
  const wr = ss.insertSheet('WarmUpRegistry'), wq = ss.insertSheet('WarmUpQueue'), tb = ss.insertSheet('WarmUpTextBox'), ledger = ss.insertSheet('Ledger');
  wr.appendRow(new Array(13).fill('h').concat('extra_credit_checked'));
  wq.appendRow(x.WQ_HEADERS.slice());
  tb.appendRow(x.WTB_HEADERS.slice());
  ledger.appendRow(new Array(x.LEDGER_COL_COUNT).fill('h'));
  const term = x.currentTerm_(new Date());
  (warmUps || WARM_UPS).forEach(([id, email, ago, status, parts, extra, o]) => {
    const sum = parts.reduce((a, b) => a + Number(b), 0) + Number(extra), q = new Array(x.WQ_HEADERS.length).fill('');
    const has = (k) => (k in o ? o[k] : sum);
    Object.assign(q, { [x.WQ.QUEUE_ID]: id, [x.WQ.STUDENT_EMAIL]: email, [x.WQ.GOOGLE_ID]: email, [x.WQ.LESSON_ID]: 'LES-1', [x.WQ.LESSON_DATE]: day(ago), [x.WQ.LESSON_CTX_SNAP]: '{}',
      [x.WQ.STATUS]: status, [x.WQ.WORD_COUNT]: o.answer ? 20 : status === 'DELIVERED' || o.doc ? '' : 0, [x.WQ.WORD_COUNT_SCORE]: parts[0], [x.WQ.GRAMMAR_SCORE]: parts[1], [x.WQ.ENGAGEMENT_SCORE]: parts[2],
      [x.WQ.EXTRA_CREDIT]: extra, [x.WQ.TOTAL_SCORE]: has('queue'), [x.WQ.FLOW4_FEEDBACK]: status === 'SCORED' ? 'Say why.' : '', [x.WQ.RESPONSE_TEXT]: o.answer || '' });
    wq.appendRow(q);
    wr.appendRow(['W', id, 'LES-1', day(ago), email, email === AMY ? 'Amy Made-Up' : 'Ben Made-Up', o.teacher || TEACHER, o.doc || '', '', new Date(), has('registry'), extra, o.term || term, '', o.course || '']);
    tb.appendRow([id, day(ago), '', 'Why does a team sell its name?', o.answer || '', '', '', '']);
  });
  const vals = (s) => s.getDataRange().getValues().slice(1);
  const reg = (id) => vals(wr).find((r) => r[1] === id), queue = (id) => vals(wq).find((r) => r[0] === id);
  return Object.assign(env, { x, ss, wr, wq, tb, vals, reg, queue,
    // [the points' total, the card's total, the card's status]
    stored: (id) => [reg(id)[10], queue(id)[x.WQ.TOTAL_SCORE], queue(id)[x.WQ.STATUS]],
    log: () => (ss.getSheetByName('WarmUpScoreChanges') ? vals(ss.getSheetByName('WarmUpScoreChanges')) : []),
    list: () => plain(x.getWarmUpScores('WUQ-1')).warmUps,
    one: (id) => plain(x.getWarmUpScores('WUQ-1')).warmUps.find((w) => w.id === id),
    save: (id, was, to, reason) => plain(x.saveWarmUpScore(id, { was, to, reason })),
    points: () => { const d = plain(x.getWarmUpPoints()); return Object.values(d.students.find((s) => s.name === 'Amy Made-Up').terms)[0]; } });
}

test('a student\'s warm-ups: this teacher\'s, this year\'s, past ones, newest first, with who gave each score', () => {
  const env = setUp();
  const d = plain(env.x.getWarmUpScores('WUQ-1'));
  assert.equal(d.success, true, d.error);
  assert.deepEqual([d.max, d.reasons.length], [10, 5]);
  assert.deepEqual(d.warmUps.map((w) => [w.id, w.points, w.extra, w.canChange, w.changed, w.aiPoints, w.parts]), [
    ['WUQ-5', null, 0, false, false, null, null], ['WUQ-4', null, 0, true, false, null, null], ['WUQ-3', 0, 0, true, false, 0, null],
    ['WUQ-2', 8, 1, true, false, 8, [6, 1, 1]], ['WUQ-1', 3, 0, true, false, 3, [3, 0, 0]]]);
  const w = d.warmUps[4];
  assert.deepEqual([w.question, w.answer, w.feedback], ['Why does a team sell its name?', 'They sell tickets.', 'Say why.']);
  assert.equal(JSON.stringify(d).indexOf('@'), -1, 'no email address is sent');
  assert.equal(plain(env.x.getWarmUpPoints()).students[0].ref, 'WUQ-1', 'the table opens a student by one of their warm-ups');
  assert.equal(plain(env.x.getWarmUpScores('WUQ-8')).success, false, 'another teacher\'s');
  assert.equal(plain(env.x.getWarmUpScores('')).success, false);
});

test('a change sets both scores, counts in the points, and is logged with the AI\'s points and the reason', () => {
  const env = setUp();
  assert.equal(env.points().earned, 11, 'the AI\'s 3 and 8');
  const res = env.save('WUQ-1', 3, 10, 'MISSED');
  assert.equal(res.success, true, res.error);
  assert.deepEqual([res.warmUp.points, res.warmUp.changed, res.warmUp.aiPoints, res.warmUp.parts], [10, true, 3, [3, 0, 0]]);
  assert.deepEqual(env.stored('WUQ-1'), [10, 10, 'SCORED']);
  assert.equal(env.points().earned, 18);
  assert.deepEqual(plain(env.log()[0]).slice(1), [TEACHER, AMY, 'WUQ-1', day(6), 3, 'SCORED', 3, 10, 'MISSED', 'YES']);
  assert.deepEqual(env.one('WUQ-1'), res.warmUp, 'read again, it is the same');
  assert.equal(env.queue('WUQ-1')[env.x.WQ.FLOW4_FEEDBACK], 'Say why.', 'the feedback stays');
  assert.deepEqual([...env.stored('WUQ-7'), ...env.stored('WUQ-2')], [10, 10, 'SCORED', 9, 9, 'SCORED'], 'nobody else\'s, and no other warm-up');
  // Changed again, the log still says what the AI gave.
  assert.equal(env.save('WUQ-1', 10, 7, 'OTHER').success, true);
  assert.deepEqual(plain(env.log()[1]).slice(5), [3, 'SCORED', 10, 7, 'OTHER', 'YES']);
  // Kept as long as the retention schedule says, by a column the log has.
  const dateCol = vm.runInContext('_retentionSchedule_().find((e) => e.label === "WarmUpScoreChanges").dateCol', ledgerJobs().sandbox);
  assert.equal(plain(env.ss.getSheetByName('WarmUpScoreChanges').getDataRange().getValues()[0]).indexOf(dateCol), 0);
});

test('extra credit stays on top, and one found later adds its point to the teacher\'s score', () => {
  const env = setUp();
  assert.equal(env.save('WUQ-2', 8, 5, 'GENEROUS').success, true);
  assert.deepEqual(env.stored('WUQ-2'), [6, 6, 'SCORED']);
  assert.deepEqual([env.one('WUQ-2').points, env.one('WUQ-2').extra], [5, 1]);
  // A reply to WUQ-1's feedback, read by the nightly job after the change.
  env.save('WUQ-1', 3, 9, 'MISSED');
  const reply = { row: ['WUQ-1', '', '', '', '', '', 'one two three four five six seven eight nine ten eleven', ''] };
  ledgerJobs().exported._recheckExtraCredit_(env.wr, env.wq, TEACHER, { 'WUQ-1': 2 }, { 'WUQ-1': reply });
  assert.deepEqual(env.stored('WUQ-1'), [10, 10, 'SCORED']);
  assert.deepEqual([env.one('WUQ-1').points, env.one('WUQ-1').extra, env.one('WUQ-1').aiPoints], [9, 1, 3]);
  // Put back, the extra point stays.
  assert.equal(env.save('WUQ-1', 9, 3).success, true);
  assert.deepEqual(env.stored('WUQ-1'), [4, 4, 'SCORED']);
});

test('points for a warm-up with no answer: a late answer isn\'t scored over them, until they are put back', () => {
  const env = setUp();
  const textBox = { 'WUQ-3': { row: ['WUQ-3', '', '', '', 'My late answer.', new Date(), '', ''] } };
  const tonight = () => plain(ledgerJobs().exported._selectWarmUpsToScore_(env.wr.getDataRange().getValues(), env.wq.getDataRange().getValues(), textBox, TEACHER, new Date()).toEvaluate).map((w) => w.queueId);
  assert.deepEqual(tonight(), ['WUQ-3'], 'the case this guards: the job would score it');
  const res = env.save('WUQ-3', 0, 10, 'NO_CHANCE');
  assert.equal(res.success, true, res.error);
  assert.deepEqual(env.stored('WUQ-3'), [10, 10, 'SCORED']);
  assert.deepEqual([res.warmUp.changed, res.warmUp.aiPoints, res.warmUp.aiStatus, res.warmUp.parts], [true, 0, 'INCOMPLETE', null]);
  assert.deepEqual(tonight(), []);
  // The profile's "answered a warm-up" count still leaves the blank one out.
  const scores = plain(ledgerJobs().exported.buildWarmupData_(env.wq.getDataRange().getValues()))[AMY].scores;
  assert.deepEqual(scores.filter((s) => ['WUQ-1', 'WUQ-3'].includes(s.queue_id)).map((s) => [s.queue_id, s.status, s.total]), [['WUQ-1', 'SCORED', 3], ['WUQ-3', 'INCOMPLETE', 10]]);
  const back = env.save('WUQ-3', 10, 0);
  assert.equal(back.success, true, back.error);
  assert.deepEqual(env.stored('WUQ-3'), [0, 0, 'INCOMPLETE']);
  assert.deepEqual(plain(env.log()[1]).slice(5), [0, 'INCOMPLETE', 10, 0, 'PUT_BACK', 'NO']);
  assert.deepEqual(tonight(), ['WUQ-3']);
  // The late answer, now scored: the AI's score, not the change that was put back.
  const { WQ } = env.x, row = env.vals(env.wq).findIndex((r) => r[0] === 'WUQ-3') + 2;
  Object.entries({ STATUS: 'SCORED', WORD_COUNT_SCORE: 5, GRAMMAR_SCORE: 1, ENGAGEMENT_SCORE: 2, TOTAL_SCORE: 8 }).forEach(([k, v]) => env.wq.getRange(row, WQ[k] + 1).setValue(v));
  env.wr.getRange(row, 11).setValue(8);
  assert.deepEqual([env.one('WUQ-3').points, env.one('WUQ-3').aiPoints, env.one('WUQ-3').changed], [8, 8, false]);
});

test('a warm-up the AI couldn\'t score: the teacher\'s points stand when a new result comes, and can be taken off', () => {
  const env = setUp();
  assert.equal(env.save('WUQ-4', null, 9, 'OTHER').success, true);
  assert.deepEqual(env.stored('WUQ-4'), [9, 9, 'SCORED']);
  const led = ledgerJobs().exported, found = led.wfbFindQueueRow_(env.wq, 'WUQ-4');
  assert.deepEqual(plain(led.wfbApplyFlow4_(env.wq, env.wr, found, 'WUQ-4', '{"grammar":0,"engagement":0,"feedback":"x"}')), { ok: true, duplicate: true });
  assert.deepEqual(env.stored('WUQ-4'), [9, 9, 'SCORED']);
  assert.deepEqual(plain(led.wfbApplyReturn_(env.wq, env.wr, 4, 'WUQ-4', '')), { ok: true, duplicate: true }, 'an empty one too: failing it would mark the row EVAL_ERROR');
  assert.equal(env.save('WUQ-4', 9, null).success, true);
  assert.deepEqual(env.stored('WUQ-4'), ['', '', 'EVAL_ERROR']);
  assert.deepEqual([env.one('WUQ-4').points, env.one('WUQ-4').changed], [null, false]);
});

test('a Doc that couldn\'t be read, and one no night will check any more, are the teacher\'s to score', () => {
  const none = { registry: '', queue: '' };
  const env = setUp(null, [['WUQ-1', AMY, 3, 'EVAL_ERROR', ['', '', ''], '', { ...none, doc: 'made-up-doc' }], ['WUQ-OLD', AMY, 9, 'DELIVERED', ['', '', ''], '', none],
    ['WUQ-NEW', AMY, 4, 'DELIVERED', ['', '', ''], '', none], ['WUQ-READ', AMY, 3, 'EVAL_ERROR', [6, '', ''], 0, { ...none, doc: 'made-up-2', answer: 'A long answer.' }]]);
  const see = (id) => { const w = env.one(id); return [w.canChange, w.unread, w.points, w.aiStatus]; };
  assert.deepEqual(['WUQ-1', 'WUQ-OLD', 'WUQ-NEW', 'WUQ-READ'].map(see),
    [[true, true, null, 'EVAL_ERROR'], [true, false, null, 'DELIVERED'], [false, false, null, 'DELIVERED'], [true, false, null, 'EVAL_ERROR']]);
  assert.match(env.save('WUQ-NEW', null, 8, 'OTHER').error, /hasn't scored this warm-up yet/, 'the nightly run still can');
  for (const id of ['WUQ-1', 'WUQ-OLD']) {
    assert.equal(env.save(id, null, 8, 'OTHER').success, true);
    assert.deepEqual(env.stored(id), [8, 8, 'SCORED']);
  }
  assert.equal(env.save('WUQ-OLD', 8, null).success, true);
  assert.deepEqual(env.stored('WUQ-OLD'), ['', '', 'DELIVERED'], 'taken off, it is as it was');
});

test('a student in two courses: one course\'s warm-ups are listed at a time', () => {
  const S1 = 'Sports Entertainment and Event Marketing', S2 = 'Sports and Entertainment Management';
  const env = setUp(null, [['WUQ-1', AMY, 6, 'SCORED', [3, 0, 0], 0, { course: S1 }], ['WUQ-2', AMY, 5, 'SCORED', [6, 1, 1], 0, { course: S2 }], ['WUQ-3', AMY, 4, 'SCORED', [6, 1, 3], 0, { course: S1 }]]);
  const list = (ref) => plain(env.x.getWarmUpScores(ref)).warmUps.map((w) => w.id);
  assert.deepEqual([list('WUQ-1'), list('WUQ-2')], [['WUQ-3', 'WUQ-1'], ['WUQ-2']]);
  assert.deepEqual(plain(env.x.getWarmUpPoints()).students.map((s) => [s.course, s.ref, Object.values(s.terms)[0].earned]), [['8175', 'WUQ-1', 13], ['8177', 'WUQ-2', 8]]);
  assert.equal(env.save('WUQ-2', 8, 10, 'OTHER').success, true);
  assert.deepEqual(plain(env.x.getWarmUpPoints()).students.map((s) => Object.values(s.terms)[0].earned), [13, 10], 'the other course\'s total stays');
});

test('what is refused, and that a refusal writes nothing', () => {
  const env = setUp();
  const before = JSON.stringify([env.vals(env.wr), env.vals(env.wq)]);
  const no = (args, re) => { const r = env.save(...args); assert.equal(r.success, false, JSON.stringify(args)); assert.match(r.error, re); return r; };
  no(['WUQ-5', null, 8, 'OTHER'], /hasn't scored this warm-up yet/);
  no(['WUQ-6', null, 8, 'OTHER'], /not in your classes/); // today's
  no(['WUQ-8', 10, 8, 'OTHER'], /not in your classes/);   // another teacher's
  no(['WUQ-9', 10, 8, 'OTHER'], /not in your classes/);   // another year's
  no(['', 3, 8, 'OTHER'], /not in your classes/);
  for (const to of [11, -1, 4.5, 'ten', null]) no(['WUQ-1', 3, to, 'OTHER'], /from 0 to 10/);
  no(['WUQ-1', 3, 3, 'OTHER'], /already the score/);
  for (const reason of ['', undefined, 'PUT_BACK', 'constructor', 'the student begged']) no(['WUQ-1', 3, 8, reason], /Choose a reason/);
  const stale = no(['WUQ-1', 7, 8, 'OTHER'], /changed while the page was open/);
  assert.equal(stale.warmUp.points, 3, 'the page gets the score as it is now');
  assert.equal(JSON.stringify([env.vals(env.wr), env.vals(env.wq)]), before);
  assert.deepEqual(env.log(), []);
});

test('only the teacher can read or change them; a busy lock asks to try again', () => {
  const student = setUp(AMY);
  assert.deepEqual(plain(student.x.getWarmUpScores('WUQ-1')), { success: false, error: 'Not authorized.' });
  assert.deepEqual(student.save('WUQ-1', 3, 10, 'MISSED'), { success: false, error: 'Not authorized.' });
  assert.deepEqual(student.stored('WUQ-1'), [3, 3, 'SCORED']);
  const env = setUp();
  env.sandbox.LockService.getScriptLock().tryLock = () => false;
  assert.match(env.save('WUQ-1', 3, 10, 'MISSED').error, /^Busy/);
  assert.deepEqual(env.stored('WUQ-1'), [3, 3, 'SCORED']);
});

test('a score typed into WarmUpQueue by hand shows as two scores, and a save sets both', () => {
  const env = setUp(null, [['WUQ-1', AMY, 6, 'SCORED', [3, 0, 0], 0, { queue: 10, answer: 'a b c' }]]);
  const w = env.one('WUQ-1');
  assert.deepEqual([w.points, w.shown, w.aiPoints, w.changed], [3, 10, 3, false]);
  assert.equal(env.points().earned, 3, 'the typed 10 never counted');
  // The teacher meant the 10; or keeps the 3 that counts, which is the AI's own.
  assert.equal(env.save('WUQ-1', 3, 10, 'MISSED').success, true);
  assert.deepEqual(env.stored('WUQ-1'), [10, 10, 'SCORED']);
  const keep = setUp(null, [['WUQ-1', AMY, 6, 'SCORED', [3, 0, 0], 0, { queue: 10, answer: 'a b c' }]]);
  assert.equal(keep.save('WUQ-1', 3, 3).success, true);
  assert.deepEqual(keep.stored('WUQ-1'), [3, 3, 'SCORED']);
  // Typed into both tabs, it is the teacher's score, and the AI's 3 can come back.
  const both = setUp(null, [['WUQ-1', AMY, 6, 'SCORED', [3, 0, 0], 0, { queue: 10, registry: 10, answer: 'a b c' }]]);
  assert.deepEqual([both.one('WUQ-1').changed, both.one('WUQ-1').aiPoints], [true, 3]);
  assert.equal(both.save('WUQ-1', 10, 3).success, true);
  assert.deepEqual(both.stored('WUQ-1'), [3, 3, 'SCORED']);
});

test('rows another project moved are never written, and a failure part way can be saved again', () => {
  const env = setUp();
  const get = env.wr.getRange.bind(env.wr);
  env.wr.getRange = (r, c, ...rest) => (c === 2 && !rest.length ? { getValue: () => 'WUQ-OTHER' } : get(r, c, ...rest));
  assert.match(env.save('WUQ-1', 3, 10, 'MISSED').error, /could not be saved in full/);
  assert.deepEqual([env.stored('WUQ-1'), env.log().length], [[3, 3, 'SCORED'], 0]);
  env.wr.getRange = get;
  // The queue's write fails after the registry's: the list says so, and saving again finishes it.
  const getQ = env.wq.getRange.bind(env.wq);
  env.wq.getRange = (r, c, ...rest) => { const g = getQ(r, c, ...rest); if (c === env.x.WQ.TOTAL_SCORE + 1 && !rest.length) g.setValue = () => { throw new Error('Service timed out'); }; return g; };
  assert.equal(env.save('WUQ-1', 3, 10, 'MISSED').success, false);
  env.wq.getRange = getQ;
  assert.deepEqual([env.log().length, env.stored('WUQ-1')], [1, [10, 3, 'SCORED']]);
  assert.deepEqual([env.one('WUQ-1').points, env.one('WUQ-1').shown, env.one('WUQ-1').aiPoints], [10, 3, 3]);
  assert.equal(env.save('WUQ-1', 10, 10, 'MISSED').success, true);
  assert.deepEqual(env.stored('WUQ-1'), [10, 10, 'SCORED']);
  // Only the status, the last write, fails: a 0 is saved again too.
  env.wq.getRange = (r, c, ...rest) => { const g = getQ(r, c, ...rest); if (c === env.x.WQ.STATUS + 1 && !rest.length) g.setValue = () => { throw new Error('Service timed out'); }; return g; };
  assert.equal(env.save('WUQ-4', null, 0, 'OTHER').success, false);
  env.wq.getRange = getQ;
  assert.deepEqual(env.stored('WUQ-4'), [0, 0, 'EVAL_ERROR']);
  assert.equal(env.save('WUQ-4', 0, 0, 'OTHER').success, true);
  assert.deepEqual(env.stored('WUQ-4'), [0, 0, 'SCORED']);
});

test('the student\'s card: the new score, said to be the teacher\'s, in place of the AI\'s parts', () => {
  // The card shows a student's last warm-up, so each is the only one here.
  const card = (warmUp, to, reason) => {
    const env = setUp(null, [warmUp]);
    const student = loadGasFiles(files('student-dashboard'), ['getStudentWarmUps_'], session(AMY));
    student.sandbox.SpreadsheetApp._registry.set(env.ss.getId(), env.ss);
    student.sandbox.PropertiesService.getScriptProperties().setProperty('CENTRAL_LEDGER_SS_ID', env.ss.getId());
    const see = () => plain(student.exported.getStudentWarmUps_(env.ss, { tabs: { warmUpQueue: 'WarmUpQueue', warmUpTextBox: 'WarmUpTextBox' } }, AMY, new Date())[0].previous);
    const before = see(), was = env.one('WUQ-1').points;
    assert.equal(env.save('WUQ-1', was, to, reason).success, true);
    return [before, see()];
  };
  const [ai, changed] = card(['WUQ-1', AMY, 1, 'SCORED', [3, 0, 0], 0, { answer: 'a b c' }], 10, 'MISSED');
  assert.deepEqual([ai.score.points, ai.score.byTeacher, ai.extraCredit.open], [3, false, true]);
  assert.deepEqual([changed.score.points, changed.score.byTeacher, changed.feedback, changed.displayStatus, changed.extraCredit.open],
    [10, true, 'Say why.', 'Checked — feedback is below', true]);
  assert.equal(JSON.stringify(changed).includes('MISSED'), false, 'never the reason');
  const [none, given] = card(['WUQ-1', AMY, 1, 'INCOMPLETE', [0, 0, 0], 0, {}], 10, 'NO_CHANCE');
  assert.deepEqual([none.score, none.displayStatus], [null, 'Not answered — you can still answer it']);
  assert.deepEqual([given.score.points, given.score.byTeacher, given.displayStatus, given.canAnswer, given.extraCredit.open], [10, true, 'Scored by your teacher', false, false]);
  // The same number as its length points alone: still the teacher's.
  const [, failed] = card(['WUQ-1', AMY, 1, 'EVAL_ERROR', [6, '', ''], 0, { registry: '', queue: '', answer: 'a b c' }], 6, 'OTHER');
  assert.deepEqual([failed.score.points, failed.score.byTeacher, failed.displayStatus], [6, true, 'Scored by your teacher']);
});

test('who gave the score, in words', () => {
  const page = require('fs').readFileSync(path.join(ROOT, 'cas-ccps/scripts/80e_WarmUpScoresPanel.html'), 'utf8');
  const say = (w) => vm.runInNewContext(/function warmUpScoreSource\(w\) \{[\s\S]*?\n\}\n/.exec(page)[0] + ';warmUpScoreSource(w)',
    { w: Object.assign({ canChange: true, changed: false, points: null, aiPoints: null, unread: false, answer: '' }, w) });
  assert.match(say({ status: 'EVAL_ERROR', unread: true }), /^Its Google Doc couldn't be read, so it is left out of the points until you give it a score\./);
  assert.match(say({ status: 'DELIVERED' }), /^This one was never checked, so it is left out/);
  assert.match(say({ status: 'INCOMPLETE', points: 0, answer: 'Late.' }), /^It was answered late and is checked tonight\. It counts 0 until then\.$/);
  assert.match(say({ status: 'INCOMPLETE', points: 0 }), /^No answer was written, so it counts 0\.$/);
  assert.match(say({ status: 'SCORED', changed: true, points: 8, aiStatus: 'DELIVERED' }), /^You set this score\. It was never checked\./);
  assert.match(say({ status: 'SCORED', changed: true, points: 8, aiStatus: 'EVAL_ERROR', unread: true }), /^You set this score\. Its Google Doc couldn't be read\./);
});

test('the panel in a browser: a student in two courses, and the button for warm-ups in another marking period', NEEDS_BROWSER, async () => {
  const S1 = 'Sports Entertainment and Event Marketing', S2 = 'Sports and Entertainment Management', none = { registry: '', queue: '' };
  const env = setUp(null, [['WUQ-1', AMY, 6, 'SCORED', [3, 0, 0], 0, { course: S1 }], ['WUQ-2', AMY, 5, 'EVAL_ERROR', [6, '', ''], 0, { ...none, course: S2, answer: 'A long answer.' }]]);
  const data = plain(env.x.getWarmUpPoints()), current = data.currentTerm;
  // The one the AI couldn't check, moved to another marking period.
  data.students[1].terms = { OTHER_MP: data.students[1].terms[current] };
  data.terms.push({ term: 'OTHER_MP', label: 'Another marking period', goal: 100, goalSet: false });
  const browser = await require('playwright').chromium.launch();
  try {
    const page = await browser.newPage(), errors = [];
    page.setDefaultTimeout(8000);
    page.on('pageerror', (e) => errors.push(e.message));
    const html = String(env.x.buildDashboardHtml_());
    await page.route('**/*', (r) => (r.request().url() === 'http://t.test/' ? r.fulfill({ contentType: 'text/html; charset=utf-8', body: html }) : r.abort()));
    await page.addInitScript(([points, scores]) => {
      const run = () => { let ok = () => {}; const h = new Proxy({}, { get: (t, k) => (k === 'withSuccessHandler' ? (f) => { ok = f; return h; } : k === 'withFailureHandler' ? () => h :
        (...a) => { if (k === 'getWarmUpPoints') ok(points); if (k === 'getWarmUpScores') ok(scores[a[0]]); }) }); return h; };
      window.google = { script: { get run() { return run(); }, url: { getLocation() {} }, history: { push() {}, replace() {}, setChangeHandler() {} } } };
    }, [data, { 'WUQ-1': plain(env.x.getWarmUpScores('WUQ-1')), 'WUQ-2': plain(env.x.getWarmUpScores('WUQ-2')) }]);
    await page.goto('http://t.test/', { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => openWarmUpPoints());
    const text = (sel) => page.locator(sel).innerText().then((t) => t.replace(/\s+/g, ' '));
    assert.match(await text('#wup-modal-body'), /Amy Made-Up · 8175/);
    assert.equal(await text('#wup-not-checked-other'), 'The AI couldn\'t check 1 warm-up this school year, in another marking period or course. Show the whole school year');
    await page.click('#wup-not-checked-other button');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'wup-term');
    assert.match(await text('#wup-not-checked'), /give it a score: Amy Made-Up · 8177$/);
    assert.equal(await page.locator('#wup-not-checked-other').count(), 0);
    await page.click('#wup-not-checked button');
    await page.waitForSelector('#wus-WUQ-2');
    assert.equal(await text('#wup-modal-title'), 'Warm-ups: Amy Made-Up · 8177');
    assert.equal(await page.locator('#wus-WUQ-1').count(), 0, 'the other course\'s are not in this list');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('the panel in a browser: open a student, change a score, put it back, and return to the table', NEEDS_BROWSER, async () => {
  const env = setUp();
  const browser = await require('playwright').chromium.launch();
  try {
    for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
      const page = await browser.newPage({ viewport }), errors = [];
      page.setDefaultTimeout(8000);
      page.on('pageerror', (e) => errors.push(e.message));
      await page.exposeFunction('__server', (name, args) => plain(env.x[name] ? env.x[name](...args) : null));
      await page.addInitScript(() => {
        const run = () => { let ok = () => {}, no = () => {}; const h = new Proxy({}, { get: (t, k) => (k === 'withSuccessHandler' ? (f) => { ok = f; return h; } :
          k === 'withFailureHandler' ? (f) => { no = f; return h; } : (...a) => { if (/WarmUp/.test(k)) window.__server(k, a).then(ok, no); }) }); return h; };
        window.google = { script: { get run() { return run(); }, url: { getLocation() {} }, history: { push() {}, replace() {}, setChangeHandler() {} } } };
      });
      const html = String(env.x.buildDashboardHtml_());
      await page.route('**/*', (r) => (r.request().url() === 'http://t.test/' ? r.fulfill({ contentType: 'text/html; charset=utf-8', body: html }) : r.abort()));
      await page.goto('http://t.test/', { waitUntil: 'domcontentloaded' });
      await page.evaluate(() => openWarmUpPoints());
      const text = (sel) => page.locator(sel).innerText().then((t) => t.replace(/\s+/g, ' '));
      const focus = () => page.evaluate(() => document.activeElement.textContent + '|' + document.activeElement.id);
      assert.match(await text('#wup-not-checked'), /^The AI couldn't check 1 warm-up\. It is left out of the points until you give it a score: Amy Made-Up$/);
      await page.click('#wup-not-checked >> text=Amy Made-Up');
      await page.waitForSelector('#wus-WUQ-1');
      assert.match(await text('#wus-note'), /: 5 warm-ups, newest first\.$/);
      assert.match(await text('#wus-WUQ-1'), /3 of 10 Change score The AI gave this score \(length 3 of 6, grammar 0 of 1, engagement 0 of 3\)\./);
      assert.match(await text('#wus-WUQ-3'), /0 of 10 Change score No answer was written, so it counts 0\./);
      assert.match(await text('#wus-WUQ-4'), /No score Change score The AI couldn't check this one, so it is left out of the points until you give it a score\./);
      assert.equal(await page.locator('#wus-WUQ-5 .wus-change').count(), 0);
      await page.click('#wus-WUQ-1 .wus-change');
      assert.match(await text('#wus-WUQ-1'), /Why does a team sell its name\? Answer They sell tickets\./, 'the answer is in view');
      assert.equal(await focus().then((f) => f.split('|')[1]), 'wus-to');
      const save = page.locator('.wus-save');
      assert.equal(await save.isDisabled(), true);
      await page.selectOption('#wus-to', '10');
      assert.equal(await save.isDisabled(), true, 'a reason first');
      await page.selectOption('#wus-why', 'MISSED');
      await save.click();
      await page.waitForSelector('#wus-WUQ-1 >> text=You set this score');
      assert.match(await text('#wus-WUQ-1'), /10 of 10 Change score You set this score\. The AI gave 3 \(length 3.*Saved: 10 of 10/);
      assert.equal(await focus(), 'Change score|');
      assert.deepEqual(env.stored('WUQ-1'), [10, 10, 'SCORED']);
      await page.click('#wus-WUQ-1 .wus-change');
      await page.click('text=Put back the AI\'s 3');
      await page.waitForSelector('#wus-WUQ-1 >> text=The AI gave this score');
      assert.deepEqual(env.stored('WUQ-1'), [3, 3, 'SCORED']);
      // Points for the unanswered one count in the table on the way back.
      await page.click('#wus-WUQ-3 .wus-change');
      await page.selectOption('#wus-to', '10');
      await page.selectOption('#wus-why', 'NO_CHANCE');
      await save.click();
      await page.waitForSelector('#wus-WUQ-3 >> text=No answer was written, so it was 0');
      const over = await page.evaluate(() => { const b = document.getElementById('wup-modal-body'); return b.scrollWidth - b.clientWidth; });
      assert.ok(over <= 0, viewport.width + ': ' + over + 'px of sideways scrolling');
      await page.click('#wus-all');
      await page.waitForSelector('#wup-term');
      assert.match(await text('#wup-modal-body'), /Amy Made-Up \(not on the roster\) 21 \/ 30/);
      assert.equal(await focus(), 'Amy Made-Up|');
      assert.equal(await page.locator('#wup-modal-title').innerText(), 'Warm-up points');
      assert.equal(env.save('WUQ-3', 10, 0).success, true); // for the next width
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally {
    await browser.close();
  }
});
