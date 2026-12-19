#!/usr/bin/env node
'use strict';
/**
 * The mechanical half of a lesson-draft import (archive/2026-27-Q1/meta/LESSON_AUTHORING_PLAN_2026-10.md,
 * phase 1; the session's steps are in cas-ccps/docs/LESSON_IMPORT_PROCEDURE.md).
 * A draft comes from the Central Ledger's LessonDrafts tab (65_LessonDrafts.js),
 * exported to JSON by the session: the raw rows (header first) or an array of
 * objects keyed by header.
 *
 *   node tools/cas-ccps/import-lesson-drafts.js check  <drafts.json>
 *       every SUBMITTED draft re-checked with 65's own rules (_ldCheck_): what
 *       is missing, per draft. Changes nothing.
 *   node tools/cas-ccps/import-lesson-drafts.js apply  <drafts.json> <draft_id>
 *       writes the fields that have one home in the repo, rebuilds 55b and the
 *       cartridges, and reports, field by field, whether the built lesson now
 *       matches the draft. Safe to run again after hand edits.
 *   node tools/cas-ccps/import-lesson-drafts.js verify <drafts.json> <draft_id>
 *       rebuilds and compares, with no edits.
 *
 * Written by apply: the tiers (COMPETENCY_TIERS.json, with the reason added to
 * "why"), a competency line added or removed in the lesson's alignment list,
 * the warm-up anchor (the prompt file's "## Warm-up"), the vocabulary
 * ("## Vocabulary"), and for 8177 the objective (the first Learning
 * Objectives line). Both courses keep the student side in a prompt file,
 * lessons/<course>/prompts/<lesson>.md (2026-10-28). Left for the session,
 * and named in the report: the student task (the prompt file's Prompt,
 * Background, Key terms and Example), an 8175 objective (the first paragraph
 * of the prompt's Description), and a competency on a line shared with others.
 *
 * A NEW draft (phase 2) gets its lesson files made in the shape the builder
 * reads, only when they don't exist yet, so a re-run never overwrites the
 * session's hand edits (by the course's format in courses.json; 8175 and 8177 shown):
 * 8175, lessons/8175/L<NN>.md and prompts/L<NN>.md;
 * 8177, lessons/8177/<slug>.md and prompts/<slug>.md (status approved, since the draft's PR is
 * merged only after the submitter accepts it). A task left to a brief is
 * written as a marked placeholder, named in the report for the session.
 *
 * The report's "proposal" holds the built value of every field the draft
 * changes, for the session to write back as the draft's proposal_json.
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const LESSONS = path.join(ROOT, 'cas-ccps', 'curriculum', 'lessons');
const TIERS_FILE = path.join(LESSONS, 'COMPETENCY_TIERS.json');
const DATA_55B = path.join(ROOT, 'cas-ccps', 'scripts', '55b_LessonAssignmentData.js');
const DRAFTS_GS = path.join(ROOT, 'cas-ccps', 'scripts', '65_LessonDrafts.js');
const LESSONS_GS = path.join(ROOT, 'cas-ccps', 'scripts', '55c_Lessons.js');
const RUBRICS = path.join(ROOT, 'cas-ccps', 'data', 'CompetencyRubrics.json');
// A course's row in the course table; its format picks the lesson file shapes below.
const courseRow = (code) => require('./sync-course-table.js').courses().find((c) => c.code === String(code)) || {};
const isLessonNn = (code) => courseRow(code).format === 'lesson-nn';
const MAP_FILE = path.join(LESSONS, 'COMPETENCY_MAP.json');
const PLACEHOLDER = '[TO DRAFT FROM THE BRIEF]';
const FIELDS = ['promptText', 'warmupAnchor', 'objective', 'vocabulary', 'competencyIds', 'primary', 'secondary', 'tertiary'];

class Fatal extends Error {}

// ── Drafts ───────────────────────────────────────────────────────────────────

function readDrafts(file) {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const rows = Array.isArray(raw) && Array.isArray(raw[0])
    ? raw.slice(1).map((r) => Object.fromEntries(raw[0].map((h, i) => [String(h).trim(), r[i]])))
    : (Array.isArray(raw) ? raw : raw.values || []);
  return rows.filter((r) => String(r.draft_id || '').trim()).map((r) => {
    const json = (v) => { try { return JSON.parse(String(v || '')) || null; } catch (e) { return null; } };
    return {
      draftId: String(r.draft_id).trim(), kind: String(r.kind || '').trim(), course: String(r.course || '').trim(),
      lessonKey: String(r.lesson_key || '').trim(), status: String(r.status || '').trim(),
      submittedBy: String(r.submitted_by || '').trim(),
      fields: json(r.fields_json) || {}, original: json(r.original_json), reason: String(r.reason || ''),
      reviewNote: String(r.review_note || ''),
    };
  });
}

// ── 65's own check, run as written ───────────────────────────────────────────

function context() {
  const ctx = { console };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(DATA_55B, 'utf8') + '\n;this.LESSON_ASSIGNMENTS = LESSON_ASSIGNMENTS;', ctx);
  vm.runInContext(fs.readFileSync(LESSONS_GS, 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(DRAFTS_GS, 'utf8') +
    '\n;this._ldCheck_ = _ldCheck_; this._ldCheckNew_ = _ldCheckNew_; this._ldLesson_ = _ldLesson_;' +
    ' this._ldCleanFields_ = _ldCleanFields_;', ctx);
  return ctx;
}

function catalog(course) {
  const all = JSON.parse(fs.readFileSync(RUBRICS, 'utf8')).competency_rubrics.filter((r) => String(r.course) === String(course));
  const byId = {};
  const list = all.map((r) => {
    const item = { id: r.competency_id, task: r.task_number, text: r.competency_text };
    byId[item.id] = item;
    return item;
  });
  return { available: true, list, byId };
}

// Checked against the lesson as the draft found it (original_json), so a
// second apply, after the first has rebuilt 55b, still sees the change.
function checkDraft(ctx, d, all) {
  if (d.kind === 'NEW') {
    const fields = ctx._ldCleanFields_(d.fields);
    const others = (all || []).filter((x) => x.draftId !== d.draftId);
    // On a re-run the lesson exists, because this draft's own import made it.
    const own = ownFile(d);
    const issues = ctx._ldCheckNew_(d.course, d.lessonKey, fields, catalog(d.course), others).issues
      .filter((x) => !(own && /already exists/.test(x)));
    return { lesson: null, fields, issues };
  }
  const lesson = ctx._ldLesson_(d.lessonKey);
  if (lesson && d.original) lesson.current = Object.assign({}, lesson.current, d.original);
  const fields = ctx._ldCleanFields_(d.fields);
  return { lesson, fields, issues: ctx._ldCheck_(lesson, fields, d.reason, catalog(d.course)).issues };
}

// ── Writing the fields that have one home ────────────────────────────────────

function sectionRange(lines, re) {
  const at = lines.findIndex((l) => re.test(l));
  if (at === -1) return null;
  const level = (/^(#+)/.exec(lines[at]) || [, '##'])[1].length;
  let end = lines.length;
  for (let i = at + 1; i < lines.length; i++) {
    const m = /^(#+)\s*\S/.exec(lines[i]);
    if (m && m[1].length <= level) { end = i; break; }
  }
  return { at, end };
}

/** Replaces a "## Heading" section's body, keeping one blank line each side. */
function setSection(text, re, body) {
  const lines = text.split('\n');
  const r = sectionRange(lines, re);
  if (!r) return null;
  const tail = lines.slice(r.end);
  const out = [...lines.slice(0, r.at + 1), '', ...String(body).trim().split('\n'), ...(tail.length ? [''] : []), ...tail].join('\n');
  return text.endsWith('\n') && !out.endsWith('\n') ? out + '\n' : out;
}

/** Replaces the text under a bold label ("**Bell Ringer (The Do Now):**") up to the next label or heading. */
function setLabelled(text, label, body) {
  const lines = text.split('\n');
  const at = lines.findIndex((l) => l.indexOf('**' + label) !== -1);
  if (at === -1) return null;
  let end = lines.length;
  for (let i = at + 1; i < lines.length; i++) {
    if (/^\*\*[^*]+:\*\*\s*$/.test(lines[i].trim()) || /^#/.test(lines[i])) { end = i; break; }
  }
  return [...lines.slice(0, at + 1), '', body, '', ...lines.slice(end)].join('\n');
}

/** Competency lines: { ids per line, index } in the lesson's alignment section. */
function competencyLines(lines, course) {
  const r = sectionRange(lines, isLessonNn(course) ? /COMPETENCY ALIGNMENT/ : /Competency Alignment/i);
  if (!r) return null;
  const out = [];
  for (let i = r.at + 1; i < r.end; i++) {
    const m = isLessonNn(course)
      ? /^(\s*)-\s*\*\*(\d{3}):\*\*/.exec(lines[i])
      : /^(\s*)-\s*\*\*Competenc(?:y|ies)\s+([\d\s&,and]+):\*\*/i.exec(lines[i]);
    if (!m) continue;
    const nums = isLessonNn(course) ? [Number(m[2])] : m[2].split(/[^\d]+/).filter(Boolean).map(Number);
    out.push({ index: i, indent: m[1], ids: nums.map((n) => course + '-' + n) });
  }
  return { range: r, items: out };
}

function lessonFile(key) {
  const [course, ...rest] = key.split('-');
  const name = rest.join('-');
  return { course, lesson: path.join(LESSONS, course, name + '.md'), prompt: path.join(LESSONS, course, 'prompts', name + '.md') };
}

function apply(d, current, fields, report) {
  const files = lessonFile(d.lessonKey);
  const course = files.course;
  const changed = (k) => JSON.stringify(norm(fields[k])) !== JSON.stringify(norm(current[k]));
  const rubricText = Object.fromEntries(catalog(course).list.map((c) => [c.id, c.text]));
  let lesson = fs.readFileSync(files.lesson, 'utf8');
  let prompt = fs.readFileSync(files.prompt, 'utf8');

  // Competencies: add a line per new one, remove a line that holds only a dropped one.
  if (changed('competencyIds')) {
    const lines = lesson.split('\n');
    const cl = competencyLines(lines, course);
    if (!cl || !cl.items.length) report.hand.push({ field: 'competencyIds', why: 'the alignment list was not found' });
    else {
      const listed = cl.items.flatMap((x) => x.ids);
      const drop = listed.filter((id) => fields.competencyIds.indexOf(id) === -1);
      const add = fields.competencyIds.filter((id) => listed.indexOf(id) === -1);
      const shared = drop.filter((id) => cl.items.find((x) => x.ids.indexOf(id) !== -1).ids.length > 1);
      shared.forEach((id) => report.hand.push({ field: 'competencyIds', why: id + ' shares a line with another competency; edit that line by hand' }));
      const removeAt = cl.items.filter((x) => x.ids.length === 1 && drop.indexOf(x.ids[0]) !== -1).map((x) => x.index);
      const last = cl.items[cl.items.length - 1];
      const newLines = add.map((id) => {
        const n = lineNumber(id);
        const text = String(rubricText[id] || '').replace(/\.?\s*$/, '.');
        return isLessonNn(course)
          ? last.indent + '- **' + n.padStart(3, '0') + ':** ' + text
          : last.indent + '- **Competency ' + n + ':** ' + text;
      });
      const out = [];
      lines.forEach((l, i) => {
        if (removeAt.indexOf(i) === -1) out.push(l);
        if (i === last.index) out.push(...newLines);
      });
      lesson = out.join('\n');
      report.applied.push('competencyIds' + (add.length ? ' +' + add.join(',') : '') + (removeAt.length ? ' -' + drop.filter((x) => shared.indexOf(x) === -1).join(',') : ''));
    }
  }

  // Warm-up anchor and vocabulary: the prompt file's sections, made when missing.
  [['warmupAnchor', 'Warm-up'], ['vocabulary', 'Vocabulary']].forEach(([field, heading]) => {
    if (!changed(field)) return;
    const re = new RegExp('^## ' + heading);
    prompt = setSection(prompt, re, fields[field]) ||
      prompt.replace(/\n*$/, '\n\n## ' + heading + '\n\n' + fields[field] + '\n');
    report.applied.push(field);
  });

  // Objective: the slug format's first Learning Objectives line; the lesson-nn format's is part of the task.
  if (changed('objective')) {
    if (isLessonNn(course)) report.hand.push({ field: 'objective', why: course + "'s objective is the first paragraph of the Description in " + rel(files.prompt) + '; edit it there' });
    else {
      const lines = lesson.split('\n');
      const r = sectionRange(lines, /Learning Objectives/i);
      const first = r ? lines.findIndex((l, i) => i > r.at && i < r.end && l.trim() && !/^By the end of this lesson/i.test(l.trim())) : -1;
      if (first === -1) report.hand.push({ field: 'objective', why: 'no Learning Objectives line in ' + rel(files.lesson) });
      else {
        const number = (/^(\s*\d+\.\s+)/.exec(lines[first]) || [, ''])[1]; // the list number stays
        lines[first] = number + fields.objective.replace(/^\d+\.\s+/, '');
        lesson = lines.join('\n');
        report.applied.push('objective');
      }
    }
  }

  if (changed('promptText')) {
    report.hand.push({ field: 'promptText', why: 'map the task into the Prompt, Background, Key terms and Example sections of ' + rel(files.prompt) });
  }

  if (['primary', 'secondary', 'tertiary', 'competencyIds'].some(changed)) writeTiers(d, fields, report);

  fs.writeFileSync(files.lesson, lesson);
  fs.writeFileSync(files.prompt, prompt);
}

// The number a lesson's alignment line uses for a task: COMPETENCY_MAP.json's,
// when it maps one there, or the task's own.
function lineNumber(id) {
  const [course, n] = id.split('-');
  const map = (fs.existsSync(MAP_FILE) ? JSON.parse(fs.readFileSync(MAP_FILE, 'utf8')) : {})[course] || {};
  const mapped = Object.keys(map).find((k) => map[k] === id);
  if (mapped) return mapped;
  if (map[n] && map[n] !== id) throw new Fatal(id + ': line number ' + n + ' maps to ' + map[n] + ' in COMPETENCY_MAP.json; write its line by hand.');
  return n;
}

const stamp = (d) => 'written in the repo ' + new Date().toISOString().slice(0, 10) + ' from Teacher Dashboard draft ' + d.draftId;

/** True when the NEW draft's lesson file exists and this draft made it. */
function ownFile(d) {
  const f = lessonFile(d.lessonKey).lesson;
  return fs.existsSync(f) && fs.readFileSync(f, 'utf8').indexOf('draft ' + d.draftId) !== -1;
}

function createLesson(d, f, report) {
  const files = lessonFile(d.lessonKey);
  const course = files.course;
  const text = Object.fromEntries(catalog(course).list.map((c) => [c.id, String(c.text || '').replace(/\.?\s*$/, '.')]));
  const task = f.promptText || PLACEHOLDER + ' ' + f.brief;
  if (!f.promptText) report.hand.push({ field: 'promptText', why: 'draft the student task from the brief, in place of ' + PLACEHOLDER });
  if (fs.existsSync(files.lesson)) {
    if (!ownFile(d)) throw new Fatal(rel(files.lesson) + ' already exists and was not made by ' + d.draftId + '.');
    report.applied.push('lesson files (already made; left as edited)');
    return;
  }
  if (isLessonNn(course)) {
    const num = d.lessonKey.split('-L')[1];
    const title = f.title.toUpperCase();
    fs.writeFileSync(files.lesson, [
      '<!-- ' + stamp(d) + '; no Drive doc yet -->',
      '<!-- title: ' + course + ' | TEACH | Lesson ' + num + ': ' + title + ' -->',
      '', '## LESSON ' + num + ': ' + title, '',
      '### I. COMPETENCY ALIGNMENT', '', '**Specific Competencies Covered:**', '',
      ...f.competencyIds.map((id) => '  - **' + lineNumber(id).padStart(3, '0') + ':** ' + text[id]), '',
      '### II. TEACHER INSTRUCTIONS', '',
      '**Activity:**', '', f.activity, '',
    ].join('\n'));
    fs.writeFileSync(files.prompt, [
      '<!-- lesson: L' + num + ' -->',
      '<!-- status: approved ' + new Date().toISOString().slice(0, 10) + ' (' + stamp(d) +
        '; its PR is merged only after the submitter accepts it on the dashboard) -->', '',
      '## Prompt', '', 'Assignment: ' + f.title, '', 'Description:', '', f.objective, '',
      'The Task:', '', task, '',
      '## Warm-up', '', f.warmupAnchor, '',
      '## Vocabulary', '', f.vocabulary, '',
    ].join('\n'));
    report.applied.push('lesson files ' + rel(files.lesson) + ', ' + rel(files.prompt));
  } else {
    const slug = d.lessonKey.slice(course.length + 1);
    fs.writeFileSync(files.lesson, [
      '<!-- ' + stamp(d) + '; no Drive doc yet -->',
      '<!-- title: Lesson Plan: ' + f.title + ' -->',
      '', '# **Lesson Plan: ' + f.title + '**', '',
      '**Course:** ' + courseRow(course).docTitle + ' (' + course + ')', '',
      '## **1. Lesson Overview**', '', f.activity, '',
      '## **2. VDOE Competency Alignment**', '',
      ...f.competencyIds.map((id) => '  - **Competency ' + lineNumber(id) + ':** ' + text[id]), '',
      '## **3. Learning Objectives**', '', 'By the end of this lesson, students will be able to:', '',
      '1.  ' + f.objective.replace(/^1\.\s+/, ''), '',
    ].join('\n'));
    fs.writeFileSync(files.prompt, [
      '<!-- lesson: ' + slug + ' -->',
      '<!-- status: approved ' + new Date().toISOString().slice(0, 10) + ' (' + stamp(d) +
        '; its PR is merged only after the submitter accepts it on the dashboard) -->', '',
      '## Prompt', '', 'Assignment: ' + f.title, '', task, '',
      '## Warm-up', '', f.warmupAnchor, '',
      '## Vocabulary', '', f.vocabulary, '',
    ].join('\n'));
    report.applied.push('lesson files ' + rel(files.lesson) + ', ' + rel(files.prompt));
  }
}

function writeTiers(d, f, report) {
  const tiers = JSON.parse(fs.readFileSync(TIERS_FILE, 'utf8'));
  const old = tiers[d.lessonKey] || {};
  const note = (d.kind === 'NEW' ? 'From Teacher Dashboard draft ' + d.draftId + '.' :
    'Edited from the dashboard (' + d.draftId + '): ' + d.reason.trim().replace(/\.?$/, '.'));
  tiers[d.lessonKey] = {
    primary: f.primary, secondary: f.secondary, tertiary: f.tertiary,
    why: old.why && old.why.indexOf(d.draftId) === -1 ? old.why + ' ' + note : (old.why || note),
  };
  fs.writeFileSync(TIERS_FILE, JSON.stringify(tiers, null, 2) + '\n');
  report.applied.push('tiers');
}

// ── Build and compare ────────────────────────────────────────────────────────

function rebuild() {
  for (const tool of ['build-lesson-assignments.js', 'build-canvas-cartridge.js']) {
    execFileSync(process.execPath, [path.join(__dirname, tool)], { cwd: ROOT, stdio: 'pipe' });
  }
}

function compare(ctx0, d, fields, report) {
  const ctx = context(); // 55b as rebuilt
  const lesson = ctx._ldLesson_(d.lessonKey);
  if (!lesson) throw new Fatal(d.lessonKey + ' did not build: check its files against the builder (a prompt needs "status: approved").');
  const built = lesson.current;
  const was = ctx0._ldLesson_(d.lessonKey);
  const before = d.kind === 'NEW' ? {} : Object.assign({}, was ? was.current : {}, d.original || {});
  report.proposal = { fields: {} };
  report.fields = {};
  FIELDS.forEach((k) => {
    const draftChanged = JSON.stringify(norm(fields[k])) !== JSON.stringify(norm(before[k]));
    const builtChanged = JSON.stringify(norm(built[k])) !== JSON.stringify(norm(before[k]));
    if (!draftChanged && !builtChanged) return;
    report.fields[k] = JSON.stringify(norm(built[k])) === JSON.stringify(norm(fields[k])) ? 'matches the draft'
      : builtChanged ? 'built, differs from the draft' : 'not built yet';
    report.proposal.fields[k] = built[k];
  });
}

const norm = (v) => (Array.isArray(v) ? v.slice().sort() : String(v === undefined || v === null ? '' : v).trim());
const rel = (p) => path.relative(ROOT, p);

// ── Main ─────────────────────────────────────────────────────────────────────

function main(argv) {
  const [cmd, file, id] = argv;
  if (!cmd || !file || ['check', 'apply', 'verify'].indexOf(cmd) === -1) {
    throw new Fatal('usage: import-lesson-drafts.js check|apply|verify <drafts.json> [<draft_id>]');
  }
  const drafts = readDrafts(file);
  const ctx = context();
  if (cmd === 'check') {
    return drafts.filter((d) => d.status === 'SUBMITTED')
      .map((d) => ({ draftId: d.draftId, kind: d.kind, lessonKey: d.lessonKey, issues: checkDraft(ctx, d, drafts).issues }));
  }
  const d = drafts.find((x) => x.draftId === id);
  if (!d) throw new Fatal('No draft ' + id + ' in ' + file + '.');
  if (['EDIT', 'NEW'].indexOf(d.kind) === -1) throw new Fatal(d.draftId + ' has an unknown kind: ' + d.kind + '.');
  if (['SUBMITTED', 'PROPOSED', 'RETURNED'].indexOf(d.status) === -1) {
    throw new Fatal(d.draftId + ' is ' + d.status + '; only a SUBMITTED draft (or one being revised) is imported.');
  }
  const c = checkDraft(ctx, d, drafts);
  if (c.issues.length) return { draftId: d.draftId, imported: false, issues: c.issues };
  const report = { draftId: d.draftId, kind: d.kind, lessonKey: d.lessonKey, applied: [], hand: [] };
  if (cmd === 'apply' && d.kind === 'NEW') { createLesson(d, c.fields, report); writeTiers(d, c.fields, report); }
  else if (cmd === 'apply') apply(d, c.lesson.current, c.fields, report);
  rebuild();
  compare(ctx, d, c.fields, report);
  return report;
}

if (require.main === module) {
  try {
    process.stdout.write(JSON.stringify(main(process.argv.slice(2)), null, 2) + '\n');
  } catch (e) {
    process.stderr.write((e instanceof Fatal ? e.message : e.stack) + '\n');
    process.exit(1);
  }
}

module.exports = { main, readDrafts, setSection, setLabelled, competencyLines };
