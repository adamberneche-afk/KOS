// =============================================================================
// FILE: 38_OperatorQueue.gs
// TRIGGERS: none (the daily primer calls it).
//
// PURPOSE: The operator's queue in the daily primer (QoL lane Q1): what is
// overdue, due today and due this week, read from OPERATOR_QUEUE.json in
// Drive. The file is the repo's meta/OPERATOR_QUEUE.json, put there by
// `node tools/operator-queue/build.js --out <a Drive-synced folder>` or by
// Claude Code; the newest copy by that name is read. The repo is where the
// queue is edited; this only reads it.
//
// DATA BOUNDARY: reads one JSON file of step names, function names and
// dates; writes nothing. No student data is in the file or the line.
// =============================================================================

const OQ_FILE_NAME = 'OPERATOR_QUEUE.json';
const OQ_SCAN_MAX = 20;
const OQ_LIST_MAX = 5;

/**
 * The newest file in Drive with this exact name that is not in the trash, as
 * { file, at } (at: its last update in ms), or null. Looks at the first
 * `max` matches. Also the weekly review's (26).
 */
function newestDriveFileNamed_(name, max) {
  const it = DriveApp.getFilesByName(name);
  let newest = null;
  let seen = 0;
  while (it.hasNext() && seen < (max || OQ_SCAN_MAX)) {
    seen++;
    const f = it.next();
    if (f.isTrashed && f.isTrashed()) continue;
    const at = f.getLastUpdated ? new Date(f.getLastUpdated()).getTime() : 0;
    if (!newest || at > newest.at) newest = { file: f, at: at };
  }
  return newest;
}

/** yyyy-MM-dd, `days` after `now`, in the script's time zone. */
function _oqDay_(now, days) {
  return Utilities.formatDate(new Date(now.getTime() + (days || 0) * 24 * 3600 * 1000), Session.getScriptTimeZone(), 'yyyy-MM-dd');
}

/**
 * The open rows grouped against `now`: overdue (due before today), today,
 * the next six days, and undated. A row with a done date is not open.
 */
function operatorQueueGroups_(rows, now) {
  const today = _oqDay_(now, 0);
  const weekEnd = _oqDay_(now, 6);
  const g = { overdue: [], today: [], week: [], undated: [], later: 0, done: 0 };
  (rows || []).forEach(function (r) {
    if (!r || typeof r !== 'object') return;
    if (r.done) { g.done++; return; }
    const due = /^\d{4}-\d{2}-\d{2}$/.test(String(r.due || '')) ? String(r.due) : '';
    if (!due) g.undated.push(r);
    else if (due < today) g.overdue.push(r);
    else if (due === today) g.today.push(r);
    else if (due <= weekEnd) g.week.push(r);
    else g.later++;
  });
  const byDue = function (a, b) { return a.due < b.due ? -1 : a.due > b.due ? 1 : 0; };
  g.overdue.sort(byDue);
  g.week.sort(byDue);
  return g;
}

function _oqName_(r) {
  return String(r.title || r.id || '?') + (r.function ? ' (' + r.function + '())' : '');
}

function _oqList_(rows) {
  const shown = rows.slice(0, OQ_LIST_MAX).map(_oqName_).join('; ');
  return shown + (rows.length > OQ_LIST_MAX ? '; and ' + (rows.length - OQ_LIST_MAX) + ' more' : '');
}

/** The primer's queue line. Never throws for a missing or bad file: it says so. */
function operatorQueueLine_(now) {
  const at = now || new Date();
  const found = newestDriveFileNamed_(OQ_FILE_NAME, OQ_SCAN_MAX);
  if (!found) {
    return 'Operator queue: no ' + OQ_FILE_NAME + ' in Drive yet (node tools/operator-queue/build.js --out <a Drive-synced folder>, or ask Claude Code to put it there).';
  }
  let rows;
  try {
    const parsed = JSON.parse(found.file.getBlob().getDataAsString());
    rows = parsed && parsed.rows;
    if (!Array.isArray(rows)) throw new Error('no rows');
  } catch (e) {
    return 'Operator queue: ' + OQ_FILE_NAME + ' could not be read (' + String(e && e.message || e).slice(0, 80) + ').';
  }
  const g = operatorQueueGroups_(rows, at);
  const updated = found.at ? Utilities.formatDate(new Date(found.at), Session.getScriptTimeZone(), 'yyyy-MM-dd') : 'unknown';
  const parts = [
    g.overdue.length + ' overdue',
    g.today.length + ' due today',
    g.week.length + ' due this week',
    g.undated.length + ' undated',
  ];
  let line = 'Operator queue (file updated ' + updated + '): ' + parts.join(', ') + '.';
  if (g.overdue.length) line += ' Overdue: ' + _oqList_(g.overdue) + '.';
  if (g.today.length) line += ' Today: ' + _oqList_(g.today) + '.';
  if (!g.overdue.length && !g.today.length && g.week.length) line += ' Next: ' + _oqName_(g.week[0]) + ', ' + g.week[0].due + '.';
  if (g.overdue.length) line += ' Tell Claude Code what is done so the rows are marked.';
  return line;
}
