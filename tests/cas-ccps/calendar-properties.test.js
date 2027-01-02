'use strict';
// Property tests for the calendar's pure functions (SPRINTS_2027-01 B.2;
// meta/design/LOUD_CHECKS_DESIGN.md, D1): 500 seeded cases per property, no
// new dependency. A failure prints its seed and case; rerun one with
// PROP_SEED=<seed>. Made-up days and plans only.
//
//   P1 schoolDayBefore_ is a school day, before d, with no school day between.
//   P2 lessonDueDay_ is a school day before the next lesson's start and not
//      before the lesson's own start ("" for the last), for increasing starts.
//   P3 bellScheduleFor_ returns a known schedule; an override beats early
//      release, which beats the rotation.
//   P4 the itinerary fit fills the block exactly with no block under 5
//      minutes, for every lesson and block size and for random plans that fit.
//   P5 the sheet timestamp reader round-trips Studio-format text, never
//      returns NaN for it, and never throws on anything.
//   P6 pacingWhatIf_: after any lost days, no start moves earlier, no TYPED
//      start moves, and a moved start is a PACING lesson's.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const S = (f) => path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', f);
const X = loadGasFiles([S('00_SharedConfig.js'), S('00c_CentralLedgerShared.js'), S('00d_TeacherDashboardShared.js'),
  S('00e_StudentDashboardShared.js'), S('55b_LessonAssignmentData.js'), S('56_LessonPacing.js')],
['lessonPacing_', 'pacingWhatIf_', 'schoolDayBefore_', 'lessonDueDay_', 'bellScheduleFor_', 'bellClassMinutes_', 'itineraryFor_', 'sheetTimestampMs_',
  'BELL_DEFAULT_ROTATION', 'SCHOOL_DEFAULTS', 'LESSON_ASSIGNMENTS']).exported;

const CASES = 500;
const BASE = Number(process.env.PROP_SEED || 20261205);

// mulberry32: a small seeded generator.
function rng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { next, int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)), pick: (xs) => xs[Math.floor(next() * xs.length)] };
}

// Runs `prop(r, i)` for each case; a throw is reported with the seed and case.
function forAll(name, offset, prop) {
  const seed = BASE + offset;
  const r = rng(seed);
  for (let i = 0; i < CASES; i++) {
    try {
      prop(r, i);
    } catch (e) {
      e.message = name + ' failed on case ' + i + ' (PROP_SEED=' + BASE + ', seed ' + seed + '): ' + e.message;
      throw e;
    }
  }
}

const ymd = (ms) => new Date(ms).toISOString().slice(0, 10);
const addDays = (day, n) => ymd(Date.parse(day + 'T00:00:00Z') + n * 86400000);
const dow = (day) => new Date(day + 'T00:00:00Z').getUTCDay();
const randomDay = (r) => addDays('2026-08-01', r.int(0, 400));
// A calendar: weekdays, less a random set of days off.
function randomCalendar(r) {
  const off = new Set();
  const n = r.int(0, 25);
  for (let i = 0; i < n; i++) {
    const start = randomDay(r);
    const len = r.pick([1, 1, 1, 2, 5, 9]); // a day, a long weekend, a week, a break
    for (let k = 0; k < len; k++) off.add(addDays(start, k));
  }
  return { off, isDay: (d) => dow(d) !== 0 && dow(d) !== 6 && !off.has(d) };
}

test('P1: the school day before d is a school day, before d, and none lies between', () => {
  forAll('P1', 1, (r) => {
    const cal = randomCalendar(r);
    const d = randomDay(r);
    const got = X.schoolDayBefore_(d, cal.isDay);
    if (got === '') {
      for (let k = 1; k <= 31; k++) assert.ok(!cal.isDay(addDays(d, -k)), 'no school day in the 31 before ' + d);
      return;
    }
    assert.ok(cal.isDay(got), got + ' is a school day');
    assert.ok(got < d, got + ' is before ' + d);
    for (let k = addDays(got, 1); k < d; k = addDays(k, 1)) assert.ok(!cal.isDay(k), k + ' between ' + got + ' and ' + d);
  });
});

test('P2: a lesson is due the school day before the next one starts, never before its own start', () => {
  forAll('P2', 2, (r) => {
    const cal = { isDay: (d) => dow(d) !== 0 && dow(d) !== 6 && !randomOff.has(d) };
    const randomOff = randomCalendar(r).off;
    // Increasing starts, each a school day (the rollout only starts lessons on one).
    const rows = [];
    let day = randomDay(r);
    const n = r.int(1, 8);
    while (rows.length < n) {
      day = addDays(day, r.int(1, 9));
      if (cal.isDay(day)) rows.push({ key: 'L' + rows.length, start: day });
    }
    const shuffled = rows.slice().sort(() => r.next() - 0.5); // the function sorts for itself
    rows.forEach((lesson, i) => {
      const due = X.lessonDueDay_(shuffled, lesson, cal.isDay);
      if (i === rows.length - 1) { assert.equal(due, '', 'the last lesson has no due day'); return; }
      if (due === '') { // only when over a month of days off comes before the next start
        for (let k = 1; k <= 31; k++) assert.ok(!cal.isDay(addDays(rows[i + 1].start, -k)), lesson.key + ' has no due day');
        return;
      }
      assert.ok(cal.isDay(due), due + ' is a school day');
      assert.ok(due < rows[i + 1].start, due + ' is before the next start ' + rows[i + 1].start);
      assert.ok(due >= lesson.start, due + ' is not before the lesson\'s start ' + lesson.start);
    });
  });
});

test('P2, this year: a lesson whose next one starts after winter break is due the Friday before it', () => {
  // 2026-27's break, Dec 21 to Jan 1 (51's CYB_NO_SCHOOL_2026_27): the last
  // school day before Jan 4 is 17 days back, past the 14 the lookback was.
  const brk = new Set(['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25',
    '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01']);
  const isDay = (d) => dow(d) !== 0 && dow(d) !== 6 && !brk.has(d);
  const rows = [{ key: 'A', start: '2026-12-14' }, { key: 'B', start: '2027-01-04' }];
  assert.equal(X.lessonDueDay_(rows, rows[0], isDay), '2026-12-18');
});

test('P3: a known schedule every day; an override beats early release, which beats the rotation', () => {
  const minutes = X.bellClassMinutes_();
  const names = Object.keys(minutes);
  const early = X.SCHOOL_DEFAULTS.EARLY_RELEASE_DAYS.split(',');
  const rotation = X.BELL_DEFAULT_ROTATION;
  const rotationFor = (d) => (rotation.find((e) => !e.until || d <= e.until) || rotation[rotation.length - 1]).byDay[dow(d)];
  forAll('P3', 3, (r) => {
    const d = r.next() < 0.2 ? r.pick(early) : randomDay(r);
    const overrides = {};
    if (r.next() < 0.3) overrides[d] = r.pick(names);
    if (r.next() < 0.1) overrides[addDays(d, 1)] = r.pick(names); // another day's override changes nothing
    const got = X.bellScheduleFor_(d, overrides);
    assert.ok(names.includes(got), got + ' is a known schedule');
    if (overrides[d]) assert.equal(got, overrides[d], 'the override wins');
    else if (early.includes(d)) assert.equal(got, 'EARLY_RELEASE', 'early release beats the rotation');
    else assert.equal(got, rotationFor(d), 'the rotation');
  });
});

test('P4: the itinerary fills every block size exactly, no block under 5 minutes', () => {
  const sizes = [...new Set([].concat(...Object.values(X.bellClassMinutes_())))];
  const sum = (bs) => bs.reduce((n, b) => n + b.minutes, 0);
  // Every lesson in the repo, at every block size.
  Object.values(X.LESSON_ASSIGNMENTS).forEach((a) => (a.plan.days || []).forEach((day) => sizes.forEach((m) => {
    const out = X.itineraryFor_(day.blocks, m);
    assert.equal(sum(out), m, a.key + ' ' + day.label + ' at ' + m);
    out.forEach((b) => assert.ok(b.minutes >= 5, a.key + ' ' + day.label + ': ' + b.title + ' has ' + b.minutes));
  })));
  // Random plans that can fit: the fixed blocks and 5 minutes for each other block within the class.
  forAll('P4', 4, (r) => {
    const m = r.pick(sizes.concat([r.int(25, 120)]));
    const blocks = [];
    const n = r.int(1, 7);
    for (let i = 0; i < n; i++) {
      const fixed = r.next() < 0.3;
      blocks.push({ title: 'B' + i, fixed, minutes: fixed ? r.pick([5, 5, 10]) : r.pick([null, 0, 5, 10, 15, 20, 30, 45]) });
    }
    const fixedSum = blocks.filter((b) => b.fixed).reduce((t, b) => t + b.minutes, 0);
    const flex = blocks.filter((b) => !b.fixed).length;
    if (!flex || fixedSum + 5 * flex > m) return; // can't fit by construction: not this property
    const out = X.itineraryFor_(blocks, m);
    assert.equal(sum(out), m, JSON.stringify(blocks) + ' at ' + m + ' gave ' + JSON.stringify(out.map((b) => b.minutes)));
    out.forEach((b) => assert.ok(b.minutes >= 5, b.title + ' has ' + b.minutes));
    blocks.filter((b) => b.fixed).forEach((b, i) => assert.equal(out.filter((o) => o.fixed)[i].minutes, b.minutes, 'a fixed block keeps its minutes'));
  });
});

test('P5: the timestamp reader round-trips Studio-format text and never throws', () => {
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const ZONES = { EDT: -4, EST: -5, CDT: -5, CST: -6, PDT: -7, PST: -8, UTC: 0 };
  forAll('P5', 5, (r) => {
    const y = r.int(2025, 2028), mo = r.int(0, 11), d = r.int(1, 28), h12 = r.int(1, 12), mi = r.int(0, 59);
    const pm = r.next() < 0.5, zone = r.pick(Object.keys(ZONES));
    const month = r.pick([MONTHS[mo], MONTHS[mo].slice(0, 3), MONTHS[mo].slice(0, 3) + '.']);
    const time = r.next() < 0.3 && mi === 0 ? String(h12) : h12 + ':' + String(mi).padStart(2, '0');
    const text = month + ' ' + d + ', ' + y + (r.next() < 0.8 ? ' at ' : ' ') + time + ' ' + (pm ? 'PM' : 'AM') + ' ' + zone;
    const hour = (h12 % 12) + (pm ? 12 : 0);
    const want = Date.UTC(y, mo, d, hour - ZONES[zone], time.includes(':') ? mi : 0);
    const got = X.sheetTimestampMs_(text);
    assert.ok(!Number.isNaN(got), text + ' read as NaN');
    assert.equal(got, want, text);
    // Anything at all: a number or NaN, never a throw.
    const junk = r.pick([null, undefined, '', 42, {}, [], 'soon', text.slice(0, r.int(0, text.length)), new Date(want)]);
    const v = X.sheetTimestampMs_(junk);
    assert.equal(typeof v, 'number');
  });
});

test('P6: a lost school day never moves a start earlier or a TYPED start, and moves only PACING lessons', () => {
  forAll('P6', 6, (r) => {
    const { isDay } = randomCalendar(r);
    const n = r.int(1, 12);
    let rows = [];
    for (let i = 0; i < n; i++) {
      const typed = i === 0 || r.next() < 0.25;
      rows.push({ key: 'L' + i, start: typed ? randomDay(r) : '', days: r.int(1, 8), source: typed ? 'TYPED' : 'PACING' });
    }
    rows = X.lessonPacing_(rows, isDay);
    const lostDays = [];
    for (let k = r.int(1, 4); k > 0; k--) lostDays.push(randomDay(r));
    const source = {};
    rows.forEach((x) => { source[x.key] = x.source; });
    X.pacingWhatIf_(rows, lostDays, isDay).forEach((m) => {
      if (m.startTo === m.startFrom) return;
      assert.equal(source[m.key], 'PACING', m.key + ' moved but is ' + source[m.key]);
      if (m.startTo) assert.ok(m.startTo > m.startFrom, m.key + ' moved earlier: ' + m.startFrom + ' -> ' + m.startTo);
    });
  });
});
