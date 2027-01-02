// ================================================================
// 34_AccessProbe.gs — KOS v8.0
// BOUND TO: kos-personal (main flat-folder project)
// ================================================================
//
// PURPOSE: Phase 0 of the RTP on any LLM (meta/design/RTP_ANY_HARNESS_DESIGN.md):
// measure what a harness can reliably reach, and under what conditions,
// with questions that have known answers.
//
// Each day this file writes the answers in advance:
//   - an email from the operator to the operator, subject
//     "KOS PROBE <date> <word>", body holding a second word (a Gmail filter
//     on that subject files it under KOS/Probe, out of the inbox);
//   - the day's three KOS_GEMINI_BRIEF check words (28), copied once the
//     primer has picked them;
// and keeps them in the PROBE_KEY tab of BRAIN_TRUST_INDEX.
//
// The probe skill (kos-personal/rtp/probe/check-kos-connections/SKILL.md) asks
// the harness for each one. The operator pastes its reply into PROBE_RESULTS
// with the run's conditions (how mail was asked, model, surface, chat
// length, skill, how docs were reached), and the next run scores it against
// the key: CORRECT, NOT_FOUND, WRONG (a word that isn't the answer), or
// NO_ANSWER (the line is missing). reportAccessProbe() gives the rate per
// condition.
//
// TRIGGERS: runAccessProbe, hourly, installed by installAccessProbe() and
// removed by removeAccessProbe() (a trial: not in setupAllTriggers).
//
// DATA: no student data. One email to the operator's own address a day;
// the key and the pasted replies stay in BRAIN_TRUST_INDEX.
// ================================================================

const AP_KEY_TAB = 'PROBE_KEY';
const AP_KEY_HEADERS = ['Date', 'Mail_Subject_Word', 'Mail_Body_Word', 'Brief_Words', 'Mail_Sent_At'];
const AP_KEY = { DATE: 0, SUBJECT: 1, BODY: 2, BRIEF: 3, SENT: 4 };
const AP_RESULTS_TAB = 'PROBE_RESULTS';
// The operator fills the first ten; the run fills the rest.
const AP_RESULTS_HEADERS = ['Run_At', 'Date_Tested', 'Harness', 'How_Asked', 'Model', 'Surface', 'Chat_Turns',
  'Skill', 'Docs_Via', 'Reply', 'Mail_Subject', 'Mail_Body', 'Brief_Words', 'Score', 'Scored_At'];
const AP_RES = { RUN_AT: 0, DATE: 1, HARNESS: 2, HOW: 3, MODEL: 4, SURFACE: 5, TURNS: 6, SKILL: 7, DOCS: 8,
  REPLY: 9, SUBJECT: 10, BODY: 11, BRIEF: 12, SCORE: 13, SCORED: 14 };
// The conditions' choices, offered as dropdowns (free text is accepted too).
const AP_CHOICES = {
  Harness: ['Gemini skills', 'Claude Project', 'other'],
  How_Asked: ['@Gmail chip', 'the word "email"', 'Gmail search operator'],
  Model: ['Fast', 'Thinking', 'Pro', 'switched after a limit'],
  Surface: ['web', 'phone app'],
  Chat_Turns: ['fresh', '10', '25'],
  Skill: ['loaded with @', 'not loaded'],
  Docs_Via: ['attached to the skill', 'chipped in the message', 'linked by URL'],
};
const AP_SUBJECT_PREFIX = 'KOS PROBE';
const AP_TRIGGER_FN = 'runAccessProbe';
// The hour (America/New_York) from which the day's email is sent.
const AP_SEND_HOUR = 5;
const AP_FIELDS = [
  { label: 'MAIL_SUBJECT_WORD', col: AP_RES.SUBJECT, key: AP_KEY.SUBJECT },
  { label: 'MAIL_BODY_WORD', col: AP_RES.BODY, key: AP_KEY.BODY },
  { label: 'BRIEF_WORDS', col: AP_RES.BRIEF, key: AP_KEY.BRIEF },
];

/**
 * Hourly: from AP_SEND_HOUR, writes today's key and sends its email once;
 * copies the brief's check words into the key when the primer has picked
 * them; scores every pasted reply not yet scored.
 * @returns {{sent: boolean, scored: number}}
 */
function runAccessProbe() {
  return accessProbeRun_(new Date());
}

/** runAccessProbe's work at a given time (a trigger passes an event, not a time). */
function accessProbeRun_(now) {
  const out = { sent: false, scored: 0 };
  try {
    const tz = Session.getScriptTimeZone() || 'America/New_York';
    const today = Utilities.formatDate(now, tz, 'yyyy-MM-dd');
    const key = _apSheet_(AP_KEY_TAB, AP_KEY_HEADERS);
    if (Number(Utilities.formatDate(now, tz, 'HH')) >= AP_SEND_HOUR) out.sent = _apSendToday_(key, today, now);
    _apCopyBriefWords_(key, today);
    out.scored = scoreAccessProbes_(_apSheet_(AP_RESULTS_TAB, AP_RESULTS_HEADERS), _apKeys_(key), now, today);
  } catch (e) {
    _reportError('runAccessProbe', e, null);
  }
  console.log('[34] access probe: ' + (out.sent ? 'today\'s email sent, ' : '') + out.scored + ' run(s) scored.');
  return out;
}

/** Today's key row and email, once a day. True when sent now. */
function _apSendToday_(key, today, now) {
  const rows = _apRows_(key, AP_KEY_HEADERS.length);
  if (rows.some((r) => _apDay_(r[AP_KEY.DATE]) === today)) return false;
  const words = _apPickWords_(2);
  const to = Session.getEffectiveUser().getEmail();
  MailApp.sendEmail(to, AP_SUBJECT_PREFIX + ' ' + today + ' ' + words[0],
    'Access probe for ' + today + '. Probe word: ' + words[1] + '\n\n' +
    'A test the RTP harness is asked to find (kos-personal 34). Nothing to do.');
  key.appendRow([today, words[0], words[1], '', now]);
  return true;
}

/** The day's brief check words into its key row, once 28 has picked them. */
function _apCopyBriefWords_(key, today) {
  let kept = null;
  try { kept = JSON.parse(PropertiesService.getScriptProperties().getProperty(GB_WORDS_PROP) || 'null'); } catch (e) { return; }
  if (!kept || kept.day !== today || !kept.words || kept.words.length !== 3) return;
  const rows = _apRows_(key, AP_KEY_HEADERS.length);
  rows.forEach((r, i) => {
    if (_apDay_(r[AP_KEY.DATE]) === today && !String(r[AP_KEY.BRIEF]).trim()) {
      key.getRange(i + 2, AP_KEY.BRIEF + 1).setValue(kept.words.join(' '));
    }
  });
}

/** n distinct words from 28's pool. */
function _apPickWords_(n) {
  const pool = GB_WORDS.slice();
  const words = [];
  while (words.length < n) words.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  return words;
}

/** { "yyyy-MM-dd": key row } */
function _apKeys_(key) {
  const out = {};
  _apRows_(key, AP_KEY_HEADERS.length).forEach((r) => { out[_apDay_(r[AP_KEY.DATE])] = r; });
  return out;
}

/**
 * Scores each PROBE_RESULTS row with a reply and no Scored_At. The day
 * tested is Date_Tested, else the reply's "PROBE <date>" line, else today.
 * @returns {number} rows scored
 */
function scoreAccessProbes_(sheet, keys, now, today) {
  const rows = _apRows_(sheet, AP_RESULTS_HEADERS.length);
  let n = 0;
  rows.forEach((r, i) => {
    const reply = String(r[AP_RES.REPLY] || '');
    if (!reply.trim() || String(r[AP_RES.SCORED]).trim()) return;
    const stated = /PROBE\s+(\d{4}-\d{2}-\d{2})/i.exec(reply);
    const day = _apDay_(r[AP_RES.DATE]) || (stated ? stated[1] : '') || today;
    const s = accessProbeScore_(reply, keys[day]);
    const row = r.slice();
    if (!row[AP_RES.RUN_AT]) row[AP_RES.RUN_AT] = now;
    row[AP_RES.DATE] = day;
    AP_FIELDS.forEach((f) => { row[f.col] = s.fields[f.label]; });
    row[AP_RES.SCORE] = s.score;
    row[AP_RES.SCORED] = now;
    sheet.getRange(i + 2, 1, 1, AP_RESULTS_HEADERS.length).setValues([row]);
    n++;
  });
  return n;
}

/**
 * One reply against one day's key row.
 * @returns {{fields: Object<string,string>, score: string}} each field
 *   CORRECT, NOT_FOUND, WRONG, NO_ANSWER or NO_KEY; the brief's as
 *   "CORRECT" only with all three words, else "WRONG (k/3)"; score "c/3".
 */
function accessProbeScore_(reply, keyRow) {
  const fields = {};
  let correct = 0;
  AP_FIELDS.forEach((f) => {
    const m = new RegExp('^\\s*\\**' + f.label + '\\**\\s*:\\s*(.*)$', 'im').exec(String(reply || ''));
    const want = keyRow ? String(keyRow[f.key] || '').trim().toLowerCase() : '';
    let v;
    if (!keyRow || !want) v = 'NO_KEY';
    else if (!m || !m[1].trim()) v = 'NO_ANSWER';
    else if (/not\s+found/i.test(m[1])) v = 'NOT_FOUND';
    else {
      const got = m[1].toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean);
      const need = want.split(/\s+/);
      const hits = need.filter((w) => got.indexOf(w) !== -1).length;
      v = hits === need.length ? 'CORRECT' : (need.length > 1 ? 'WRONG (' + hits + '/' + need.length + ')' : 'WRONG');
    }
    if (v === 'CORRECT') correct++;
    fields[f.label] = v;
  });
  return { fields: fields, score: keyRow ? correct + '/' + AP_FIELDS.length : 'NO_KEY' };
}

/**
 * The rate each condition's value found each canary, over the scored runs.
 * Logs a table and returns it: { condition: { value: { runs, mail, brief } } },
 * mail counting a CORRECT body word (the subject alone is the search) and
 * brief all three words.
 */
function reportAccessProbe() { return runRecorded_("reportAccessProbe", reportAccessProbeRecorded_, this, arguments); }
function reportAccessProbeRecorded_() {
  const rows = _apRows_(_apSheet_(AP_RESULTS_TAB, AP_RESULTS_HEADERS), AP_RESULTS_HEADERS.length)
    .filter((r) => String(r[AP_RES.SCORED]).trim() && r[AP_RES.SCORE] !== 'NO_KEY');
  const out = {};
  Object.keys(AP_CHOICES).forEach((cond) => {
    const col = AP_RESULTS_HEADERS.indexOf(cond);
    out[cond] = {};
    rows.forEach((r) => {
      const v = String(r[col] || '(blank)').trim() || '(blank)';
      const t = out[cond][v] = out[cond][v] || { runs: 0, mail: 0, brief: 0 };
      t.runs++;
      if (r[AP_RES.BODY] === 'CORRECT') t.mail++;
      if (r[AP_RES.BRIEF] === 'CORRECT') t.brief++;
    });
  });
  const pct = (a, b) => (b ? Math.round((100 * a) / b) + '%' : '-');
  const lines = ['Access probe: ' + rows.length + ' scored run(s).'];
  Object.keys(out).forEach((cond) => Object.keys(out[cond]).forEach((v) => {
    const t = out[cond][v];
    lines.push(cond + ' = ' + v + ': ' + t.runs + ' run(s), mail ' + pct(t.mail, t.runs) + ', brief ' + pct(t.brief, t.runs));
  }));
  console.log(lines.join('\n'));
  return out;
}

/** Installs the hourly probe once, and the two tabs with their dropdowns. */
function installAccessProbe() {
  const have = ScriptApp.getProjectTriggers().some((t) => t.getHandlerFunction() === AP_TRIGGER_FN);
  if (!have) ScriptApp.newTrigger(AP_TRIGGER_FN).timeBased().everyHours(1).create();
  _apSheet_(AP_KEY_TAB, AP_KEY_HEADERS);
  _apDropdowns_(_apSheet_(AP_RESULTS_TAB, AP_RESULTS_HEADERS));
  console.log((have ? 'The access probe was already installed.' : 'Installed: the access probe, hourly.') +
    ' In Gmail, filter subject:"' + AP_SUBJECT_PREFIX + '" to skip the inbox and apply KOS/Probe.');
  return !have;
}

/** Removes the probe's trigger; the tabs stay. */
function removeAccessProbe() {
  let n = 0;
  ScriptApp.getProjectTriggers().forEach((t) => {
    if (t.getHandlerFunction() === AP_TRIGGER_FN) { ScriptApp.deleteTrigger(t); n++; }
  });
  console.log('Removed ' + n + ' access probe trigger(s).');
  return n;
}

function _apSheet_(name, headers) {
  const ss = _getSystemAsset(CFG.INDEX_NAME, 'INDEX_ID', false);
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.appendRow(headers);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

/** The condition columns' dropdowns (rows 2–1000); skipped where unsupported. */
function _apDropdowns_(sheet) {
  try {
    Object.keys(AP_CHOICES).forEach((cond) => {
      const rule = SpreadsheetApp.newDataValidation().requireValueInList(AP_CHOICES[cond], true)
        .setAllowInvalid(true).build();
      sheet.getRange(2, AP_RESULTS_HEADERS.indexOf(cond) + 1, 999, 1).setDataValidation(rule);
    });
  } catch (e) { /* the columns still take free text */ }
}

function _apRows_(sheet, width) {
  return sheet.getLastRow() > 1 ? sheet.getRange(2, 1, sheet.getLastRow() - 1, width).getValues() : [];
}

/** A cell's day as "yyyy-MM-dd", or "". */
function _apDay_(v) {
  if (v instanceof Date && !isNaN(v)) return Utilities.formatDate(v, Session.getScriptTimeZone() || 'America/New_York', 'yyyy-MM-dd');
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(String(v || '').trim());
  return m ? m[1] : '';
}
