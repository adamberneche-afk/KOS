#!/usr/bin/env node
'use strict';
/**
 * Writes the SOL alignment record: for every competency in
 * cas-ccps/data/CompetencyRubrics.json, whether it has Virginia Standards of
 * Learning correlations, which subjects they cover, and which lessons assess
 * it (from 55b_LessonAssignmentData.js). It is the evidence behind one line
 * of Va. Code § 22.1-20.2:1: that an approved use of an AI system in
 * instruction aligns with the Standards of Learning.
 *
 * Outputs (cas-ccps/docs/compliance/):
 *   SOL_ALIGNMENT.md   counts by course, the gaps and why, and the by-course
 *                      table of each competency's subjects and lesson count
 *   SOL_ALIGNMENT.csv  one row per competency, with the standards themselves
 *
 * A competency with no correlations is one of three things, never guessed:
 *   by design    tasks 24 to 38 of 8175 and 8177 (CTSO, work-based learning,
 *                internet safety): the data file records that the VDOE
 *                framework assesses them through program participation
 *   needs source any other competency with none (every 8110 competency today:
 *                the repo holds no correlation file for 8110)
 *   correlated   has at least one standard
 *
 *   node tools/cas-ccps/build-sol-alignment.js           write the files
 *   node tools/cas-ccps/build-sol-alignment.js --check   exit 1 if out of date
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const RUBRICS = path.join(ROOT, 'cas-ccps', 'data', 'CompetencyRubrics.json');
const LESSONS = path.join(ROOT, 'cas-ccps', 'scripts', '55b_LessonAssignmentData.js');
const OUT_DIR = path.join(ROOT, 'cas-ccps', 'docs', 'compliance');
const MD = 'SOL_ALIGNMENT.md';
const CSV = 'SOL_ALIGNMENT.csv';

// Tasks the VDOE framework assesses through program participation, so the
// data file carries no correlations for them by design.
const BY_DESIGN_FIRST = 24;
const BY_DESIGN_LAST = 38;
const BY_DESIGN_COURSES = ['8175', '8177'];

function loadLessons() {
  const src = fs.readFileSync(LESSONS, 'utf8');
  return vm.runInNewContext(src + '\n;LESSON_ASSIGNMENTS', {}, { filename: LESSONS });
}

function status(c) {
  const has = c.sol_correlations && Object.keys(c.sol_correlations).length > 0;
  if (has) return 'correlated';
  const n = Number(c.task_number);
  if (BY_DESIGN_COURSES.includes(String(c.course)) && n >= BY_DESIGN_FIRST && n <= BY_DESIGN_LAST) return 'by design';
  return 'needs source';
}

function csvCell(v) {
  const s = String(v == null ? '' : v);
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function norm(t) {
  return String(t || '').toLowerCase().replace(/\s+/g, ' ').replace(/[^a-z0-9 ]/g, '').trim();
}

function analyse() {
  const data = JSON.parse(fs.readFileSync(RUBRICS, 'utf8'));
  const lessons = loadLessons();
  // A lead, never a correlation: other courses' correlated competencies that
  // word a competency exactly alike. Only a reviewer can say it carries over.
  const sameText = {};
  for (const c of data.competency_rubrics) {
    if (status(c) !== 'correlated') continue;
    (sameText[norm(c.competency_text)] = sameText[norm(c.competency_text)] || []).push(c.competency_id);
  }
  const byComp = {};
  for (const key of Object.keys(lessons)) {
    const l = lessons[key];
    for (const id of l.competencyIds || []) (byComp[id] = byComp[id] || []).push(key);
  }
  const rows = data.competency_rubrics.map((c) => {
    const subjects = Object.keys(c.sol_correlations || {}).sort();
    const standards = subjects.map((s) => s + ': ' + c.sol_correlations[s].join(' ')).join(' | ');
    return {
      course: String(c.course),
      id: c.competency_id,
      task: c.task_number,
      text: String(c.competency_text || '').replace(/\s+/g, ' ').trim(),
      status: status(c),
      sameTextAs: status(c) === 'needs source' ? (sameText[norm(c.competency_text)] || []).filter((id) => !String(id).startsWith(String(c.course) + '-')) : [],
      subjects,
      standards,
      lessons: (byComp[c.competency_id] || []).slice().sort(),
    };
  });
  rows.sort((a, b) => a.course.localeCompare(b.course) || String(a.id).localeCompare(String(b.id), undefined, { numeric: true }));
  const courses = Array.from(new Set(rows.map((r) => r.course))).sort();
  const summary = courses.map((course) => {
    const rs = rows.filter((r) => r.course === course);
    const count = (st) => rs.filter((r) => r.status === st).length;
    return {
      course,
      total: rs.length,
      correlated: count('correlated'),
      byDesign: count('by design'),
      needsSource: count('needs source'),
      noLesson: rs.filter((r) => r.lessons.length === 0).length,
      leads: rs.filter((r) => r.sameTextAs.length > 0).length,
    };
  });
  return { rows, summary, lessonCount: Object.keys(lessons).length, metaNote: data.metadata && data.metadata.sol_correlations };
}

function clip(s, n) { return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s; }

function renderMd(a) {
  const L = [];
  const total = a.rows.length;
  const corr = a.rows.filter((r) => r.status === 'correlated').length;
  L.push('# SOL alignment record');
  L.push('');
  L.push('Generated by `tools/cas-ccps/build-sol-alignment.js` from `cas-ccps/data/CompetencyRubrics.json` and `cas-ccps/scripts/55b_LessonAssignmentData.js`. Edit those, not this file. `SOL_ALIGNMENT.csv` beside it holds each competency\'s standards in full.');
  L.push('');
  L.push('**What it is for.** Va. Code § 22.1-20.2:1 describes a division-managed AI platform as one that aligns with the Standards of Learning and high-quality instructional materials. This record shows, competency by competency, where CAS\'s courses have SOL correlations, where they have none and why, and which lessons assess each competency. It does not say whether a correlation is the right one: that is the CTE supervisor\'s review (see the sign-off block).');
  L.push('');
  L.push('## Counts by course');
  L.push('');
  L.push('| Course | Competencies | Correlated | None, by design | None, needs a source | With no lesson yet |');
  L.push('|---|---:|---:|---:|---:|---:|');
  for (const s of a.summary) L.push('| ' + [s.course, s.total, s.correlated, s.byDesign, s.needsSource, s.noLesson].join(' | ') + ' |');
  L.push('| **All** | **' + total + '** | **' + corr + '** | **' + a.rows.filter((r) => r.status === 'by design').length + '** | **' + a.rows.filter((r) => r.status === 'needs source').length + '** | **' + a.rows.filter((r) => r.lessons.length === 0).length + '** |');
  L.push('');
  L.push(a.lessonCount + ' lessons were read. A competency counts as assessed by a lesson when the lesson lists its ID in `competencyIds`.');
  L.push('');
  L.push('## Why a competency has no correlations');
  L.push('');
  L.push('- **By design.** Tasks ' + BY_DESIGN_FIRST + ' to ' + BY_DESIGN_LAST + ' of ' + BY_DESIGN_COURSES.join(' and ') + ' (CTSO, work-based learning, internet safety). The data file records that the VDOE framework assesses them through program participation, so no SOL standards are listed for them.');
  L.push('- **Needs a source.** Any other competency with none. Today that is every 8110 competency: the repo holds the official correlation files for 8175 and 8177 (`cas-ccps/data/sol-correlations/` and the cartridge documents) and none for 8110. Before 8110 is described as SOL-aligned, find the VDOE correlation for it or record that none exists.');
  L.push('');
  for (const s of a.summary) {
    const gaps = a.rows.filter((r) => r.course === s.course && r.status === 'needs source');
    if (gaps.length === 0) continue;
    L.push('### ' + s.course + ': competencies that need a source (' + gaps.length + ')');
    L.push('');
    L.push(gaps.slice(0, 12).map((r) => r.id).join(', ') + (gaps.length > 12 ? ', and ' + (gaps.length - 12) + ' more (all in the CSV).' : '.'));
    L.push('');
    if (s.leads > 0) {
      L.push(s.leads + ' of these are worded exactly like a correlated competency in another course (the CSV\'s `same_text_as` column). That is a lead, not a correlation: only the CTE supervisor or VDOE can say whether the other course\'s standards carry over, and until then these stay "needs source".');
      L.push('');
    }
  }
  L.push('## By course');
  L.push('');
  L.push('Each row: the competency, its status, the SOL subjects its correlations cover, and how many lessons assess it.');
  L.push('');
  for (const s of a.summary) {
    L.push('### ' + s.course);
    L.push('');
    L.push('| Competency | Text | Status | SOL subjects | Lessons |');
    L.push('|---|---|---|---|---:|');
    for (const r of a.rows.filter((x) => x.course === s.course)) {
      L.push('| ' + [r.id, clip(r.text, 70).replace(/\|/g, '/'), r.status, r.subjects.join(', ') || '—', r.lessons.length].join(' | ') + ' |');
    }
    L.push('');
  }
  L.push('## Review and sign-off');
  L.push('');
  L.push('| Reviewed by | Role | Date | Scope reviewed | Notes |');
  L.push('|---|---|---|---|---|');
  L.push('| | CTE supervisor | | | |');
  L.push('| | Teacher | | | |');
  L.push('');
  return L.join('\n');
}

function renderCsv(a) {
  const head = ['course', 'competency_id', 'task', 'competency_text', 'status', 'same_text_as', 'sol_subjects', 'sol_standards', 'lesson_count', 'lessons'];
  const out = [head.join(',')];
  for (const r of a.rows) {
    out.push([r.course, r.id, r.task, r.text, r.status, r.sameTextAs.join('; '), r.subjects.join('; '), r.standards, r.lessons.length, r.lessons.join('; ')].map(csvCell).join(','));
  }
  return out.join('\n') + '\n';
}

function build() {
  const a = analyse();
  return { analysis: a, outputs: { [MD]: renderMd(a), [CSV]: renderCsv(a) } };
}

function main() {
  const check = process.argv.includes('--check');
  const { outputs } = build();
  let stale = 0;
  for (const name of Object.keys(outputs)) {
    const file = path.join(OUT_DIR, name);
    const have = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
    if (have === outputs[name]) continue;
    if (check) { console.error('out of date: cas-ccps/docs/compliance/' + name); stale++; continue; }
    fs.mkdirSync(OUT_DIR, { recursive: true });
    fs.writeFileSync(file, outputs[name]);
    console.log('wrote cas-ccps/docs/compliance/' + name);
  }
  if (check && stale) { console.error('Run: node tools/cas-ccps/build-sol-alignment.js'); process.exit(1); }
  if (check) console.log('SOL alignment record is current.');
}

if (require.main === module) main();
module.exports = { build, analyse, status, BY_DESIGN_FIRST, BY_DESIGN_LAST, BY_DESIGN_COURSES, MD, CSV };
