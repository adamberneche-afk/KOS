// =============================================================================
// FILE: 52e_CanvasPairing.js
// BOUND TO: Central Ledger (cas-ccps:central-ledger: 58's nightly "on
//   Canvas" check records pairs; 79's weekly cartridge reads them) and the
//   Teacher Dashboard (cas-ccps:teacher-dashboard: 65e's title pairing; the
//   lesson map's pairing, 55h).
// PURPOSE: Which Canvas assignment is each lesson's: pairs kept by Canvas's assignment ID, title matching only to propose one.
//
// A Canvas gradebook export names each assignment column "<title> (<Canvas
// ID>)" (00c's canvasExportAssignments_). A title changes when a teacher
// renames it; the ID doesn't. So a pair, once found, is kept by ID in the
// CanvasAssignments tab, one row per lesson, and used from then on.
//
// FINDING A PAIR. A lesson with no usable row is matched by title, strictly:
//   - a title must hold CANVAS_TITLE_MATCH of the lesson name's words;
//   - numbers count: "Part 1" is never "Part 2", nor L05 L06 (each title's
//     numbers; one set must hold the other's);
//   - one to one: the best pairs go first, and each Canvas assignment is
//     one lesson's at most;
//   - ranked by both ways' shares (the title's words in the lesson's too);
//   - no guess: when a second assignment (or a lesson that wants the same
//     one) ranks within CANVAS_TITLE_CLOSE, the lesson is UNSURE, and the
//     rollout log asks the teacher to pair it: in the Teacher Dashboard's
//     lesson map (55h), which writes the tab's row, or in the tab itself.
//
// THE TAB. LessonKey, Course, CanvasId, CanvasTitle (as last seen),
// PairedBy (AUTO or TEACHER), PairedAt, Note. The nightly rollout (58) adds
// an AUTO row for each pair it finds and keeps CanvasTitle current. A
// teacher fixes a pair by editing its row's CanvasId; PairedBy TEACHER keeps
// the row as it is even when its assignment leaves the export, where an
// AUTO row is replaced by the next title match.
//
//   canvasPairLessons_(lessons, assignments, recorded)  the pairing, pure
//   canvasCoursePairs_(course, assignments, recorded, keys)  one course's lessons
//   canvasPairingRead_(ss)                              { lessonKey: row }
//   canvasPairingRecord_(ss, course, pairs, now)        { added, changed }
//   canvasPairingSet_(ss, course, key, id, title, now)  the teacher's choice
//
// FERPA: lesson keys and Canvas assignment IDs and titles; no student data.
// =============================================================================

const CANVAS_PAIRING_TAB = "CanvasAssignments";
const CANVAS_PAIRING_HEADERS = ["LessonKey", "Course", "CanvasId", "CanvasTitle", "PairedBy", "PairedAt", "Note"];
const CANVAS_TITLE_MATCH = 0.6;
const CANVAS_TITLE_CLOSE = 0.15;

// The words that identify a lesson's name: three letters or more, no digits
// (numbers are compared on their own), without the filler every title shares.
function _canvasTitleWords_(s) {
  return String(s || "").toLowerCase().replace(/[’']/g, "").split(/[^a-z0-9]+/).filter(function (w) {
    return w.length >= 3 && !/\d/.test(w) &&
      ["the", "and", "for", "with", "lesson", "part", "cas", "your", "from"].indexOf(w) === -1;
  });
}

function _canvasTitleNumbers_(s) {
  return (String(s || "").match(/\d+/g) || []).map(Number);
}

// True when both titles have numbers and neither's numbers hold the
// other's: "L05 Pitch Part 1" and "Pitch (Part 1)" agree; "Part 1" and
// "Part 2" don't.
function _canvasNumbersClash_(a, b) {
  const x = _canvasTitleNumbers_(a), y = _canvasTitleNumbers_(b);
  if (!x.length || !y.length) return false;
  const holds = function (p, q) { return q.every(function (n) { return p.indexOf(n) !== -1; }); };
  return !holds(x, y) && !holds(y, x);
}

// The share of the lesson name's words in a Canvas title (0 to 1), 0 when
// their numbers clash.
function canvasTitleShare_(lessonName, title) {
  const want = _canvasTitleWords_(lessonName);
  if (!want.length || _canvasNumbersClash_(lessonName, title)) return 0;
  const have = _canvasTitleWords_(title);
  return want.filter(function (w) { return have.indexOf(w) !== -1; }).length / want.length;
}

// How alike a lesson and a title are, for ranking: the two shares (the
// lesson's words in the title, the title's in the lesson) averaged, so
// "Workshop" and "Workshop Review" rank apart for the title "Workshop
// Review" although both lessons' words are all in it.
function _canvasTitleRank_(lessonName, title) {
  return (canvasTitleShare_(lessonName, title) + canvasTitleShare_(title, lessonName)) / 2;
}

// lessons [{ key, name }], assignments [{ id, title }], recorded
// { key: { id } }. Returns { key: result } for every lesson:
//   { status: "PAIRED", how: "RECORDED" | "TITLE", id, title }
//   { status: "UNSURE", titles: [the close candidates' titles, each once],
//     choices: [{ id, title }, one per candidate assignment] }
//   { status: "NONE" }
// and lost: <id> when the lesson's recorded assignment isn't in the export
// (or another lesson's row already claims it).
function canvasPairLessons_(lessons, assignments, recorded) {
  recorded = recorded || {};
  assignments = assignments || [];
  const out = {}, byId = {}, taken = {};
  assignments.forEach(function (a) { byId[a.id] = a; });
  const open = [];
  (lessons || []).forEach(function (l) {
    const r = recorded[l.key];
    const id = r && String(r.id || "").trim();
    if (id && byId[id] && !taken[id]) {
      taken[id] = true;
      out[l.key] = { status: "PAIRED", how: "RECORDED", id: id, title: byId[id].title };
      return;
    }
    out[l.key] = { status: "NONE" };
    if (id) out[l.key].lost = id;
    open.push(l);
  });
  const cands = [];
  open.forEach(function (l) {
    assignments.forEach(function (a) {
      if (taken[a.id]) return;
      if (canvasTitleShare_(l.name, a.title) >= CANVAS_TITLE_MATCH) {
        cands.push({ key: l.key, a: a, s: _canvasTitleRank_(l.name, a.title) });
      }
    });
  });
  cands.sort(function (x, y) { return y.s - x.s; });
  const doneL = {}, doneA = {};
  const live = function (c) { return !doneL[c.key] && !doneA[c.a.id]; };
  // A lesson's best still-open candidate.
  const bestOf = function (key) {
    return cands.filter(function (c) { return c.key === key && live(c); })[0];
  };
  cands.forEach(function (c) {
    if (!live(c)) return;
    // Another assignment close behind for this lesson, or another lesson whose
    // own best is this assignment, close behind.
    const rivals = cands.filter(function (o) {
      if (o === c || !live(o) || o.s <= c.s - CANVAS_TITLE_CLOSE) return false;
      if (o.key === c.key) return true;
      return o.a.id === c.a.id && bestOf(o.key) === o;
    });
    if (rivals.length) {
      const group = [c].concat(rivals);
      group.forEach(function (g) {
        const r = out[g.key];
        r.status = "UNSURE";
        r.titles = r.titles || [];
        r.choices = r.choices || [];
        if (r.titles.indexOf(g.a.title) === -1) r.titles.push(g.a.title);
        if (!r.choices.some(function (x) { return x.id === g.a.id; })) r.choices.push({ id: g.a.id, title: g.a.title });
      });
      group.forEach(function (g) { doneL[g.key] = true; if (g.key !== c.key) doneA[g.a.id] = true; });
      doneA[c.a.id] = rivals.some(function (o) { return o.key !== c.key; });
      return;
    }
    doneL[c.key] = doneA[c.a.id] = true;
    const r = out[c.key];
    out[c.key] = { status: "PAIRED", how: "TITLE", id: c.a.id, title: c.a.title };
    if (r.lost) out[c.key].lost = r.lost;
  });
  return out;
}

// One course's lessons paired: all of them (55c's order), so another
// lesson's assignment is never taken for this one, and the keys asked about
// (a scheduled lesson), each by its unit name.
function canvasCoursePairs_(course, assignments, recorded, keys) {
  const all = lessonOrder_(course).slice();
  (keys || []).forEach(function (k) { if (all.indexOf(k) === -1) all.push(k); });
  const lessons = all.map(function (key) {
    const a = lessonGet_(key);
    return { key: key, name: a ? a.unitName : key };
  });
  return canvasPairLessons_(lessons, assignments, recorded);
}

// { lessonKey: { id, title, by, course, row } } from the tab ({} with no tab).
function canvasPairingRead_(ss) {
  const out = {};
  const sheet = ss.getSheetByName(CANVAS_PAIRING_TAB);
  if (!sheet || sheet.getLastRow() < 2) return out;
  sheet.getRange(2, 1, sheet.getLastRow() - 1, CANVAS_PAIRING_HEADERS.length).getValues().forEach(function (r, i) {
    const key = String(r[0]).trim();
    if (!key || out[key]) return;
    out[key] = { course: String(r[1]).trim(), id: String(r[2]).trim(), title: String(r[3]).trim(),
      by: String(r[4]).trim().toUpperCase() || "AUTO", row: i + 2 };
  });
  return out;
}

// Records one course's pairs: a new AUTO row for each title pair, an AUTO
// row re-pointed when its assignment left the export, and CanvasTitle kept
// current. A TEACHER row keeps its CanvasId.
function canvasPairingRecord_(ss, course, pairs, now) {
  const sheet = ensureTab_(ss, CANVAS_PAIRING_TAB, CANVAS_PAIRING_HEADERS);
  const rows = canvasPairingRead_(ss);
  const stamp = (now || new Date()).toISOString();
  const adds = [];
  let changed = 0;
  Object.keys(pairs || {}).forEach(function (key) {
    const p = pairs[key];
    if (p.status !== "PAIRED") return;
    const row = rows[key];
    if (!row) {
      adds.push([key, course, p.id, p.title, "AUTO", stamp, "matched by title"]);
      return;
    }
    if (p.how === "TITLE" && row.by === "TEACHER") return;
    if (row.id === p.id && row.title === p.title) return;
    const note = row.id === p.id ? "title changed in Canvas" : "matched by title; assignment " + row.id + " left the export";
    sheet.getRange(row.row, 3, 1, 5).setNumberFormat("@").setValues([[p.id, p.title, row.by, stamp, note]]);
    changed++;
  });
  if (adds.length) {
    sheet.getRange(sheet.getLastRow() + 1, 1, adds.length, CANVAS_PAIRING_HEADERS.length)
      .setNumberFormat("@").setValues(adds);
  }
  return { added: adds.length, changed: changed };
}

// The teacher's pair for one lesson: its row's CanvasId and CanvasTitle, a
// TEACHER row (kept as it is from then on), made when the lesson has none.
function canvasPairingSet_(ss, course, key, id, title, now) {
  const sheet = ensureTab_(ss, CANVAS_PAIRING_TAB, CANVAS_PAIRING_HEADERS);
  const row = canvasPairingRead_(ss)[key];
  const values = [key, course, String(id), title, "TEACHER", (now || new Date()).toISOString(), "chosen in the lesson map"];
  const at = row ? row.row : sheet.getLastRow() + 1;
  sheet.getRange(at, 1, 1, CANVAS_PAIRING_HEADERS.length).setNumberFormat("@").setValues([values]);
}
