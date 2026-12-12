// =============================================================================
// FILE: 38_OperatorQueue.gs
// TRIGGERS: none (the daily primer calls it).
//
// PURPOSE: The operator's queue in the daily primer (QoL lane Q1): what is
// overdue, due today and due this week, read each morning from
// meta/OPERATOR_QUEUE.json on the repo's main branch (the repo is public), so
// the primer follows every merged queue change with nothing to copy or sync.
// The repo is where the queue is edited; this only reads it. Also holds
// newestDriveFileNamed_, which the weekly review (26) uses.
//
// DATA BOUNDARY: reads one JSON file of step names, function names and
// dates over HTTPS; writes nothing. No student data is in the file or the line.
// =============================================================================

const OQ_SOURCE_URL = 'https://raw.githubusercontent.com/adamberneche-afk/KOS/main/meta/OPERATOR_QUEUE.json';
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

/** The primer's queue line. Never throws when main can't be read: it says so. */
function operatorQueueLine_(now) {
  const at = now || new Date();
  let rows;
  try {
    const resp = UrlFetchApp.fetch(OQ_SOURCE_URL, { muteHttpExceptions: true, followRedirects: true });
    const code = resp.getResponseCode();
    if (code !== 200) throw new Error('HTTP ' + code);
    const parsed = JSON.parse(resp.getContentText());
    rows = parsed && parsed.rows;
    if (!Array.isArray(rows)) throw new Error('no rows');
  } catch (e) {
    return 'Operator queue: could not read meta/OPERATOR_QUEUE.json from the repo (' + String(e && e.message || e).slice(0, 80) + '); the newest handoff has the table.';
  }
  const g = operatorQueueGroups_(rows, at);
  const parts = [
    g.overdue.length + ' overdue',
    g.today.length + ' due today',
    g.week.length + ' due this week',
    g.undated.length + ' undated',
  ];
  let line = 'Operator queue: ' + parts.join(', ') + '.';
  if (g.overdue.length) line += ' Overdue: ' + _oqList_(g.overdue) + '.';
  if (g.today.length) line += ' Today: ' + _oqList_(g.today) + '.';
  if (!g.overdue.length && !g.today.length && g.week.length) line += ' Next: ' + _oqName_(g.week[0]) + ', ' + g.week[0].due + '.';
  if (g.overdue.length) line += ' Tell Claude Code what is done so the rows are marked.';
  return line;
}
