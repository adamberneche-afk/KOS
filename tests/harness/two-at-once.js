'use strict';
// Two runs at the same moment, over the sandbox's mock sheets. Each run sees
// what is committed plus its own writes, and its writes are committed by
// flush(), by appendRow() (which writes at once, after the real last row) or
// when the run ends, as in Google Sheets.
//
// atEveryMoment(setup, check) runs the pair once for each sheet call the first
// run makes, starting the second just before that call. A second run that
// meets the first one's lock waits until it is released. setup() returns a
// fresh { sandbox, ss, first, second, sameProject }; the script lock is shared
// only when sameProject is true, as two Apps Script projects never share one.
// The second run isn't stopped partway: it runs whole once started.

function pair(env, startAt) {
  const { sandbox, ss, first, second, sameProject } = env;
  const real = { get: ss.getSheetByName.bind(ss), insert: ss.insertSheet.bind(ss) };
  const shared = { held: false };
  let calls = 0, started = false, waiting = false, current = null;

  const newRun = () => ({ pending: [], lock: sameProject ? shared : { held: false } });
  const commit = (run) => {
    run.pending.forEach((w) => real.get(w.tab).getRange(w.at[0], w.at[1], w.at[2], w.at[3]).setValues(w.values));
    run.pending = [];
  };
  const runWhole = (fn) => {
    const outer = current;
    current = newRun();
    try { return fn(); } finally { commit(current); current = outer; }
  };
  const startSecond = () => {
    if (started) return;
    if (current.lock.held && sameProject) { waiting = true; return; }
    started = true;
    waiting = false;
    env.secondResult = runWhole(second);
  };
  let inFirst = false;
  const step = () => {
    if (!inFirst || started || waiting) return;
    if (calls++ === startAt) { inFirst = false; startSecond(); inFirst = true; }
  };

  // The tab as the current run sees it: a copy, with that run's own writes.
  const seen = (tab) => {
    const sheet = real.get(tab);
    const copy = Object.create(Object.getPrototypeOf(sheet));
    Object.assign(copy, { name: tab, rows: sheet.rows.map((r) => r.slice()) });
    current.pending.filter((w) => w.tab === tab).forEach((w) => copy.getRange(...w.at).setValues(w.values));
    return copy;
  };
  const range = (tab, at) => {
    const write = (values) => { step(); seen(tab).getRange(...at).setValues(values); current.pending.push({ tab, at, values: values.map((r) => r.slice()) }); return r; };
    const r = {
      getValues() { step(); return seen(tab).getRange(...at).getValues(); },
      getValue() { step(); return seen(tab).getRange(...at).getValue(); },
      setValues: write,
      setValue(v) { return write([[v]]); },
    };
    ['setNumberFormat', 'setFontWeight', 'setBackground', 'setFontSize'].forEach((m) => { r[m] = () => { step(); return r; }; });
    return r;
  };
  const sheet = (tab) => (real.get(tab) ? {
    getName: () => tab,
    getLastRow() { step(); return seen(tab).getLastRow(); },
    getLastColumn() { step(); return seen(tab).getLastColumn(); },
    getMaxRows: () => real.get(tab).getMaxRows(),
    setFrozenRows() {},
    getDataRange() { const s = seen(tab); return range(tab, [1, 1, Math.max(1, s.getLastRow()), Math.max(1, s.getLastColumn())]); },
    getRange: (row, col, rows = 1, cols = 1) => range(tab, [row, col, rows, cols]),
    appendRow(values) { step(); commit(current); real.get(tab).appendRow(values); return this; },
  } : null);

  ss.getSheetByName = sheet;
  ss.insertSheet = (tab) => { step(); real.insert(tab); return sheet(tab); };
  sandbox.SpreadsheetApp.flush = () => { step(); commit(current); };
  sandbox.LockService.getScriptLock = () => ({
    waitLock() { if (current.lock.held) throw new Error('a run waited for a lock it holds itself'); current.lock.held = true; },
    tryLock() { this.waitLock(); return true; },
    releaseLock() { current.lock.held = false; if (waiting) { inFirst = false; startSecond(); inFirst = true; } },
    hasLock: () => current.lock.held,
  });

  env.firstResult = runWhole(() => { inFirst = true; try { return first(); } finally { inFirst = false; } });
  if (!started) env.secondResult = runWhole(second);
  ss.getSheetByName = real.get;
  ss.insertSheet = real.insert;
  return started && calls > startAt;
}

// check(env, moment) after each pair. Returns how many moments were tried.
function atEveryMoment(setup, check) {
  for (let moment = 0; ; moment++) {
    const env = setup();
    const inside = pair(env, moment);
    check(env, moment);
    if (!inside) return moment;
    if (moment > 2000) throw new Error('the first run never ends');
  }
}

module.exports = { atEveryMoment };
