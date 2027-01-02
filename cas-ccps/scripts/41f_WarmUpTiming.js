// =============================================================================
// FILE: 41f_WarmUpTiming.js
// BOUND TO: Central Ledger spreadsheet (cas-ccps:central-ledger)
// TRIGGERS: none. reportWarmUpTiming() from the editor.
//
// PURPOSE: Where each Flow 3 warm-up's time went: when it was first sent to Studio against its 6:15 deadline, when Studio answered, and which fallback gave the teacher's anchor instead.
//
// The 12-07 runs found every Flow 3 answer arriving after the 6:15 morning
// check (86), so students got the anchor. Two different faults look the same
// from there: the jobs are sent too late (the 3:30 build, 24, didn't run, so
// 86 built them at 6:15 and anchored them at once), or they are sent in time
// and Studio answers late or not at all (41's retries run out after about 90
// minutes, then the anchor). This tells them apart from what the sheets
// already hold: Flow3Input's send times and lesson dates, and
// WarmUpFlowReturn's answers and fallbacks (both kept 14 days).
// A job's deadline is 6:15 on its lesson date, the morning check's time.
//
// It also counts what Studio wrote back in the window, to tell the faults on
// its side apart: no Flow 3 row at all (Flow 3 isn't running), rows with an
// empty answer (RawOutput not bound to Ask Gemini's output), keys that match
// no warm-up sent, and the characters Studio put around the keys, which the
// harvest's flowKey_ removes (00c), by Unicode code only.
//
// DATA BOUNDARY: counts, minutes and character codes only; no queue ID,
// student or output.
// Fixtures and the canary, known by their queue IDs (69b), are left out.
// =============================================================================
const WT_DAYS = 14;

// Editor: logs and returns the tally.
function reportWarmUpTiming() { return runRecorded_("reportWarmUpTiming", reportWarmUpTimingRecorded_, this, arguments); }
function reportWarmUpTimingRecorded_() {
  requireScriptOwner_();
  const r = warmUpTiming_(SpreadsheetApp.openById(getConfig_().ledgerSsId), new Date(), WT_DAYS);
  r.lines.forEach(function (l) { Logger.log("[WT] " + l); });
  return r;
}

// "before" when `ms` is before 6:15 on lesson day `ymd`, else "after".
function _wtBeforeDeadline_(ms, ymd) {
  const tz = Session.getScriptTimeZone();
  const d = new Date(ms);
  const day = ymd_(d, tz);
  if (day !== ymd) return day < ymd;
  return Utilities.formatDate(d, tz, "HH:mm") < ("0" + MC_HOUR).slice(-2) + ":" + ("0" + MC_MINUTE).slice(-2);
}

function _wtMedian_(xs) {
  if (!xs.length) return null;
  const s = xs.slice().sort(function (a, b) { return a - b; });
  return s[Math.floor((s.length - 1) / 2)];
}

// { jobs, sent: { dayBefore, morning, late }, answered: { early, late },
//   listed (only in a several-job answer), never, waitMedianMin, anchors: { retries, morning, other }, lines }
function warmUpTiming_(ss, now, days) {
  const since = now.getTime() - days * 86400000;
  const tz = Session.getScriptTimeZone();
  const jobs = {};
  const inTab = ss.getSheetByName(WFB_INPUT_TABS[3]);
  if (inTab && inTab.getLastRow() > 1) {
    const col = function (h) { return WFB_FLOW3_HEADERS.indexOf(h); };
    inTab.getRange(2, 1, inTab.getLastRow() - 1, WFB_FLOW3_HEADERS.length).getValues().forEach(function (r) {
      const id = flowKey_(r[col("QueueID")]);
      const at = sheetTimestampMs_(r[col("Timestamp")]);
      if (!id || isNaN(at) || at < since || FM_SYNTHETIC_RE.test(id)) return;
      const ymd = wfbNormalizeDateIso_(r[col("LessonDate")]);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return;
      const j = jobs[id] || (jobs[id] = { ymd: ymd, sent: at });
      if (at < j.sent) j.sent = at;
    });
  }
  const studio = { rows: 0, empty: 0, unmatched: 0, noFlow: 0, chars: {}, noTime: 0, timeShape: "" };
  const retTab = ss.getSheetByName(TABS.warmUpFlowReturn);
  if (retTab && retTab.getLastRow() > 1) {
    retTab.getRange(2, 1, retTab.getLastRow() - 1, WFB_RETURN_HEADERS.length).getValues().forEach(function (r) {
      _wtStudioRow_(r, jobs, since, studio);
      // Read as the harvest reads it (41): Studio's QueueID cleaned by
      // flowKey_, since Studio adds quotes around it; a list of QueueIDs is
      // one answer for several warm-ups, which the harvest sets aside.
      if (Number(r[WFB_RET.FLOW] || 0) !== 3) return;
      const at = sheetTimestampMs_(r[WFB_RET.TIMESTAMP]);
      if (isNaN(at)) return;
      const many = flowKeyList_(r[WFB_RET.QUEUE_ID]);
      if (many.length) {
        many.forEach(function (k) {
          const lj = jobs[flowKey_(k)];
          if (lj && (lj.listed === undefined || at < lj.listed)) lj.listed = at;
        });
        return;
      }
      const j = jobs[flowKey_(r[WFB_RET.QUEUE_ID])];
      if (!j) return;
      const error = String(r[WFB_RET.ERROR] || "");
      if (String(r[WFB_RET.RAW_OUTPUT] || "").trim()) {
        if (j.answered === undefined || at < j.answered) j.answered = at;
      } else if (error.indexOf(WFB_ANCHOR_FALLBACK + ":") === 0 && j.anchor === undefined) {
        j.anchor = error.indexOf(MC_NO_RETURN_REASON) !== -1 ? "morning"
          : error.indexOf(WFB_NO_RETURN_REASON) !== -1 ? "retries" : "other";
        j.anchorAt = at;
      }
    });
  }

  const out = { jobs: 0, sent: { dayBefore: 0, morning: 0, late: 0 }, answered: { early: 0, late: 0 }, listed: 0, never: 0,
    waitMedianMin: null, anchors: { retries: 0, morning: 0, other: 0 }, anchorAfterSendMedianMin: null, lines: [] };
  const waits = [], anchorWaits = [];
  Object.keys(jobs).forEach(function (id) {
    const j = jobs[id];
    out.jobs++;
    const sentDay = ymd_(new Date(j.sent), tz);
    if (!_wtBeforeDeadline_(j.sent, j.ymd)) out.sent.late++;
    else if (sentDay < j.ymd) out.sent.dayBefore++;
    else out.sent.morning++;
    if (j.answered !== undefined) {
      out.answered[_wtBeforeDeadline_(j.answered, j.ymd) ? "early" : "late"]++;
      waits.push((j.answered - j.sent) / 60000);
    } else if (j.listed !== undefined) {
      out.listed++;
    } else {
      out.never++;
    }
    if (j.anchor) {
      out.anchors[j.anchor]++;
      anchorWaits.push((j.anchorAt - j.sent) / 60000);
    }
  });
  const m = _wtMedian_(waits), am = _wtMedian_(anchorWaits);
  out.waitMedianMin = m === null ? null : Math.round(m);
  out.anchorAfterSendMedianMin = am === null ? null : Math.round(am);

  out.lines.push("Flow 3, last " + days + " days: " + out.jobs + " warm-up(s) sent to Studio (deadline: 6:15 on the lesson day).");
  if (!out.jobs) {
    out.lines.push("None sent. If warm-ups went out, they never reached Studio: check that buildWarmUpFlowInputs runs (showSetupStatus()).");
    return out;
  }
  out.lines.push("First sent: " + out.sent.dayBefore + " the day before, " + out.sent.morning + " the same morning before 6:15, " +
    out.sent.late + " after 6:15.");
  out.lines.push("Studio answered: " + out.answered.early + " before 6:15, " + out.answered.late + " after; " +
    (out.listed ? out.listed + " only inside one answer for several warm-ups (set aside: Flow 3 bound a Full list in Studio); " : "") +
    out.never + " never. " + (out.waitMedianMin === null ? "No wait to measure." : "Median wait from first send: " + out.waitMedianMin + " min."));
  out.lines.push("Anchor given: " + out.anchors.retries + " after the retries ran out, " + out.anchors.morning +
    " by the 6:15 morning check, " + out.anchors.other + " for a bad answer" +
    (out.anchorAfterSendMedianMin === null ? "." : "; median " + out.anchorAfterSendMedianMin + " min after first send."));
  out.studio = studio;
  out.lines.push(_wtStudioLine_(studio));
  out.lines.push(_wtReading_(out));
  return out;
}

// Tallies one WarmUpFlowReturn row Studio wrote in the window (not the
// harvest's own anchor rows) into `s`.
function _wtStudioRow_(r, jobs, since, s) {
  const at = sheetTimestampMs_(r[WFB_RET.TIMESTAMP]);
  if (isNaN(at)) { s.noTime++; s.timeShape = _wtShape_(r[WFB_RET.TIMESTAMP]); return; }
  if (at < since) return;
  const flow = String(r[WFB_RET.FLOW]).trim();
  if (!/^\d+$/.test(flow)) { s.noFlow++; return; }
  if (Number(flow) !== 3) return;
  const raw = String(r[WFB_RET.RAW_OUTPUT] || "").trim();
  if (!raw && String(r[WFB_RET.ERROR] || "").indexOf(WFB_ANCHOR_FALLBACK + ":") === 0) return;
  s.rows++;
  if (!raw) s.empty++;
  const key = String(r[WFB_RET.QUEUE_ID]);
  key.split("").forEach(function (c) {
    if (/[A-Za-z0-9_-]/.test(c)) return;
    const code = _wtCode_(c);
    s.chars[code] = (s.chars[code] || 0) + 1;
  });
  if (!flowKeyList_(key).length && !jobs[flowKey_(key)]) s.unmatched++;
}

// How a cell that should hold a time is written, without what it says: each
// letter "a", each digit "9", anything unusual by its code.
function _wtShape_(value) {
  return String(value).slice(0, 60).replace(/[0-9]/g, "9").replace(/\p{L}/gu, "a")
    .replace(/[^a9 ,:.\/-]/g, function (c) { return "[" + _wtCode_(c) + "]"; }) || "blank";
}

function _wtCode_(c) { return "U+" + ("000" + c.charCodeAt(0).toString(16).toUpperCase()).slice(-4); }

function _wtStudioLine_(s) {
  const chars = Object.keys(s.chars).sort().map(function (c) { return c + " ×" + s.chars[c]; });
  return "Studio's Flow 3 rows: " + s.rows + "; " + s.empty + " with an empty answer; " + s.unmatched +
    " whose key matches no warm-up sent in these days" +
    (s.noFlow ? "; " + s.noFlow + " row(s) of any flow with no flow number" : "") +
    (chars.length ? ". Characters around the keys (removed when read): " + chars.join(", ") : "") +
    (s.noTime ? ". " + s.noTime + " row(s) of any flow or age left out, because their time can't be read; the last is written like this: " +
      s.timeShape : "") + ".";
}

// One plain sentence on what the numbers point at.
function _wtReading_(o) {
  if (o.sent.late * 2 >= o.jobs) {
    return "Most warm-ups reached Studio only after 6:15: the 3:30 build (24) isn't making them the day before. Check its trigger (showSetupStatus()).";
  }
  const answered = o.answered.early + o.answered.late;
  if (o.listed * 2 >= o.jobs) {
    return "Studio answers, but one answer for several warm-ups at a time, which can't be split among students: in Studio, put Flow 3's Ask Gemini and its write step inside a Repeat for each.";
  }
  const st = o.studio || { rows: 0, empty: 0, unmatched: 0 };
  if (o.never * 2 >= o.jobs && !st.rows && st.noTime) {
    return "Studio wrote rows, but their time can't be read, so this can't say when it answered. Give Claude Code the line above.";
  }
  if (o.never * 2 >= o.jobs && !st.rows) {
    return "Sent in time, but Studio answered fewer than half and wrote no Flow 3 row in these days: Flow 3 isn't running. " +
      "In Studio, check that it is on and its starter fires (its run history).";
  }
  if (o.never * 2 >= o.jobs && st.empty * 2 >= st.rows) {
    return "Sent in time, but Studio answered fewer than half: its rows arrive with an empty answer. " +
      "Bind the write step's RawOutput to Ask Gemini's output (checkFlowBinding()).";
  }
  if (o.never * 2 >= o.jobs && st.unmatched * 2 >= st.rows) {
    return "Sent in time, but Studio answered fewer than half: its answers carry keys that match no warm-up. " +
      "Bind the write step's QueueID to the trigger row's QueueID (checkFlowBinding()).";
  }
  if (o.never * 2 >= o.jobs) {
    return "Sent in time, but Studio answered fewer than half: check the Flow 3 run history in Studio (failed or skipped runs, its starter).";
  }
  if (o.answered.late > o.answered.early) {
    return "Sent in time, and Studio answers, but after 6:15 for most: Studio is slow (median " + o.waitMedianMin + " min).";
  }
  return answered ? "Most answers arrive before 6:15: timing is not the problem in this window." : "Nothing answered yet in this window.";
}
