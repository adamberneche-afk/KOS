'use strict';
// tools/data-axioms (SPRINTS_2027-01 B.1): each axiom S1–S6 passes on the
// repo's data and names a deliberately broken copy by axiom ID and key;
// --report exits 0 on a finding, the default exits 1.

const test = require('node:test');
const assert = require('node:assert/strict');
const { checkAxioms, loadRepoData, main, clock, lunchGap } = require('../../tools/data-axioms/check.js');

const REPO = loadRepoData();
const clone = (o) => JSON.parse(JSON.stringify(o));
// A copy of the repo's data with `change` applied to the parts it names.
function broken(change) {
  const d = Object.assign({}, REPO, {
    classMinutes: clone(REPO.classMinutes), labels: clone(REPO.labels), rotation: clone(REPO.rotation),
    times: clone(REPO.times), lessons: clone(REPO.lessons), lessonOrder: clone(REPO.lessonOrder),
    lessonParts: clone(REPO.lessonParts), partsJson: clone(REPO.partsJson),
  });
  change(d);
  return d;
}
const only = (result, id) => {
  Object.keys(result).forEach((k) => {
    if (k !== id) assert.deepEqual(result[k].findings, [], k + ' stays clean when only ' + id + ' is broken');
  });
  return result[id].findings;
};
const LESSON = '8110-value-is-personal';

test('the repo\'s data holds every axiom, and each checks something', () => {
  const r = checkAxioms(REPO);
  Object.keys(r).forEach((id) => {
    assert.deepEqual(r[id].findings, [], id);
    assert.ok(r[id].checked > 0, id + ' checked nothing');
  });
});

test('the clock and lunch readers', () => {
  assert.equal(clock('1:15') - clock('11:10'), 125, 'an afternoon hour is p.m.');
  assert.equal(lunchGap('Lunch waves: A 11:20, B 11:50 (25 min)'), 25);
  assert.equal(lunchGap('Lunch waves: 21 min each from 10:44'), 21);
  assert.equal(lunchGap('Grab-and-go lunch'), 0);
});

test('S1: a block time that disagrees with its minutes, or a lunch gap that does', () => {
  let f = only(checkAxioms(broken((d) => { d.times.A.blocks[0] = '8:30–9:25'; })), 'S1');
  assert.deepEqual(f.map((x) => x.key), ['A block 1']);
  f = only(checkAxioms(broken((d) => { d.times.A.lunch = 'Lunch waves (30 min)'; })), 'S1');
  assert.deepEqual(f.map((x) => x.key), ['A block 3']);
});

test('S2: a short week, an unknown schedule, dates out of order, a blank before the last', () => {
  const f = only(checkAxioms(broken((d) => {
    d.rotation[0].byDay.pop();
    d.rotation[1].byDay[2] = 'C';
    d.rotation[1].until = '2026-09-01';
    d.rotation.push({ until: '', byDay: d.rotation[2].byDay.slice() });
  })), 'S2');
  assert.deepEqual(f.map((x) => x.key + ': ' + x.why), [
    'rotation[0]: has 6 day names, not 7',
    'rotation[1]: C has no classMinutes, times, labels',
    'rotation[1]: until 2026-09-01 is not after 2026-09-04',
    'rotation[2]: until "" is not a date',
  ]);
});

test('S3: a weekend, a bad date, a date out of order', () => {
  const f = only(checkAxioms(broken((d) => { d.earlyRelease = '2026-10-30,2026-10-31,2026-02-30,2026-10-29'; })), 'S3');
  assert.deepEqual(f.map((x) => x.key + ': ' + x.why), [
    '2026-10-31: is a weekend day', '2026-02-30: is not a date', '2026-10-29: is not after 2026-10-31',
  ]);
});

test('S4: an unknown course prefix, a code that disagrees, a lesson with no L number', () => {
  const f = only(checkAxioms(broken((d) => {
    d.lessons['9999-made-up'] = Object.assign({}, d.lessons[LESSON], { key: '9999-made-up', code: '9999', unitName: 'Made Up', partKeys: [] });
    d.lessons[LESSON].code = '8175';
  })), 'S4');
  assert.deepEqual(f.map((x) => x.key + ': ' + x.why), [
    LESSON + ': its code 8175 is not its prefix',
    LESSON + ': has no L number (not in LESSON_ORDER, no "L.." unit name)',
    '9999-made-up: prefix 9999 is not a configured course',
    '9999-made-up: has no L number (not in LESSON_ORDER, no "L.." unit name)',
  ]);
});

test('S5: a plan whose fixed blocks overflow the shortest block', () => {
  const f = only(checkAxioms(broken((d) => {
    d.lessons[LESSON].plan.days[0].blocks = [{ title: 'Warm-up', minutes: 40, fixed: true }, { title: 'Task', minutes: 0 }];
  })), 'S5');
  assert.ok(f.length > 0);
  assert.ok(f.every((x) => x.key === LESSON + ' Day 1'), f.map((x) => x.key).join());
  assert.ok(f.some((x) => /for 30 \(/.test(x.why)), 'the 30-minute blocks are named');
});

test('S6: a PARTS.json lesson, a LESSON_ORDER key and a part key that don\'t exist', () => {
  const f = only(checkAxioms(broken((d) => {
    d.partsJson['8110-not-a-lesson'] = {};
    d.lessonOrder['8110'].push('8110-also-not');
    d.lessons[LESSON].partKeys.push(LESSON + '-P9');
  })), 'S6');
  assert.deepEqual(f.map((x) => x.key), ['PARTS.json 8110-not-a-lesson', 'LESSON_ORDER 8110 8110-also-not', LESSON + ' ' + LESSON + '-P9']);
});

test('--report exits 0 on a finding; the default exits 1; the repo exits 0', () => {
  const bad = broken((d) => { d.earlyRelease = '2026-10-31'; });
  const out = [];
  assert.equal(main(['--report'], bad, (t) => out.push(t)), 0);
  assert.match(out[0], /S3  2026-10-31: is a weekend day[\s\S]*1 finding\(s\)\. \(report mode: not failing\)/);
  assert.equal(main([], bad, () => {}), 1);
  assert.equal(main([], REPO, () => {}), 0);
});
