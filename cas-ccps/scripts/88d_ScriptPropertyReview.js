// =============================================================================
// FILE: 88d_ScriptPropertyReview.js
// BOUND TO: Central Ledger spreadsheet (cas-ccps:central-ledger)
// TRIGGERS: none (editor functions).
//
// PURPOSE: Which of the Ledger's Script Properties the code still uses, by family, and a clean-up of the ones nothing uses: the editor shows only 50 properties and can't edit past that.
//
// A property is in use when the code reads or writes its key
// (LEDGER_PROPERTY_KEYS_IN_CODE, generated into 88b from the setup guide's
// scanner, with every setting 00 resolves) or when it belongs to a family of
// keys the code builds at run time (PR_FAMILIES). A family the code no longer
// writes (PR_DEAD_FAMILIES: the old rubric and pacing caches) is not in use. Everything
// else is left from code that has since been removed.
//
// reviewScriptProperties() logs the counts and names the unused keys;
// deleteUnusedScriptProperties() deletes only those (never a key in use).
//
// DATA BOUNDARY: key names and counts, never a value. A family's keys are
// counted, not listed: M2_SHADOW_NOTIFIED_ keys hold a student's address.
// =============================================================================

// Keys the code builds at run time: [prefix or suffix, what they are].
const PR_FAMILIES = [
  { prefix: "M2_SHADOW_NOTIFIED_", what: "the warm-up shadow digest's sent marks, one per student and unit (25)" },
  { prefix: "COVERED_SO_FAR_DOC_ID_", what: "each course's Covered So Far doc (76)" },
  { prefix: "COVERED_SO_FAR_HASH_", what: "each course's Covered So Far content check (76)" },
  { suffix: "_LAST_RUN_ALERTED", what: "the nightly stages' late-run alerts (25)" },
  { re: WORK_TEMPLATE_KEY_RE, what: "a form, slides or sheet part's template ID (02; a _CONFIG row works too)" },
];
// Families nothing writes any more: safe to delete.
const PR_DEAD_FAMILIES = [
  { prefix: "M2_RUBRIC_", what: "the old rubric cache (its writer was removed; importCompetencyRubrics() also clears it)" },
  { prefix: "M2_PACING_UNIT_", what: "the old pacing guide cache, one per unit (31 caches it in CacheService now)" },
  { prefix: "M2_PACING_GUIDE_INDEX", what: "the old pacing guide cache's index" },
];

function _prFamily_(key, list) {
  for (let i = 0; i < list.length; i++) {
    const f = list[i];
    if ((f.prefix && key.indexOf(f.prefix) === 0) || (f.suffix && key.length > f.suffix.length &&
        key.slice(-f.suffix.length) === f.suffix) || (f.re && f.re.test(key))) return f;
  }
  return null;
}

// -> { total, used: [key], families: [{ what, count }], dead: [{ what, keys }], unused: [key],
//      movable: [key] (in use, and a _CONFIG row would do as well) }
function scriptPropertyReview_(keys) {
  const inCode = {};
  LEDGER_PROPERTY_KEYS_IN_CODE.concat(SHARED_CONFIG_KEYS, DASHBOARD_SETTING_KEYS).forEach(function (k) { inCode[k] = true; });
  const out = { total: keys.length, used: [], families: [], dead: [], unused: [], movable: [] };
  const fam = {}, dead = {};
  keys.slice().sort().forEach(function (k) {
    if (SHARED_CONFIG_KEYS.indexOf(k) !== -1 || WORK_TEMPLATE_KEY_RE.test(k)) out.movable.push(k);
    if (inCode[k]) { out.used.push(k); return; }
    const f = _prFamily_(k, PR_FAMILIES);
    if (f) { fam[f.what] = (fam[f.what] || 0) + 1; return; }
    const d = _prFamily_(k, PR_DEAD_FAMILIES);
    if (d) { (dead[d.what] = dead[d.what] || []).push(k); return; }
    out.unused.push(k);
  });
  out.families = Object.keys(fam).map(function (w) { return { what: w, count: fam[w] }; });
  out.dead = Object.keys(dead).map(function (w) { return { what: w, keys: dead[w] }; });
  return out;
}

// The review's log lines.
function scriptPropertyReviewLines_(r) {
  const lines = ["[Props] " + r.total + " Script Properties here; the editor shows 50."];
  lines.push("[Props] Used by the code by name: " + r.used.length + ".");
  r.families.forEach(function (f) { lines.push("[Props] In use, built at run time: " + f.count + ", " + f.what + "."); });
  const deadN = r.dead.reduce(function (n, d) { return n + d.keys.length; }, 0);
  r.dead.forEach(function (d) { lines.push("[Props] Not in use: " + d.keys.length + ", " + d.what + "."); });
  if (r.movable.length) {
    lines.push("[Props] In use, but a _CONFIG row (Key, Value) would do as well: " + r.movable.length + ": " +
      r.movable.join(", ") + ". Add the row with the same value, then delete the property; showConfigSources() says which one is read.");
  }
  lines.push("[Props] Not in use, left from removed code: " + r.unused.length + (r.unused.length ? ": " + r.unused.join(", ") : "") + ".");
  const gone = deadN + r.unused.length;
  lines.push(gone ? "[Props] deleteUnusedScriptProperties() deletes these " + gone + ", leaving " + (r.total - gone) + "."
    : "[Props] Nothing to delete.");
  return lines;
}

/** Editor: counts the Ledger's Script Properties by use, and names the unused ones. Changes nothing. */
function reviewScriptProperties() {
  requireScriptOwner_();
  const r = scriptPropertyReview_(Object.keys(PropertiesService.getScriptProperties().getProperties()));
  scriptPropertyReviewLines_(r).forEach(function (l) { Logger.log(l); });
  return r;
}

/** Editor: deletes the Script Properties nothing uses (the review's list), never one the code reads. */
function deleteUnusedScriptProperties() {
  requireScriptOwner_();
  const props = PropertiesService.getScriptProperties();
  const r = scriptPropertyReview_(Object.keys(props.getProperties()));
  const gone = r.unused.concat.apply(r.unused, r.dead.map(function (d) { return d.keys; }));
  gone.forEach(function (k) { props.deleteProperty(k); });
  Logger.log("[Props] Deleted " + gone.length + " unused Script Propert" + (gone.length === 1 ? "y" : "ies") +
    (r.unused.length ? " (" + r.unused.join(", ") + (gone.length > r.unused.length ? ", and the old cache" : "") + ")" : "") +
    "; " + (r.total - gone.length) + " left.");
  return gone.length;
}
