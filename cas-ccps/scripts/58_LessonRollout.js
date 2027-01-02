// =============================================================================
// FILE: 58_LessonRollout.js
// BOUND TO: Central Ledger spreadsheet (cas-ccps:central-ledger)
// PURPOSE: The nightly lesson rollout: releases, seeds and enrolls each lesson's student docs on schedule.
//
// The nightly lesson rollout (archive/2026-27-Q1/meta/CAS_DESIGN_THREADS_2026-10-16.md, Thread
// C). A date in LessonSchedule used to do nothing by itself: the operator ran
// seedAssignments() and applyRosterEnrollment() (one Config ID at a time)
// from the editor. This runs each night and ties student docs to the
// schedule:
//
//   1. RELEASE. For the current lesson and one starting tomorrow, every doc
//      made ahead of time (Ledger status SCHEDULED) is shared with its
//      student as an editor and set ACTIVE, so it appears on the Student
//      Dashboard the night before the lesson.
//   1b. SHARE RETRY. Every ACTIVE Ledger row whose student share failed at
//      intake (Notes INTAKE_NOT_SHARED_NOTE, 00c) is shared again, whatever
//      its lesson; a success clears the note, a failure stays a PROBLEM row
//      until it works or the teacher shares it from Drive.
//      A student unenrolled from the course (52c's Unenrolled tab) is left
//      out of both, and of enrollment: their docs stay as they are.
//   2. SEED. Lessons starting within ROLLOUT_LEAD_DAYS (2) and the current
//      lesson go into the TeacherMatrix as LIVE (53's seedAssignments_).
//   3. ENROLL. Each of those lessons is enrolled from the Canvas exports
//      (52's enrollCanvasRoster_). A lesson that hasn't reached its release
//      night gets docs that aren't shared yet (SCHEDULED); the current lesson
//      and tomorrow's get shared ones, so a late joiner can start at once.
//      A part marked workType "form" or "slides" (Phase 4a/4c/4d) gets a copy of
//      its template file instead of a doc (02), made, shared and SCHEDULED
//      the same way, with its snapshot doc (its feedback page, Phase 4b)
//      shared beside it.
//   3b. LESSON DOC. With the rollout on for the course, each of those
//      lessons gets the teacher's lesson doc (66) once; later nights refresh
//      its Class status.
//   3c. AGENDA. With the rollout on, the next school day's agenda deck for
//      the course (67), made from the lesson doc's itinerary. A skip is an
//      AGENDA row with count 0 that says why (shadow mode, no class day).
//   5. COVERED SO FAR. Every run but a preview, whatever the mode: each
//      course's Covered So Far doc (76, plan L6), rewritten when its text
//      changed. Teacher-only, no student data; a failure is a PROBLEM row
//      and never stops the run.
//   6. RESHARING. Every run but a preview, whatever the mode, until it has
//      been through the Ledger once: turns off resharing on the work files
//      made before 68's shareWorkWithStudent_ did it as each is shared.
//
// HOLD. A lesson whose LessonSchedule release cell says HOLD (55) is left
// out of steps 1 to 3c: no student doc is made or shared for it, current or
// upcoming, and no teacher lesson doc or agenda is made for it, until the
// teacher clears the hold. Each run logs it as a HOLD row.
//
// SHADOW FIRST. ROLLOUT_AUTO_APPLY (Script Property or the Ledger's _CONFIG
// tab; blank/"off", one course code, or "all", like the pivot flags) decides
// per course whether the run acts or only logs what it would do. Off, it
// changes nothing, except that a dry-run enrollment adds newly seen Canvas
// sections to CanvasSectionMap, the same as previewRosterEnrollment(), and
// step 5's teacher-only Covered So Far docs are kept current and step 6 runs.
// It is also the kill switch.
//
// Every run writes counts to the RolloutLog tab, one row per course, lesson
// and step, all stamped with the run's start time, and a PROBLEM row for
// anything that needs the operator (a failed enrollment or share, a missing
// template, unmapped sections, a stale Canvas export). A step the time budget
// stopped is a CONTINUES row instead, its Count what is left: the next run
// picks it up, so it is not a problem. The CAS signal (34b, 34c) reports only
// what remains: rolloutDayStatus_ below. FERPA: counts and reason codes only;
// no student name, account, file ID or student ConfigID is ever written there
// or logged here.
//
// installLessonRolloutTrigger() runs it nightly at about 9 p.m.; on Fridays
// the same run builds the week's Canvas cartridges (79).
// previewLessonRollout() runs it once as a dry run from the editor.
//
// CATCHING UP (2026-10-29). A run makes about 20 docs before its time
// budget, so a lesson for a whole course took several nights: on 10-27 and
// 10-28 one 8175 lesson used every run and 8177's current lesson got no docs
// at all. Now:
//   - A run that stops short (the time budget, or a step not reached)
//     schedules runLessonRolloutCatchUp a few minutes later, and that one
//     does the same, until a run finishes or ROLLOUT_CATCHUP_MAX runs have
//     gone in a day (ROLLOUT_CATCHUP state in Script Properties).
//   - Enrollment shares the run's time: lessons released tonight first,
//     taking turns between courses, each given an equal share of what's
//     left, so one large lesson can't hold up another course's.
//   - Enrollment stops ROLLOUT_DOCS_RESERVE_MS early when the lesson docs
//     and agendas (3b, 3c) still have to run.
//   - ROLLOUT_BUSY_UNTIL keeps two runs (the nightly one, a catch-up, one
//     from the editor) from overlapping.
// =============================================================================

const ROLLOUT_LEAD_DAYS = 2;
const ROLLOUT_LOG_HEADERS = ["Timestamp", "Mode", "Course", "Lesson", "Step", "Count", "Detail"];
const ROLLOUT_TRIGGER_FN = "runLessonRollout";
// Under the 6-minute trigger limit, leaving time to write the log.
const ROLLOUT_TIME_BUDGET_MS = 4.5 * 60 * 1000;
const ROLLOUT_STALE_EXPORT_DAYS = 7;
const ROLLOUT_CATCHUP_FN = "runLessonRolloutCatchUp";
const ROLLOUT_CATCHUP_DELAY_MS = 3 * 60 * 1000;
const ROLLOUT_CATCHUP_MAX = 12;
const ROLLOUT_CATCHUP_PROP = "ROLLOUT_CATCHUP";
const ROLLOUT_BUSY_PROP = "ROLLOUT_BUSY_UNTIL";
const ROLLOUT_BUSY_MS = 6 * 60 * 1000;
const ROLLOUT_DOCS_RESERVE_MS = 60 * 1000;
// A step the time budget stopped (2026-11-08, plan L3): logged as CONTINUES,
// never PROBLEM. Rows logged before then said so as PROBLEM rows whose Detail
// matches ROLLOUT_UNFINISHED_RE; rolloutDayStatus_ reads those as CONTINUES.
const ROLLOUT_CONTINUES = "CONTINUES";
const ROLLOUT_UNFINISHED_RE = /time budget|not reached/;
// How many "Not on Canvas" lines the signal names before "n more" (2026-11-19).
const ROLLOUT_NOT_ON_CANVAS_SHOWN = 5;
// Rows further apart than this belong to different runs. A run's rows share
// its start time; catch-ups start at least ROLLOUT_CATCHUP_DELAY_MS after
// the run before ends.
const ROLLOUT_RUN_GAP_MS = 2 * 60 * 1000;

// Nightly trigger handler; also the one to run from the editor to catch up.
function runLessonRollout() {
  // Fridays, first (it is short; the rollout catches up if the night runs
  // long), the week's Canvas cartridges when ⚙ Settings has them on (79).
  try { weeklyCanvasCartridgeFriday_(new Date()); } catch (e) { Logger.log("[S58] The Friday Canvas cartridge failed: " + e.message); }
  return _lrRunAndCatchUp_({});
}

// ---------------------------------------------------------------------------
// A lesson's missing later parts (2026-11-17). The nightly run makes a
// lesson's parts only while the lesson is current or starting soon, so a part
// added to PARTS.json after the lesson went out (the Buyer's Product Pitch's
// Part 6, the Slides part, #417), or one whose template property wasn't set
// that week, was never made for anyone, and nothing unlocks a part that has
// no Ledger row. These make Parts 2 and up of one lesson, wherever it sits in
// the schedule, the way the nightly run does: the part seeded into the
// TeacherMatrix if missing, then each student in the course without a copy
// gets one, SCHEDULED and unshared. Each opens when unlockReadyParts (68)
// finds the part before it MET, run at the end of an apply. Part 1 is never
// made here: an old lesson's Part 1 would stay SCHEDULED for good.
//   previewLessonPartsCatchUp('8177-product-pitch-financial-analysis')
//   applyLessonPartsCatchUp('8177-product-pitch-financial-analysis')
// Logs counts and reason codes only (quiet enrollment): no account or name.
// ---------------------------------------------------------------------------
function previewLessonPartsCatchUp(lessonKey) { return runRecorded_("previewLessonPartsCatchUp", previewLessonPartsCatchUpRecorded_, this, arguments); }
function previewLessonPartsCatchUpRecorded_(lessonKey) {
  return lessonPartsCatchUp_({ lessonKey: lessonKey, apply: false });
}

function applyLessonPartsCatchUp(lessonKey) {
  return lessonPartsCatchUp_({ lessonKey: lessonKey, apply: true });
}

function lessonPartsCatchUp_(opts) {
  const apply = opts.apply === true;
  const key = String(opts.lessonKey || "").trim();
  const out = { lessonKey: key, apply: apply, seeded: [], parts: [], unlocked: 0, message: "" };
  const parts = lessonPartsOf_(key);
  if (!parts) {
    out.message = "\"" + key + "\" is not a lesson in parts (PARTS.json): nothing to make.";
    Logger.log("[S58] " + out.message);
    return out;
  }
  const cfg = getConfig_();
  const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
  if (!lessonUsesParts_(ss, key)) {
    out.message = "Students already have \"" + key + "\" whole: its parts are never made under them.";
    Logger.log("[S58] " + out.message);
    return out;
  }
  const later = parts.filter(function (p) { return p.n > 1; });
  // One time budget for all the parts (an Apps Script run stops at 6 min);
  // whatever it doesn't reach, the next run makes.
  const deadline = Date.now() + CRI_TIME_BUDGET_MS;
  const seed = seedAssignments_({ apply: apply, today: opts.today || new Date(), units: later.map(function (p) { return p.key; }) });
  out.seeded = seed.planned.map(function (p) { return p.configId; });
  later.forEach(function (p) {
    if (Date.now() > deadline) {
      out.parts.push({ n: p.n, configId: p.configId, made: 0, failed: 0, reasons: "", left: true,
        message: "not reached: time budget used; run it again" });
      Logger.log("[S58] Part " + p.n + " (" + p.configId + "): not reached (time budget used); run it again.");
      return;
    }
    const res = enrollCanvasRoster_({ apply: apply, assignmentConfigId: p.configId, deferShare: true, quiet: true,
      deadline: deadline });
    const made = apply ? res.enrolled : res.planned.length;
    const row = { n: p.n, configId: p.configId, made: made, failed: res.failed.length, left: !!res.timedOut,
      reasons: res.failed.length ? _lrReasonCounts_(res.failed) : "", message: res.message };
    out.parts.push(row);
    Logger.log("[S58] Part " + p.n + " (" + p.configId + "): " + (apply ? "made " : "would make ") + made +
      " locked cop" + (made === 1 ? "y" : "ies") + (row.failed ? "; failed " + row.failed + " (" + row.reasons + ")" : "") +
      (!made && !row.failed && res.message ? "; " + res.message : "") +
      (res.timedOut ? "; stopped at the time budget with " + (Number(res.left) || 0) + " left: run it again" : ""));
  });
  if (apply && out.parts.some(function (r) { return r.made > 0; })) {
    out.unlocked = unlockReadyParts().unlocked;
  }
  out.message = (apply ? "Made " : "Would make ") +
    out.parts.reduce(function (a, r) { return a + r.made; }, 0) + " locked part cop(ies) for " + key +
    (out.seeded.length ? "; " + (apply ? "seeded " : "would seed ") + out.seeded.length + " part(s) into the TeacherMatrix" : "") +
    (apply ? "; unlocked " + out.unlocked + " now (their part before is MET)" : "") +
    (out.parts.some(function (r) { return r.left; }) ? "; not finished: run it again." : ".");
  Logger.log("[S58] " + out.message);
  return out;
}

// The catch-up a run that stopped short scheduled. Removes its own one-off
// trigger, runs, and schedules the next if this one stops short too.
function runLessonRolloutCatchUp() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === ROLLOUT_CATCHUP_FN) ScriptApp.deleteTrigger(t);
  });
  return _lrRunAndCatchUp_({ catchUp: true });
}

function _lrRunAndCatchUp_(opts) {
  const props = PropertiesService.getScriptProperties();
  const now = Date.now();
  if (!claimRunSlot_(ROLLOUT_BUSY_PROP, ROLLOUT_BUSY_MS)) {
    Logger.log("[S58] A rollout run is still going; this one will catch up after it.");
    _lrScheduleCatchUp_(props, new Date(now));
    return { rows: [], problems: 0, busy: true };
  }
  let res;
  try {
    res = lessonRollout_(opts);
  } finally {
    props.deleteProperty(ROLLOUT_BUSY_PROP);
  }
  if (res.unfinished) _lrScheduleCatchUp_(props, new Date(now));
  else props.deleteProperty(ROLLOUT_CATCHUP_PROP);
  return res;
}

// One catch-up a few minutes out, at most ROLLOUT_CATCHUP_MAX a day.
function _lrScheduleCatchUp_(props, now) {
  const day = localYmd_(now);
  let state = {};
  try { state = JSON.parse(props.getProperty(ROLLOUT_CATCHUP_PROP) || "{}"); } catch (e) { state = {}; }
  const count = state.day === day ? Number(state.count) || 0 : 0;
  if (count >= ROLLOUT_CATCHUP_MAX) {
    Logger.log("[S58] Not scheduling another catch-up: " + count + " ran today. Tomorrow night's run continues.");
    return false;
  }
  if (ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === ROLLOUT_CATCHUP_FN; })) return false;
  ScriptApp.newTrigger(ROLLOUT_CATCHUP_FN).timeBased().after(ROLLOUT_CATCHUP_DELAY_MS).create();
  props.setProperty(ROLLOUT_CATCHUP_PROP, JSON.stringify({ day: day, count: count + 1 }));
  Logger.log("[S58] The run stopped short; catch-up " + (count + 1) + " of at most " + ROLLOUT_CATCHUP_MAX +
    " today in about " + Math.round(ROLLOUT_CATCHUP_DELAY_MS / 60000) + " minutes.");
  return true;
}

// Editor: what tonight's run would do, acting on nothing.
function previewLessonRollout() { return runRecorded_("previewLessonRollout", previewLessonRolloutRecorded_, this, arguments); }
function previewLessonRolloutRecorded_() {
  return lessonRollout_({ forceShadow: true });
}

/**
 * @param {{today?: Date, forceShadow?: boolean}} opts
 * @returns {{rows: Array[], problems: number}} the RolloutLog rows written
 */
function lessonRollout_(opts) {
  opts = opts || {};
  const started = Date.now();
  const deadline = started + ROLLOUT_TIME_BUDGET_MS;
  const now = opts.today || new Date();
  const cfg = getConfig_();
  const ss = SpreadsheetApp.openById(cfg.ledgerSsId);
  const rows = [];
  // Every row of a run carries the run's start time, so the run can be told
  // apart from the next (rolloutDayStatus_).
  const runAt = new Date(started);
  const log = function (mode, course, lesson, step, count, detail) {
    rows.push([runAt, mode, course, lesson, step, count, detail || ""]);
  };

  const plan = _lrPlan_(now);
  const modes = {};
  Object.keys(plan).forEach(function (course) {
    modes[course] = !opts.forceShadow && pivotFlagFor_("ROLLOUT_AUTO_APPLY", course) ? "APPLY" : "SHADOW";
  });
  Object.keys(plan).forEach(function (course) {
    plan[course].held.forEach(function (l) {
      log(modes[course], course, lessonConfigId_(l.key), "HOLD", 0, "held in LessonSchedule: no student docs, lesson doc or agenda");
    });
  });
  // A lesson in parts (68): its parts, unless students already have it whole.
  Object.keys(plan).forEach(function (course) {
    plan[course].lessons.forEach(function (l) {
      l.parts = lessonUsesParts_(ss, l.key) ? lessonPartsOf_(l.key) : null;
    });
  });

  // 1. Release first: it is the step a class is waiting on.
  try {
    const release = _lrRelease_(ss, cfg, plan, modes, deadline);
    Object.keys(release).forEach(function (lesson) {
      const r = release[lesson];
      log(r.mode, r.course, lesson, "RELEASE", r.count, r.mode === "APPLY" ? "shared and opened" : "would share and open");
      if (r.failed) log(r.mode, r.course, lesson, "PROBLEM", r.failed, "doc(s) could not be shared; still SCHEDULED");
      if (r.left) {
        log(r.mode, r.course, lesson, ROLLOUT_CONTINUES, r.left,
          "release stopped at the time budget: " + r.left + " doc(s) left to share; the next run continues");
      }
    });
  } catch (e) {
    log("-", "-", "-", "PROBLEM", 0, "release failed: " + e.message);
  }
  try {
    _lrRetryShares_(ss, cfg, opts.forceShadow === true, deadline, log);
  } catch (e) {
    log("-", "-", "-", "PROBLEM", 0, "share retry failed: " + e.message);
  }

  // 2. Seed every lesson in the window that isn't in the TeacherMatrix yet.
  // A lesson in parts (68) seeds each part instead.
  const keys = [];
  Object.keys(plan).forEach(function (course) {
    plan[course].lessons.forEach(function (l) {
      (l.parts ? l.parts.map(function (p) { return p.key; }) : [l.key]).forEach(function (k) { keys.push(k); });
    });
  });
  const seeded = {};
  ["APPLY", "SHADOW"].forEach(function (mode) {
    const mine = keys.filter(function (k) { return modes[_lrCourseOfKey_(k)] === mode; });
    if (!mine.length) return;
    try {
      const res = seedAssignments_({ apply: mode === "APPLY", today: now, units: mine });
      res.planned.forEach(function (p) {
        seeded[p.configId] = mode === "APPLY";
        log(mode, _lrCourseOfConfigId_(p.configId), p.configId, "SEED", 1,
          mode === "APPLY" ? "added to the TeacherMatrix as LIVE" : "would add to the TeacherMatrix as LIVE");
      });
    } catch (e) {
      log(mode, "-", "-", "PROBLEM", 0, "seeding failed: " + e.message);
    }
  });

  // 3. Enroll each lesson in the window, in the order _lrEnrollOrder_ gives
  // (tonight's releases first, the courses taking turns), each with an equal
  // share of the time left. With lesson docs or agendas still to make, the
  // last ROLLOUT_DOCS_RESERVE_MS is kept for them.
  const docsAfter = Object.keys(plan).some(function (c) { return modes[c] === "APPLY"; });
  const enrollDeadline = docsAfter ? deadline - ROLLOUT_DOCS_RESERVE_MS : deadline;
  const order = _lrEnrollOrder_(plan);
  order.forEach(function (l, i) {
    const course = l.course;
    const mode = modes[course];
    const lesson = lessonConfigId_(l.key);
    if (Date.now() > enrollDeadline) {
      log(mode, course, lesson, ROLLOUT_CONTINUES, 0, "enrollment not reached: time budget used; the next run continues");
      return;
    }
    const share = Date.now() + Math.floor((enrollDeadline - Date.now()) / (order.length - i));
    if (mode === "SHADOW" && seeded[lesson] === false) {
      log(mode, course, lesson, "ENROLL", 0, "not checked: the lesson isn't seeded yet (it would be tonight)");
      return;
    }
    try {
      const res = enrollCanvasRoster_({
        apply: mode === "APPLY", assignmentConfigId: lesson,
        deferShare: !l.releaseNow, deadline: share, quiet: true,
      });
      const n = mode === "APPLY" ? res.enrolled : res.planned.length;
      log(mode, course, lesson, "ENROLL", n, _lrEnrollDetail_(res, mode, l.releaseNow));
      if (res.failed.length) {
        log(mode, course, lesson, "PROBLEM", res.failed.length, "enrollment failed: " + _lrReasonCounts_(res.failed));
      }
      if (res.shareFailed) {
        log(mode, course, lesson, "PROBLEM", res.shareFailed,
          "doc(s) made but not shared with the student; the next run retries (the Ledger row's Notes says which)");
      }
      if (res.timedOut) {
        const left = Number(res.left) || 0;
        log(mode, course, lesson, ROLLOUT_CONTINUES, left,
          "enrollment stopped at the time budget: " + left + " student doc(s) left to make; the next run continues");
      }
      if (res.unmappedSections.length) {
        log(mode, course, lesson, "PROBLEM", res.unmappedSections.length,
          "Canvas section(s) with no period in CanvasSectionMap");
      }
      if (!res.planned.length && !res.enrolled && res.message.indexOf("No LIVE assignment") === 0) {
        log(mode, course, lesson, "PROBLEM", 0, "no LIVE assignment for this lesson");
      }
    } catch (e) {
      log(mode, course, lesson, "PROBLEM", 0, "enrollment failed: " + e.message);
    }
  });

  // 3b. The teacher's lesson doc (66), once per lesson; a later night only
  // refreshes its Class status. For courses the rollout acts for; a held
  // lesson gets none.
  Object.keys(plan).forEach(function (course) {
    if (modes[course] !== "APPLY") return;
    plan[course].lessons.forEach(function (l) {
      const lesson = lessonConfigId_(l.key);
      if (Date.now() > deadline) {
        log("APPLY", course, lesson, ROLLOUT_CONTINUES, 0, "lesson doc not reached: time budget used; the next run continues");
        return;
      }
      try {
        const res = makeOrRefreshLessonDoc_(l.key, { today: now });
        if (res.success) log("APPLY", course, lesson, "LESSON_DOC", 1, res.created ? "lesson doc made" : "class status refreshed");
        else log("APPLY", course, lesson, "PROBLEM", 0, "lesson doc: " + res.error);
      } catch (e) {
        log("APPLY", course, lesson, "PROBLEM", 0, "lesson doc failed: " + e.message);
      }
    });
  });

  // 3c. The next school day's agenda slide (67), per course with it on. One
  // slide holds every course that meets that day (2026-11-19), so a day
  // already made this run isn't made again for the next course.
  // A skip is logged too (2026-11-30: a week of agendas went missing with
  // nothing in RolloutLog to say why); 86's morning check makes a missing one.
  const agendaDone = {};
  const applying = Object.keys(plan).filter(function (course) { return modes[course] === "APPLY"; });
  if (Object.keys(plan).length && !applying.length) {
    log("SHADOW", "all", "-", "AGENDA", 0, "no agenda made: every course's rollout is in shadow mode " +
      "(⚙ Settings › Nightly lesson rollout); the 6:15 morning check makes today's");
  }
  Object.keys(plan).forEach(function (course) {
    if (modes[course] !== "APPLY") return;
    if (Date.now() > deadline) {
      log("APPLY", course, "-", ROLLOUT_CONTINUES, 0,
        "agenda not reached: time budget used; the next run continues, or make it from 📅 Lessons");
      return;
    }
    try {
      const day = nextAgendaDay_(course, localYmd_(now));
      if (!day) {
        log("APPLY", course, "-", "AGENDA", 0, "no agenda made: no class day for this course in the next 14 days " +
          "(LessonSchedule, ClassSchedule and NoSchoolDays) whose lesson isn't on hold");
        return;
      }
      if (agendaDone[day]) {
        log("APPLY", course, "-", "AGENDA", 1, "on the agenda for " + day + " with " + agendaDone[day]);
        return;
      }
      const res = makeAgendaDeck_(course, day);
      if (res.success) agendaDone[day] = course;
      if (res.success) log("APPLY", course, "-", "AGENDA", 1, (res.created ? "agenda made for " : "agenda remade for ") + day);
      else log("APPLY", course, "-", "PROBLEM", 0, "agenda for " + day + ": " + res.error);
    } catch (e) {
      log("APPLY", course, "-", "PROBLEM", 0, "agenda failed: " + e.message);
    }
  });

  // 4. A stale Canvas export misses late joiners and section changes.
  // Checked by the nightly run only, not each catch-up: once a day is enough
  // to say it (plan L3). The lesson map (55f) is rewritten after it, from
  // the same exports and the pairs the check just recorded.
  if (!opts.catchUp) {
    _lrCheckExports_(cfg, now, log, plan, modes);
    logDataAxiomsSummary_(ss); // 92: report only
    try { lessonMapWrite_(ss, now); } catch (e) {
      log("-", "-", "-", "PROBLEM", 0, "the LessonMap tab wasn't rewritten: " + e.message);
    }
  }

  if (!rows.length) log("-", "-", "-", "IDLE", 0, "no lesson starts within " + ROLLOUT_LEAD_DAYS + " days and none is current");

  // 5. Each course's Covered So Far doc (76, plan L6), for the course
  // notebooks: rewritten when a lesson started or its text changed. Never a
  // preview's, and it can never stop the rollout.
  if (!opts.forceShadow) _lrCoveredSoFar_(now, deadline, log);
  // 6. Older work files, in the time that's left.
  if (!opts.forceShadow) {
    try { _lrStopResharing_(ss, cfg, deadline, log); } catch (e) {
      log("-", "-", "-", "PROBLEM", 0, "resharing step failed: " + e.message);
    }
  }
  _lrWriteLog_(ss, rows);
  const problems = rows.filter(function (r) { return r[4] === "PROBLEM"; }).length;
  // A dry run never needs a catch-up.
  const unfinished = !opts.forceShadow && rows.some(function (r) {
    return r[4] === ROLLOUT_CONTINUES && r[1] === "APPLY";
  });
  Logger.log("[S58] Lesson rollout: " + rows.length + " log row(s), " + problems + " problem(s)" +
    (unfinished ? "; stopped short" : "") + ". See " + TABS.rolloutLog + ".");
  return { rows: rows, problems: problems, unfinished: unfinished };
}

// Step 4: the newest Canvas export's age, as a PROBLEM row when it is stale.
// Then (2026-11-19, the operator: lessons opened before they were posted on
// Canvas) each lesson that is open or opens within ROLLOUT_LEAD_DAYS is looked
// for among its course's newest export's assignment columns, by its pair in
// the CanvasAssignments tab or else by title (52e), and each new pair is
// recorded there. One without a Canvas assignment, or one whose title match
// is too close to call, is a PROBLEM row, "not on Canvas: ...", a warning
// only (the lesson still opens). The export is the only view of Canvas there
// is (no API), so the check is as fresh as the last export; a lesson in parts
// is one Canvas assignment, named by the lesson. The same exports refresh the
// Canvas ID bridge (52d) for the Canvas check (74).
function _lrCheckExports_(cfg, now, log, plan, modes) {
  let files = [];
  try {
    files = _criFindExports_(cfg);
    const newest = files.length ? files[0].getLastUpdated() : null;
    const ageDays = newest ? Math.floor((now.getTime() - newest.getTime()) / 86400000) : null;
    if ((files.skipped || []).length) log("-", "-", "-", "PROBLEM", files.skipped.length, files.skipped.length + " " + CRI_LOST_ZEROS_NOTE + files.skipped.join(", "));
    if (ageDays === null) log("-", "-", "-", "PROBLEM", 0, "no Canvas gradebook export found");
    else if (ageDays > ROLLOUT_STALE_EXPORT_DAYS) {
      log("-", "-", "-", "PROBLEM", ageDays, "the newest Canvas export is " + ageDays + " days old; export a fresh one");
    }
  } catch (e) {
    log("-", "-", "-", "PROBLEM", 0, "Canvas exports not checked: " + e.message);
    return;
  }
  // The Canvas ID bridge (52d), for the Teacher Dashboard's Canvas check.
  try {
    const b = refreshCanvasIdBridgeFromExports_(SpreadsheetApp.openById(cfg.ledgerSsId), files, now);
    if (b.added || b.changed) Logger.log("[58] Canvas ID bridge: " + b.added + " added, " + b.changed + " updated.");
  } catch (e) {
    log("-", "-", "-", "PROBLEM", 0, "the Canvas ID bridge wasn't refreshed: " + e.message);
  }
  if (!plan || !files.length) return;
  try {
    const unread = [];
    const exports = _lrExportsByCourse_(files, unread);
    if (unread.length) {
      log("-", "-", "-", "PROBLEM", unread.length, unread.length + " Canvas export(s) couldn't be read, so their courses " +
        "count as having no export below: " + unread.join(", "));
    }
    const ledger = SpreadsheetApp.openById(cfg.ledgerSsId);
    const recorded = canvasPairingRead_(ledger);
    Object.keys(plan).forEach(function (course) {
      const ex = exports[course];
      const mode = (modes && modes[course]) || "SHADOW";
      const pairs = ex ? canvasCoursePairs_(course, ex.assignments, recorded,
        plan[course].lessons.map(function (l) { return l.key; })) : {};
      if (ex) {
        try {
          const rec = canvasPairingRecord_(ledger, course, pairs, now);
          if (rec.added || rec.changed) Logger.log("[58] CanvasAssignments " + course + ": " + rec.added + " paired, " + rec.changed + " updated.");
        } catch (e) {
          log("-", course, "-", "PROBLEM", 0, "the " + CANVAS_PAIRING_TAB + " tab wasn't updated: " + e.message);
        }
      }
      plan[course].lessons.forEach(function (l) {
        const lesson = lessonConfigId_(l.key);
        const a = lessonGet_(l.key);
        const name = a ? a.unitName : l.key;
        const when = l.start <= localYmd_(now) ? "is open now" :
          "opens " + Utilities.formatDate(new Date(l.start + "T12:00:00"), Session.getScriptTimeZone(), "EEE MMM d");
        if (!ex) {
          log(mode, course, lesson, "PROBLEM", 0, "not on Canvas: can't tell: no Canvas export for course " + course +
            " was found, so " + name + " (" + when + ") wasn't checked; export that course's gradebook");
          return;
        }
        const p = pairs[l.key] || { status: "NONE" };
        const lost = p.lost ? " (its paired Canvas assignment " + p.lost + " isn't in the export)" : "";
        if (p.status === "PAIRED") {
          // Logged so a later run's find clears an earlier warning (rolloutDayStatus_).
          log(mode, course, lesson, "CANVAS", 0, "on Canvas: " + p.title + lost);
          return;
        }
        if (p.status === "UNSURE") {
          log(mode, course, lesson, "PROBLEM", 0, "not on Canvas: can't tell: " + name + " (" + when + ") could be " +
            p.titles.map(function (t) { return "\u201c" + t + "\u201d"; }).join(" or ") + " in Canvas; pair it " +
            "in 📅 Lessons, Lesson map (or by its Canvas ID in the " + CANVAS_PAIRING_TAB + " tab)");
          return;
        }
        log(mode, course, lesson, "PROBLEM", 0, "not on Canvas: " + name + " " + when + " and has no assignment in the " +
          course + " Canvas export from " + Utilities.formatDate(ex.updated, Session.getScriptTimeZone(), "MMM d") + lost +
          "; post it in Canvas (or import the week's cartridge), then export again");
      });
    });
  } catch (e) {
    log("-", "-", "-", "PROBLEM", 0, "not on Canvas: check failed: " + e.message);
  }
}

// { course: { assignments: [{ title, id }], updated } } from the newest
// export of each course: the course from the file's name ("..._Grades-8177...")
// or, failing that, from its students' sections ("[74-C8177H-P01]"), the most
// common one.
function _lrExportsByCourse_(files, unread) {
  const out = {};
  files.forEach(function (f) {
    let rows;
    try { rows = canvasCsvRows_(f.getBlob().getDataAsString("UTF-8")); } catch (e) {
      if (unread) unread.push(f.getName());
      return;
    }
    if (!rows.length) return;
    let course = _cybCourseCode_(f.getName());
    if (!course) {
      const iSection = rows[0].map(function (h) { return String(h).trim().toLowerCase(); }).indexOf("section");
      const count = {};
      rows.slice(1).forEach(function (r) {
        const c = iSection === -1 ? "" : _cybCourseCode_(r[iSection]);
        if (c) count[c] = (count[c] || 0) + 1;
      });
      course = Object.keys(count).sort(function (a, b) { return count[b] - count[a]; })[0] || "";
    }
    if (!course || out[course]) return; // files come newest first
    out[course] = { assignments: canvasExportAssignments_(rows), updated: f.getLastUpdated() };
  });
  return out;
}

// Step 5: the Covered So Far docs (76). A row per course whose doc was
// written, a PROBLEM row per course that failed; nothing when unchanged.
// Past the time budget it waits for the next run (a catch-up or tomorrow's).
function _lrCoveredSoFar_(now, deadline, log) {
  if (typeof writeCoveredSoFar_ !== "function") return;
  if (Date.now() > deadline) {
    log("-", "-", "-", ROLLOUT_CONTINUES, 0, "Covered So Far docs not reached: time budget used; the next run continues");
    return;
  }
  try {
    writeCoveredSoFar_({ today: now }).forEach(function (r) {
      // The course's rollout mode, though the doc is written in either.
      const mode = pivotFlagFor_("ROLLOUT_AUTO_APPLY", r.course) ? "APPLY" : "SHADOW";
      if (r.error) log(mode, r.course, "-", "PROBLEM", 0, "Covered So Far doc not written: " + r.error);
      else if (r.written) {
        log(mode, r.course, "-", COVERED_STEP, r.taught, (r.created ? "doc made: " : "doc rewritten: ") +
          r.taught + " lesson(s) taught so far");
      }
    });
  } catch (e) {
    log("-", "-", "-", "PROBLEM", 0, "Covered So Far docs failed: " + e.message);
  }
}

// Step 6. From the Ledger's last row up, so a row added or deleted between
// nights never makes it skip one. RESHARING_PASS holds { next: the row to start
// at, failed, passes }, then { done: true }. A pass with failures (a deleted
// file, Drive out for a while) is made again, RESHARING_PASSES in all. A night
// that runs out of time is not a CONTINUES row: a catch-up run is for work a
// class is waiting on, and this isn't.
const RESHARING_PROP = "RESHARING_PASS";
const RESHARING_PASSES = 3;
function _lrStopResharing_(ss, cfg, deadline, log) {
  const props = PropertiesService.getScriptProperties();
  let st = {};
  try { st = JSON.parse(props.getProperty(RESHARING_PROP) || "{}"); } catch (e) { st = {}; }
  if (st.done) return;
  const ledger = ss.getSheetByName(cfg.tabs.ledger);
  const last = ledger ? ledger.getLastRow() : 0;
  if (last < 2) return;
  const data = ledger.getRange(2, 1, last - 1, LEDGER_COL_COUNT).getValues();
  let row = Math.min(Number(st.next) || last, last);
  let off = 0;
  let failed = 0;
  for (; row >= 2 && Date.now() <= deadline; row--) {
    const r = data[row - 2];
    const fileId = String(r[LEDGER.FILE_ID]).trim();
    if (!fileId || workFileTypeOfUrl_(r[LEDGER.ADMIN_FILE_URL]) === "form") continue;
    try {
      const file = DriveApp.getFileById(fileId);
      if (file.isShareableByEditors() && stopResharing_(file)) off++;
    } catch (e) {
      failed++;
    }
  }
  const finished = row < 2;
  const allFailed = (Number(st.failed) || 0) + failed;
  const passes = (Number(st.passes) || 0) + (finished ? 1 : 0);
  const done = finished && (!allFailed || passes >= RESHARING_PASSES);
  props.setProperty(RESHARING_PROP, JSON.stringify(done ? { done: true }
    : { next: finished ? 0 : row, failed: finished ? 0 : allFailed, passes: passes }));
  if (!off && !failed && done) return;
  log("-", "-", "-", "RESHARING", off, "older work file(s) a student can no longer share on" +
    (failed ? "; " + failed + " couldn't be opened or changed" : "") +
    (finished ? (done ? "; every file checked" : "; checked again the next run") : "; " + (row - 1) + " row(s) left for the next run"));
}

// The lessons (or parts) to enroll, in order: those released tonight first
// (the current lesson, tomorrow's, Part 1 of a lesson in parts), then the
// rest; within each group the courses take turns. [{ course, key, releaseNow }].
function _lrEnrollOrder_(plan) {
  const byCourse = {};
  Object.keys(plan).sort().forEach(function (course) {
    const list = byCourse[course] = [];
    plan[course].lessons.forEach(function (l) {
      // Part 1 is released like a lesson; later parts stay unshared until
      // they unlock (68).
      if (l.parts) l.parts.forEach(function (p) { list.push({ course: course, key: p.key, releaseNow: p.n === 1 && l.releaseNow }); });
      else list.push({ course: course, key: l.key, releaseNow: l.releaseNow });
    });
  });
  const out = [];
  [true, false].forEach(function (releaseNow) {
    const queues = Object.keys(byCourse).map(function (c) {
      return byCourse[c].filter(function (t) { return t.releaseNow === releaseNow; });
    });
    for (let i = 0; queues.some(function (q) { return i < q.length; }); i++) {
      queues.forEach(function (q) { if (i < q.length) out.push(q[i]); });
    }
  });
  return out;
}

// Per course: the current lesson (the latest that has started) and every
// lesson starting within ROLLOUT_LEAD_DAYS. releaseNow is true for the
// current lesson and one starting tomorrow: its docs are shared tonight.
// A lesson held in LessonSchedule goes in `held` instead of `lessons`.
function _lrPlan_(now) {
  const today = localYmd_(now);
  const tomorrow = localYmd_(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
  const lead = localYmd_(new Date(now.getFullYear(), now.getMonth(), now.getDate() + ROLLOUT_LEAD_DAYS));
  const all = _lsRows_();
  const plan = {};
  Object.keys(all).forEach(function (course) {
    const rows = all[course];
    let current = null;
    rows.forEach(function (r) { if (r.start <= today) current = r; });
    const lessons = [];
    const held = [];
    const add = function (r, releaseNow) {
      (r.hold ? held : lessons).push({ key: r.key, start: r.start, releaseNow: releaseNow });
    };
    if (current) add(current, true);
    rows.forEach(function (r) {
      if (r.start > today && r.start <= lead) add(r, r.start <= tomorrow);
    });
    if (lessons.length || held.length) plan[course] = { lessons: lessons, held: held };
  });
  return plan;
}

// Shares SCHEDULED docs for the lessons being released tonight and sets their
// Ledger rows ACTIVE. Returns { lessonConfigId: {course, mode, count, failed, left} };
// left: docs the time budget stopped it reaching.
function _lrRelease_(ss, cfg, plan, modes, deadline) {
  const releasing = {};
  Object.keys(plan).forEach(function (course) {
    plan[course].lessons.forEach(function (l) {
      if (l.releaseNow) releasing[l.parts ? l.parts[0].configId : lessonConfigId_(l.key)] = course;
    });
  });
  const out = {};
  if (!Object.keys(releasing).length) return out;
  const ledger = ss.getSheetByName(cfg.tabs.ledger);
  if (!ledger || ledger.getLastRow() < 2) return out;
  const byStudent = readStudentAssignments_(ss).byStudent;
  const unenrolled = unenrolledSet_(ss); // 52c: their docs stay unshared
  const data = ledger.getRange(1, 1, ledger.getLastRow(), LEDGER_COL_COUNT).getValues();
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][LEDGER.STATUS]).trim() !== "SCHEDULED") continue;
    if (isUnenrolled_(unenrolled, data[i][LEDGER.GOOGLE_ID], data[i][LEDGER.COURSE_NAME])) continue;
    const lesson = byStudent[String(data[i][LEDGER.CONFIG_ID]).trim()];
    const course = releasing[lesson];
    if (!course) continue;
    const mode = modes[course];
    const r = out[lesson] || (out[lesson] = { course: course, mode: mode, count: 0, failed: 0, left: 0 });
    if (mode !== "APPLY") { r.count++; continue; }
    if (Date.now() > deadline) { r.left++; continue; }
    try {
      shareWorkWithStudent_(DriveApp.getFileById(String(data[i][LEDGER.FILE_ID]).trim()),
        String(data[i][LEDGER.GOOGLE_ID]).trim());
      // A form, Slides or Sheets part's feedback page goes with it (Phase 4b/4c/4d, 68).
      if (workFileHasSnapshot_(workFileTypeOfUrl_(data[i][LEDGER.ADMIN_FILE_URL]))) {
        shareFormSnapshot_(ss, String(data[i][LEDGER.FILE_ID]).trim(), String(data[i][LEDGER.GOOGLE_ID]).trim());
      }
      ledger.getRange(i + 1, LEDGER.STATUS + 1).setValue("ACTIVE");
      r.count++;
    } catch (e) {
      r.failed++;
    }
  }
  return out;
}

// Step 1b: the student shares that failed at intake, tried again. Per
// course: a SHARE_RETRY row with how many were shared (or would be), and a
// PROBLEM row with how many still fail. Counts only.
const ROLLOUT_SHARE_RETRY = "SHARE_RETRY";
function _lrRetryShares_(ss, cfg, forceShadow, deadline, log) {
  const ledger = ss.getSheetByName(cfg.tabs.ledger);
  if (!ledger || ledger.getLastRow() < 2) return;
  const data = ledger.getRange(1, 1, ledger.getLastRow(), LEDGER_COL_COUNT).getValues();
  const byCourse = {};
  const unenrolled = unenrolledSet_(ss); // 52c
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][LEDGER.NOTES]).trim() !== INTAKE_NOT_SHARED_NOTE) continue;
    if (String(data[i][LEDGER.STATUS]).trim() !== "ACTIVE") continue;
    if (isUnenrolled_(unenrolled, data[i][LEDGER.GOOGLE_ID], data[i][LEDGER.COURSE_NAME])) continue;
    const course = _cybCourseCode_(data[i][LEDGER.COURSE_NAME]) || "-";
    const mode = !forceShadow && pivotFlagFor_("ROLLOUT_AUTO_APPLY", course) ? "APPLY" : "SHADOW";
    const r = byCourse[course] || (byCourse[course] = { mode: mode, shared: 0, failed: 0, left: 0 });
    if (mode !== "APPLY") { r.shared++; continue; }
    if (Date.now() > deadline) { r.left++; continue; }
    const fileId = String(data[i][LEDGER.FILE_ID]).trim();
    const account = String(data[i][LEDGER.GOOGLE_ID]).trim();
    try {
      shareWorkWithStudent_(DriveApp.getFileById(fileId), account);
      if (workFileHasSnapshot_(workFileTypeOfUrl_(data[i][LEDGER.ADMIN_FILE_URL]))) shareFormSnapshot_(ss, fileId, account);
      ledger.getRange(i + 1, LEDGER.NOTES + 1).setValue("");
      r.shared++;
    } catch (e) {
      r.failed++;
    }
  }
  Object.keys(byCourse).sort().forEach(function (course) {
    const r = byCourse[course];
    if (r.shared) {
      log(r.mode, course, "-", ROLLOUT_SHARE_RETRY, r.shared, (r.mode === "APPLY" ? "shared" : "would share") +
        " doc(s) whose share failed at enrollment");
    }
    if (r.failed) {
      log(r.mode, course, "-", "PROBLEM", r.failed, "doc(s) still not shared with the student; the next run retries " +
        "(the Ledger row's Notes says which; or share each from Drive)");
    }
    if (r.left) {
      log(r.mode, course, "-", ROLLOUT_CONTINUES, r.left, "share retry stopped at the time budget: " + r.left +
        " doc(s) left; the next run continues");
    }
  });
}

function _lrEnrollDetail_(res, mode, releaseNow) {
  const verb = mode === "APPLY" ? "enrolled" : "would enroll";
  const shared = releaseNow ? "shared now" : "not shared until the night before";
  const skipped = res.skipped.length ? "; skipped " + _lrReasonCounts_(res.skipped) : "";
  // Students with this course's rows who are in no export: unenroll them
  // from Admin Controls once they have left (52c).
  const gone = (res.notInCanvas || []).length;
  return verb + " (" + shared + ")" + skipped + (gone ? "; " + gone + " no longer in Canvas (Admin Controls › Unenroll a Student from a Course)" : "");
}

// "ALREADY_ENROLLED 24, OTHER_COURSE 30": reason codes only, never accounts.
function _lrReasonCounts_(list) {
  const counts = {};
  list.forEach(function (x) { counts[x.reason] = (counts[x.reason] || 0) + 1; });
  return Object.keys(counts).sort().map(function (k) { return k + " " + counts[k]; }).join(", ");
}

function _lrCourseOfKey_(key) {
  return String(key).split("-")[0];
}

function _lrCourseOfConfigId_(configId) {
  const id = parseCasId_(configId);
  return id && id.course ? id.course : "-";
}

function _lrWriteLog_(ss, rows) {
  let sheet = ss.getSheetByName(TABS.rolloutLog);
  if (!sheet) {
    sheet = ss.insertSheet(TABS.rolloutLog);
    sheet.appendRow(ROLLOUT_LOG_HEADERS);
    sheet.setFrozenRows(1);
  }
  if (rows.length) sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, ROLLOUT_LOG_HEADERS.length).setValues(rows);
}

// ── What the CAS signal reports (34b, 34c) ──────────────────────────────────
// 2026-11-08, plan L3. The signal said "57 problems" for a day whose runs
// mostly logged "the next run continues" and then finished. It now counts
// what remains, by this rule:
//   - Rows are grouped into runs (a gap over ROLLOUT_RUN_GAP_MS starts a new
//     one) and keyed by course, lesson and step (release, enrollment, lesson
//     doc, agenda, seeding).
//   - A PROBLEM row counts only if it is in the latest run that touched its
//     key: a later run that did the step without it clears it, and the same
//     problem repeated each run counts once. A run-wide failure (course and
//     lesson "-") counts only if it is in the day's latest run.
//   - A CONTINUES row (or an older PROBLEM row whose Detail matches
//     ROLLOUT_UNFINISHED_RE) follows the same rule, but is never a problem:
//     still standing, it means the day didn't finish, with its Count left.
//     A dry run's (SHADOW) never counts: it makes nothing.
//   - The Canvas export rows are one note, the latest, never counted.
// rows: RolloutLog rows (Timestamp, Mode, Course, Lesson, Step, Count,
// Detail). Returns { runs, problems, left, notReached, unfinished,
// exportNote }: left is docs still to make or share, notReached the steps
// stopped with no count (a lesson's enrollment, lesson doc or agenda).
function rolloutDayStatus_(rows, now, windowMs) {
  const since = now.getTime() - windowMs;
  const list = [];
  rows.forEach(function (r) {
    const t = new Date(r[0]).getTime();
    if (isNaN(t) || t < since) return;
    list.push({ t: t, mode: String(r[1]).trim(), course: String(r[2]).trim(), lesson: String(r[3]).trim(),
      step: String(r[4]).trim(), count: Number(r[5]) || 0, detail: String(r[6] || "").trim() });
  });
  list.sort(function (a, b) { return a.t - b.t; });
  let run = -1;
  let prev = null;
  list.forEach(function (x) {
    if (prev === null || x.t - prev > ROLLOUT_RUN_GAP_MS) run++;
    x.run = run;
    prev = x.t;
  });
  const out = { runs: run + 1, problems: 0, left: 0, notReached: 0, unfinished: false, exportNote: "", notOnCanvas: [] };
  const latest = {};
  list.forEach(function (x) {
    x.family = _lrFamily_(x.step, x.detail);
    x.key = x.course + "|" + x.lesson + "|" + x.family;
    x.continues = x.step === ROLLOUT_CONTINUES || (x.step === "PROBLEM" && ROLLOUT_UNFINISHED_RE.test(x.detail));
    if (x.family) latest[x.key] = x.run;
  });
  list.forEach(function (x) {
    if (x.step !== "PROBLEM" && x.step !== ROLLOUT_CONTINUES) return;
    if (x.family === "EXPORT") { out.exportNote = x.detail; return; }
    // A lesson not on Canvas: named, not counted, while its latest row says so.
    if (x.family === "CANVAS") {
      if (x.run === latest[x.key]) out.notOnCanvas.push(x.detail.replace(/^not on Canvas:\s*/, ""));
      return;
    }
    const runWide = x.course === "-" && x.lesson === "-";
    if (x.run !== (runWide ? run : latest[x.key])) return;
    if (!x.continues) { out.problems++; return; }
    if (x.mode !== "APPLY") return;
    out.unfinished = true;
    if (x.count > 0) out.left += x.count;
    else out.notReached++;
  });
  return out;
}

// The step a row is about, so a later run's row for the same step clears it.
function _lrFamily_(step, detail) {
  if (["RELEASE", "SEED", "ENROLL", "LESSON_DOC", "AGENDA"].indexOf(step) >= 0) return step;
  if (step === "COVERED_SO_FAR" || step === "CANVAS") return step;
  if (step !== "PROBLEM" && step !== ROLLOUT_CONTINUES) return "";
  if (/^release|could not be shared/.test(detail)) return "RELEASE";
  if (/^enrollment|CanvasSectionMap|^no LIVE assignment/.test(detail)) return "ENROLL";
  if (/^lesson doc/.test(detail)) return "LESSON_DOC";
  if (/^agenda/.test(detail)) return "AGENDA";
  if (/^Covered So Far/.test(detail)) return "COVERED_SO_FAR";
  if (/^seeding/.test(detail)) return "SEED";
  if (/^not on Canvas:/.test(detail)) return "CANVAS";
  if (/Canvas (gradebook )?export/.test(detail)) return "EXPORT";
  return "OTHER";
}

// The signal's lines for a rolloutDayStatus_ result: problems that need the
// operator, an unfinished day, and the export note once. [] when none.
function rolloutSignalLines_(st) {
  const lines = [];
  if (st.problems > 0) {
    lines.push("Lesson rollout: " + st.problems + (st.problems === 1 ? " problem needs" : " problems need") +
      " you (see the RolloutLog tab)");
  }
  if (st.unfinished) {
    const parts = [];
    if (st.left) parts.push(st.left + (st.left === 1 ? " doc" : " docs") + " left");
    if (st.notReached) parts.push(st.notReached + (st.notReached === 1 ? " step" : " steps") + " not reached");
    lines.push("Lesson rollout didn't finish: " + parts.join(" and ") + "; the next run continues " +
      "(runLessonRollout() from the editor does the same)");
  }
  if (st.exportNote) lines.push("Lesson rollout: " + st.exportNote);
  (st.notOnCanvas || []).slice(0, ROLLOUT_NOT_ON_CANVAS_SHOWN).forEach(function (d) {
    lines.push("Not on Canvas: " + d);
  });
  if ((st.notOnCanvas || []).length > ROLLOUT_NOT_ON_CANVAS_SHOWN) {
    lines.push("Not on Canvas: " + (st.notOnCanvas.length - ROLLOUT_NOT_ON_CANVAS_SHOWN) + " more (see the RolloutLog tab)");
  }
  return lines;
}

// "Lesson rollout: finished (3 runs)" when the day's runs left nothing to
// report; "" otherwise.
function rolloutFinishedLine_(st) {
  if (!st.runs || rolloutSignalLines_(st).length) return "";
  return "Lesson rollout: finished (" + st.runs + (st.runs === 1 ? " run)" : " runs)");
}

function installLessonRolloutTrigger() {
  if (ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === ROLLOUT_TRIGGER_FN; })) {
    Logger.log("[S58] The nightly lesson rollout trigger is already installed.");
    return false;
  }
  ScriptApp.newTrigger(ROLLOUT_TRIGGER_FN).timeBased().atHour(21).nearMinute(0).everyDays(1).create();
  Logger.log("[S58] Installed the nightly lesson rollout (about 9 p.m.). It only logs until ROLLOUT_AUTO_APPLY is set.");
  return true;
}

function removeLessonRolloutTrigger() {
  let removed = 0;
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === ROLLOUT_TRIGGER_FN) { ScriptApp.deleteTrigger(t); removed++; }
  });
  Logger.log("[S58] Removed " + removed + " lesson rollout trigger(s).");
  return removed;
}
