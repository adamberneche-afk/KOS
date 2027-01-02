// =============================================================================
// FILE: 65d_LessonDesigner.js
// BOUND TO: Teacher Dashboard (cas-ccps:teacher-dashboard). Its block format
//           is also read by tools/lesson-designer/build.js (tools/lib/gas-script.js),
//           which writes it into the lesson designer's instructions.
// TRIGGERS: none.
//
// PURPOSE: The lesson designer's side of the lessons panel (65; phase 5 of
// meta/PLAN_COURSE_LIBRARY_2026-12.md). A teacher designs a lesson with a
// thinking partner (the kit in cas-ccps/lesson-designer/), which ends with a
// lesson block in DESIGNER_BLOCK's format. Pasted into the lesson editor, the
// block fills the form (readDesignerLesson); the teacher checks it and saves a
// draft, which 65's rules check as for one typed in. The course's
// competencies go the other way, as a file for the designer
// (getDesignerCompetencies).
//
// DATA BOUNDARY: lesson text and the course's competencies only. A block
// holding an email address is refused, as a draft is (65).
// =============================================================================

const DESIGNER_BLOCK_START = "=== CAS LESSON ===";
const DESIGNER_BLOCK_END = "=== END CAS LESSON ===";
// The block's lines in order: [label, field]. A value runs from its label to
// the next label line; the student task comes last and may be many lines.
const DESIGNER_FIELDS = [
  ["Course", "course"], ["Title", "title"], ["Objective", "objective"],
  ["Activity", "activity"], ["Warm-up anchor", "warmupAnchor"], ["Vocabulary", "vocabulary"],
  ["Primary competency", "primary"], ["Secondary competencies", "secondary"],
  ["Tertiary competencies", "tertiary"], ["Student task", "promptText"],
];
// A value starting with this is a question, not a value: the designer had
// no material for that part. The field stays blank and the question is shown
// beside the form, so the teacher sees where to get it.
const DESIGNER_ASK = "?";
// What each line holds, for the designer's instructions.
const DESIGNER_FIELD_HELP = {
  course: "the course code, four digits",
  title: "the lesson's title, as students see it",
  objective: "one sentence: what the student will be able to do",
  activity: "what students do in class, before the task",
  warmupAnchor: "the idea the next day's warm-up asks about",
  vocabulary: "the lesson's terms, comma-separated",
  primary: "one competency ID (must be met)",
  secondary: "one or two competency IDs, comma-separated (at least partly met)",
  tertiary: "any other competency IDs, comma-separated, or none",
  promptText: "the task as students read it, on the lines below this one",
};

/** The block with each line's help in place of its value: the format the designer writes. */
function designerBlockTemplate_() {
  return [DESIGNER_BLOCK_START].concat(DESIGNER_FIELDS.map(function (f) {
    return f[0] + ": <" + DESIGNER_FIELD_HELP[f[1]] + ">";
  }), [DESIGNER_BLOCK_END]).join("\n");
}

/**
 * A pasted block read: { course, fields, problems }. fields are the editor's
 * (65's): the text fields, and competencyIds (primary, then secondary, then
 * tertiary) with the tiers. Text outside the markers is ignored; with no
 * markers, the whole paste is read. A line that isn't a label continues the
 * value before it. A value starting with DESIGNER_ASK is left blank, its
 * question in asks: [{ label, question }].
 */
function designerLessonParse_(text) {
  let body = String(text || "").replace(/\r\n?/g, "\n");
  const start = body.indexOf(DESIGNER_BLOCK_START);
  if (start !== -1) body = body.slice(start + DESIGNER_BLOCK_START.length);
  const end = body.indexOf(DESIGNER_BLOCK_END);
  if (end !== -1) body = body.slice(0, end);
  const byLabel = {};
  DESIGNER_FIELDS.forEach(function (f) { byLabel[f[0].toLowerCase()] = f[1]; });
  const raw = {};
  let current = null;
  body.split("\n").forEach(function (line) {
    const m = /^\s*\**\s*([A-Za-z][A-Za-z -]*?)\s*\**\s*:\s*\**\s*(.*)$/.exec(line);
    const field = m ? byLabel[m[1].toLowerCase()] : undefined;
    if (field && current !== "promptText") {
      current = field;
      raw[field] = [m[2]];
    } else if (current) {
      raw[current].push(line);
    }
  });
  const asks = [];
  DESIGNER_FIELDS.forEach(function (f) {
    const v = (raw[f[1]] || []).join("\n").trim();
    if (v.indexOf(DESIGNER_ASK) !== 0) return;
    asks.push({ label: f[0], question: v.slice(DESIGNER_ASK.length).trim() });
    raw[f[1]] = [""];
  });
  const value = function (k) { return (raw[k] || []).join("\n").trim(); };
  const ids = function (k) {
    const v = value(k);
    return /^(none|-|n\/a)?$/i.test(v) ? [] : v.split(/[\s,;]+/).map(function (x) { return x.trim(); }).filter(Boolean);
  };
  const fields = {
    title: value("title"), objective: value("objective"), activity: value("activity"),
    warmupAnchor: value("warmupAnchor"), vocabulary: value("vocabulary"), promptText: value("promptText"),
    primary: ids("primary")[0] || "", secondary: ids("secondary"), tertiary: ids("tertiary"),
  };
  fields.competencyIds = [];
  [fields.primary].concat(fields.secondary, fields.tertiary).forEach(function (id) {
    if (id && fields.competencyIds.indexOf(id) === -1) fields.competencyIds.push(id);
  });
  const problems = [];
  if (!Object.keys(raw).length) problems.push("No lesson block found: paste the whole block, from " + DESIGNER_BLOCK_START + " to " + DESIGNER_BLOCK_END + ".");
  else {
    DESIGNER_FIELDS.forEach(function (f) {
      if (!raw[f[1]] && f[1] !== "tertiary") problems.push("The block has no " + f[0] + " line.");
    });
    if (ids("primary").length > 1) problems.push("The block names more than one primary competency; the first is used.");
  }
  return { course: value("course"), fields: fields, problems: problems, asks: asks };
}

/**
 * The lesson editor's paste: the block's fields for the form, and what the
 * teacher should look at. Nothing is saved; the teacher saves the draft.
 */
function readDesignerLesson(text, course) {
  const cfg = getConfig_();
  if (!_isAuthorizedTeacher_(cfg)) return { success: false, error: "Not authorized." };
  if (String(text || "").length > LD_MAX_TEXT * 4) return { success: false, error: "That paste is too long to be one lesson." };
  const read = designerLessonParse_(text);
  const f = read.fields;
  if (!f.promptText && !f.objective && !f.title && !read.asks.length) {
    return { success: false, error: read.problems[0] || "No lesson found in that paste." };
  }
  const email = _ldEmailIn_(read.fields, "");
  if (email) return { success: false, error: email };
  const notes = read.problems.slice();
  read.asks.forEach(function (a) {
    notes.push("Left blank for you: " + a.label + (a.question ? " (" + a.question + ")" : "") + ".");
  });
  if (read.course && String(read.course) !== String(course)) {
    notes.push("The block is for course " + read.course + "; it was put in this " + course + " lesson.");
  }
  return { success: true, fields: read.fields, notes: notes };
}

/**
 * The course's competencies as a Markdown file for the designer: each task's
 * ID, duty area, standard, what shows it and its questions, and the tasks no
 * lesson lists yet. No student data.
 */
function getDesignerCompetencies(course) {
  const cfg = getConfig_();
  if (!_isAuthorizedTeacher_(cfg)) return { success: false, error: "Not authorized." };
  course = String(course || "").trim();
  if (schoolCourseCodes_().indexOf(course) === -1) return { success: false, error: "No course " + course + "." };
  const catalog = _ldCatalog_(course);
  if (!catalog.list.length) return { success: false, error: "The CompetencyRubrics tab has no " + course + " tasks." };
  return { success: true, name: "CAS competencies " + course + ".md",
    text: designerCompetenciesMarkdown_(course, catalog.list, _ldUncovered_(course, catalog.list)) };
}

function designerCompetenciesMarkdown_(course, list, uncovered) {
  const info = courseInfo_(course);
  const out = ["# " + course + (info ? " " + info.title : "") + ": competencies", "",
    "Each lesson names its competencies by these IDs. Tasks no lesson lists yet: " +
      (uncovered.length ? uncovered.join(", ") : "none") + ".", ""];
  let area = null;
  list.forEach(function (c) {
    if (c.dutyArea !== area) { area = c.dutyArea; out.push("## " + (area || "Other"), ""); }
    out.push("### " + c.id + " " + c.text);
    if (c.standard) out.push("Standard: " + c.standard);
    if (c.indicators.length) out.push("Shown by:", c.indicators.map(function (x) { return "- " + x; }).join("\n"));
    if (c.questions.length) out.push("Questions:", c.questions.map(function (x) { return "- " + x; }).join("\n"));
    out.push("");
  });
  return out.join("\n");
}
