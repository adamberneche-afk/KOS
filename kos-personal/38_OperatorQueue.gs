// =============================================================================
// FILE: 38_OperatorQueue.gs
// TRIGGERS: none (the daily primer calls it).
//
// PURPOSE: The operator's queue in the daily primer (QoL lane Q1): what is
// overdue, due today and due this week, and the batch of steps the operator is
// on: the first with one open. The other batches are not named. The rows are
// meta/OPERATOR_QUEUE.json, generated into 38b_OperatorQueueData.gs by
// tools/operator-queue/build.js: Apps Script can't read the repo, so the queue
// travels as code and reaches the primer with kos-personal's next push. The
// dates are compared with today here, so a pushed queue stays right day by
// day. Also holds newestDriveFileNamed_, which the weekly review (26) uses.
//
// DATA BOUNDARY: reads the generated rows (step names, function names and
// dates); writes nothing. No student data is in the rows or the line.
// =============================================================================

const OQ_SCAN_MAX = 20;
const OQ_LIST_MAX = 5;

/**
 * The newest file this account owns with this exact name, not in the trash, as
 * { file, at } (at: its last update in ms), or null. Looks at the first
 * `max` matches. Also the weekly review's (26).
 */
function newestDriveFileNamed_(name, max) {
  const it = ownDriveItemsNamed_(name, false);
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

// The batch the operator is on: the first with an open step, as
// { title, when, rows }, or null.
function _oqBatch_(rows, batches) {
  for (let i = 0; i < batches.length; i++) {
    const open = rows.filter(function (r) { return r && !r.done && r.batch === batches[i].id; });
    if (open.length) return { title: batches[i].title, when: batches[i].when, rows: open };
  }
  return null;
}

/** The primer's queue line, from the generated rows and batches (38b) unless they are given. */
function operatorQueueLine_(now, rows, batches) {
  const at = now || new Date();
  rows = rows || OPERATOR_QUEUE_ROWS;
  const g = operatorQueueGroups_(rows, at);
  const on = _oqBatch_(rows, batches || OPERATOR_QUEUE_BATCHES);
  const parts = [
    g.overdue.length + ' overdue',
    g.today.length + ' due today',
    g.week.length + ' due this week',
    (g.overdue.length + g.today.length + g.week.length + g.undated.length + g.later) + ' open in all',
  ];
  let line = 'Operator queue (as of the last kos-personal push): ' + parts.join(', ') + '.';
  if (g.overdue.length) line += ' Overdue: ' + _oqList_(g.overdue) + '.';
  if (g.today.length) line += ' Today: ' + _oqList_(g.today) + '.';
  if (!g.overdue.length && !g.today.length && g.week.length) line += ' Next: ' + _oqName_(g.week[0]) + ', ' + g.week[0].due + '.';
  if (on) line += ' You are on "' + on.title + '" (' + on.when + '), ' + on.rows.length + (on.rows.length === 1 ? ' step: ' : ' steps: ') + _oqList_(on.rows) + '.';
  if (g.overdue.length) line += ' Tell Claude Code what is done so the rows are marked.';
  return line;
}
