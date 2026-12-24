// =============================================================================
// FILE: 00g_HeaderMap.js
// BOUND TO: Central Ledger (cas-ccps:central-ledger), and each project that
//           reads a tab a person can rearrange.
// TRIGGERS: none.
//
// PURPOSE: Reads a tab's columns by their header names, never by position, and says which header is missing.
//
// WHY: a tab the teacher edits by hand (ClassSchedule, CanvasSectionMap,
// PeriodOverride) can gain a column or have two swapped; a read by position
// then takes the wrong column with no error (Resilience P1; SPRINTS_2027-01
// B.6). hdrMap_ matches headers without case or surrounding spaces and
// throws `<tab> is missing "<header>"` instead of falling back to a position.
// =============================================================================

// { key: index } for headerRow. spec: { key: "header" }, each required;
// optional: { key: "header" }, -1 when absent.
function hdrMap_(headerRow, spec, tab, optional) {
  const norm = function (h) { return String(h === undefined || h === null ? "" : h).trim().toLowerCase(); };
  const at = (headerRow || []).map(norm);
  const out = {};
  Object.keys(spec).forEach(function (k) {
    const i = at.indexOf(norm(spec[k]));
    if (i === -1) throw new Error(tab + " is missing \"" + spec[k] + "\"");
    out[k] = i;
  });
  Object.keys(optional || {}).forEach(function (k) { out[k] = at.indexOf(norm(optional[k])); });
  return out;
}

// A row as wide as the header, with each { key: value } at its column.
function hdrRow_(map, width, values) {
  const row = [];
  for (let i = 0; i < width; i++) row.push("");
  Object.keys(values).forEach(function (k) { if (map[k] >= 0) row[map[k]] = values[k]; });
  return row;
}

// ── ClassSchedule ───────────────────────────────────────────────────────────
// One row per class: the teacher picks them on the Teacher Dashboard
// (97_ClassSchedule.js). A blank or missing "active" means active.
const CLASS_SCHEDULE_HEADERS = ["teacher_email", "period", "day_type", "course_name", "active"];

function classScheduleCols_(headerRow) {
  return hdrMap_(headerRow, { teacher: "teacher_email", period: "period", dayType: "day_type", course: "course_name" },
    "ClassSchedule", { active: "active" });
}
