// =============================================================================
// FILE: 55d_LessonRules.js
// BOUND TO: Teacher Dashboard (cas-ccps:teacher-dashboard), where a lesson
//           draft is built (65b).
// TRIGGERS: none.
//
// PURPOSE: The rules that turn a lesson's competencies and tiers into what the
// checker and the student see: the milestones, the "What your work needs to
// show" list in the task, and the definition of done Flow 2 grades against.
// One copy: the repo's builders (tools/cas-ccps/build-lesson-assignments.js
// and build-unit-rubrics.js) load this file and call these functions, and the
// Ledger builds a teacher's draft with them (65b), so a lesson built either
// way is built the same (meta/PLAN_COURSE_LIBRARY_2026-12.md, phase 3).
//
// Pure functions: no Apps Script service is called, so Node runs them as is.
// A competency here is a CompetencyRubrics record ({ competency_id,
// competency_text, demonstration_indicators, definition }).
//
// DATA BOUNDARY: lesson definitions only, no student data.
// =============================================================================

/** How Flow 2 reads the criteria: the task decides what is required; the lines under each competency are examples. */
const LESSON_EXAMPLES_RULE = 'Judge each competency only by what this assignment asks the student to do. The lines under ' +
  'a competency are examples of what evidence can look like, not a checklist: one specific, well-done example ' +
  'that fits the task is enough, and a part of a competency the task does not ask for is never required.';

const LESSON_TIER_RULE = 'PASSING RULE: APPROVED when Competency 1 (the primary competency) is MET and items 2, 3 ' +
  'and 4 (each a competency or a task requirement) are each MET or PARTIALLY MET. Tertiary competencies never ' +
  'affect the result.';

/**
 * A competency's criteria lines. The state indicators, each once. When the
 * only indicator is the competency's own wording, the task list's definition
 * says what the work must show. Examples, not a checklist: a 100-word plan was
 * once failed for missing 14 interview steps the assignment never asked for.
 */
function lessonEvidenceLines_(r) {
  const text = String(r.competency_text || '').replace(/\.$/, '').trim().toLowerCase();
  const inds = (r.demonstration_indicators || []).filter((ind, i, all) => all.indexOf(ind) === i);
  const thin = !inds.length || inds.every((ind) => String(ind).replace(/\.$/, '').trim().toLowerCase() === text);
  if (thin && r.definition) return ['    * ' + String(r.definition).trim()];
  if (thin) return [];
  return ['    Evidence can include (examples, not all required):']
    .concat(inds.map((ind) => '    * ' + ind));
}

/**
 * The four milestone lines of an untiered lesson or unit. With four or fewer
 * competencies, one each and then the work product and the vocabulary; with
 * more, the list split into four runs, each run's IDs in its ID cell so its
 * result counts as evidence for each (37b).
 */
function lessonMilestones_(comps, workProduct, vocab) {
  const line = (r) => (r.competency_id ? r.competency_id + ' ' : '') + r.competency_text.replace(/\.$/, '').trim() + '.';
  const out = [];
  if (comps.length <= 4) {
    comps.forEach((r) => out.push({ text: line(r), id: r.competency_id }));
    const extra = [
      'The planned work product is complete and applied to the class conglomerate: ' + workProduct,
      vocab ? 'Uses the unit vocabulary accurately: ' + vocab + '.' : 'Uses specific examples, not general statements.',
      'Uses specific examples, not general statements.',
    ];
    while (out.length < 4) out.push({ text: extra[out.length - comps.length], id: '' });
  } else {
    for (let i = 0; i < 4; i++) {
      const run = comps.slice(Math.floor(i * comps.length / 4), Math.floor((i + 1) * comps.length / 4));
      out.push({ text: run.map(line).join(' '), id: run.map((r) => r.competency_id).filter(Boolean).join(', ') });
    }
  }
  return { milestones: out.map((m) => m.text), milestoneCompetencyIds: out.map((m) => m.id) };
}

/**
 * The teacher's grading notes, less what Flow 2 can't see: it reads only the
 * student's doc, so a note about work done elsewhere (replies to classmates on
 * a discussion board) would fail every student.
 */
function lessonGradable_(grading) {
  const lines = String(grading || '').split('\n');
  const kept = lines.filter((l) => !/peer repl|repl(y|ies) to .*classmates|classmates'? posts/i.test(l));
  const note = kept.length < lines.length
    ? ['', 'Peer replies are graded by the teacher outside this document. Do not look for them here or count their absence.']
    : [];
  return kept.concat(note).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** The definition of done of a lesson without tiers. */
function lessonDefinitionOfDone_(a, comps, grading, vocab) {
  return [
    'ASSIGNMENT: ' + a.unitName,
    'COURSE: ' + a.courseName,
    'COMPETENCIES ASSESSED: ' + (comps.map((r) => r.competency_id).filter(Boolean).join(', ') || '(see criteria)'),
    '',
    // What the student was asked to do, word for word, so the criteria are judged against the task.
    'THE TASK (what the student was asked to do)',
    String(a.promptText || '').trim(),
    '',
    'CRITERIA',
    ...comps.flatMap((r) => [
      '- ' + (r.competency_id ? r.competency_id + ' ' : '') + String(r.competency_text).replace(/\.$/, '') + '.',
      ...lessonEvidenceLines_(r),
    ]),
    ...(lessonGradable_(grading) ? ['', 'TEACHER GRADING NOTES', lessonGradable_(grading)] : []),
    '',
    'PASSING STANDARD',
    'The work passes when it does every part of the task the assignment asks for, in the student\'s own words, ' +
      'and that work shows each competency listed in at least one specific way' +
      (vocab ? ', using the lesson vocabulary accurately (' + vocab + ')' : '') + '. ' +
      'Specific examples, not general statements. Work that skips a part of the task, or restates the prompt ' +
      'without doing it, does not pass. ' + LESSON_EXAMPLES_RULE,
  ].join('\n');
}

/**
 * A tiered lesson or part: sets a.milestones, a.milestoneCompetencyIds,
 * a.tertiaryCompetencyIds, a.objectives and the checklist in a.promptText, and
 * returns its definition of done. t is { primary, secondary: [≤2],
 * tertiary: [] }; objectives maps a competency ID to the student's own
 * "I can" words (a competency without them shows its title). Throws, with
 * `where` first, on a tier that doesn't fit the lesson's competencies.
 */
function lessonApplyTiers_(a, comps, t, grading, vocab, objectives, where) {
  const byId = {};
  comps.forEach((r) => { if (r.competency_id) byId[r.competency_id] = r; });
  const secondary = t.secondary || [];
  const tertiary = t.tertiary || [];
  const all = [t.primary].concat(secondary, tertiary);
  where = where || ('COMPETENCY_TIERS.json ' + a.key + ': ');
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
  // The student sees what the work needs to show, in the task itself.
  objectives = objectives || {};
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

  const block = (ids) => ids.flatMap((id) => ['- ' + line(byId[id]), ...lessonEvidenceLines_(byId[id])]);
  return [
    'ASSIGNMENT: ' + a.unitName,
    'COURSE: ' + a.courseName,
    'COMPETENCIES ASSESSED: ' + [t.primary].concat(secondary).join(', '),
    '',
    'THE TASK (what the student was asked to do)',
    String(a.promptText || '').trim(),
    '',
    'PRIMARY COMPETENCY (Competency 1; must be MET)',
    ...block([t.primary]),
    '',
    'SECONDARY COMPETENCIES (must be at least PARTIALLY MET)',
    ...(secondary.length ? block(secondary) : ['- None for this assignment.']),
    '',
    'TERTIARY COMPETENCIES (never required; name any the work clearly shows under ALSO SHOWN)',
    ...(tertiary.length ? tertiary.map((id) => '- ' + line(byId[id])) : ['- None for this assignment.']),
    ...(lessonGradable_(grading) ? ['', 'TEACHER GRADING NOTES', lessonGradable_(grading)] : []),
    '',
    LESSON_TIER_RULE,
    '',
    'PASSING STANDARD',
    'The work does every part of the task the assignment asks for, in the student\'s own words' +
      (vocab ? ', using the lesson vocabulary accurately (' + vocab + ')' : '') + '. ' +
      'Specific examples, not general statements. ' + LESSON_EXAMPLES_RULE,
  ].join('\n');
}
