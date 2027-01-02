// =============================================================================
// FILE: 41h_LateWarmUpCount.js
// BOUND TO: Central Ledger spreadsheet (cas-ccps:central-ledger)
// TRIGGERS: none. reportLateWarmUpZeros() from the editor.
//
// PURPOSE: How many warm-ups were sent after their lesson day and then scored 0 with no answer, and what those zeros could change, so the teacher can decide what to do about them.
//
// Studio's return used to be delivered whenever it came, so some warm-ups
// reached a student a day or more after the lesson they opened, and the
// nightly run scored the unanswered ones 0. 41g now ends such a warm-up
// before it is sent, so this counts the ones from before that.
//
// WHAT A 0 COSTS: nothing already earned. The grade is points earned up to the
// teacher's goal (80), so what a student lost is the chance at those points.
// Per marking period and course, the report says how many of these students
// are under the goal now, and how far full marks on these warm-ups would take
// them: 80's own tally, run on the scores as they are and again with those.
//
// A warm-up with no recorded sending time can't be judged and is counted
// apart. READ ONLY. One-off: delete this file once the zeros are dealt with.
//
// DATA BOUNDARY: counts, marking periods, course codes and dates. No name,
// email, queue ID or answer is logged or returned.
// =============================================================================

// Editor: logs and returns the counts.
function reportLateWarmUpZeros() { return runRecorded_("reportLateWarmUpZeros", reportLateWarmUpZerosRecorded_, this, arguments); }
function reportLateWarmUpZerosRecorded_() {
  requireScriptOwner_();
  const cfg = getConfig_(), ss = SpreadsheetApp.openById(cfg.ledgerSsId);
  const r = lateWarmUpZeros_(readWarmUpRegistryRows_(ss, cfg), lwzQueue_(ss, cfg), readWarmUpGoals_(ss), cfg.teacherEmail, new Date());
  r.lines.forEach(function (l) { Logger.log("[LWZ] " + l); });
  return r;
}

// { queue ID: { status, sent, answered } } from four columns of WarmUpQueue,
// since the snapshot columns between them are long.
function lwzQueue_(ss, cfg) {
  const sheet = ss.getSheetByName(cfg.tabs.warmUpQueue), out = {};
  if (!sheet || sheet.getLastRow() < 2) return out;
  const width = sheet.getLastColumn(), n = sheet.getLastRow() - 1;
  const col = function (c) { return c < width ? sheet.getRange(2, c + 1, n, 1).getValues() : null; };
  const status = col(WQ.STATUS), answer = col(WQ.RESPONSE_TEXT), sent = col(WQ.DELIVERED_AT);
  col(WQ.QUEUE_ID).forEach(function (r, i) {
    out[String(r[0] || "").trim()] = { status: String(status[i][0] || "").trim(), sent: sent ? cellYmd_(sent[i][0], "America/New_York") : "",
      answered: String(answer ? answer[i][0] : "").trim() !== "" };
  });
  return out;
}

// rows: WarmUpRegistry's. Returns { late, zeros, answered, changed, noScore,
// unknown, groups: [{ term, course, zeros, students, most, goal, below, reach,
// back, mostBack }], days: { "day|sent": n }, lines }.
function lateWarmUpZeros_(rows, queue, goals, teacherEmail, now) {
  const today = ymd_(now, "America/New_York"), year = _currentSchoolYear_(now), termOf = warmUpTermOf_();
  const teacher = String(teacherEmail || "").trim().toLowerCase();
  const out = { late: 0, zeros: 0, answered: 0, changed: 0, noScore: 0, unknown: 0, groups: [], days: {}, lines: [] };
  const dayOf = function (row) { return cellYmd_(row[WR_LESSON_DATE], "America/New_York"); };
  const mine = rows.filter(function (row) {
    const day = dayOf(row);
    return day && day < today && String(row[WR_TEACHER_EMAIL] || "").trim().toLowerCase() === teacher &&
      _schoolYearOfTerm_(String(row[WR_TERM] || "").trim() || termOf(day)) === year;
  });
  const full = mine.map(function (row) {
    const q = queue[String(row[WR_QUEUE_ID] || "").trim()], day = dayOf(row);
    const points = warmUpRowScore_(row[WR_TOTAL_SCORE], row[WR_EXTRA_CREDIT]).points;
    const zero = points === 0 && (!q || q.status === "INCOMPLETE");
    if (!q || !q.sent) { if (zero) out.unknown++; return row; }
    if (q.sent <= day) return row;
    out.late++;
    if (!zero) { out[points === null ? "noScore" : q.answered ? "answered" : "changed"]++; return row; }
    out.zeros++;
    out.days[day + "|" + q.sent] = (out.days[day + "|" + q.sent] || 0) + 1;
    const copy = row.slice();
    copy[WR_TOTAL_SCORE] = WUP_MAX;
    return copy;
  });

  // The same rows in the same order, so both tallies list the same totals.
  const asIs = warmUpPointsTally_(mine, { termOf: termOf }).totals, withFull = warmUpPointsTally_(full, { termOf: termOf }).totals;
  const groups = {};
  asIs.forEach(function (total, i) {
    Object.keys(total.terms).forEach(function (term) {
      const was = total.terms[term].earned, could = withFull[i].terms[term].earned;
      if (could === was) return;
      const goal = warmUpGoalFor_(goals, teacher, term).goal, zeros = (could - was) / WUP_MAX;
      const back = Math.min(could, goal) - Math.min(was, goal), key = term + "|" + total.course;
      const g = groups[key] || (groups[key] = { term: term, course: total.course, zeros: 0, students: 0, most: 0, goal: goal, below: 0, reach: 0, back: 0, mostBack: 0 });
      g.zeros += zeros;
      g.students++;
      g.most = Math.max(g.most, zeros);
      if (was < goal) g.below++;
      if (was < goal && could >= goal) g.reach++;
      g.back += back;
      g.mostBack = Math.max(g.mostBack, back);
    });
  });
  out.groups = Object.keys(groups).sort().map(function (k) { return groups[k]; });
  out.lines = lwzLines_(out);
  return out;
}

function lwzLines_(r) {
  const lines = ["Warm-ups sent after their lesson day, this school year: " + r.late + ". Scored 0 with no answer: " + r.zeros +
    ". Answered anyway: " + r.answered + ". Given a score by you: " + r.changed + ". No score, so no 0: " + r.noScore + "."];
  if (r.unknown) lines.push("Zeros with no sending time on record, so nobody can tell: " + r.unknown + ".");
  if (!r.zeros) return lines.concat("Nothing to put right.");
  r.groups.forEach(function (g) {
    lines.push(termLabel_(g.term) + ", " + (g.course || "no course recorded") + ". Zeros: " + g.zeros + ". Students: " + g.students +
      ". Most for one student: " + g.most + ".");
    lines.push("  Students under the goal of " + g.goal + " now: " + g.below + ". Would reach it with full marks on these: " + g.reach +
      ". Points the grades would gain: " + g.back + " in all, " + g.mostBack + " at most for one student.");
  });
  Object.keys(r.days).sort().forEach(function (k) {
    lines.push("  Lesson of " + k.split("|")[0] + ", sent " + k.split("|")[1] + ": " + r.days[k]);
  });
  return lines;
}
