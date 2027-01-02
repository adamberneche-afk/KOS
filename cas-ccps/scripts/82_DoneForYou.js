// =============================================================================
// FILE: 82_DoneForYou.js
// BOUND TO: Teacher Dashboard (standalone web app, cas-ccps:teacher-dashboard)
// TRIGGERS: none.
//
// PURPOSE: The Teacher Dashboard's "done for you" line: the work the checkers did without the teacher, in the latest week with any.
//
// The Teacher Dashboard audit's 13A. Read from the Central Ledger's
// FlowMeasures tab, which 69b rewrites every night (one row per flow per
// week, Monday to Sunday): Applied for feedback (Flow 2), warm-ups (Flow 3)
// and turn-in answers (Flow 6), and Flow 2's median wait from submit. The
// line's markup and script are 82_DoneForYouLine.html, placed by 07's
// buildDashboardHtml_ (doneForYouLine).
//
// WHO CAN CALL: getDoneForYou checks _isAuthorizedTeacher_() first. Counts
// only; reads only.
// =============================================================================

// 69b's FM_FLOWS labels (69b is not in this project).
const DFY_FLOWS = { feedback: "Flow 2 evaluation", warmups: "Flow 3 warm-up", turnIns: "Flow 6 turn-in check" };

function getDoneForYou() {
  try {
    const cfg = getConfig_();
    if (!_isAuthorizedTeacher_(cfg)) return { success: false, error: "Not authorized." };
    const sheet = SpreadsheetApp.openById(cfg.ledgerSsId).getSheetByName("FlowMeasures");
    const rows = sheet && sheet.getLastRow() > 1 ? sheet.getDataRange().getValues() : [];
    return doneForYou_(rows, new Date());
  } catch (e) {
    Logger.log("[S82] getDoneForYou failed: " + e.message);
    return { success: false, error: "Not loaded." };
  }
}

// { success, week: "this" | "last" | "YYYY-MM-DD" | "", feedback, warmups,
// turnIns, medianMin } from FlowMeasures' rows (header first): the latest
// week, not after this one, in which any of the three was applied. Pure.
function doneForYou_(rows, now) {
  const out = { success: true, week: "", feedback: 0, warmups: 0, turnIns: 0, medianMin: null };
  if (!rows || rows.length < 2) return out;
  const h = rows[0].map(function (x) { return String(x).trim(); });
  const iWeek = h.indexOf("WeekOf"), iFlow = h.indexOf("Flow"), iApplied = h.indexOf("Applied"), iMed = h.indexOf("WaitMedianMin");
  if (iWeek === -1 || iFlow === -1 || iApplied === -1) return out;
  const weekOf = function (v) { return v instanceof Date ? ymd_(v, "America/New_York") : String(v).trim().slice(0, 10); };
  const thisWeek = _dfyMonday_(now);
  const byWeek = {};
  rows.slice(1).forEach(function (r) {
    const wk = weekOf(r[iWeek]);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(wk) || wk > thisWeek) return;
    const key = Object.keys(DFY_FLOWS).filter(function (k) { return DFY_FLOWS[k] === String(r[iFlow]).trim(); })[0];
    const n = Number(r[iApplied]);
    if (!key || isNaN(n) || n <= 0) return;
    const w = byWeek[wk] = byWeek[wk] || { feedback: 0, warmups: 0, turnIns: 0, medianMin: null };
    w[key] += n;
    if (key === "feedback" && iMed !== -1 && r[iMed] !== "" && !isNaN(Number(r[iMed]))) w.medianMin = Math.max(1, Math.round(Number(r[iMed])));
  });
  const weeks = Object.keys(byWeek).sort();
  if (!weeks.length) return out;
  const wk = weeks[weeks.length - 1];
  const lastWeek = _dfyMonday_(new Date(new Date(thisWeek + "T12:00:00").getTime() - 7 * 86400000));
  Object.assign(out, byWeek[wk]);
  out.week = wk === thisWeek ? "this" : wk === lastWeek ? "last" : wk;
  return out;
}

// The Monday of `d`'s week, "YYYY-MM-DD" (69's weeks run Monday to Sunday).
function _dfyMonday_(d) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0") + "-" + String(x.getDate()).padStart(2, "0");
}

// The line's markup and script (82_DoneForYouLine.html), for 07's page.
function doneForYouLineHtml_() {
  return renderPageTemplate_("82_DoneForYouLine", {});
}
