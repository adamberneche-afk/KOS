// =============================================================================
// FILE: 40_HowIWork.gs
// TRIGGERS: none (ingestion, the primer and the briefing docs call it).
//
// PURPOSE: "How I work": what the RTP has noticed about how the operator likes to work, kept only once the operator confirms it (meta/design/RTP_WORKING_PROFILE_DESIGN.md). Off until turnOnHowIWork().
//
// SWITCH: Script Property KOS_HOW_I_WORK. Unless it is "on", no tab or doc is
// made, no log line is kept and the primer says nothing. turnOnHowIWork()
// refuses until SMP_REGISTER holds the approved SMP; turnOffHowIWork() also
// takes the findings out of the doc.
//
// ONCE ON
//   1. A session log's closeout may carry one line per finding:
//        HOW I WORK PROPOSED: <finding> (evidence: <sessions, dates>)
//      Ingestion adds each to the HOW_I_WORK tab as PROPOSED. A line that may
//      name a person, or gives no evidence, is a LEFT_OUT row without its
//      words. One already waiting, confirmed or declined is not added again.
//   2. The operator picks the Status in the tab: CONFIRMED or DECLINED, and at
//      a review REAFFIRMED or RETIRED. Nothing else can confirm a finding.
//      The morning run fills in the dates.
//   3. KOS_HOW_I_WORK (22) holds the confirmed findings only.
//   4. The primer counts them, and says when the review is due: each quarter.
//      A finding two reviews have passed by is RETIRED: kept, not shown.
//
// DATA BOUNDARY: the operator's working process only. Drive only: the tab and
// the doc. No finding is logged; the primer and the logs carry counts.
// =============================================================================

const HW_TAB = 'HOW_I_WORK';
const HW_HEADERS = ['Finding', 'Evidence', 'Status', 'Proposed_At', 'Confirmed_At', 'Reaffirmed_At', 'Notes'];
const HW_COL = { FINDING: 0, EVIDENCE: 1, STATUS: 2, PROPOSED: 3, CONFIRMED: 4, REAFFIRMED: 5, NOTES: 6 };
const HW_PROPOSED = 'PROPOSED';
const HW_CONFIRMED = 'CONFIRMED';
const HW_REAFFIRMED = 'REAFFIRMED'; // the operator's mark at a review; the morning run dates it
const HW_DECLINED = 'DECLINED';
const HW_RETIRED = 'RETIRED';
const HW_LEFT_OUT = 'LEFT_OUT';
const HW_REVIEW_DAYS = 90;
const HW_RETIRE_DAYS = 2 * HW_REVIEW_DAYS;
const HW_DROPDOWN_ROWS = 500;
const HW_DOC_STUCK = ', but KOS_HOW_I_WORK could not be rewritten, so the RTP may still read the old findings. ' +
  'The morning run tries again; to be sure now, empty that doc by hand.';
// Capitalized words that start a finding or name a day. Any other capitalized
// word KOS's own code never uses is taken for a person's name.
const HW_PLAIN_WORDS = ['Asks', 'Checks', 'Chooses', 'Decides', 'Dislikes', 'Does', 'Finds', 'Focuses', 'Gives', 'Keeps', 'Learns',
  'Likes', 'Needs', 'Plans', 'Prefers', 'Reads', 'Responds', 'Reviews', 'Starts', 'Stops', 'Takes', 'Thinks', 'Tries', 'Uses',
  'Wants', 'Works', 'Writes', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

function howIWorkOn_() {
  return PropertiesService.getScriptProperties().getProperty(CFG.PROP.HOW_I_WORK) === 'on';
}

function _hwIndex_() { return _getSystemAsset(CFG.INDEX_NAME, 'INDEX_ID', false); }

/** The tab, made with its Status dropdown the first time. */
function _hwSheet_(ss) {
  let sheet = ss.getSheetByName(HW_TAB);
  if (sheet) return sheet;
  sheet = ss.insertSheet(HW_TAB);
  sheet.appendRow(HW_HEADERS);
  sheet.setFrozenRows(1);
  try {
    sheet.getRange(2, HW_COL.STATUS + 1, HW_DROPDOWN_ROWS, 1).setDataValidation(SpreadsheetApp.newDataValidation()
      .requireValueInList([HW_PROPOSED, HW_CONFIRMED, HW_DECLINED, HW_REAFFIRMED, HW_RETIRED], true).setAllowInvalid(true).build());
  } catch (e) { /* the column still takes typed text */ }
  return sheet;
}

/** A date cell as "yyyy-MM-dd", or "" when it holds no readable date. */
function _hwDay_(v) {
  const d = _bdDay_(v);
  return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : '';
}

function _hwRows_(sheet) {
  if (sheet.getLastRow() < 2) return [];
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, HW_HEADERS.length).getValues().map(function (r, i) {
    return { row: i + 2, finding: String(r[HW_COL.FINDING]).trim(), evidence: String(r[HW_COL.EVIDENCE]).trim(),
      status: String(r[HW_COL.STATUS]).trim().toUpperCase(), confirmed: _hwDay_(r[HW_COL.CONFIRMED]),
      reaffirmed: _hwDay_(r[HW_COL.REAFFIRMED]), notes: String(r[HW_COL.NOTES]).trim() };
  });
}

// ---------------------------------------------------------------------------
// Ingestion: a closeout's proposed findings
// ---------------------------------------------------------------------------

/** The closeout's lines, as [{ finding, evidence }]. An exchange that quotes one is not read. */
function howIWorkLines_(rawText) {
  const text = String(rawText || '');
  const close = text.lastIndexOf('[🧠 RTP — CLOSEOUT]');
  if (close === -1) return [];
  const out = [];
  text.slice(close).split('\n').forEach(function (l) {
    const m = /^\s*(?:[-*•]\s*)?HOW I WORK PROPOSED:\s*(.*\S)\s*$/i.exec(l);
    if (!m || /^none\b\W*$/i.test(m[1])) return;
    const e = /^(.*\S)\s*\(evidence:\s*(.*\S)\s*\)\.?$/i.exec(m[1]);
    out.push(e ? { finding: e[1], evidence: e[2] } : { finding: m[1], evidence: '' });
  });
  return out;
}

/** Whether text may name a person: the run record's screen (39), and the relationships the operator listed. */
function _hwMayNameSomeone_(text) {
  const padded = ' ' + _decisionNorm_(text) + ' ';
  if (getRelationalTargets().some(function (t) {
    const n = _decisionNorm_(t);
    return n && padded.indexOf(' ' + n + ' ') !== -1;
  })) return true;
  return runRecordScreen_([text], { known: new Set(RUN_RECORD_KNOWN_WORDS.concat(HW_PLAIN_WORDS)) }).left > 0;
}

/**
 * Called once per newly ingested session log (2). Adds its findings as
 * PROPOSED rows. Returns { proposed, leftOut, repeats }: counts only.
 */
function stageHowIWork_(logUUID, rawText, now) {
  const out = { proposed: 0, leftOut: 0, repeats: 0 };
  if (!howIWorkOn_()) return out;
  const found = howIWorkLines_(rawText);
  if (!found.length) return out;
  const sheet = _hwSheet_(_hwIndex_());
  const have = {};
  _hwRows_(sheet).forEach(function (r) {
    if (r.finding && r.status !== HW_RETIRED) have[_decisionNorm_(r.finding)] = true;
  });
  const day = Utilities.formatDate(now, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  found.forEach(function (f) {
    const why = !f.evidence ? 'it gave no evidence' : _hwMayNameSomeone_(f.finding + ' ' + f.evidence) ? 'it may name a person' : '';
    const key = _decisionNorm_(f.finding);
    if (!why && have[key]) { out.repeats++; return; }
    if (!why) have[key] = true;
    out[why ? 'leftOut' : 'proposed']++;
    const at = sheet.getLastRow() + 1;
    // As text, so a finding that starts with "=" is never a formula.
    sheet.getRange(at, 1, 1, 2).setNumberFormat('@');
    sheet.getRange(at, 1, 1, HW_HEADERS.length).setValues([[why ? '' : f.finding, why ? '' : f.evidence,
      why ? HW_LEFT_OUT : HW_PROPOSED, day, '', '', why ? 'From ' + logUUID + ': ' + why + '.' : 'From ' + logUUID]]);
  });
  console.log('[HowIWork] ' + out.proposed + ' proposed, ' + out.leftOut + ' left out, ' + out.repeats + ' already there.');
  return out;
}

// ---------------------------------------------------------------------------
// The morning: dates, the primer's line, the doc
// ---------------------------------------------------------------------------

/**
 * Every row, after dating what the operator marked: CONFIRMED gets its date,
 * REAFFIRMED becomes CONFIRMED with the review's, and a finding two reviews
 * have passed by is RETIRED.
 */
function howIWorkKeepUp_(ss, now) {
  const sheet = _hwSheet_(ss);
  const today = Utilities.formatDate(now, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  const rows = _hwRows_(sheet);
  rows.forEach(function (r) {
    if ([HW_CONFIRMED, HW_REAFFIRMED].indexOf(r.status) === -1 || !r.finding) return;
    const set = function (col, value) { sheet.getRange(r.row, col + 1).setValue(value); };
    if (r.status === HW_REAFFIRMED) {
      r.reaffirmed = today;
      r.status = HW_CONFIRMED;
      set(HW_COL.REAFFIRMED, today);
      set(HW_COL.STATUS, HW_CONFIRMED);
    }
    if (!r.confirmed) {
      r.confirmed = today;
      set(HW_COL.CONFIRMED, today);
    }
    if (_hwDaysSince_(r.reaffirmed > r.confirmed ? r.reaffirmed : r.confirmed, today) > HW_RETIRE_DAYS) {
      r.status = HW_RETIRED;
      set(HW_COL.STATUS, HW_RETIRED);
      set(HW_COL.NOTES, (r.notes ? r.notes + ' ' : '') + 'Retired ' + today + ': not reaffirmed at two reviews.');
    }
  });
  return rows;
}

function _hwDaysSince_(day, today) { return Math.round((Date.parse(today) - Date.parse(day)) / 86400000); }

/** The confirmed findings, oldest first in the tab. */
function _hwLive_(rows) {
  return rows.filter(function (r) { return r.finding && r.status === HW_CONFIRMED; });
}

/** Whether a quarter has passed since the last review, or since the first confirmation when there was none. */
function _hwReviewDue_(live, today) {
  if (!live.length) return false;
  const reviews = live.map(function (r) { return r.reaffirmed; }).filter(Boolean).sort();
  const since = reviews.length ? reviews[reviews.length - 1] : live.map(function (r) { return r.confirmed; }).sort()[0];
  return _hwDaysSince_(since, today) > HW_REVIEW_DAYS;
}

/** The primer's line (6): counts only; '' while it is off. */
function howIWorkLine_(now) {
  if (!howIWorkOn_()) return '';
  const rows = howIWorkKeepUp_(_hwIndex_(), now);
  const live = _hwLive_(rows);
  const count = function (status) { return rows.filter(function (r) { return r.status === status; }).length; };
  const leftOut = count(HW_LEFT_OUT);
  return 'How I work: ' + live.length + ' confirmed, ' + count(HW_PROPOSED) + ' waiting for you in the ' + HW_TAB + ' tab' +
    (leftOut ? ', ' + leftOut + ' left out (may name a person, or no evidence)' : '') + '.' +
    (_hwReviewDue_(live, Utilities.formatDate(now, Session.getScriptTimeZone(), 'yyyy-MM-dd'))
      ? ' Review due: set each finding that is still true to ' + HW_REAFFIRMED + ', the rest to ' + HW_RETIRED + '.' : '');
}

/** KOS_HOW_I_WORK content (22). null: write no doc. */
function _howIWorkBlocks_(ss, now) {
  if (!howIWorkOn_()) {
    // A doc from before the switch went off must not keep its findings.
    return PropertiesService.getScriptProperties().getProperty(CFG.PROP.HOW_I_WORK_DOC_ID)
      ? [{ kind: 'p', text: 'Switched off. There is nothing here to use.' }] : null;
  }
  const live = _hwLive_(howIWorkKeepUp_(ss, now));
  const out = [{ kind: 'p', text: 'How the operator prefers to work, as they confirmed it. It informs how the RTP presents things ' +
    '(the order, the format, the pace), never what it decides, claims or recommends, or which safeguard applies. ' +
    'What the operator asks for in the moment wins.' }];
  if (!live.length) {
    out.push({ kind: 'p', text: 'Nothing confirmed yet. Treat this as "nothing confirmed", never as a finding.' });
  }
  live.forEach(function (r) {
    out.push({ kind: 'li', text: r.finding + ' (confirmed ' + r.confirmed + (r.reaffirmed ? ', reaffirmed ' + r.reaffirmed : '') + ')' });
  });
  return out;
}

// ---------------------------------------------------------------------------
// The operator's three functions
// ---------------------------------------------------------------------------

/** Editor: turns "How I work" on, once its SMP is approved in SMP_REGISTER. */
function turnOnHowIWork() {
  const ss = _hwIndex_();
  const approved = _bdSmpRows_(ss).some(function (o) {
    return BD_SMP_IN_FORCE.indexOf(o.Status) !== -1 && /how i work/i.test(o.Title);
  });
  if (!approved) {
    return _hwSay_(false, 'Still off: ' + CFG.SMP_REGISTER_SHEET + ' has no approved SMP with "How I work" in its title. ' +
      'It is registered first (meta/SMP_PROCESS.md).');
  }
  _hwSheet_(ss);
  PropertiesService.getScriptProperties().setProperty(CFG.PROP.HOW_I_WORK, 'on');
  return _hwSay_(true, 'On. Findings arrive in the ' + HW_TAB + ' tab with the next session logs; none counts until you set it to ' +
    HW_CONFIRMED + '.');
}

/** Editor: turns it off. The tab stays; the doc's findings are taken out now. */
function turnOffHowIWork() {
  PropertiesService.getScriptProperties().deleteProperty(CFG.PROP.HOW_I_WORK);
  const cleared = _hwRewriteDoc_();
  return _hwSay_(cleared, 'Off. The ' + HW_TAB + ' tab is as you left it' + (cleared ? ', and the RTP has no findings to read.' : HW_DOC_STUCK));
}

/** Editor: sets every row to RETIRED, so the RTP reads none of them. Delete the rows to erase them. */
function clearHowIWork() {
  const sheet = _hwIndex_().getSheetByName(HW_TAB);
  const rows = sheet ? _hwRows_(sheet) : [];
  if (rows.length) {
    sheet.getRange(2, HW_COL.STATUS + 1, rows.length, 1).setValues(rows.map(function () { return [HW_RETIRED]; }));
  }
  const cleared = _hwRewriteDoc_();
  return _hwSay_(cleared, rows.length + ' row(s) retired' + (cleared ? '. Delete them from the ' + HW_TAB + ' tab to erase them.' : HW_DOC_STUCK));
}

/** Rewrites the doc now, if there is one. false: it still holds what it did. */
function _hwRewriteDoc_() {
  if (!PropertiesService.getScriptProperties().getProperty(CFG.PROP.HOW_I_WORK_DOC_ID)) return true;
  return generateBriefingDocs().written.indexOf('KOS_HOW_I_WORK') !== -1;
}

function _hwSay_(ok, message) {
  console.log('[HowIWork] ' + message);
  return { success: ok, message: message };
}
