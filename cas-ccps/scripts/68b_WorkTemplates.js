// =============================================================================
// FILE: 68b_WorkTemplates.js
// BOUND TO: Central Ledger spreadsheet (cas-ccps:central-ledger)
// TRIGGERS: none; run from the editor.
//
// PURPOSE: Makes the blank template file each Form, Slides or Sheet part needs (WORK_TEMPLATE_<PART KEY>) and records it as a _CONFIG row.
//
// A part marked workType "form", "slides" or "sheet" in PARTS.json (55b's
// workFileNow) gets a copy of its template at intake (02); with no template
// set, its students fail as NO_WORK_TEMPLATE. The template is a blank file
// of that type (cas-ccps/docs/features/lesson-parts.md, work types), so it
// can be made rather than found:
//   previewWorkTemplates()      every such part, its key, and whether its
//                               template is set and opens as the right type.
//                               Changes nothing.
//   makeMissingWorkTemplates()  for each part with no template set: a blank
//                               file of its type in the running account's
//                               Drive, then a _CONFIG row (key, file ID).
// A form is made with FormApp (no questions, email collection off, no
// response sheet); a deck with SlidesApp (one empty title slide); a sheet
// with SpreadsheetApp (one empty tab). A key already set, as a Script Property or
// a _CONFIG row, is never replaced, even when its file is wrong: preview
// names it and a person decides.
//
// DATA BOUNDARY: part keys, setting keys, file types and counts in the log;
// the new file's ID goes only into its _CONFIG row. No student data.
// =============================================================================

const WT_TYPES = {
  form:   { mime: "application/vnd.google-apps.form",         word: "survey", keep: "Keep it blank, with email collection off and no linked response sheet." },
  slides: { mime: "application/vnd.google-apps.presentation", word: "deck",   keep: "Keep it blank (one empty title slide)." },
  sheet:  { mime: "application/vnd.google-apps.spreadsheet",  word: "sheet",  keep: "Keep it blank (one empty tab)." },
};

// [{ partKey, templateKey, type, lessonName }] for every part intake copies
// a template for, in PARTS.json order.
function workTemplateParts_() {
  const out = [];
  Object.keys(lessonPartsAll_()).forEach(function (lessonKey) {
    (lessonParts_(lessonKey) || []).forEach(function (a) {
      if (!workFileHasSnapshot_(a.workFileNow) || !a.workTemplateKey) return;
      out.push({
        partKey: a.key, templateKey: String(a.workTemplateKey), type: a.workFileNow,
        lessonName: String(a.unitName || a.key).split(" — Part ")[0],
      });
    });
  });
  return out;
}

// { ss, tab, props } read now: the Ledger's _CONFIG tab as it is, not the
// 10-minute cache (00's _readSharedConfig_), and the Script Properties.
function _wtConfigNow_() {
  const ss = SpreadsheetApp.openById(_resolveConfigValues_().values.CENTRAL_LEDGER_SS_ID);
  return { ss: ss, tab: _readConfigTab_(ss), props: PropertiesService.getScriptProperties().getProperties() };
}

// A part's template as configured: { where, id } (where: "Script Property",
// "_CONFIG" or "") and, when set, { state } of its file: OK, MISSING (no
// such file, or no access), TRASHED or WRONG_TYPE (with the type it is).
function _wtStatus_(part, live) {
  const fromProp = String(live.props[part.templateKey] || "").trim();
  const id = fromProp || String(live.tab[part.templateKey] || "").trim();
  if (!id) return { where: "", id: "", state: "UNSET" };
  const where = fromProp ? "Script Property" : "_CONFIG";
  let file;
  try { file = DriveApp.getFileById(id); } catch (e) { return { where: where, id: id, state: "MISSING" }; }
  if (file.isTrashed && file.isTrashed()) return { where: where, id: id, state: "TRASHED" };
  const mime = file.getMimeType();
  if (mime !== WT_TYPES[part.type].mime) return { where: where, id: id, state: "WRONG_TYPE", mime: mime };
  return { where: where, id: id, state: "OK" };
}

/**
 * Every Form, Slides and Sheet part and its template: set where, and whether
 * the file opens as the part's type. Changes nothing.
 * @returns {{ parts: number, ok: number, unset: number, problems: number, rows: Object[] }}
 */
function previewWorkTemplates() { return runRecorded_("previewWorkTemplates", previewWorkTemplatesRecorded_, this, arguments); }
function previewWorkTemplatesRecorded_() {
  const live = _wtConfigNow_();
  const rows = workTemplateParts_().map(function (p) {
    const s = _wtStatus_(p, live);
    return { partKey: p.partKey, templateKey: p.templateKey, type: p.type, where: s.where, state: s.state, mime: s.mime || "" };
  });
  const count = function (st) { return rows.filter(function (r) { return r.state === st; }).length; };
  const out = { parts: rows.length, ok: count("OK"), unset: count("UNSET"), problems: rows.length - count("OK") - count("UNSET"), rows: rows };
  Logger.log("Work templates: " + out.parts + " part(s); " + out.ok + " set and right, " + out.unset + " not set, " + out.problems + " set but wrong.");
  rows.forEach(function (r) {
    Logger.log("  " + r.partKey + " (" + r.type + ") " + r.templateKey + ": " +
      (r.state === "OK" ? "OK (" + r.where + ")" :
       r.state === "UNSET" ? "not set; makeMissingWorkTemplates() makes it" :
       r.state + (r.mime ? " (" + r.mime + ")" : "") + " in " + r.where + "; fix by hand (it is never replaced)"));
  });
  return out;
}

// A blank file of the part's type in the running account's Drive; its ID.
function _wtMakeBlank_(part) {
  const t = WT_TYPES[part.type];
  const title = part.lessonName + " — your " + t.word;
  const description = "CAS template for " + part.partKey + ". Blank on purpose: the rollout copies it for each student. " + t.keep;
  let id;
  if (part.type === "form") {
    const form = FormApp.create(title);
    form.setCollectEmail(false); // 4b's reader fails a form that collects emails
    id = form.getId();
  } else {
    id = (part.type === "slides" ? SlidesApp.create(title) : SpreadsheetApp.create(title)).getId();
  }
  DriveApp.getFileById(id).setDescription(description);
  return id;
}

/**
 * For each Form, Slides or Sheet part with no template set: makes the blank
 * file and adds its _CONFIG row. A set key is never replaced.
 * @returns {{ made: string[], skipped: number, failed: Object[] }}
 */
function makeMissingWorkTemplates() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error("Another run holds the script lock; try again in a minute.");
  try {
    const live = _wtConfigNow_();
    const made = [], failed = [];
    let skipped = 0;
    workTemplateParts_().forEach(function (p) {
      if (_wtStatus_(p, live).state !== "UNSET") { skipped++; return; }
      try {
        const id = _wtMakeBlank_(p);
        let sheet = live.ss.getSheetByName(CONFIG_TAB_NAME);
        if (!sheet) { sheet = live.ss.insertSheet(CONFIG_TAB_NAME); sheet.appendRow(["Key", "Value"]); }
        sheet.appendRow([p.templateKey, id]);
        live.tab[p.templateKey] = id; // a second part with the same key is now set
        made.push(p.templateKey);
      } catch (e) {
        failed.push({ templateKey: p.templateKey, reason: String(e && e.message || e).slice(0, 120) });
      }
    });
    if (made.length) {
      try { CacheService.getScriptCache().remove(SHARED_CONFIG_CACHE_PREFIX + live.ss.getId()); } catch (e) { /* the cache expires on its own */ }
    }
    Logger.log("Work templates: made " + made.length + (made.length ? " (" + made.join(", ") + ")" : "") +
      ", already set " + skipped + ", failed " + failed.length + ".");
    failed.forEach(function (f) { Logger.log("  FAILED " + f.templateKey + ": " + f.reason); });
    return { made: made, skipped: skipped, failed: failed };
  } finally {
    lock.releaseLock();
  }
}
