// =============================================================================
// FILE: 00c_CentralLedgerShared.js
// BOUND TO: Central Ledger spreadsheet (cas-ccps:central-ledger)
// PURPOSE: The Central Ledger's share of what 00 held: helpers only its own scripts call (the run-slot claim, the warm-up text box, Canvas title matching, Studio full-list notes, a work file's snapshot text, the central library's rows, the not-shared note, a Doc kept at one address).
// Moved out of 00_SharedConfig.js on 2026-11-21 (structure audit 4.6): 00 is
// in all eight cas-ccps projects, and nothing outside this one calls these.
// Named 00c/00d/00e so it sits right after 00 and 00b; every reference to
// these is inside a function body, so load order does not matter.
// =============================================================================

// Claims a run slot: true, and the Script Property `key` set to now + ms,
// when no other run holds it; false when one does. The read and the write
// happen under the script lock, so two runs that start together can't both
// see the slot free (KOS Audit Docket IV, Low: the rollout's and the Ledger
// cycle's guards were a plain check-then-set). The lock is held only for
// that, not for the run: the jobs a run calls take their own locks. A run
// that can't get the lock in 5 seconds treats the slot as taken.
function claimRunSlot_(key, ms) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return false;
  try {
    const props = PropertiesService.getScriptProperties();
    const now = Date.now();
    if (Number(props.getProperty(key) || 0) > now) return false;
    props.setProperty(key, String(now + ms));
    return true;
  } finally {
    lock.releaseLock();
  }
}

// The settings the Teacher Dashboard's ⚙ Settings panel changes (07's
// TD_SETTINGS, plus the marking period end dates). The Central Ledger's
// nightly signal names any of them set as a Script Property there (34c),
// since that would override the panel without it knowing.
const DASHBOARD_SETTING_KEYS = ["FEEDBACK_AS_COMMENT", "WARMUP_TEXT_BOX", "ROLLOUT_AUTO_APPLY",
  "REFLECTION_ON_SUBMIT", "PIVOT_ARCHETYPE_LOCK", "PARENT_REPORT_PREP", "CANVAS_WEEKLY_CARTRIDGE", "MARKING_PERIOD_ENDS", "SCHEDULE_DAYS", "HOME_LANGUAGE"];

// Whether a course's warm-ups are answered in a text box on the Student
// Dashboard instead of in a doc (WARMUP_TEXT_BOX, read like a pivot flag).
// On, Flow 3's harvest (41) writes the warm-up to the WarmUpTextBox tab and
// makes no doc; the dashboard (13) saves the answer and the extra-credit
// reply there; the nightly scoring (25) reads them from it. A warm-up keeps
// the form it was delivered in if the flag changes later.
function warmUpTextBoxFor_(courseName) {
  return pivotFlagFor_("WARMUP_TEXT_BOX", warmUpCourseCode_(courseName));
}

// The assignment columns of a Canvas gradebook export: every header
// written "<title> (<Canvas ID>)", as [{ title, id }]. 52e pairs them with
// lessons.
function canvasExportAssignments_(rows) {
  const header = (rows && rows[0]) || [];
  const out = [];
  header.forEach(function (h) {
    const m = /^(.*\S)\s*\((\d+)\)$/.exec(String(h || "").trim());
    if (m) out.push({ title: m[1].trim(), id: m[2] });
  });
  return out;
}

function warmUpTextBoxSheet_(ss) {
  let sheet = ss.getSheetByName(getConfig_().tabs.warmUpTextBox);
  if (!sheet) {
    sheet = ss.insertSheet(getConfig_().tabs.warmUpTextBox);
    sheet.getRange(1, 1, 1, WTB_HEADERS.length).setValues([WTB_HEADERS]).setFontWeight("bold");
    sheet.setFrozenRows(1);
    sheet.getRange("B:B").setNumberFormat("@"); // lesson_date stays YYYY-MM-DD text
  }
  return sheet;
}

// Headers fill themselves in on first use, archive_status's too if it's
// still blank, so the header row has no gap.
function stampWarmUpTiming_(wqSheet, sheetRow, col, when) {
  const later = WQ_HEADERS.slice(WQ.ARCHIVE_STATUS);
  const head = wqSheet.getRange(1, WQ.ARCHIVE_STATUS + 1, 1, later.length);
  const have = head.getValues()[0];
  if (have.some(function (h, i) { return String(h).trim() !== later[i]; })) {
    head.setValues([later.map(function (h, i) { return String(have[i] || "").trim() || h; })]);
  }
  const cell = wqSheet.getRange(sheetRow, col + 1);
  if (String(cell.getValue()).trim() === "" || col === WQ.ANSWERED_AT) cell.setValue(when);
}

// ---------------------------------------------------------------------------
// A Studio flow's key cell holding several rows' keys (2026-11-19). Studio's
// sheet starter can hand a run several changed rows, and a chip bound as a
// "Full list" then holds all of them: one Ask Gemini answer for several
// prompts, written back under a key like "WUQ-a, WUQ-b". The fix is in Studio:
// Ask Gemini and the write step inside a Repeat for each, each chip the
// looped row's own value. The harvests (41, 72) set such a return aside with
// FLOW_FULL_LIST_NOTE instead of retrying it as an unknown key, and 34c counts
// it. A key here (QueueID, CheckID) never has spaces, commas or brackets.
// Returns the keys found when there are two or more, else [].
// ---------------------------------------------------------------------------
const FLOW_FULL_LIST_NOTE = "FULL_LIST";

function flowKeyList_(value) {
  const t = String(value === null || value === undefined ? "" : value).trim();
  if (!/[\s,;"'\[\]]/.test(t)) return [];
  const keys = t.split(/[\s,;"'\[\]]+/).filter(Boolean);
  return keys.length > 1 ? keys : [];
}

// A key a flow wrote back (a QueueID, a CheckID), as the code wrote it. Studio
// can add characters around a chip's value (2026-12-04: every Flow 3 QueueID
// came back 27 characters for 25, and 330 returns in a day failed as "No
// WarmUpQueue row"). Every key the code writes is letters, digits, hyphens
// and underscores ("WUQ-20261214-0798F3D5DDD1", "TIC-…"), so everything else
// goes: straight or curly quotes, brackets, spaces, invisible characters.
// A list of keys is flowKeyList_'s, checked on the raw cell.
function flowKey_(value) {
  return String(value === null || value === undefined ? "" : value).replace(/[^A-Za-z0-9_-]/g, "");
}

// Deletes these rows (row numbers, lowest first) from the bottom, a run of
// neighbours at a time: one call a row is too slow for a tab with a backlog.
function deleteRowRuns_(sheet, rowNumbers) {
  for (let end = rowNumbers.length - 1; end >= 0; end--) {
    let start = end;
    while (start > 0 && rowNumbers[start - 1] === rowNumbers[start] - 1) start--;
    sheet.deleteRows(rowNumbers[start], end - start + 1);
    end = start;
  }
}

// The note a harvest writes on such a return.
function flowFullListNote_(keys, what) {
  return FLOW_FULL_LIST_NOTE + ": one answer for " + keys.length + " " + what + "s (the flow bound a Full list). " +
    "In Studio, put Ask Gemini and its write step inside a Repeat for each, every chip the looped row's own value.";
}

// Where a work file's feedback and header line go: a form, deck or sheet copy's
// snapshot doc, or the file itself (a doc, or a copy whose snapshot isn't
// recorded).
function workFeedbackDocId_(ledgerSs, fileId) {
  try {
    const snap = formSnapshotFor_(ledgerSs, fileId);
    return snap ? snap.snapshotDocId : String(fileId || "").trim();
  } catch (e) {
    return String(fileId || "").trim();
  }
}

// The snapshot doc's fixed text (02 writes it, 13 rewrites between the
// response marker and the "[CONFIG_ID:" line, which every reader stops at).
const FORM_SNAPSHOT_NOT_SUBMITTED = "(Not submitted yet. Build your form, then press Submit for Feedback on your dashboard.)";

// A teacher's Ledger's copy of the central library: 98 keeps the tab, 40 takes
// a prompt's newer wording from it. Columns as tools/kos-library/publish.js
// writes them. number: a release's own, or a prompt's or flow's version.
// from: the first version of the prompt whose code can use that wording.
const KL_TAB = "KosLibrary";
const KL_HEADERS = ["part", "name", "number", "from", "fingerprint", "text"];
const KL = { PART: 0, NAME: 1, NUMBER: 2, FROM: 3, FINGERPRINT: 4, TEXT: 5 };

// The library's cells, or the copy's, as rows of text: line ends as \n and no
// space around, as release.js's normal() has it. Empty rows are left out.
function klRows_(values) {
  return values.map(function (r) {
    return KL_HEADERS.map(function (h, i) { return String(r[i] === undefined || r[i] === null ? "" : r[i]).replace(/\r\n?/g, "\n").trim(); });
  }).filter(function (r) { return r.join(""); });
}

// Whether a prompt's row is as the push wrote it: its fingerprint covers its
// name and versions as well as its text.
function klRowIsWhole_(row) {
  return !!row[KL.TEXT] && row[KL.FINGERPRINT] === "sha256:" + Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,
    [row[KL.NAME], row[KL.NUMBER], row[KL.FROM], row[KL.TEXT]].join("\n"), Utilities.Charset.UTF_8)
      .map(function (b) { return ("0" + ((b + 256) % 256).toString(16)).slice(-2); }).join("");
}

const SLIDES_SNAPSHOT_NOT_SUBMITTED = "(Not submitted yet. Make your slides, then press Submit for Feedback on your dashboard.)";

const SHEET_SNAPSHOT_NOT_SUBMITTED = "(Not submitted yet. Build your sheet, then press Submit for Feedback on your dashboard.)";

function workSnapshotNotSubmitted_(type) {
  return type === "slides" ? SLIDES_SNAPSHOT_NOT_SUBMITTED : type === "sheet" ? SHEET_SNAPSHOT_NOT_SUBMITTED
    : FORM_SNAPSHOT_NOT_SUBMITTED;
}

// Whether a snapshot zone's text is still the "not submitted" line, of any type.
function isWorkSnapshotNotSubmitted_(text) {
  const t = String(text || "").trim();
  return t === FORM_SNAPSHOT_NOT_SUBMITTED || t === SLIDES_SNAPSHOT_NOT_SUBMITTED || t === SHEET_SNAPSHOT_NOT_SUBMITTED;
}

function _ensureEvaluationResultColumns_(sheet) {
  const first = LEDGER.TURN_IN_SUGGESTED_SCORE + 1;
  const range = sheet.getRange(1, first, 1, LEDGER_LATER_HEADERS.length);
  const have = range.getValues()[0];
  if (have.every((h, i) => String(h).trim() === LEDGER_LATER_HEADERS[i])) return;
  range.setValues([LEDGER_LATER_HEADERS.map((h, i) => String(have[i] || "").trim() || h)]);
}

// A Ledger row's Notes when its student's share failed at intake (02): the
// file is made and the row ACTIVE, but the student can't open it yet. The
// nightly rollout (58's _lrRetryShares_) retries the share and clears it.
// Only an ACTIVE row ever carries it, so a part's locked (SCHEDULED) copy is
// never shared by the retry.
const INTAKE_NOT_SHARED_NOTE = "Not shared with the student yet: the nightly rollout retries; or share this file with them from Drive.";

// ── A Google Doc kept at one address and rewritten in place (76, 93d) ───────
// Its ID is in a Script Property, never in the repo. A person or a notebook
// was given that file, so only a doc in the trash is made again.

// The doc, or null when there is none yet or it is in the trash. One that
// can't be opened throws: a passing Drive error must not leave readers on a
// copy nobody rewrites. Deleting the Script Property starts the doc over.
function keptDocOpen_(props, key) {
  const id = props.getProperty(key);
  if (!id) return null;
  let file;
  try {
    file = DriveApp.getFileById(id);
  } catch (e) {
    throw new Error("the doc in " + key + " can't be opened (" + e.message + "); delete that Script Property to make a new one");
  }
  return file.isTrashed() ? null : DocumentApp.openById(id);
}

// A new doc in the teacher folder (TEACHER_FOLDER_ID; My Drive without one).
// The caller saves its ID, so the settings lists see which script writes it.
function keptDocCreate_(title) {
  const doc = DocumentApp.create(title);
  const cfg = getConfig_();
  if (cfg.teacherFolderId) {
    try {
      DriveApp.getFileById(doc.getId()).moveTo(DriveApp.getFolderById(cfg.teacherFolderId));
    } catch (e) {
      Logger.log("[S00c] The teacher folder couldn't be opened; \"" + title + "\" stays in My Drive.");
    }
  }
  return doc;
}

// Replaces the doc's body. lines: [{ text, heading?: 1 or 2, item?: a bullet }
// or { table: [[text]], its first row the header }], the first a line of text.
// A doc whose title is a heading ends with a plain line: a cleared body can
// keep its last line's bullet, and a bullet can't be made a heading.
function keptDocWrite_(doc, lines) {
  const body = doc.getBody();
  const headings = { 1: DocumentApp.ParagraphHeading.HEADING1, 2: DocumentApp.ParagraphHeading.HEADING2 };
  const style = function (p, l) { p.setHeading(headings[l.heading] || DocumentApp.ParagraphHeading.NORMAL); };
  // A cleared body keeps one empty paragraph: the title goes into it.
  body.clear();
  body.setText(lines[0].text);
  if (lines[0].heading) style(body.getChild(0).asParagraph(), lines[0]);
  lines.slice(1).forEach(function (l) {
    if (l.table) {
      const table = body.appendTable();
      l.table.forEach(function (cells, i) {
        const row = table.appendTableRow();
        cells.forEach(function (text) {
          const cell = row.appendTableCell(text);
          if (i === 0) cell.setBackgroundColor("#e8eef4");
        });
      });
    } else if (l.item) {
      body.appendListItem(l.text);
    } else {
      style(body.appendParagraph(l.text), l);
    }
  });
}
