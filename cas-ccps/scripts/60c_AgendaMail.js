// =============================================================================
// FILE: 60c_AgendaMail.js
// BOUND TO: the teacher's Family Mail Sentinel sheet (cas-ccps:family-sentinel),
//           which already holds the Gmail scope; it writes the Central Ledger.
// TRIGGERS: runAgendaMail, every hour (installAgendaMailTrigger()).
//
// PURPOSE: Puts the announcements and altered bell days that arrive by email on the agenda slide.
//
// The teacher labels the mail that matters ("Agenda" by default,
// AGENDA_MAIL_LABEL), usually with Gmail filters for the front office, the
// district and Canvas's notification emails (Canvas itself can't be read
// without a developer key). Each labelled message is read once, then
// labelled "<label>/Read":
//   - its subject becomes an AgendaAnnouncements row (67) for every course,
//     posted with no review (the operator, 2026-12-05). A day it names
//     ("Thursday", "12/10", "Dec 10", "tomorrow") shows on that day and the
//     school day before; otherwise the next two school days. The teacher can
//     edit or delete the row.
//   - a 2-hour delay, early release or activity schedule on a named day
//     becomes a ScheduleProposals row. Nothing changes until the teacher
//     ticks "approve"; the next run adds the day to SCHEDULE_DAYS (00), which
//     the slide's bell schedule and the lesson's minutes follow.
//   - a weekly digest (a body with a "Week at A Glance" section, as the
//     principal's staff email has) is never posted: its subject says
//     nothing, and the rest is staff business. Each day line whose bell
//     differs from what 00 expects ("Thursday: A Bell" on a B day, "Friday:
//     Early Release @ Noon") becomes a proposal.
//   - a subject that is only a day ("TODAY") is not posted; its body can
//     still propose that day's bell (an "Activity Bell Schedule").
//   A proposal is made only when the day's schedule would change.
//
// DATA BOUNDARY: only labelled mail is read. Only the subject is posted (a
// body is read for a date and a bell change, never stored). Logs carry
// counts only.
// =============================================================================

const AM_LABEL_KEY = "AGENDA_MAIL_LABEL";
const AM_LABEL_DEFAULT = "Agenda";
const AM_READ_SUFFIX = "/Read";
const AM_TRIGGER_FN = "runAgendaMail";
const AM_MAX_PER_RUN = 50;
const AM_LOOKBACK_DAYS = 21;
const AM_TEXT_MAX = 140;
// The AgendaAnnouncements tab (67 reads the first four; "source" keeps a
// message from being posted twice).
const AM_ANNOUNCE_TAB = TABS.agendaAnnouncements;
const AM_ANNOUNCE_HEADERS = ["from", "to", "course", "text", "source"];
const AM_PROPOSALS_TAB = "ScheduleProposals";
const AM_PROPOSALS_HEADERS = ["date", "schedule", "email_subject", "approve", "status", "source"];
const AM_PROP = { DATE: 0, SCHEDULE: 1, SUBJECT: 2, APPROVE: 3, STATUS: 4, SOURCE: 5 };
// After this hour (school-day afternoon) an undated message starts on the
// next school day.
const AM_LATE_HOUR = 15;
const AM_BELL_PATTERNS = [
  ["DELAY", /\b(2|two)[- ]hour delay/i],
  ["EARLY_RELEASE", /\bearly (release|dismissal)\b/i],
  ["ACTIVITY", /\bactivity (schedule|bell|day schedule|period)\b/i],
];
// A digest's section heading, and the most of the body after it that is read.
const AM_WEEK_HEADING = /week at a glance/i;
const AM_WEEK_SPAN = 1500;
// A digest day line's bell letter ("A Bell", "B bell").
const AM_LETTER = /^\s*([A-Z])\s+bell\b/i;
const AM_MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const AM_WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const AM_DAY_ONLY = new RegExp("^(today|tomorrow|this morning|" + AM_WEEKDAYS.join("|") + ")[.!]*$", "i");

function runAgendaMail() {
  const cfg = getConfig_();
  const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
  const out = { applied: agendaApplyApprovedDays_(ss), read: 0, posted: 0, proposed: 0, failed: 0 };
  const label = String(PropertiesService.getScriptProperties().getProperty(AM_LABEL_KEY) || AM_LABEL_DEFAULT).trim();
  const readId = _amLabelId_(label + AM_READ_SUFFIX);
  const list = Gmail.Users.Messages.list("me", {
    q: "label:\"" + label + "\" -label:\"" + label + AM_READ_SUFFIX + "\" newer_than:" + AM_LOOKBACK_DAYS + "d",
    maxResults: AM_MAX_PER_RUN,
  }) || {};
  const seen = _amSources_(ss);
  (list.messages || []).forEach(function (ref) {
    try {
      const msg = _fmsReadMessage_(Gmail.Users.Messages.get("me", ref.id, { format: "full" }));
      const res = agendaMailRows_(msg, seen);
      if (res.announcement) { _amAppend_(ss, AM_ANNOUNCE_TAB, AM_ANNOUNCE_HEADERS, res.announcement); out.posted++; }
      res.proposals.forEach(function (p) { _amAppend_(ss, AM_PROPOSALS_TAB, AM_PROPOSALS_HEADERS, p); out.proposed++; });
      Gmail.Users.Threads.modify({ addLabelIds: [readId] }, "me", msg.threadId);
      out.read++;
    } catch (e) {
      out.failed++;
    }
  });
  Logger.log("[S60c] agenda mail: " + out.read + " read, " + out.posted + " posted, " + out.proposed +
    " bell day(s) proposed, " + out.applied + " approved day(s) applied" + (out.failed ? ", " + out.failed + " failed" : "") + ".");
  return out;
}

// { announcement: row|null, proposals: [row] } for one message read by 60's
// _fmsReadMessage_. `seen` holds sources already on the tabs.
function agendaMailRows_(msg, seen) {
  const source = "gmail:" + msg.id;
  const text = agendaMailText_(msg.subject);
  const tz = Session.getScriptTimeZone();
  const received = ymd_(new Date(msg.receivedAt), tz);
  const out = { announcement: null, proposals: [] };
  const propose = function (day, bell, key) {
    if (day >= received && bellScheduleFor_(day) !== bell && !seen[key]) out.proposals.push([day, bell, text, false, "PROPOSED", key]);
  };
  const week = agendaMailWeek_(msg.body, received);
  if (week) {
    week.forEach(function (w) { propose(w.day, w.schedule, "proposal:" + source + ":" + w.day); });
    return out;
  }
  const hour = Number(Utilities.formatDate(new Date(msg.receivedAt), tz, "HH"));
  const scan = msg.subject + "\n" + String(msg.body || "").slice(0, 2000);
  const day = agendaMailDate_(scan, received);
  const range = agendaMailRange_(day, received, hour);
  if (text && !AM_DAY_ONLY.test(text) && range && !seen[source]) out.announcement = [range.from, range.to, "all", text, source];
  const bell = agendaMailBell_(scan);
  if (bell && day) propose(day, bell, "proposal:" + source);
  return out;
}

// A digest's days: [{ day, schedule }] for each school day line of its "Week
// at A Glance" section, on or after the day it came; null when the body has
// no such section. The section ends at a day named twice. A line's schedule is a bell change it names, else its bell
// letter, else none (the line is skipped). Works on plain text and on an
// HTML body flattened to one line.
function agendaMailWeek_(body, receivedYmd) {
  const s = String(body || "");
  const at = s.search(AM_WEEK_HEADING);
  if (at < 0) return null;
  const sec = s.slice(at, at + AM_WEEK_SPAN).replace(/\*/g, "");
  const re = new RegExp("\\b(" + AM_WEEKDAYS.join("|") + ")\\s*:", "gi");
  const marks = [];
  let m;
  const named = {};
  while ((m = re.exec(sec)) && !named[m[1].toLowerCase()]) { // a week names each day once: a repeat is past the section
    named[m[1].toLowerCase()] = true;
    marks.push({ name: m[1].toLowerCase(), start: m.index, end: re.lastIndex });
  }
  const minutes = bellClassMinutes_();
  const out = [];
  marks.forEach(function (k, i) {
    let line = sec.slice(k.end, i + 1 < marks.length ? marks[i + 1].start : k.end + 160);
    const blank = line.search(/\n\s*\n/);
    if (blank >= 0) line = line.slice(0, blank);
    const letter = AM_LETTER.exec(line);
    const schedule = agendaMailBell_(line) || (letter && minutes[letter[1].toUpperCase()] ? letter[1].toUpperCase() : "");
    const day = agendaMailDate_(k.name, receivedYmd);
    if (schedule && day && isSchoolDay_(day)) out.push({ day: day, schedule: schedule });
  });
  return out;
}

// The subject as a line: reply and forward markers and bracketed tags gone.
function agendaMailText_(subject) {
  let s = String(subject || "").replace(/\s+/g, " ").trim();
  let before;
  do {
    before = s;
    s = s.replace(/^(re|fwd?|fw)\s*:\s*/i, "").replace(/^\[[^\]]{1,30}\]\s*/, "").trim();
  } while (s !== before);
  return s.length > AM_TEXT_MAX ? s.slice(0, AM_TEXT_MAX - 1).trim() + "…" : s;
}

// The day a message names ("yyyy-MM-dd"), or "": today, tomorrow, a weekday
// (its next one, today included), "12/10" or "12/10/26", "Dec 10" or
// "December 10" (this school year's).
function agendaMailDate_(text, receivedYmd) {
  const s = String(text || "");
  const p = receivedYmd.split("-").map(Number);
  const base = Date.UTC(p[0], p[1] - 1, p[2]);
  const ymd = function (ms) { return new Date(ms).toISOString().slice(0, 10); };
  const near = function (m, d) { // the month and day nearest the received day, within the school year
    let y = p[0];
    if (m - (p[1] - 1) > 6) y--; else if ((p[1] - 1) - m > 6) y++;
    return ymd(Date.UTC(y, m, d));
  };
  if (/\btoday\b|\bthis morning\b/i.test(s)) return receivedYmd;
  if (/\btomorrow\b/i.test(s)) return ymd(base + 86400000);
  let m = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/.exec(s);
  if (m && Number(m[1]) >= 1 && Number(m[1]) <= 12 && Number(m[2]) >= 1 && Number(m[2]) <= 31) {
    if (m[3]) { const y = Number(m[3]) < 100 ? 2000 + Number(m[3]) : Number(m[3]); return ymd(Date.UTC(y, Number(m[1]) - 1, Number(m[2]))); }
    return near(Number(m[1]) - 1, Number(m[2]));
  }
  m = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b/i.exec(s);
  if (m) return near(AM_MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()), Number(m[2]));
  m = new RegExp("\\b(" + AM_WEEKDAYS.join("|") + ")\\b", "i").exec(s);
  if (m) {
    const want = AM_WEEKDAYS.indexOf(m[1].toLowerCase());
    const have = new Date(base).getUTCDay();
    return ymd(base + ((want - have + 7) % 7) * 86400000);
  }
  return "";
}

// { from, to } on school days: a named day shows on it and the school day
// before (not before the message came); otherwise the next two school days,
// starting today when it came on a school day before AM_LATE_HOUR. null when
// no school day is near (the summer).
function agendaMailRange_(day, receivedYmd, hour) {
  if (day) {
    if (day < receivedYmd || !isSchoolDay_(day)) return null;
    const before = schoolDayBefore_(day);
    return { from: before && before >= receivedYmd ? before : receivedYmd, to: day };
  }
  const start = isSchoolDay_(receivedYmd) && hour < AM_LATE_HOUR ? receivedYmd : _amNextSchoolDay_(receivedYmd);
  if (!start) return null;
  return { from: start, to: _amNextSchoolDay_(start) || start };
}

// The bell schedule a message announces (a name in bellClassMinutes_()), or "".
function agendaMailBell_(text) {
  const minutes = bellClassMinutes_();
  for (let i = 0; i < AM_BELL_PATTERNS.length; i++) {
    if (AM_BELL_PATTERNS[i][1].test(String(text || "")) && minutes[AM_BELL_PATTERNS[i][0]]) return AM_BELL_PATTERNS[i][0];
  }
  return "";
}

// Each ticked, still PROPOSED row of ScheduleProposals added to SCHEDULE_DAYS
// and marked APPLIED. Returns how many.
function agendaApplyApprovedDays_(ss) {
  const sheet = ss.getSheetByName(AM_PROPOSALS_TAB);
  if (!sheet || sheet.getLastRow() < 2) return 0;
  const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, AM_PROPOSALS_HEADERS.length).getValues();
  const ready = [];
  rows.forEach(function (r, i) {
    const ticked = r[AM_PROP.APPROVE] === true || String(r[AM_PROP.APPROVE]).trim().toUpperCase() === "TRUE";
    const day = _schoolDateCell_(r[AM_PROP.DATE]);
    if (ticked && String(r[AM_PROP.STATUS]).trim() === "PROPOSED" && /^\d{4}-\d{2}-\d{2}$/.test(day)) {
      ready.push({ row: i + 2, day: day, schedule: String(r[AM_PROP.SCHEDULE]).trim().toUpperCase() });
    }
  });
  if (!ready.length) return 0;
  const days = bellScheduleDays_(freshConfigValues_().SCHEDULE_DAYS);
  ready.forEach(function (x) { if (bellClassMinutes_()[x.schedule]) days[x.day] = x.schedule; });
  setSharedConfigValue_("SCHEDULE_DAYS", Object.keys(days).sort().map(function (d) { return d + "=" + days[d]; }).join(","));
  ready.forEach(function (x) { sheet.getRange(x.row, AM_PROP.STATUS + 1).setValue(bellClassMinutes_()[x.schedule] ? "APPLIED" : "UNKNOWN SCHEDULE"); });
  return ready.filter(function (x) { return bellClassMinutes_()[x.schedule]; }).length;
}

function installAgendaMailTrigger() {
  const have = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === AM_TRIGGER_FN; });
  if (!have) ScriptApp.newTrigger(AM_TRIGGER_FN).timeBased().everyHours(1).create();
  Logger.log(have ? "The agenda mail trigger was already installed." :
    "Installed: agenda mail every hour. In Gmail, make the label \"" + AM_LABEL_DEFAULT + "\" and filters that apply it.");
  return !have;
}

// The school day after ymd, "" if none in the next 31 days.
function _amNextSchoolDay_(ymd) {
  const p = ymd.split("-").map(Number);
  for (let i = 1; i <= 31; i++) {
    const d = new Date(Date.UTC(p[0], p[1] - 1, p[2] + i)).toISOString().slice(0, 10);
    if (isSchoolDay_(d)) return d;
  }
  return "";
}

// The sources already on the two tabs: { "gmail:<id>": true, "proposal:gmail:<id>": true }.
function _amSources_(ss) {
  const seen = {};
  [[AM_ANNOUNCE_TAB, AM_ANNOUNCE_HEADERS], [AM_PROPOSALS_TAB, AM_PROPOSALS_HEADERS]].forEach(function (t) {
    const sheet = ss.getSheetByName(t[0]);
    if (!sheet || sheet.getLastRow() < 2) return;
    const col = t[1].indexOf("source") + 1;
    if (sheet.getLastColumn() < col) return;
    sheet.getRange(2, col, sheet.getLastRow() - 1, 1).getValues().forEach(function (r) { if (r[0]) seen[String(r[0])] = true; });
  });
  return seen;
}

// Appends a row, making the tab (or the header's missing columns) first.
function _amAppend_(ss, name, headers, row) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.setFrozenRows(1);
  } else if (sheet.getLastColumn() < headers.length) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  }
  sheet.appendRow(sheetSafeRow_(row));
}

// A Gmail label's ID, made if missing.
function _amLabelId_(name) {
  const found = ((Gmail.Users.Labels.list("me") || {}).labels || []).filter(function (l) { return l.name === name; })[0];
  return found ? found.id : Gmail.Users.Labels.create({ name: name, labelListVisibility: "labelShow", messageListVisibility: "show" }, "me").id;
}
