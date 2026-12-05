#!/usr/bin/env node
'use strict';
// data-axioms: static checks over the CAS defaults and curriculum data
// (SPRINTS_2027-01 B.1; meta/design/LOUD_CHECKS_DESIGN.md, B1). The data is
// read from the Central Ledger project's own files through the test sandbox,
// so the check sees what Apps Script sees. Each axiom is a pure function of
// that data, so the test can hand it a broken copy.
//
//   node tools/data-axioms/check.js            exits 1 on any finding
//   node tools/data-axioms/check.js --report   prints the same, exits 0
//
// Output: each axiom's checked count and findings, as the axiom ID and the
// offending key. Curriculum and bell-schedule data only; no student data.

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');

const AXIOMS = {
  S1: 'each block\'s clock span minus its lunch gap is its class minutes, and the lunch text names the gap',
  S2: 'each rotation entry has seven known schedules; "until" dates increase and only the last is blank',
  S3: 'the default early-release dates are valid, increasing weekdays',
  S4: 'each lesson key starts with a configured course code, its ID round-trips, and it has an "L" number',
  S5: 'each lesson day\'s itinerary fits every block of every schedule exactly',
  S6: 'every lesson key PARTS.json, LESSON_ORDER or a lesson\'s partKeys names exists',
};

const YMD = /^\d{4}-\d{2}-\d{2}$/;
const validYmd = (s) => YMD.test(s) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;
const weekday = (s) => new Date(s + 'T00:00:00Z').getUTCDay();

// "1:20" as minutes after midnight on a school day: hours before 7 are p.m.
function clock(t) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(t).trim());
  if (!m) return NaN;
  const h = Number(m[1]);
  return (h < 7 ? h + 12 : h) * 60 + Number(m[2]);
}

// The lunch gap a lunch line names: "(25 min)" or "21 min each"; 0 when it
// names none (a grab-and-go lunch).
function lunchGap(text) {
  const m = /(\d+)\s*min/.exec(String(text || ''));
  return m ? Number(m[1]) : 0;
}

// The block that holds the lunch waves (3rd block, 00's bell schedule note).
const LUNCH_BLOCK = 2;

function s1(d, add) {
  let n = 0;
  Object.keys(d.times).forEach((name) => {
    const t = d.times[name];
    const minutes = d.classMinutes[name];
    if (!minutes) { add(name, 'has times but no class minutes'); return; }
    if (t.blocks.length !== minutes.length) { add(name, t.blocks.length + ' block times for ' + minutes.length + ' blocks'); return; }
    const gap = lunchGap(t.lunch);
    t.blocks.forEach((span, i) => {
      n++;
      const p = String(span).split(/[–-]/);
      const len = clock(p[1]) - clock(p[0]);
      const want = minutes[i] + (i === LUNCH_BLOCK ? gap : 0);
      if (len !== want) {
        add(name + ' block ' + (i + 1), span + ' is ' + len + ' min; ' + minutes[i] + ' class' +
          (i === LUNCH_BLOCK ? ' + ' + gap + ' lunch' : '') + ' is ' + want);
      }
    });
  });
  return n;
}

function s2(d, add) {
  const r = d.rotation;
  r.forEach((e, i) => {
    const key = 'rotation[' + i + ']';
    if (!Array.isArray(e.byDay) || e.byDay.length !== 7) add(key, 'has ' + (e.byDay || []).length + ' day names, not 7');
    (e.byDay || []).forEach((name) => {
      const missing = ['classMinutes', 'times', 'labels'].filter((k) => !d[k][name]);
      if (missing.length) add(key, name + ' has no ' + missing.join(', '));
    });
    const last = i === r.length - 1;
    if (last && e.until) add(key, 'the last entry has an until date');
    if (!last && !validYmd(e.until)) add(key, 'until "' + e.until + '" is not a date');
    if (!last && i > 0 && validYmd(r[i - 1].until) && validYmd(e.until) && e.until <= r[i - 1].until) {
      add(key, 'until ' + e.until + ' is not after ' + r[i - 1].until);
    }
  });
  return r.length;
}

function s3(d, add) {
  const days = String(d.earlyRelease || '').split(',').map((s) => s.trim()).filter(Boolean);
  let prev = '';
  days.forEach((day) => {
    if (!validYmd(day)) { add(day, 'is not a date'); return; }
    if (weekday(day) === 0 || weekday(day) === 6) add(day, 'is a weekend day');
    if (prev && day <= prev) add(day, 'is not after ' + prev);
    prev = day;
  });
  return days.length;
}

function s4(d, add) {
  const codes = d.courseCodes;
  const keys = Object.keys(d.lessons);
  keys.forEach((key) => {
    const a = d.lessons[key];
    const prefix = key.split('-')[0];
    if (codes.indexOf(prefix) === -1) add(key, 'prefix ' + prefix + ' is not a configured course');
    if (a.code !== prefix) add(key, 'its code ' + a.code + ' is not its prefix');
    const id = d.parseCasId(d.casConfigId(key));
    if (!id || id.course !== prefix || id.lessonKey !== key.toUpperCase() || id.part !== 0) add(key, 'its ConfigID does not round-trip');
    if (!/^L\d+$/.test(d.lessonLabel(a).no)) add(key, 'has no L number (not in LESSON_ORDER, no "L.." unit name)');
  });
  return keys.length;
}

function s5(d, add) {
  let n = 0;
  const sizes = {};
  Object.keys(d.classMinutes).forEach((name) => d.classMinutes[name].forEach((m, i) => {
    (sizes[m] = sizes[m] || []).push(name + ' block ' + (i + 1));
  }));
  Object.keys(d.lessons).forEach((key) => {
    const days = ((d.lessons[key].plan || {}).days) || [];
    days.forEach((day) => {
      Object.keys(sizes).forEach((m) => {
        n++;
        const got = d.itineraryFor(day.blocks, Number(m)).reduce((t, b) => t + (b.minutes || 0), 0);
        if (got !== Number(m)) add(key + ' ' + day.label, got + ' min for ' + m + ' (' + sizes[m].join(', ') + ')');
      });
    });
  });
  return n;
}

function s6(d, add) {
  let n = 0;
  const has = (k) => Object.prototype.hasOwnProperty.call(d.lessons, k);
  Object.keys(d.partsJson).filter((k) => k[0] !== '_').forEach((k) => {
    n++;
    if (!has(k)) add('PARTS.json ' + k, 'is not a lesson');
  });
  Object.keys(d.lessonOrder).forEach((code) => d.lessonOrder[code].forEach((k) => {
    n++;
    if (!has(k)) add('LESSON_ORDER ' + code + ' ' + k, 'is not a lesson');
  }));
  Object.keys(d.lessons).forEach((key) => (d.lessons[key].partKeys || []).forEach((pk) => {
    n++;
    const parts = d.lessonParts[key] || [];
    if (!parts.some((p) => p.key === pk)) add(key + ' ' + pk, 'is not in LESSON_PARTS');
  }));
  return n;
}

const CHECKS = { S1: s1, S2: s2, S3: s3, S4: s4, S5: s5, S6: s6 };

// { S1: { checked, findings: [{ key, why }] }, ... }
function checkAxioms(data) {
  const out = {};
  Object.keys(CHECKS).forEach((id) => {
    const findings = [];
    const checked = CHECKS[id](data, (key, why) => findings.push({ key, why }));
    out[id] = { checked, findings };
  });
  return out;
}

// The repo's data, as the Central Ledger project defines it.
function loadRepoData() {
  const { loadGasFiles } = require('../../tests/harness/gas-sandbox');
  const files = require('../lib/repo.js').projectMap()['cas-ccps:central-ledger'].files.map((f) => path.join(ROOT, f));
  const names = ['BELL_DEFAULT_CLASS_MINUTES', 'BELL_DEFAULT_LABELS', 'BELL_DEFAULT_ROTATION', 'BELL_DEFAULT_TIMES',
    'SCHOOL_DEFAULTS', 'COURSE_TABLE', 'LESSON_ASSIGNMENTS', 'LESSON_ORDER', 'LESSON_PARTS',
    'itineraryFor_', 'parseCasId_', 'casConfigId_', '_agLessonLabel_'];
  const x = loadGasFiles(files, names).exported;
  return {
    classMinutes: x.BELL_DEFAULT_CLASS_MINUTES, labels: x.BELL_DEFAULT_LABELS, rotation: x.BELL_DEFAULT_ROTATION,
    times: x.BELL_DEFAULT_TIMES, earlyRelease: x.SCHOOL_DEFAULTS.EARLY_RELEASE_DAYS,
    courseCodes: x.COURSE_TABLE.map((c) => c.code), lessons: x.LESSON_ASSIGNMENTS, lessonOrder: x.LESSON_ORDER,
    lessonParts: x.LESSON_PARTS,
    partsJson: JSON.parse(fs.readFileSync(path.join(ROOT, 'cas-ccps/curriculum/lessons/PARTS.json'), 'utf8')),
    itineraryFor: x.itineraryFor_, parseCasId: x.parseCasId_, casConfigId: x.casConfigId_, lessonLabel: x._agLessonLabel_,
  };
}

function format(result) {
  const lines = [];
  let total = 0;
  Object.keys(result).forEach((id) => {
    const r = result[id];
    total += r.findings.length;
    lines.push((r.findings.length ? 'FAIL ' : 'ok   ') + id + '  ' + r.checked + ' checked, ' + r.findings.length +
      ' finding(s): ' + AXIOMS[id]);
    r.findings.forEach((f) => lines.push('       ' + id + '  ' + f.key + ': ' + f.why));
  });
  lines.push('', 'data-axioms: ' + total + ' finding(s).');
  return { text: lines.join('\n'), total };
}

// The exit code for argv over data (the repo's when left out).
function main(argv, data, log = console.log) {
  const report = argv.includes('--report');
  const { text, total } = format(checkAxioms(data || loadRepoData()));
  log(text + (report && total ? ' (report mode: not failing)' : ''));
  return total && !report ? 1 : 0;
}

if (require.main === module) process.exit(main(process.argv.slice(2)));

module.exports = { AXIOMS, checkAxioms, loadRepoData, format, main, clock, lunchGap };
