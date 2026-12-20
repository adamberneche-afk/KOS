// =============================================================================
// FILE: 65e_CanvasCourseDrafts.js
// BOUND TO: Teacher Dashboard (cas-ccps:teacher-dashboard)
// TRIGGERS: none; the lesson editor's "Paste from your designer" box calls it.
//
// PURPOSE: New-lesson drafts from a teacher's own Canvas course: one per assignment in its course export (.imscc), each with its title and task text, the rest left for the designer.
//
// The teacher exports their Canvas course (Settings, Export Course Content,
// Course, Select specific content: the assignments) and drops the file in a
// new lesson's "Paste from your designer" box (65d's page script). A preview
// lists the drafts it would make and the assignments it leaves out; making
// them writes one NEW row per assignment to the LessonDrafts tab, as a draft
// saved in the editor is (65), with:
//   title        the assignment's title
//   promptText   its description, as plain lines (51b's page reader)
// and every other part blank: the lesson map (55f) then points each to the
// designer (kit in cas-ccps/lesson-designer/), which starts from what the
// teacher has.
//
// Left out: a quiz or discussion; an assignment with no description; one
// that is, or may be, a lesson or open draft of the course already (52e's
// title pairing); one holding an email address; one too long for a field.
//
// The export's two forms are read: Canvas's own (a folder per assignment with
// assignment_settings.xml and the description's .html) and Common Cartridge's
// assignment.xml (CAS's own cartridges, 79). Order is the manifest's.
//
// ACCESS: teacher-only (_isAuthorizedTeacher_, 07). DATA BOUNDARY: lesson
// text from the teacher's own course; a gradebook or submissions never come
// in an assignments-only export, and an email address is refused.
// =============================================================================

const CCD_MAX_BYTES = 20 * 1024 * 1024;
const CCD_SKIP_TYPES = /online_quiz|discussion_topic/;

function _ccdTag_(xml, tag) {
  const m = new RegExp("<" + tag + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + tag + ">", "i").exec(String(xml || ""));
  return m ? m[1] : "";
}

/**
 * The export's assignments in the manifest's order: [{ id, title, text,
 * skip }] from its files { path: text }. text is the description as lines;
 * skip says why it can't be a lesson ("" when it can).
 */
function canvasCourseAssignments_(files) {
  const out = [];
  const paths = Object.keys(files || {});
  paths.forEach(function (p) {
    const name = p.split("/").pop().toLowerCase();
    const dir = p.slice(0, p.length - name.length);
    const id = dir.replace(/\/$/, "").split("/").pop() || p;
    if (name === "assignment_settings.xml") {
      const xml = files[p];
      const html = paths.filter(function (q) { return q.indexOf(dir) === 0 && /\.html?$/i.test(q) && q.slice(dir.length).indexOf("/") === -1; })[0];
      const types = _ccdTag_(xml, "submission_types");
      out.push({ id: id, title: cxDecodeEntities_(_ccdTag_(xml, "title")).replace(/\s+/g, " ").trim(),
        text: html ? cxPageLines_(files[html]).join("\n") : "",
        skip: CCD_SKIP_TYPES.test(types) || _ccdTag_(xml, "quiz_identifierref") ? "a quiz or discussion" : "" });
    } else if (name === "assignment.xml") {
      const xml = files[p];
      out.push({ id: id, title: cxDecodeEntities_(_ccdTag_(xml, "title")).replace(/\s+/g, " ").trim(),
        text: cxPageLines_(cxDecodeEntities_(_ccdTag_(xml, "text"))).join("\n"), skip: "" });
    }
  });
  const manifest = String(files["imsmanifest.xml"] || "");
  const at = function (a) { const i = manifest.indexOf(a.id); return i === -1 ? Infinity : i; };
  out.sort(function (a, b) { return at(a) - at(b); });
  out.forEach(function (a) {
    if (a.skip) return;
    if (!a.title) a.skip = "no title";
    else if (!a.text.trim()) a.skip = "no description";
    else if (a.text.length > LD_MAX_TEXT) a.skip = "its description is too long for a lesson's task";
    else if (LD_EMAIL_RE.test(a.title + "\n" + a.text)) a.skip = "it holds an email address";
  });
  return out;
}

/**
 * Which assignments become drafts: { make: [assignment], skipped: [{ title,
 * why }] }. lessons: [{ key, name }], the course's lessons and open
 * new-lesson drafts; an assignment one of them pairs with (or may), by
 * title, is left out.
 */
function canvasCourseDraftPlan_(assignments, lessons) {
  const usable = assignments.filter(function (a) { return !a.skip; });
  const pairs = canvasPairLessons_(lessons, usable.map(function (a) { return { id: a.id, title: a.title }; }), {});
  const taken = {}, maybe = {};
  lessons.forEach(function (l) {
    const p = pairs[l.key];
    if (p.status === "PAIRED") taken[p.id] = l.name;
    if (p.status === "UNSURE") p.titles.forEach(function (t) { maybe[t] = l.name; });
  });
  const out = { make: [], skipped: [] };
  assignments.forEach(function (a) {
    if (a.skip) out.skipped.push({ title: a.title || a.id, why: a.skip });
    else if (taken[a.id]) out.skipped.push({ title: a.title, why: "already a lesson: " + taken[a.id] });
    else if (maybe[a.title]) out.skipped.push({ title: a.title, why: "may already be " + maybe[a.title] });
    else out.make.push(a);
  });
  return out;
}

/**
 * The editor's Canvas box: opts { course, name, base64, apply }. A preview
 * (apply false) writes nothing. Returns { success, made, drafts: [{ title,
 * key }], skipped: [{ title, why }] }.
 */
function canvasCourseDrafts(opts) {
  const cfg = getConfig_();
  if (!_isAuthorizedTeacher_(cfg)) return { success: false, error: "Not authorized." };
  opts = opts || {};
  const course = String(opts.course || "").trim();
  if (schoolCourseCodes_().indexOf(course) === -1) return { success: false, error: "No course " + course + "." };
  const name = String(opts.name || "");
  const b64 = String(opts.base64 || "");
  if (!/\.(imscc|zip)$/i.test(name) || !b64) return { success: false, error: "Choose the Canvas course export (.imscc) first." };
  if (Math.floor(b64.length * 3 / 4) > CCD_MAX_BYTES) {
    return { success: false, error: "That export is over 20 MB. Export only the assignments: in Canvas, Export Course Content, Course, Select specific content." };
  }
  let files = {};
  try {
    Utilities.unzip(Utilities.newBlob(Utilities.base64Decode(b64), "application/zip", name)).forEach(function (b) {
      if (/\.(xml|html?)$/i.test(b.getName())) files[b.getName()] = b.getDataAsString("UTF-8");
    });
  } catch (e) {
    return { success: false, error: "Couldn't open that file as a Canvas export: " + e.message };
  }
  const assignments = canvasCourseAssignments_(files);
  if (!assignments.length) return { success: false, error: "That export has no assignments." };
  return _ldWithLock_(function () {
    const rows = _ldRows_(cfg);
    const open = rows.filter(function (r) { return r.course === course && r.kind === "NEW" && ["MERGED", "WITHDRAWN"].indexOf(r.status) === -1; });
    const lessons = lessonOrder_(course).map(function (k) { const a = lessonGet_(k); return { key: k, name: a ? a.unitName : k }; })
      .concat(open.map(function (r) { return { key: "draft:" + r.draftId, name: r.fields.title || r.lessonKey }; }));
    const plan = canvasCourseDraftPlan_(assignments, lessons);
    const res = { success: true, made: 0, drafts: [], skipped: plan.skipped };
    const others = rows.slice();
    const now = new Date();
    const catalog = _ldCatalog_(course);
    const values = [];
    const stamp = Utilities.formatDate(now, Session.getScriptTimeZone(), "yyyyMMdd-HHmmss");
    plan.make.forEach(function (a, i) {
      const fields = _ldCleanFields_({ title: a.title, promptText: a.text });
      const key = _ldNewKey_(course, fields.title, "", others);
      others.push({ lessonKey: key, status: "DRAFT" });
      res.drafts.push({ title: a.title, key: key });
      const v = { draft_id: "LD-" + stamp + "-C" + (i + 1), kind: "NEW", course: course, lesson_key: key, status: "DRAFT",
        submitted_by: Session.getActiveUser().getEmail(), created_at: now, updated_at: now,
        fields_json: JSON.stringify(fields), original_json: "{}",
        reason: sheetSafeText_("From the Canvas course export " + name),
        missing: _ldCheckNew_(course, key, fields, catalog, others.slice(0, -1)).issues.join("; ") };
      values.push(LD_HEADERS.map(function (h) { return v[h] !== undefined ? v[h] : ""; }));
    });
    if (opts.apply === true && values.length) {
      const sheet = _ldSheet_(cfg);
      sheet.getRange(sheet.getLastRow() + 1, 1, values.length, LD_HEADERS.length).setValues(values);
      SpreadsheetApp.flush();
      res.made = values.length;
      Logger.log("[65e] " + course + ": " + values.length + " draft(s) from a Canvas course export, " + plan.skipped.length + " left out.");
    }
    return res;
  });
}
