#!/usr/bin/env node
'use strict';
/**
 * Turns the teacher's own lesson docs (cas-ccps/curriculum/lessons/, verbatim
 * copies of the Drive lesson folders) into assignments, written to
 * cas-ccps/scripts/55b_LessonAssignmentData.js for 55_LessonSchedule.js and
 * 53_AssignmentSeeder.js. The operator replaced the generated pacing-guide
 * units with these lessons (2026-10-07).
 *
 *   Both courses: the student-facing side of a lesson is its prompt file,
 *         lessons/<course>/prompts/<lesson>.md (Prompt, and when it has them
 *         Background, Key terms, Example, Warm-up, Vocabulary). A lesson is
 *         used only once its prompt file says "status: approved". The
 *         teacher's plan beside it gives the competencies and the class plan.
 *   8175: the plan is L<NN>.md (a Drive copy); its CANVAS ASSIGNMENT TEXT
 *         and Bell Ringer were moved into prompts/L<NN>.md on 2026-10-28 and
 *         are no longer read from the plan. The objective is the first
 *         paragraph of the prompt's Description; the grading tip is the plan's.
 *   8177: the plan is <slug>.md; the objective is its first Learning
 *         Objectives line.
 *
 * Milestones and the definition of done follow build-unit-rubrics.js.
 *
 *   node tools/cas-ccps/build-lesson-assignments.js          write the file
 *   node tools/cas-ccps/build-lesson-assignments.js --check  exit 1 if it is out of date
 */

const fs = require('fs');
const path = require('path');
const { load, COURSES, COURSE_ROWS, milestones, evidenceLines, EXAMPLES_RULE, PERSONAS } = require('./build-unit-rubrics.js');
const courseRow = (code) => COURSE_ROWS.find((c) => c.code === String(code));

const ROOT = path.join(__dirname, '..', '..');
const LESSONS = path.join(ROOT, 'cas-ccps', 'curriculum', 'lessons');
const OUT = path.join(ROOT, 'cas-ccps', 'scripts', '55b_LessonAssignmentData.js');

const strip = (s) => String(s || '').replace(/\*\*/g, '').replace(/\\([!#*_\-.()[\]])/g, '$1').trim();

/** Lines of the section that starts at a heading matching `re`, up to the next heading of the same or higher level. */
function section(text, re) {
  const lines = text.split('\n');
  const at = lines.findIndex((l) => re.test(l));
  if (at === -1) return '';
  const level = (/^(#+)/.exec(lines[at]) || [, '###'])[1].length;
  const out = [];
  for (let i = at + 1; i < lines.length; i++) {
    const m = /^(#+)\s*\S/.exec(lines[i]);
    if (m && m[1].length <= level) break;
    out.push(lines[i]);
  }
  return out.join('\n');
}

/** The text after a bold label ("**Bell Ringer (The Do Now):**") up to the next bold label or heading. */
function labelled(text, label) {
  const lines = text.split('\n');
  const at = lines.findIndex((l) => l.indexOf('**' + label) !== -1);
  if (at === -1) return '';
  const out = [];
  for (let i = at + 1; i < lines.length; i++) {
    if (/^\*\*[^*]+:\*\*\s*$/.test(lines[i].trim()) || /^#/.test(lines[i])) break;
    out.push(lines[i]);
  }
  return out.join('\n').trim();
}

/** Plain text for a prompt: markdown bold and list markers kept readable, blank runs collapsed. */
function plain(md) {
  return md.split('\n')
    .filter((l) => !/^<!-- end list -->$/.test(l.trim()))
    .map((l) => strip(l).replace(/^-\s+/, '- '))
    .join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// The lesson docs used to number competencies their own way, and many numbers
// named a different competency in the state list (L16's "041: Calculate
// break-even point" was 8175-41 "Describe the marketing concept…"). Both
// courses' lessons now cite the 2025 task list, but the check stays for any
// line added later. Matching by wording picks the wrong one too often, so a
// number counts only when its state wording matches the doc's, or when
// COMPETENCY_MAP.json maps it. Any other keeps the doc's wording as a
// criterion with no ID (nothing is logged against a competency it may not
// be), and is listed in COMPETENCY_REVIEW.md for the teacher to map.
const STOP = new Set(('the a an of and or to in as it its for with on by is are be related relates ' +
  'sports entertainment event events industry industries').split(' '));
const words = (s) => String(s).toLowerCase().replace(/\(.*?\)/g, '').replace(/[^a-z ]/g, ' ')
  .split(/\s+/).filter((w) => w && !STOP.has(w));
function sameWording(a, b) {
  const A = new Set(words(a)), B = new Set(words(b));
  if (!A.size || !B.size) return false;
  let hit = 0; A.forEach((w) => { if (B.has(w)) hit++; });
  return hit / Math.min(A.size, B.size) >= 0.75;
}

const MAP_FILE = path.join(LESSONS, 'COMPETENCY_MAP.json');

// Competency tiers per assignment (decided 2026-10-20): a primary that must
// be MET, one or two secondaries that must be at least PARTIALLY MET, and
// tertiaries the evaluator only notes when the work shows them. An
// assignment without an entry keeps the untiered criteria.
const TIERS_FILE = path.join(LESSONS, 'COMPETENCY_TIERS.json');
const competencyTiers = () => (fs.existsSync(TIERS_FILE) ? JSON.parse(fs.readFileSync(TIERS_FILE, 'utf8')) : {});

// Each competency as a learning objective the student owns ("I can …",
// approved 2026-10-24, archive/2026-27-Q2/meta/STUDENT_WORK_PLAN_2026-10.md). Shown in the task
// in place of the competency's title, and carried as a.objectives for the
// reflection questions (00). A competency without one keeps its title.
const OBJECTIVES_FILE = path.join(LESSONS, 'STUDENT_CRITERIA.json');
const studentObjectives = () => (fs.existsSync(OBJECTIVES_FILE) ? JSON.parse(fs.readFileSync(OBJECTIVES_FILE, 'utf8')) : {});
// Keys starting with _ are notes, not assignments.

const TIER_RULE = 'PASSING RULE: APPROVED when Milestone 1 (the primary competency) is MET and Milestones 2, 3 ' +
  'and 4 are each MET or PARTIALLY MET. Tertiary competencies never affect the result.';

/** Milestones and the Definition of Done from an assignment's tiers. Throws on a tier that doesn't fit. */
function applyTiers(a, comps, t, grading, vocab) {
  const byId = {};
  comps.forEach((r) => { if (r.competency_id) byId[r.competency_id] = r; });
  const secondary = t.secondary || [];
  const tertiary = t.tertiary || [];
  const all = [t.primary].concat(secondary, tertiary);
  const where = 'COMPETENCY_TIERS.json ' + a.key + ': ';
  if (!t.primary) throw new Error(where + 'no primary');
  if (secondary.length > 2) throw new Error(where + 'more than two secondaries');
  all.forEach((id) => { if (!byId[id]) throw new Error(where + id + ' is not one of the lesson\'s competencies'); });
  if (new Set(all).size !== all.length) throw new Error(where + 'a competency is in two tiers');
  const missing = Object.keys(byId).filter((id) => all.indexOf(id) === -1);
  if (missing.length) throw new Error(where + 'no tier for ' + missing.join(', '));

  const line = (r) => r.competency_id + ' ' + r.competency_text.replace(/\.$/, '').trim() + '.';
  const ms = [
    { text: line(byId[t.primary]), id: t.primary },
    { text: line(byId[secondary[0]] || byId[t.primary]), id: secondary[0] || '' },
    secondary[1]
      ? { text: line(byId[secondary[1]]), id: secondary[1] }
      : { text: 'Uses specific examples from the student\'s own work, not general statements.', id: '' },
    { text: 'Completes every part of the task the assignment asks for.', id: '' },
  ];
  if (!secondary.length) ms[1] = { text: vocab ? 'Uses the lesson vocabulary accurately: ' + vocab + '.' :
    'Explains the reasoning behind each part, in the student\'s own words.', id: '' };
  // The student sees what the work needs to show, in the task itself: each
  // competency as their own "I can" objective, or its title if it has none.
  const objectives = a.criteriaOverride || studentObjectives()[a.key] || {};
  const plainLine = (id) => '- ' + (objectives[id] || byId[id].competency_text).replace(/\.$/, '').trim();
  // Before a closing "Submission:" part, which the Canvas cartridge drops.
  const checklist = 'What your work needs to show:\n\n' +
    [plainLine(t.primary) + ' (required)'].concat(secondary.map(plainLine)).join('\n') +
    (tertiary.length ? '\n\nYou can also show:\n\n' + tertiary.map(plainLine).join('\n') : '');
  const task = String(a.promptText || '').trim();
  const sub = task.search(/\n\nSubmission:\s*\n/);
  a.promptText = sub === -1 ? task + '\n\n' + checklist : task.slice(0, sub) + '\n\n' + checklist + task.slice(sub);
  a.milestones = ms.map((m) => m.text);
  a.milestoneCompetencyIds = ms.map((m) => m.id);
  a.tertiaryCompetencyIds = tertiary.slice();
  a.objectives = {};
  all.forEach((id) => { if (objectives[id]) a.objectives[id] = objectives[id]; });

  const block = (ids) => ids.flatMap((id) => ['- ' + line(byId[id]), ...evidenceLines(byId[id])]);
  return [
    'ASSIGNMENT: ' + a.unitName,
    'COURSE: ' + a.courseName,
    'COMPETENCIES ASSESSED: ' + [t.primary].concat(secondary).join(', '),
    '',
    'THE TASK (what the student was asked to do)',
    String(a.promptText || '').trim(),
    '',
    'PRIMARY COMPETENCY (Milestone 1; must be MET)',
    ...block([t.primary]),
    '',
    'SECONDARY COMPETENCIES (must be at least PARTIALLY MET)',
    ...(secondary.length ? block(secondary) : ['- None for this assignment.']),
    '',
    'TERTIARY COMPETENCIES (never required; name any the work clearly shows under ALSO SHOWN)',
    ...(tertiary.length ? tertiary.map((id) => '- ' + line(byId[id])) : ['- None for this assignment.']),
    ...(gradable(grading) ? ['', 'TEACHER GRADING NOTES', gradable(grading)] : []),
    '',
    TIER_RULE,
    '',
    'PASSING STANDARD',
    'The work does every part of the task the assignment asks for, in the student\'s own words' +
      (vocab ? ', using the lesson vocabulary accurately (' + vocab + ')' : '') + '. ' +
      'Specific examples, not general statements. ' + EXAMPLES_RULE,
  ].join('\n');
}
const competencyMap = () => (fs.existsSync(MAP_FILE) ? JSON.parse(fs.readFileSync(MAP_FILE, 'utf8')) : {});
const review = [];

function rubricFor(code, num, docText, rubrics, where) {
  const mapped = (competencyMap()[code] || {})[String(num)];
  const id = mapped || (code + '-' + num);
  const r = rubrics[id];
  if (r && (mapped || sameWording(docText, r.competency_text))) return r;
  review.push({ code, num, docText, stateText: r ? r.competency_text : '(no such competency)', where });
  return { competency_id: '', competency_text: docText, demonstration_indicators: [] };
}

function reviewFile() {
  const byNum = {};
  review.forEach((x) => {
    const k = x.code + '|' + x.num + '|' + x.docText;
    (byNum[k] = byNum[k] || Object.assign({ lessons: [] }, x)).lessons.push(x.where);
  });
  const rows = Object.values(byNum).sort((a, b) => (a.code - b.code) || (a.num - b.num));
  return [
    '# Lesson competency numbers to review',
    '',
    '_Generated by `tools/cas-ccps/build-lesson-assignments.js`. Do not edit; map numbers in `COMPETENCY_MAP.json`._',
    '',
    'These lesson docs cite a competency number whose state wording (CompetencyRubrics.json) does not match',
    'the doc\'s. Each is used as a rubric criterion in the doc\'s own words, with no competency ID, so nothing',
    'is logged against a competency it may not be. To track one, add its correct ID to `COMPETENCY_MAP.json`,',
    'e.g. `{ "8175": { "46": "8175-56" } }`, and re-run the generator.',
    '',
    '| Course | Doc number | Doc wording | State wording for that number | Lessons |',
    '|---|---|---|---|---|',
    ...rows.map((x) => '| ' + x.code + ' | ' + x.num + ' | ' + x.docText.replace(/\|/g, '/') + ' | ' +
      x.stateText.replace(/\|/g, '/') + ' | ' + x.lessons.join(', ') + ' |'),
    '',
  ].join('\n');
}

/**
 * The teacher's grading notes, less what Flow 2 can't see. It reads only the
 * student's doc, so a note about work done elsewhere (L07's "reply to two
 * classmates" on the discussion board) would fail every student; that part
 * is graded by the teacher in Canvas.
 */
const ELSEWHERE = /peer repl|repl(y|ies) to .*classmates|classmates'? posts/i;

function gradable(grading) {
  const lines = String(grading || '').split('\n');
  const kept = lines.filter((l) => !ELSEWHERE.test(l));
  const note = kept.length < lines.length
    ? ['', 'Peer replies are graded by the teacher outside this document. Do not look for them here or count their absence.']
    : [];
  return kept.concat(note).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function definitionOfDone(a, comps, grading, vocab) {
  return [
    'ASSIGNMENT: ' + a.unitName,
    'COURSE: ' + a.courseName,
    'COMPETENCIES ASSESSED: ' + (comps.map((r) => r.competency_id).filter(Boolean).join(', ') || '(see criteria)'),
    '',
    // What the student was asked to do, word for word, so the criteria are
    // judged against the task (2026-10-20).
    'THE TASK (what the student was asked to do)',
    String(a.promptText || '').trim(),
    '',
    'CRITERIA',
    ...comps.flatMap((r) => [
      '- ' + (r.competency_id ? r.competency_id + ' ' : '') + String(r.competency_text).replace(/\.$/, '') + '.',
      ...evidenceLines(r),
    ]),
    ...(gradable(grading) ? ['', 'TEACHER GRADING NOTES', gradable(grading)] : []),
    '',
    'PASSING STANDARD',
    'The work passes when it does every part of the task the assignment asks for, in the student\'s own words, ' +
      'and that work shows each competency listed in at least one specific way' +
      (vocab ? ', using the lesson vocabulary accurately (' + vocab + ')' : '') + '. ' +
      'Specific examples, not general statements. Work that skips a part of the task, or restates the prompt ' +
      'without doing it, does not pass. ' + EXAMPLES_RULE,
  ].join('\n');
}

// The "lesson-nn" format (8175's): L<NN>.md, "## LESSON NN:", a COMPETENCY ALIGNMENT list.
function lessonNn(code, file, rubrics) {
  const text = fs.readFileSync(path.join(LESSONS, code, file), 'utf8');
  const num = /^L(\d+)\.md$/.exec(file)[1];
  const promptFile = path.join(LESSONS, code, 'prompts', file);
  if (!fs.existsSync(promptFile)) return null;
  const p = fs.readFileSync(promptFile, 'utf8');
  if (!/status:\s*approved/.test(p)) return null;
  const heading = /^##\s*LESSON\s*\d+:\s*(.+)$/m.exec(text);
  if (!heading) throw new Error(code + ' ' + file + ': no "## LESSON NN:" heading');
  const title = strip(heading[1]);
  const comps = [];
  const compSection = section(text, /COMPETENCY ALIGNMENT/);
  compSection.split('\n').forEach((l) => {
    const m = /^\s*-\s*\*\*(\d{3}):\*\*\s*(.+)$/.exec(l);
    if (m) comps.push(rubricFor(code, Number(m[1]), strip(m[2]), rubrics, 'L' + num));
  });
  if (!comps.length) throw new Error(code + ' ' + file + ': no competencies');
  comps.splice(0, comps.length, ...uniq(comps));
  const task = section(p, /^## Prompt/).trim();
  if (!task) throw new Error(code + ' prompts/' + file + ': no "## Prompt"');
  const warm = section(p, /^## Warm-up/).trim();
  const vocab = section(p, /^## Vocabulary/).trim();
  const grading = plain(labelled(text, 'Quick Grading Tip'));
  const description = (/(?:^|\n)Description:\n\n([\s\S]*?)(?:\n\n|$)/.exec(task) || [, ''])[1];
  const a = {
    key: code + '-L' + num, code: code, lessonId: 'L' + num,
    unitName: 'L' + num + ' ' + title,
    subject: courseRow(code).subject, courseName: code + ' ' + COURSES[code], tier: 'Tier 1 Core', persona: lessonPersona(p, code),
    objective: description || title,
    warmupAnchor: warm,
    vocabulary: vocab,
    competencyIds: comps.map((r) => r.competency_id).filter(Boolean),
    approved: true,
    source: 'lessons/' + code + '/' + file,
  };
  Object.assign(a, milestones(comps, title, vocab));
  a.promptText = studentPrompt(p);
  a.plan = planLessonNn(text, task.split('\n')[0].replace(/^Assignment:\s*/i, '') || title, warm);
  const partsDef = lessonParts()[a.key];
  if (partsDef) a.parts = buildParts(a, comps, p, partsDef);
  const tiers = competencyTiers()[a.key];
  a.definitionOfDone = tiers ? applyTiers(a, comps, tiers, grading, vocab) : definitionOfDone(a, comps, grading, vocab);
  return a;
}

// ── The class plan (2026-10-27) ─────────────────────────────────────────────
// What the lesson doc's itinerary is drafted from: the lesson's own
// sections, each with its minutes when the lesson gives them and a mode
// (what the class is doing). 8175 lessons have a Bell Ringer, a Hook, the
// task and a Checkout Slip; 8177 lessons have timed sections ("B. The Bias
// Bootcamp (15 Minutes)"), some split by day. The warm-up is the Student
// Dashboard's. Minutes are scaled to the period in Apps Script (00's
// itineraryFor_); a block with no minutes takes what is left.
const MODES = [
  ['devices', /\b(lab|independent|practice|build(ing)?|creat(e|ing)|workspace|digital|google (form|doc|slide|sheet)s?|canva|draft(ing)?|research|design lab|application)\b/i],
  ['discuss', /\b(discuss(ion)?|hook|brainstorm(ing)?|debat(e|ing)|pitch(es|ing)?|shar(e|ing)|present(ation)?s?|role[- ]play|vot(e|ing)|think[- ]pair|gallery|tabletop)\b/i],
  ['listen', /\b(direct instruction|instruction|crash course|bootcamp|walk-?through|lecture|concept|watch|video|explain|model(ing)?|demo)\b/i],
];
function modeOf(text, fallback) {
  for (const [mode, re] of MODES) if (re.test(text)) return mode;
  return fallback;
}
const oneLine = (s) => plain(s).replace(/\s*\n+\s*/g, ' ').replace(/^- /, '').trim();

function planLessonNn(text, title, bell) {
  const hook = oneLine(labelled(text, 'The Hook')).replace(/^"|"$/g, '');
  const checkout = oneLine(labelled(text, 'Checkout Slip')).replace(/^"|"$/g, '');
  const duration = strip((/\*\*Duration:\*\*\s*(.+)$/m.exec(text) || [, ''])[1]);
  const blocks = [{ title: 'Warm-up', minutes: 5, mode: 'warmup', detail: bell, fixed: true }];
  // A hook is talk or something to watch, never the Chromebooks' work.
  if (hook) blocks.push({ title: 'The Hook', minutes: 10, mode: /\b(watch|video|clip|show)\b/i.test(hook) ? 'listen' : 'discuss', detail: hook.slice(0, 400) });
  blocks.push({ title: title, minutes: null, mode: 'devices', detail: 'Self-paced: the assignment, on the Student Dashboard.' });
  if (checkout) blocks.push({ title: 'Checkout Slip', minutes: 5, mode: 'write', detail: checkout, fixed: true });
  return { duration: duration, days: [{ label: '', blocks: blocks }] };
}

function planSlug(text, warm) {
  const seq = section(text, /Instructional Sequence/i);
  const days = [];
  let day = null;
  const start = (label) => { day = { label: label, blocks: [] }; days.push(day); };
  const lines = seq.split('\n');
  for (let i = 0; i < lines.length; i++) {
    // A bulleted step: "- **The Venue Context:** (5 mins) Discussion on ..."
    const b = /^\s*-\s*\*\*(.+?):\*\*\s*\((\d+)\s*(?:minutes?|mins?)\)\s*(.*)$/i.exec(lines[i]);
    if (b) {
      if (!day) start('');
      const detail = oneLine(b[3]);
      day.blocks.push({ title: strip(b[1]), minutes: Number(b[2]), mode: modeOf(strip(b[1]) + ' ' + detail, 'listen'), detail: detail });
      continue;
    }
    const h = /^#{3,4}\s*(.+)$/.exec(lines[i]);
    if (!h) continue;
    const head = strip(h[1]);
    const mins = /\((\d+)\s*(?:Minutes?|mins?)\b[^)]*\)\s*$/i.exec(head);
    const name = head.replace(/\s*\([^)]*\)\s*$/, '').replace(/^[A-Z]\.\s*/, '').trim();
    if (/^Days?\s+\d+/i.test(name)) { start(name); continue; } // "Day 2", or "Days 1–2" (8110's capstone)
    if (!mins) continue;
    if (!day) start('');
    const body = [];
    for (let j = i + 1; j < lines.length && !/^#/.test(lines[j]); j++) body.push(lines[j]);
    const detail = oneLine(body.join('\n')).slice(0, 400);
    day.blocks.push({ title: name, minutes: Number(mins[1]), mode: modeOf(name + ' ' + detail.slice(0, 120), 'listen'), detail: detail });
  }
  const live = days.filter((d) => d.blocks.length);
  live.forEach((d) => d.blocks.unshift({ title: 'Warm-up', minutes: 5, mode: 'warmup', detail: oneLine(warm), fixed: true }));
  return { duration: live.length > 1 ? live.length + ' class periods' : '', days: live };
}

// ── Parts (archive/2026-27-Q2/meta/STUDENT_WORK_PLAN_2026-10.md, Phase 3; 2026-10-27) ──────────
// A lesson in PARTS.json becomes one assignment per part (LESSON_PARTS in
// 55b): its own ConfigID ("CAS-<lesson>-P2"), tiers, criteria and task. The
// task is the prompt's opening (title and scenario), the part's own
// paragraphs (from its "Part n:" marker to the next part's), the vocabulary
// it uses, and for Part 1 the lesson's background, key terms and example;
// later parts point back to Part 1. Checked: each part has a primary, every
// tier is one of the lesson's competencies, and every lesson competency is in
// some part.
const PARTS_FILE = path.join(LESSONS, 'PARTS.json');
const lessonParts = () => (fs.existsSync(PARTS_FILE) ? JSON.parse(fs.readFileSync(PARTS_FILE, 'utf8')) : {});

// A part's workType (Phase 4a, archive/2026-27-Q2/meta/STUDENT_WORK_PLAN_2026-10.md §5; Slides
// and Sheets, Phases 4c and 4d): what the rollout makes for each student.
// "doc" (the default, also when unset), "form", a copy of the part's
// template form, "slides", a copy of its template deck, or "sheet", a copy
// of its template sheet. A part becomes one only when its planned workFile
// is the same ("form", "slides", "sheet"; the Canva and Drawings
// parts were planned as "slides", §5), and its task no longer tells the
// student to put the work, or its link, into a document (the copy is the
// work file).
const WORK_TYPES = ['doc', 'form', 'slides', 'sheet'];
const INTO_THIS_DOCUMENT = {
  form: /paste[^.]*link[^.]*into this document/i,
  slides: /\b(paste|add|put|copy|insert)\b[^.]*\b(in|into|to) this document/i,
};
INTO_THIS_DOCUMENT.sheet = INTO_THIS_DOCUMENT.slides;
function partWorkType(p, at, own) {
  const t = p.workType === undefined ? 'doc' : p.workType;
  if (WORK_TYPES.indexOf(t) === -1) throw new Error(at + 'workType "' + t + '" is not one of ' + WORK_TYPES.join(', '));
  if (t !== 'doc' && (p.workFile || 'doc') !== t) throw new Error(at + 'workType "' + t + '" but its workFile is "' + (p.workFile || 'doc') + '"');
  if (t === 'form' && own.some((x) => INTO_THIS_DOCUMENT.form.test(x))) {
    throw new Error(at + 'a form part\'s task still says to paste a link into this document; take that sentence out of the prompt');
  }
  if (t === 'slides' && own.some((x) => INTO_THIS_DOCUMENT.slides.test(x))) {
    throw new Error(at + 'a Slides part\'s task still says to add the work or its link to this document; take that sentence out of the prompt');
  }
  if (t === 'sheet' && own.some((x) => INTO_THIS_DOCUMENT.sheet.test(x))) {
    throw new Error(at + 'a Sheets part\'s task still says to add the work or its link to this document; take that sentence out of the prompt');
  }
  return t;
}

// A form part's exact checks at Submit (Phase 4b, 2026-11-08): the Student
// Dashboard's form reader (cas-ccps 75) checks them before Flow 2 runs, and
// a failure is a plain "Not yet" that never reaches Flow 2. Optional; unset,
// a form part gets the defaults (00's FORM_CHECK_DEFAULTS: at least one
// question, email collection off). Only on a form part. Keys:
//   minQuestions   whole number 1-100: at least this many questions
//   maxQuestions   whole number, at least minQuestions: at most this many
//   collectsEmail  true or false: email collection must be on, or off
//   questionTypes  question types the form must each have at least one of
// The type names are 00's FORM_QUESTION_TYPES keys (a test holds the lists equal).
const FORM_QUESTION_TYPES = ['short_answer', 'paragraph', 'multiple_choice', 'checkboxes', 'dropdown', 'scale',
  'rating', 'grid', 'checkbox_grid', 'date', 'time', 'date_time', 'duration'];
const FORM_CHECK_KEYS = ['minQuestions', 'maxQuestions', 'collectsEmail', 'questionTypes'];
function partFormChecks(p, at, workType) {
  if (p.formChecks === undefined) return undefined;
  const c = p.formChecks;
  if (workType !== 'form') throw new Error(at + 'formChecks is only for a form part (workType "form")');
  if (!c || typeof c !== 'object' || Array.isArray(c)) throw new Error(at + 'formChecks must be an object');
  const unknown = Object.keys(c).filter((k) => FORM_CHECK_KEYS.indexOf(k) === -1);
  if (unknown.length) throw new Error(at + 'formChecks has ' + unknown.join(', ') + '; the keys are ' + FORM_CHECK_KEYS.join(', '));
  const count = (k) => {
    if (c[k] === undefined) return undefined;
    if (!Number.isInteger(c[k]) || c[k] < 1 || c[k] > 100) throw new Error(at + 'formChecks.' + k + ' must be a whole number from 1 to 100');
    return c[k];
  };
  const out = {};
  const min = count('minQuestions'), max = count('maxQuestions');
  if (min !== undefined) out.minQuestions = min;
  if (max !== undefined) {
    if (max < (min || 1)) throw new Error(at + 'formChecks.maxQuestions is less than minQuestions');
    out.maxQuestions = max;
  }
  if (c.collectsEmail !== undefined) {
    if (typeof c.collectsEmail !== 'boolean') throw new Error(at + 'formChecks.collectsEmail must be true or false');
    out.collectsEmail = c.collectsEmail;
  }
  if (c.questionTypes !== undefined) {
    const t = c.questionTypes;
    if (!Array.isArray(t) || !t.length) throw new Error(at + 'formChecks.questionTypes must be a list of question types');
    t.forEach((x) => {
      if (FORM_QUESTION_TYPES.indexOf(x) === -1) throw new Error(at + 'formChecks.questionTypes: "' + x + '" is not one of ' + FORM_QUESTION_TYPES.join(', '));
    });
    if (new Set(t).size !== t.length) throw new Error(at + 'formChecks.questionTypes names a type twice');
    if (max !== undefined && t.length > max) throw new Error(at + 'formChecks.questionTypes needs ' + t.length + ' questions but maxQuestions is ' + max);
    out.questionTypes = t.slice();
  }
  return out;
}

// A Slides part's exact checks at Submit (Phase 4c, 2026-11-09): the Student
// Dashboard's Slides reader (cas-ccps 77) checks them before Flow 2 runs; a
// failure is a plain "Not yet" naming the slide. Optional; unset, a Slides
// part gets the defaults (00's SLIDE_CHECK_DEFAULTS: at least one slide, and
// something on it). Only on a Slides part. Keys (00's SLIDE_CHECK_COUNT_KEYS
// and SLIDE_CHECK_FLAG_KEYS; a test holds the lists equal):
//   minSlides, maxSlides             whole numbers 1-100 (max at least min)
//   minImages                        whole number 1-100, the whole deck
//   maxImagesPerSlide                whole number 1-100
//   maxLinesPerSlide                 whole number 1-100: lines of body text,
//                                    the title not counted
//   maxWordsPerLine                  whole number 1-100, the title's lines too
//   notesOnEverySlide, requireChart, titleSlide   true (false is the same as unset)
//   minContrast                      a number above 1, up to 21: the WCAG
//                                    contrast ratio of text to its background
const SLIDE_CHECK_COUNT_KEYS = ['minSlides', 'maxSlides', 'minImages', 'maxImagesPerSlide', 'maxLinesPerSlide', 'maxWordsPerLine'];
const SLIDE_CHECK_FLAG_KEYS = ['notesOnEverySlide', 'requireChart', 'titleSlide'];
const SLIDE_CHECK_RATIO_KEYS = ['minContrast'];
const SLIDE_CHECK_KEYS = SLIDE_CHECK_COUNT_KEYS.concat(SLIDE_CHECK_FLAG_KEYS, SLIDE_CHECK_RATIO_KEYS);
function partSlideChecks(p, at, workType) {
  if (p.slideChecks === undefined) return undefined;
  const c = p.slideChecks;
  if (workType !== 'slides') throw new Error(at + 'slideChecks is only for a Slides part (workType "slides")');
  if (!c || typeof c !== 'object' || Array.isArray(c)) throw new Error(at + 'slideChecks must be an object');
  const unknown = Object.keys(c).filter((k) => SLIDE_CHECK_KEYS.indexOf(k) === -1);
  if (unknown.length) throw new Error(at + 'slideChecks has ' + unknown.join(', ') + '; the keys are ' + SLIDE_CHECK_KEYS.join(', '));
  const out = {};
  SLIDE_CHECK_KEYS.forEach((k) => {
    if (c[k] === undefined) return;
    if (SLIDE_CHECK_COUNT_KEYS.includes(k)) {
      if (!Number.isInteger(c[k]) || c[k] < 1 || c[k] > 100) throw new Error(at + 'slideChecks.' + k + ' must be a whole number from 1 to 100');
    } else if (SLIDE_CHECK_RATIO_KEYS.includes(k)) {
      if (typeof c[k] !== 'number' || !Number.isFinite(c[k]) || c[k] <= 1 || c[k] > 21) throw new Error(at + 'slideChecks.' + k + ' must be a contrast ratio above 1, up to 21 (4.5 is WCAG AA)');
    } else if (typeof c[k] !== 'boolean') {
      throw new Error(at + 'slideChecks.' + k + ' must be true or false');
    }
    out[k] = c[k];
  });
  if (out.maxSlides !== undefined && out.maxSlides < (out.minSlides || 1)) throw new Error(at + 'slideChecks.maxSlides is less than minSlides');
  return out;
}

// A Sheets part's exact checks at Submit (Phase 4d, 2026-11-09): the Student
// Dashboard's Sheet reader (cas-ccps 78). Optional; unset, a Sheets part
// needs one filled cell (00's SHEET_CHECK_DEFAULTS). Only on a Sheets part.
// Keys (00's SHEET_CHECK_KEYS; a test holds the lists equal):
//   requiredTabs      a list of tab names
//   tab               the tab the counts look at (unset: every tab)
//   minFilledRows     whole number 1-1000
//   minFilledCells    whole number 1-10000
//   formulasRequired  whole number 1-1000: cells with a formula
//   formulasIn        a column ("D") or range ("D2:D20", "B2:E") the formulas must be in
//   requireChart      true
const SHEET_CHECK_KEYS = ['requiredTabs', 'tab', 'minFilledRows', 'minFilledCells', 'formulasRequired', 'formulasIn', 'requireChart'];
const SHEET_CHECK_LIMITS = { minFilledRows: 1000, minFilledCells: 10000, formulasRequired: 1000 };
const SHEET_RANGE = /^([A-Z]{1,3})(\d{1,7})?(?::([A-Z]{1,3})(\d{1,7})?)?$/;
function partSheetChecks(p, at, workType) {
  if (p.sheetChecks === undefined) return undefined;
  const c = p.sheetChecks;
  if (workType !== 'sheet') throw new Error(at + 'sheetChecks is only for a Sheets part (workType "sheet")');
  if (!c || typeof c !== 'object' || Array.isArray(c)) throw new Error(at + 'sheetChecks must be an object');
  const unknown = Object.keys(c).filter((k) => SHEET_CHECK_KEYS.indexOf(k) === -1);
  if (unknown.length) throw new Error(at + 'sheetChecks has ' + unknown.join(', ') + '; the keys are ' + SHEET_CHECK_KEYS.join(', '));
  const out = {};
  SHEET_CHECK_KEYS.forEach((k) => {
    if (c[k] === undefined) return;
    const v = c[k];
    if (SHEET_CHECK_LIMITS[k]) {
      if (!Number.isInteger(v) || v < 1 || v > SHEET_CHECK_LIMITS[k]) throw new Error(at + 'sheetChecks.' + k + ' must be a whole number from 1 to ' + SHEET_CHECK_LIMITS[k]);
    } else if (k === 'requiredTabs') {
      if (!Array.isArray(v) || !v.length || v.some((t) => typeof t !== 'string' || !t.trim())) throw new Error(at + 'sheetChecks.requiredTabs must be a list of tab names');
      if (new Set(v.map((t) => t.trim().toLowerCase())).size !== v.length) throw new Error(at + 'sheetChecks.requiredTabs names a tab twice');
    } else if (k === 'tab') {
      if (typeof v !== 'string' || !v.trim()) throw new Error(at + 'sheetChecks.tab must be a tab name');
    } else if (k === 'formulasIn') {
      if (typeof v !== 'string' || !SHEET_RANGE.test(v)) throw new Error(at + 'sheetChecks.formulasIn must be a column ("D") or a range ("D2:D20"), in capitals, with no tab name');
    } else if (typeof v !== 'boolean') {
      throw new Error(at + 'sheetChecks.' + k + ' must be true or false');
    }
    out[k] = Array.isArray(v) ? v.slice() : v;
  });
  return out;
}

// "WORK_TEMPLATE_8177_MARKET_RESEARCH_SURVEY_DESIGN_P2" for that part.
function workTemplateKey(partKey) {
  return 'WORK_TEMPLATE_' + String(partKey).toUpperCase().replace(/[^A-Z0-9]+/g, '_');
}

function buildParts(a, comps, promptMd, def) {
  const where = 'PARTS.json ' + a.key + ': ';
  const task = section(promptMd, /^## Prompt/).trim();
  const paras = task.split(/\n{2,}/);
  const title = TITLE_LINE.test(paras[0]) ? paras.shift() : 'Assignment: ' + a.unitName;
  const starts = def.parts.map((p) => {
    const at = paras.findIndex((x) => x.indexOf(p.marker) === 0);
    if (at === -1) throw new Error(where + 'no paragraph starts with "' + p.marker + '"');
    return at;
  });
  const opening = paras.slice(0, starts[0]).filter((x) => !/^Use these terms accurately/.test(x));
  const support = SUPPORT.map(([h, re]) => [h, section(promptMd, re).trim()]).filter(([, body]) => body);
  const byId = {};
  comps.forEach((r) => { if (r.competency_id) byId[r.competency_id] = r; });
  const covered = new Set();
  const out = def.parts.map((p, i) => {
    if (!p.primary) throw new Error(where + 'part ' + (i + 1) + ' has no primary');
    const ids = [p.primary].concat(p.secondary || [], p.tertiary || []);
    ids.forEach((id) => {
      if (!byId[id]) throw new Error(where + 'part ' + (i + 1) + ': ' + id + ' is not one of the lesson\'s competencies');
      covered.add(id);
    });
    const end = i + 1 < starts.length ? starts[i + 1] : paras.findIndex((x, k) => k > starts[i] && /^Use these terms accurately/.test(x));
    const own = paras.slice(starts[i], end === -1 ? paras.length : end)
      .filter((x) => !/^Use these terms accurately/.test(x));
    const n = i + 1;
    const workType = partWorkType(p, where + 'part ' + n + ': ', own);
    const formChecks = partFormChecks(p, where + 'part ' + n + ': ', workType);
    const slideChecks = partSlideChecks(p, where + 'part ' + n + ': ', workType);
    const sheetChecks = partSheetChecks(p, where + 'part ' + n + ': ', workType);
    const vocab = (p.vocabulary || []).join(', ');
    const body = [title + ' — Part ' + n + ' of ' + def.parts.length + ': ' + p.title]
      .concat(opening)
      .concat(n === 1 ? support.map(([h, b]) => h + ':\n\n' + b) : ['Part 1 has the background, the key terms and an example: look back at it.'])
      .concat(['Your Task:'], own, vocab ? ['Use these terms accurately: ' + vocab + '.'] : []);
    const pa = {
      key: a.key + '-P' + n, code: a.code, lessonId: a.lessonId + '-P' + n,
      unitName: a.unitName + ' — Part ' + n + ': ' + p.title,
      subject: a.subject, courseName: a.courseName, tier: a.tier, persona: a.persona,
      objective: p.criteria[p.primary] || a.objective,
      warmupAnchor: a.warmupAnchor, vocabulary: vocab,
      competencyIds: ids.slice(), approved: true, source: a.source,
      partOf: a.key, part: n, partCount: def.parts.length, partTitle: p.title,
      workFile: p.workFile || 'doc',
      // What the rollout makes now: the part's workType (Phase 4a, 2026-11-08).
      // Unset, a part is a doc, and a Form or Slides part is a doc with the
      // file's link pasted in, as its task says.
      workFileNow: workType,
      promptText: body.join('\n\n'),
      criteriaOverride: p.criteria,
    };
    // A form or Slides part's template: the Script Property of this name
    // holds the template file's ID (as MASTER_STUDENT_TEMPLATE_ID holds the doc's).
    if (workType !== 'doc') pa.workTemplateKey = workTemplateKey(pa.key);
    // Its exact checks at Submit (Phase 4b), only when set: an unset part
    // gets the defaults at run time, and the data stays as it was.
    if (formChecks) pa.formChecks = formChecks;
    if (slideChecks) pa.slideChecks = slideChecks;
    if (sheetChecks) pa.sheetChecks = sheetChecks;
    const partComps = ids.map((id) => byId[id]);
    pa.definitionOfDone = applyTiers(pa, partComps,
      { primary: p.primary, secondary: p.secondary || [], tertiary: p.tertiary || [] }, '', vocab);
    delete pa.criteriaOverride;
    return pa;
  });
  const missing = Object.keys(byId).filter((id) => !covered.has(id));
  if (missing.length) throw new Error(where + 'no part covers ' + missing.join(', '));
  return out;
}

/** Drops a repeat: the same ID, or (with no ID) the same wording ("107 & 108" share one line). */
const uniq = (comps) => comps.filter((r, i) => comps.findIndex((x) =>
  (r.competency_id ? x.competency_id === r.competency_id : !x.competency_id && x.competency_text === r.competency_text)) === i);

const slug = (s) => String(s).toLowerCase().replace(/&/g, ' ').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// A prompt's first line names it: "Assignment: …", or for some 8175 lessons
// "Project: …", "Discussion: …" or "Extra Credit: …".
const TITLE_LINE = /^(Assignment|Project|Discussion|Extra Credit):\s*(.+)$/;

// The student-facing support a prompt file can carry ahead of the task,
// in plain classroom language: what the student needs to know to do it.
// The feedback's voice: the course's persona, or a lesson's own under
// "## Persona" in its prompt file (never shown to the student).
function lessonPersona(p, code) {
  return section(p, /^## Persona/).trim().replace(/\s+/g, ' ') || PERSONAS[code];
}

const SUPPORT = [['Background', /^## Background/], ['Key Terms', /^## Key terms/i], ['Example', /^## Example/]];

/**
 * The prompt a student sees: the assignment title, then Background, Key
 * Terms and Example when the file has them, then the task under "Your Task:".
 * Each heading stands alone so Canvas shows it as a heading.
 */
function studentPrompt(p) {
  const task = section(p, /^## Prompt/).trim();
  const parts = SUPPORT.map(([h, re]) => [h, section(p, re).trim()]).filter(([, body]) => body);
  if (!parts.length) return task;
  const paras = task.split(/\n{2,}/);
  const title = TITLE_LINE.test(paras[0]) ? paras.shift() : '';
  return [title, ...parts.map(([h, body]) => h + ':\n\n' + body), 'Your Task:\n\n' + paras.join('\n\n')]
    .filter(Boolean).join('\n\n');
}

// The "slug" format (8177's): <slug>.md, "# Lesson Plan:", timed sections, a Competency Alignment list.
function lessonSlug(code, file, rubrics) {
  const text = fs.readFileSync(path.join(LESSONS, code, file), 'utf8');
  const s = file.replace(/\.md$/, '');
  const promptFile = path.join(LESSONS, code, 'prompts', s + '.md');
  if (!fs.existsSync(promptFile)) return null;
  const p = fs.readFileSync(promptFile, 'utf8');
  if (!/status:\s*approved/.test(p)) return null;
  const heading = /^#\s*(?:\*\*)?Lesson Plan:\s*(.+?)(?:\*\*)?\s*$/m.exec(text);
  const title = strip(heading ? heading[1] : s);
  const comps = [];
  section(text, /Competency Alignment/i).split('\n').forEach((l) => {
    const m = /^\s*-\s*\*\*Competenc(?:y|ies)\s+([\d\s&,and]+):\*\*\s*(.+)$/i.exec(l);
    if (!m) return;
    m[1].split(/[^\d]+/).filter(Boolean).forEach((n) => comps.push(rubricFor(code, Number(n), strip(m[2]), rubrics, s)));
  });
  if (!comps.length) throw new Error(code + ' ' + file + ': no competencies');
  comps.splice(0, comps.length, ...uniq(comps));
  const objectives = plain(section(text, /Learning Objectives/i));
  const prompt = studentPrompt(p);
  const warm = section(p, /^## Warm-up/).trim();
  const vocab = section(p, /^## Vocabulary/).trim();
  const a = {
    key: code + '-' + s, code: code, lessonId: s.toUpperCase(),
    unitName: title,
    subject: courseRow(code).subject, courseName: code + ' ' + COURSES[code], tier: 'Tier 1 Core', persona: lessonPersona(p, code),
    objective: objectives.replace(/^By the end of this lesson, students will be able to:\s*/i, '').split('\n')[0] || title,
    warmupAnchor: warm,
    vocabulary: vocab,
    competencyIds: comps.map((r) => r.competency_id).filter(Boolean),
    approved: true,
    source: 'lessons/' + code + '/' + file,
  };
  Object.assign(a, milestones(comps, title, vocab));
  a.promptText = prompt;
  a.plan = planSlug(text, warm);
  const partsDef = lessonParts()[a.key];
  if (partsDef) {
    a.parts = buildParts(a, comps, p, partsDef);
  }
  const tiers = competencyTiers()[a.key];
  a.definitionOfDone = tiers ? applyTiers(a, comps, tiers, '', vocab) : definitionOfDone(a, comps, '', vocab);
  return a;
}

// The lesson formats a course can name in the course table
// (cas-ccps/data/courses/courses.json): its files in teaching order, and its parser.
const FORMATS = {
  'lesson-nn': {
    files: (dir) => fs.readdirSync(dir).filter((f) => /^L\d+\.md$/.test(f)).sort(),
    lesson: lessonNn,
  },
  // The course's PACING_GUIDE.md order where it names the lesson, then the rest alphabetically.
  slug: {
    files: (dir) => {
      const files = fs.readdirSync(dir).filter((f) => /\.md$/.test(f) && f === f.toLowerCase());
      const guide = fs.existsSync(path.join(dir, 'PACING_GUIDE.md')) ? fs.readFileSync(path.join(dir, 'PACING_GUIDE.md'), 'utf8') : '';
      const named = [];
      guide.replace(/Lesson:\*?\s*\*\*([^*]+)\*\*/g, (_, n) => { named.push(slug(n.replace(/\(.*?\)/g, ''))); return _; });
      const rank = (f) => { const i = named.findIndex((n) => f.replace(/\.md$/, '').indexOf(n) === 0 || n.indexOf(f.replace(/\.md$/, '')) === 0); return i === -1 ? 999 : i; };
      return files.sort((a, b) => (rank(a) - rank(b)) || a.localeCompare(b));
    },
    lesson: lessonSlug,
  },
};

function build() {
  review.length = 0;
  const { rubrics } = load();
  const out = {};
  const order = {};
  // Each course in the course table, read by its format's parser.
  COURSE_ROWS.forEach((c) => {
    const fmt = FORMATS[c.format];
    if (!fmt) throw new Error('course ' + c.code + ': no lesson format "' + c.format + '" (one of ' + Object.keys(FORMATS).join(', ') + ')');
    order[c.code] = [];
    const dir = path.join(LESSONS, c.code);
    if (!fs.existsSync(dir)) return;
    fmt.files(dir).forEach((f) => {
      const a = fmt.lesson(c.code, f, rubrics);
      if (a) { out[a.key] = a; order[c.code].push(a.key); }
    });
  });
  // Parts live apart from the lessons (LESSON_PARTS), so nothing that walks
  // the lessons meets them by accident.
  const parts = {};
  Object.keys(out).forEach((k) => {
    if (out[k].parts) { parts[k] = out[k].parts; out[k].partKeys = out[k].parts.map((x) => x.key); delete out[k].parts; }
  });
  const b = { assignments: out, order, parts, review: reviewFile() };
  b.waitingVideos = addVideos(b);
  return b;
}

function dataFile(b) {
  return [
    '/**',
    ' * 55b_LessonAssignmentData.js — CAS-CCPS',
    ' * BOUND TO: Central Ledger (cas-ccps:central-ledger) AND the Teacher Dashboard',
    ' *   (cas-ccps:teacher-dashboard), where 65_LessonDrafts.js starts the lesson',
    ' *   editor from it.',
    ' *',
    ' * PURPOSE: The teacher\'s lessons as assignment data, read by 55, 53 and the lesson editor (65).',
    ' * Generated by tools/cas-ccps/build-lesson-assignments.js from the teacher\'s',
    ' * lesson docs (cas-ccps/curriculum/lessons/). Edit those, not this file.',
    ' * Keyed "<course>-<lesson>"; read by 55_LessonSchedule.js and 53_AssignmentSeeder.js.',
    ' */',
    '',
    'const LESSON_ASSIGNMENTS = ' + JSON.stringify(b.assignments, null, 2) + ';',
    '',
    '// Each course\'s lessons in teaching order: LessonSchedule is seeded in this order.',
    'const LESSON_ORDER = ' + JSON.stringify(b.order, null, 2) + ';',
    '',
    '// A lesson split into parts (PARTS.json): its parts in order, each an assignment of its',
    '// own ("<lesson>-P2", ConfigID "CAS-<LESSON>-P2"), unlocked when the one before is passed.',
    'const LESSON_PARTS = ' + JSON.stringify(b.parts || {}, null, 2) + ';',
    '',
  ].join('\n');
}

const REVIEW_FILE = path.join(LESSONS, 'COMPETENCY_REVIEW.md');

// Videos a lesson's task tells students to watch (2026-10-24): lesson key ->
// [{ title, url }]. An empty list is a lesson still waiting on its link.
const VIDEO_FILE = path.join(LESSONS, 'VIDEO_LINKS.json');

function videoLinks() {
  if (!fs.existsSync(VIDEO_FILE)) return {};
  const raw = JSON.parse(fs.readFileSync(VIDEO_FILE, 'utf8'));
  const out = {};
  Object.keys(raw).filter((k) => k[0] !== '_').forEach((k) => {
    const list = raw[k];
    if (!Array.isArray(list)) throw new Error(VIDEO_FILE + ': ' + k + ' is not a list');
    list.forEach((v, i) => {
      if (!v || !String(v.title || '').trim()) throw new Error(VIDEO_FILE + ': ' + k + ' video ' + (i + 1) + ' has no title');
      if (!/^https:\/\/[^\s()<>"]+$/.test(String(v.url || ''))) {
        throw new Error(VIDEO_FILE + ': ' + k + ' video ' + (i + 1) + ' needs an https:// link with no spaces');
      }
    });
    out[k] = list.map((v) => ({ title: String(v.title).trim(), url: String(v.url).trim() }));
  });
  return out;
}

/**
 * The task with one "- Video: <title> (<url>)" line per video, right under
 * its "Watch" line (or above "What your work needs to show:", or at the end).
 */
function withVideos(promptText, videos) {
  if (!videos || !videos.length) return promptText;
  const lines = videos.map((v) => '- Video: ' + v.title + ' (' + v.url + ')');
  const all = String(promptText).split('\n');
  let at = all.findIndex((l) => /\bWatch\b/.test(l));
  if (at === -1) {
    const show = all.findIndex((l) => /^What your work needs to show:/.test(l));
    if (show !== -1) { all.splice(show, 0, ...lines, ''); return all.join('\n'); }
    return promptText + '\n\n' + lines.join('\n');
  }
  all.splice(at + 1, 0, ...lines);
  return all.join('\n');
}

function addVideos(b) {
  const links = videoLinks();
  Object.keys(links).forEach((k) => {
    const a = b.assignments[k];
    if (!a) throw new Error(VIDEO_FILE + ': no lesson ' + k);
    if (!links[k].length) return;
    a.promptText = withVideos(a.promptText, links[k]);
    a.videos = links[k];
  });
  return Object.keys(links).filter((k) => !links[k].length);
}

function main() {
  const b0 = build();
  const waiting = b0.waitingVideos;
  const text = dataFile(b0);
  const have = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : null;
  const haveReview = fs.existsSync(REVIEW_FILE) ? fs.readFileSync(REVIEW_FILE, 'utf8') : null;
  if (process.argv.includes('--check')) {
    if (have !== text || haveReview !== b0.review) {
      console.error('55b_LessonAssignmentData.js or COMPETENCY_REVIEW.md is out of date. Run: node tools/cas-ccps/build-lesson-assignments.js');
      process.exit(1);
    }
    console.log('55b_LessonAssignmentData.js up to date.');
    return;
  }
  if (have !== text) fs.writeFileSync(OUT, text);
  if (haveReview !== b0.review) fs.writeFileSync(REVIEW_FILE, b0.review);
  const b = b0;
  console.log('Wrote ' + path.relative(ROOT, OUT) + ': ' + Object.keys(b.order).map((c) => b.order[c].length + ' ' + c).join(', ') +
    ' lesson(s) with an approved prompt.');
  if (waiting.length) console.log('Still waiting on video links (VIDEO_LINKS.json): ' + waiting.join(', '));
}

if (require.main === module) main();
module.exports = { build, dataFile, slug, studentPrompt, videoLinks, withVideos, addVideos, VIDEO_FILE, modeOf, planLessonNn, planSlug, FORMATS, buildParts, workTemplateKey, WORK_TYPES,
  partFormChecks, FORM_QUESTION_TYPES, FORM_CHECK_KEYS, partSlideChecks, SLIDE_CHECK_COUNT_KEYS, SLIDE_CHECK_FLAG_KEYS, SLIDE_CHECK_RATIO_KEYS,
  partSheetChecks, SHEET_CHECK_KEYS };
