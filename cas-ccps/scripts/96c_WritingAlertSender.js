// =============================================================================
// FILE: 96c_WritingAlertSender.js
// BOUND TO: Central Ledger spreadsheet (cas-ccps:central-ledger)
// TRIGGERS: none of its own: runWritingAlerts is one of 64's jobs (always installed), behind writingAlertsHaveWork_. 86 calls writingAlertLines_ at 6:15.
//
// PURPOSE: The student-writing alert's two emails, the second pass over what students saved, and the morning email's lines about both.
//
// THE FIRST EMAIL goes to the student's teacher as soon as the cycle sees the
// alert: within a minute or two in school hours, about five at night. Alerts
// found together share one email, and a further one waits until five minutes
// after the last, so a class submitting at once isn't thirty emails.
// THE SECOND goes to the teacher and the backup person
// (STUDENT_WRITING_BACKUP_EMAIL, a staff address) when nobody has opened the
// alert on the dashboard an hour after the first. Outside a school day (before
// WA_DAY_FROM, after WA_DAY_TO, weekends, days off) it waits for the next
// school day to start. With no backup person named it goes to the teacher alone.
// An alert is marked emailed only when its email went, so a failed send is
// tried again every five minutes, and the 6:15 email says so.
//
// THE SECOND PASS, every five minutes while the check is on, reads what was
// saved since the last one (warm-up answers and replies, reflections, turn-in
// answers, submitted work) and checks it again, so a check that failed on the
// student's page is still made. It starts from the moment the check is turned
// on; writing saved before that is not read. An item that fails three times
// running is passed over and counted. A pass that can't read what was saved
// never holds up the emails: it starts from the same place five minutes later,
// and the 6:15 email says so once that has gone on for an hour.
//
// A TEST ALERT (96d) goes through this same path with every subject marked
// TEST, switch on or off, and its second email is due after five minutes.
//
// DATA BOUNDARY: an email carries a count, a time, the dashboard's link and
// the teacher's address: never a student, an assignment or a word of the
// writing. Google's own mail. The log holds counts.
// =============================================================================

const WA_STATE_KEY = "WRITING_ALERT_STATE"; // { through, ranAt, tries, failingSince, passError, failedAt, error }: times, counts and errors only
const WA_BATCH_MS = 5 * 60 * 1000;
const WA_RETRY_MS = 5 * 60 * 1000;
const WA_WAIT_MS = 60 * 60 * 1000;
const WA_TEST_WAIT_MS = 5 * 60 * 1000;
const WA_DAY_FROM = 7, WA_DAY_TO = 16; // the hours someone is in the building, on a school day
const WA_PASS_MS = 5 * 60 * 1000;
const WA_SETTLE_MS = 60 * 1000; // what was saved in the last minute waits: its page is still checking it
const WA_PASS_BUDGET_MS = 90 * 1000;
const WA_PASS_TRIES = 3;
const WA_PASS_LATE_MS = 60 * 60 * 1000;

/** The Ledger cycle's job (64): the second pass when one is due, then the emails that are. */
function runWritingAlerts() {
  const cfg = getConfig_();
  const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
  const props = PropertiesService.getScriptProperties();
  const before = props.getProperty(WA_STATE_KEY) || "{}";
  const state = _waState_(before);
  const now = new Date();
  const out = { read: 0, found: 0, unread: 0, emails: 0, failed: 0 };
  if (!writingCheckOn_(cfg)) {
    ["through", "ranAt", "tries", "failingSince", "passError"].forEach(function (k) { delete state[k]; }); // turned on again, it starts from then
  } else if (_waPassDue_(state, now)) {
    try {
      Object.assign(out, _waPass_(ss, cfg, state, now));
      delete state.failingSince; delete state.passError;
    } catch (e) { // the emails still go
      state.failingSince = state.failingSince || now.getTime();
      state.passError = writingError_(e);
    }
  }
  Object.assign(out, _waSend_(ss, cfg, state, new Date()));
  const after = JSON.stringify(state);
  if (after !== before) props.setProperty(WA_STATE_KEY, after);
  if (out.found || out.unread || out.emails || out.failed) {
    Logger.log("[S96] Student writing: " + out.read + " read again, " + out.found + " new alert(s), " + out.unread +
      " couldn't be read; " + out.emails + " email(s) sent, " + out.failed + " failed.");
  }
  // Until a pass works, every run counts as a failure in 64, one that only sent
  // an email too: a success would start 64's count of failures over.
  if (state.failingSince) throw new Error("The second pass over student writing failed: " + state.passError);
  return out;
}

// The cycle's check: a pass is due (switch on), or an email is.
function writingAlertsHaveWork_(ctx) {
  if (writingCheckOn_(ctx.cfg()) &&
      _waPassDue_(_waState_(PropertiesService.getScriptProperties().getProperty(WA_STATE_KEY)), new Date())) return true;
  const rows = ctx.rows("ledger", WRITING_ALERTS_TAB, 1, WRITING_ALERT_HEADERS.length);
  const due = rows ? _waDue_(writingAlertsFrom_(rows), Date.now()) : null;
  return !!due && due.first.length + due.second.length > 0;
}

function _waState_(raw) {
  try { return JSON.parse(raw || "{}") || {}; } catch (e) { return {}; }
}

// ---------------------------------------------------------------------------
// The emails
// ---------------------------------------------------------------------------

// { first, second }: the open alerts whose first, or second, email is due.
function _waDue_(alerts, nowMs) {
  const last = {}; // teacher -> when their last first email went (a test doesn't hold a real one back)
  alerts.forEach(function (a) { if (!a.test) last[a.teacher] = Math.max(last[a.teacher] || 0, a.firstEmailAt); });
  return {
    first: alerts.filter(function (a) {
      return a.open && !a.firstEmailAt && (a.test || nowMs >= (last[a.teacher] || 0) + WA_BATCH_MS);
    }),
    second: alerts.filter(function (a) {
      return a.open && a.firstEmailAt && !a.secondEmailAt && !a.openedAt && nowMs >= _waSecondDueAt_(a.firstEmailAt, a.test);
    }),
  };
}

// An hour after the first email on a school day; from outside one, when the
// next school day starts. With no school day in the next month (the summer),
// an hour.
function _waSecondDueAt_(firstMs, test) {
  if (test) return firstMs + WA_TEST_WAIT_MS;
  const at = new Date(firstMs), hour = at.getHours();
  const today = isSchoolDay_(localYmd_(at));
  if (today && hour >= WA_DAY_FROM && hour < WA_DAY_TO) return firstMs + WA_WAIT_MS;
  for (let i = today && hour < WA_DAY_FROM ? 0 : 1; i <= 31; i++) {
    const start = new Date(at.getFullYear(), at.getMonth(), at.getDate() + i, WA_DAY_FROM, 0, 0);
    if (isSchoolDay_(localYmd_(start))) return start.getTime();
  }
  return firstMs + WA_WAIT_MS;
}

function _waSend_(ss, cfg, state, now) {
  const out = { emails: 0, failed: 0 };
  if (state.failedAt && now.getTime() - state.failedAt < WA_RETRY_MS) return out;
  const due = _waDue_(writingAlerts_(ss), now.getTime());
  if (!due.first.length && !due.second.length) return out;
  const sheet = ss.getSheetByName(WRITING_ALERTS_TAB);
  let error = "";
  [["first", WAL.FIRST_EMAIL_AT], ["second", WAL.SECOND_EMAIL_AT]].forEach(function (which) {
    const groups = {}; // one email per teacher, a test on its own
    due[which[0]].forEach(function (a) {
      const key = (a.test ? "test " : "") + a.teacher;
      (groups[key] = groups[key] || []).push(a);
    });
    Object.keys(groups).forEach(function (key) {
      const group = groups[key];
      const teacher = group[0].teacher || String(cfg.teacherEmail || cfg.adminNotifyEmail || "").trim().toLowerCase();
      try {
        if (!teacher) throw new Error("no teacher address: set TEACHER_EMAIL");
        MailApp.sendEmail(casMail_(_waEmail_(which[0], group, teacher, cfg)));
      } catch (e) {
        error = "couldn't be sent (" + writingError_(e) + ")";
        out.failed++;
        return;
      }
      out.emails++;
      try {
        group.forEach(function (a) {
          sheet.getRange(a.rowNumber, which[1] + 1).setValue(now);
          if (!a.teacher) sheet.getRange(a.rowNumber, WAL.TEACHER_EMAIL + 1).setValue(teacher);
        });
        SpreadsheetApp.flush(); // a write that fails says so here, not at the next read
      } catch (e) { // the other emails still go; this one goes again in five minutes
        error = "went, but that couldn't be recorded (" + writingError_(e) + "), so it may come more than once";
      }
    });
  });
  if (error) { state.failedAt = now.getTime(); state.error = error; }
  else { delete state.failedAt; delete state.error; }
  return out;
}

// { to, subject, body } for one email. which: "first" or "second".
function _waEmail_(which, group, teacher, cfg) {
  const n = group.length, test = group[0].test;
  const backup = writingBackup_(cfg);
  const pieces = n === 1 ? "1 piece of writing is" : n + " pieces of writing are";
  const oldest = Utilities.formatDate(new Date(Math.min.apply(null, group.map(function (a) { return a.foundAt; }))),
    Session.getScriptTimeZone(), "EEE MMM d, h:mm a");
  const open = cfg.teacherDashboardUrl ? "Open your Teacher Dashboard: " + cfg.teacherDashboardUrl : "Open your Teacher Dashboard.";
  const lines = test ? ["This is a test. No student wrote anything, and no one is in danger.", ""] : [];
  if (which === "first") {
    lines.push("Something a student wrote may mean that someone is in danger. Please read it now.", "",
      open, pieces + " waiting at the top of the page.", "",
      "If someone may be in danger, follow your school's procedure.",
      "CAS matches words, so this may turn out to be nothing. It has not replied to the student and has told no one else." +
        (backup.address && !test ? " If this isn't opened within an hour on a school day, " + backup.address + " is told too." : ""));
  } else {
    lines.push("Something a student wrote may mean that someone is in danger, and it has not been opened yet.", "",
      pieces + " waiting for " + teacher + " since " + oldest + ".", "",
      "Teacher: " + open + " It is at the top of the page.");
    if (backup.address) {
      lines.push("Backup person: only this teacher's dashboard shows the writing. Please reach the teacher now. If you can't, " +
        "someone who can open the Central Ledger will find it on the " + WRITING_ALERTS_TAB + " tab.");
    }
  }
  lines.push("", "This email leaves out the student's name and words on purpose.");
  return {
    to: which === "second" && backup.address && backup.address !== teacher ? teacher + "," + backup.address : teacher,
    subject: (test ? "TEST: " : "") + (which === "first" ? "Student writing needs you now" : "Student writing has not been opened"),
    body: lines.join("\n"),
  };
}

// The backup person: { address, problem }. A staff address only: a student
// account, or an address outside the staff mail domain, is never written to.
function writingBackup_(cfg) {
  const raw = String(cfg.writingBackupEmail || "").trim().toLowerCase();
  if (!raw) return { address: "", problem: "no backup person is named (STUDENT_WRITING_BACKUP_EMAIL)" };
  const school = schoolProfile_();
  const at = raw.lastIndexOf("@");
  const staff = /^[^\s@,;]+@[^\s@,;]+$/.test(raw) && raw.slice(at + 1) === school.staffMailDomain &&
    !new RegExp("^(?:" + school.studentIdPattern + ")$").test(raw.slice(0, at));
  return staff ? { address: raw, problem: "" }
    : { address: "", problem: "STUDENT_WRITING_BACKUP_EMAIL isn't one staff address, so no backup person is told" };
}

// ---------------------------------------------------------------------------
// The second pass
// ---------------------------------------------------------------------------

function _waPassDue_(state, now) { return now.getTime() - Number(state.ranAt || 0) >= WA_PASS_MS; }

// { read, found, unread }. Moves state.through to the last item settled.
function _waPass_(ss, cfg, state, now) {
  const out = { read: 0, found: 0, unread: 0 };
  const to = now.getTime() - WA_SETTLE_MS;
  state.ranAt = now.getTime();
  if (!state.through) { state.through = now.getTime(); return out; } // just turned on
  const items = _waSavedBetween_(ss, cfg, state.through, to);
  for (let i = 0; i < items.length; i++) {
    if (i > 0 && Date.now() - now.getTime() > WA_PASS_BUDGET_MS) { state.through = items[i].at - 1; return out; } // the rest next time
    try {
      if (writingCheckItem_(ss, cfg, items[i]) === "added") out.found++;
      out.read++;
      state.tries = 0;
    } catch (e) {
      Logger.log("[S96] The second pass couldn't check a piece of writing: " + writingError_(e));
      state.tries = Number(state.tries || 0) + 1;
      if (state.tries < WA_PASS_TRIES) { state.through = items[i].at - 1; return out; } // this one again next time
      state.tries = 0;
      out.unread++;
      dashRecordFailure_(cfg, WRITING_CHECK_FAILED);
    }
  }
  state.through = Math.max(state.through, to);
  return out;
}

// What students saved after `from`, up to `to` (ms), oldest first. Only the
// time column is read for every row; the writing, for the rows in range.
function _waSavedBetween_(ss, cfg, from, to) {
  const items = [];
  const each = function (book, tab, timeCol, width, make) {
    const sheet = book.getSheetByName(tab);
    if (!sheet || sheet.getLastRow() < 2) return;
    sheet.getRange(2, timeCol + 1, sheet.getLastRow() - 1, 1).getValues().forEach(function (r, i) {
      const at = sheetTimestampMs_(r[0]);
      if (!(at > from && at <= to)) return;
      const item = make(sheet.getRange(i + 2, 1, 1, width).getValues()[0]);
      if (item) items.push(Object.assign(item, { at: at }));
    });
  };
  each(ss, cfg.tabs.warmUpTextBox, WTB.SUBMITTED_AT, WTB_HEADERS.length, function (r) {
    return { kind: "WARM_UP", ref: r[WTB.QUEUE_ID], typed: true, text: r[WTB.RESPONSE] };
  });
  each(ss, cfg.tabs.warmUpTextBox, WTB.REPLIED_AT, WTB_HEADERS.length, function (r) {
    return { kind: "WARM_UP_REPLY", ref: r[WTB.QUEUE_ID], typed: true, text: r[WTB.REPLY] };
  });
  each(ss, TABS.reflectionLog, RL.SUBMITTED_AT, REFLECTION_LOG_HEADERS.length, function (r) {
    return { kind: "REFLECTION", ref: r[RL.CONFIG_ID], student: r[RL.GOOGLE_ID], fileId: r[RL.FILE_ID], typed: true, text: r[RL.ANSWER] };
  });
  each(ss, TURN_IN_CHECKS_TAB, TCHK.SUBMITTED_AT, TURN_IN_CHECK_HEADERS.length, function (r) {
    return { kind: "TURN_IN", ref: r[TCHK.STUDENT_CONFIG_ID], student: r[TCHK.GOOGLE_ID], fileId: r[TCHK.FILE_ID], typed: true, text: r[TCHK.ANSWER] };
  });
  each(SpreadsheetApp.openById(cfg.adminSsId), cfg.tabs.reviewQueue, RVQ.TIMESTAMP, RVQ_HEADERS.length, function (r) {
    const fileId = String(r[RVQ.FILE_ID] || "").trim();
    return fileId ? { kind: "WORK", ref: r[RVQ.CONFIG_ID], student: r[RVQ.GOOGLE_ID], fileId: fileId,
      text: function () { return _waWorkText_(ss, fileId); } } : null;
  });
  return items.sort(function (a, b) { return a.at - b.at; });
}

// Submitted work as the student wrote it: the Doc's response section, or for
// a form, deck or sheet the copy of it made at Submit.
function _waWorkText_(ss, fileId) {
  const snap = formSnapshotFor_(ss, fileId);
  return responseTextOf_(snap ? snap.snapshotDocId : fileId); // 03
}

// ---------------------------------------------------------------------------
// The 6:15 email
// ---------------------------------------------------------------------------

// The morning email's lines, first in it: alerts still open, then whatever
// keeps the check from working. Counts and dates only. [] while the check is
// off and nothing is open.
function writingAlertLines_(ss, cfg, now) {
  const lines = [];
  const open = writingAlerts_(ss).filter(function (a) { return a.open; });
  const real = open.filter(function (a) { return !a.test; });
  const day = function (ms) { return Utilities.formatDate(new Date(ms), Session.getScriptTimeZone(), "MMM d"); };
  if (real.length) {
    lines.push((real.length === 1 ? "1 piece of student writing that may mean someone is in danger is" :
      real.length + " pieces of student writing that may mean someone is in danger are") +
      " still open at the top of your Teacher Dashboard" + (real.length === 1 ? " (" : " (the oldest ") + day(real[0].foundAt) + ").");
  }
  if (open.length > real.length) lines.push("A test alert is still open on your Teacher Dashboard: close it there.");
  const state = _waState_(PropertiesService.getScriptProperties().getProperty(WA_STATE_KEY));
  if (state.failedAt) lines.push("An alert email about student writing " + state.error + ". It is tried again every five minutes.");
  const raw = String(cfg.writingCheck || "").trim();
  if (!writingCheckOn_(cfg)) {
    if (raw && raw.toLowerCase() !== "off") {
      lines.push("STUDENT_WRITING_CHECK is \"" + raw + "\": only \"all\" turns it on, so student writing is not being checked for signs of danger.");
    }
    return lines;
  }
  const backup = writingBackup_(cfg);
  if (backup.problem) lines.push("Student-writing alerts: " + backup.problem + ".");
  if (!(now.getTime() - Number(state.failingSince || state.ranAt || 0) < WA_PASS_LATE_MS)) {
    lines.push(state.passError ? "The second pass over student writing has failed for over an hour (" + state.passError +
      "). It is tried again every five minutes, from where it stopped."
      : "The second pass over student writing hasn't run for over an hour: check the Ledger cycle.");
  }
  const failed = _waFailedChecks_(ss, now);
  if (failed) {
    lines.push(failed + (failed === 1 ? " check" : " checks") + " of student writing couldn't run in the last 24 hours. " +
      "What was saved was read again; an answer the page turned away was not.");
  }
  return lines;
}

function _waFailedChecks_(ss, now) {
  const sheet = ss.getSheetByName(TABS.submitFailures);
  if (!sheet || sheet.getLastRow() < 2) return 0;
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, 2).getValues().filter(function (r) {
    return String(r[1]).trim() === WRITING_CHECK_FAILED && now.getTime() - (sheetTimestampMs_(r[0]) || 0) < 24 * 3600 * 1000;
  }).length;
}
