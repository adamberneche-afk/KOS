// =============================================================================
// FILE: 93d_GuardrailsReport.js
// BOUND TO: Central Ledger spreadsheet (cas-ccps:central-ledger)
// TRIGGERS: none of its own. 34b's runQueueWatchdog() calls
//           guardrailsReportWeekly_() after the day's counts are written (93c):
//           it rewrites the Doc once a week, on Monday, or the first day after
//           that has a run. ⚙️ Admin Controls › 📄 Guardrails Report to Share
//           rewrites it now and links it.
//
// PURPOSE: The guardrails report an administrator can be shown without opening the Ledger: one Google Doc, counts only, rewritten in place each Monday.
//
// What it holds: the last GRR_WEEKS weeks of 93c's daily counts, one row a
// week, and the school year so far; what stood when the last day was counted
// (the AI's agreement with itself, the hold, what waits, what is paused);
// 93b's guardrails in words; and what the report can't tell. A count that
// couldn't be read shows as "not recorded", never as 0.
//
// THE DOC is made in the teacher folder (TEACHER_FOLDER_ID; My Drive without
// one), private to the teacher, its ID in the Script Property
// GUARDRAILS_REPORT_DOC_ID. The teacher shares it once, as Viewer; this file
// never changes who can open it.
//
// DATA BOUNDARY: reads GuardrailCounts (93c, counts only), the hold's
// threshold and whether the writing check is on. Writes counts and fixed
// text: no student, class, course, file or address, and not who changed a
// setting.
// =============================================================================

const GRR_TITLE = "CAS guardrails report";
const GRR_DOC_KEY = "GUARDRAILS_REPORT_DOC_ID";
const GRR_WEEK_KEY = "GUARDRAILS_REPORT_WEEK";
const GRR_WEEKS = 10;
const GRR_NOT_RECORDED = "not recorded";
// 93b's guardrails, as this report names them.
const GRR_NAMES = {
  "system-text-screen": "Screen for text posing as CAS",
  "warmup-shape-gate": "Warm-up check",
  "low-agreement-hold": "Hold on new feedback",
  "quote-check": "Quote check",
  "name-filter": "Name filter",
  "flow-pause": "Pause switches",
};
const GRR_STEPS = { 2: "feedback", 3: "warm-ups", 4: "warm-up scoring", 6: "turn-in check" };
const GRR_COLUMNS = ["Week of", "Days counted", "Text posing as CAS, found and replaced", "AI warm-ups refused",
  "Feedback stopped for quoting words not in the student’s work",
  "Days new feedback was held for the teacher", "Days an AI step was paused"];

// "YYYY-MM-DD" at noon, so no time zone moves the day.
function _grrNoon_(ymd) {
  const p = ymd.split("-").map(Number);
  return new Date(p[0], p[1] - 1, p[2], 12);
}

function _grrDate_(ymd, tz, format) { return Utilities.formatDate(_grrNoon_(ymd), tz, format || "MMM d"); }

function _grrDays_(n) { return n + (n === 1 ? " day" : " days"); }

// One stretch of days as the table's five numbers. `value` turns a cell into
// a number; a blank cell is a day the count couldn't be read.
function _grrCells_(days, col) {
  const cell = function (header, value) {
    const read = days.filter(function (x) { return String(x.r[col[header]]).trim() !== ""; });
    if (!read.length) return GRR_NOT_RECORDED;
    const sum = read.reduce(function (a, x) { return a + value(x.r[col[header]]); }, 0);
    const missing = days.length - read.length;
    return String(sum) + (missing ? " (" + _grrDays_(missing) + " " + GRR_NOT_RECORDED + ")" : "");
  };
  const pausedDays = days.filter(function (x) { return _grrSteps_(x.r[col.FlowsPaused]).length; });
  const steps = [];
  pausedDays.forEach(function (x) {
    _grrSteps_(x.r[col.FlowsPaused]).forEach(function (s) { if (steps.indexOf(s) === -1) steps.push(s); });
  });
  return [
    cell("ScreenFound", Number),
    cell("WarmUpsRefused", Number),
    cell("QuotesCaught", Number),
    cell("HoldOn", function (v) { return String(v).trim() === "yes" ? 1 : 0; }),
    !days.length ? GRR_NOT_RECORDED : pausedDays.length + (steps.length ? " (" + steps.join(", ") + ")" : ""),
  ];
}

// "2 3" -> ["feedback", "warm-ups"].
function _grrSteps_(value) {
  return String(value).split(/\s+/).map(function (n) { return GRR_STEPS[n]; }).filter(Boolean);
}

// The table's rows, newest week first, then the school year so far. A week
// with no count is there and says so. [] before the first count.
function guardrailsReportTable_(counts, now, tz) {
  const col = counts.col;
  const term = String(currentTerm_(now) || "");
  const year = counts.dated.filter(function (x) { return sameSchoolYearTerm_(String(x.r[col.Term]), term); });
  if (!year.length) return [];
  const weekOf = function (ymd) { return _ehWeekKey_(_grrNoon_(ymd).getTime()); };
  const first = weekOf(year[0].day);
  const yesterday = _gcDayBefore_(now, tz);
  const rows = [];
  let week = weekOf(yesterday);
  while (week >= first && rows.length < GRR_WEEKS) {
    const days = year.filter(function (x) { return weekOf(x.day) === week; });
    rows.push([_grrDate_(week, tz), days.length + " of 7"].concat(_grrCells_(days, col)));
    const monday = _grrNoon_(week);
    week = weekOf(ymd_(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() - 7, 12), tz));
  }
  rows.push(["School year, since " + _grrDate_(year[0].day, tz), String(year.length)].concat(_grrCells_(year, col)));
  return rows;
}

// What stood when the last day was counted.
function guardrailsReportNow_(latest) {
  const known = function (v) { return v === "" ? GRR_NOT_RECORDED : String(v); };
  const bar = Math.round(100 * consistencyThreshold_()) + "%";
  const agreed = latest.agreedPct === "" ? "nothing has been graded a second time yet."
    : latest.agreedPct + "% of " + latest.compared + " results matched when the AI graded the same made-up work again.";
  const hold = latest.holdOn === "yes" ? "New feedback is being held now."
    : latest.holdOn === "no" ? "New feedback is not being held now." : "Whether it is being held now is " + GRR_NOT_RECORDED + ".";
  const paused = _grrSteps_(latest.flowsPaused);
  return [
    "The AI’s agreement with itself: " + agreed + " Below " + bar + ", new feedback waits for the teacher to read and release it. " + hold,
    "Feedback waiting for the teacher to release: " + known(latest.heldWaiting) + ".",
    "Held feedback never sent because the student submitted a newer draft, to date: " + known(latest.superseded) + ".",
    "AI steps paused: " + (paused.length ? paused.join(", ") : "none") + ".",
  ];
}

// The Doc's lines (00c's keptDocWrite_).
function guardrailsReportLines_(ss, now, tz) {
  const counts = guardrailCountRows_(ss, now, tz);
  const table = guardrailsReportTable_(counts, now, tz);
  const latest = guardrailCountsSummary_(ss, now, tz).now;
  const lines = [{ text: GRR_TITLE, heading: 1 }];
  const add = function (text, extra) { lines.push(Object.assign({ text: text }, extra || {})); };

  add("What the safety checks around the AI did, week by week. Written " + Utilities.formatDate(now, tz, "MMMM d, yyyy") +
    (latest ? ", counting through " + _grrDate_(latest.day, tz, "MMMM d") : "") + ". CAS rewrites this page every Monday.");
  add("Counts only. There are no student names, work, scores or ID numbers here, and nothing is split by class or student.");

  add("What the checks did", { heading: 2 });
  if (table.length) {
    lines.push({ table: [GRR_COLUMNS].concat(table) });
    add("A zero means the check ran and found nothing. Where it says “" + GRR_NOT_RECORDED + "”, CAS has no count for those days. " +
      "Weeks without school are mostly zeros. A retry of the same text counts again.");
  } else {
    add("No counts yet this school year. CAS writes one row a day, the morning after.");
  }

  if (latest) {
    add("Where things stood at the end of " + _grrDate_(latest.day, tz, "MMMM d"), { heading: 2 });
    guardrailsReportNow_(latest).forEach(function (l) { add(l, { item: true }); });
  }

  add("What each check is for", { heading: 2 });
  lines.push({ table: [["Check", "What it does", "What it protects against"]].concat(GUARDRAILS.map(function (g) {
    return [GRR_NAMES[g.id] || g.name, g.does, g.protects];
  })) });

  add("What this report can’t tell you", { heading: 2 });
  add("Whether the AI’s feedback was right. These numbers count what the checks did. Judging the AI takes a teacher marking " +
    "the same work and comparing.", { item: true });
  add("Whether a student asked the AI for something in plain words. The screen looks for text that poses as CAS’s own.", { item: true });
  add(writingCheckOn_() ? "How many alerts the check for signs of a student in danger sent. It is on, and it isn’t counted here."
    : "Whether a student is in danger. CAS doesn’t check student work for that.", { item: true });
  add("Questions about these numbers go to the teacher who shared this page with you.");
  return lines;
}

// Rewrites the Doc (made on the first run). { url, created }.
function writeGuardrailsReport_(now, tz) {
  now = now ? new Date(now) : new Date();
  const props = PropertiesService.getScriptProperties();
  const lines = guardrailsReportLines_(SpreadsheetApp.openById(getConfig_().ledgerSsId), now, tz);
  const have = keptDocOpen_(props, GRR_DOC_KEY);
  const doc = have || keptDocCreate_(GRR_TITLE);
  if (!have) props.setProperty(GRR_DOC_KEY, doc.getId());
  keptDocWrite_(doc, lines);
  const url = doc.getUrl();
  doc.saveAndClose();
  props.setProperty(GRR_WEEK_KEY, _ehWeekKey_(_grrNoon_(ymd_(now, tz)).getTime()));
  return { url: url, created: !have };
}

// Once a week: true when the Doc was rewritten. A failed write is tried again the next day.
function guardrailsReportWeekly_(now, tz) {
  const week = _ehWeekKey_(_grrNoon_(ymd_(now, tz)).getTime());
  if (PropertiesService.getScriptProperties().getProperty(GRR_WEEK_KEY) === week) return false;
  writeGuardrailsReport_(now, tz);
  return true;
}

// ⚙️ Admin Controls › 📄 Guardrails Report to Share.
function showGuardrailsReport() {
  const res = writeGuardrailsReport_(new Date(), Session.getScriptTimeZone());
  Logger.log("[S93d] " + GRR_TITLE + (res.created ? " made and written." : " rewritten."));
  const html = "<style>body{font-family:sans-serif;font-size:14px;line-height:1.5}</style>" +
    '<p><a href="' + _casHtml_(res.url) + '" target="_blank">Open the ' + GRR_TITLE + "</a>. It is up to date as of now.</p>" +
    "<p>Only you can open it until you share it. To show it to an administrator, open it, press <b>Share</b>, and add them as a <b>Viewer</b>. " +
    "Share it once: CAS rewrites the same Doc every Monday.</p>" +
    "<p>It holds counts only: no student names, work, scores or ID numbers.</p>";
  SpreadsheetApp.getUi().showModalDialog(HtmlService.createHtmlOutput(html).setWidth(460).setHeight(260), "Guardrails report");
  return res;
}
