'use strict';
// A small, in-memory fake of the Google Apps Script Sheets/Properties/
// Session APIs, just deep enough to load and exercise a real .gs file's
// source without touching a real Google account. Rebuilds the same kind of
// harness leader-hub/README.md describes past sessions using ad hoc
// (verify_ee2.js) and never committing — this version is committed and
// wired into CI specifically so it doesn't have to be rebuilt from scratch
// again next time something in EmailBridge.gs changes.
//
// Started as only what EmailBridge.gs's AI-queue and Organization Sync
// functions call (PropertiesService, SpreadsheetApp, Session) and has grown
// one mock at a time as tests needed them. Now also: CacheService,
// LockService, AddOnsResponseService, DriveApp, DocumentApp, FormApp
// (reading a form's structure only; see makeFormAppMock), SlidesApp (a
// deck's structure only; makeSlidesAppMock), Utilities
// (unzip reads real ZIP bytes, as zipBase64() builds them), Logger, MailApp and ScriptApp.
//
// GmailApp and ContentService remain deliberately unmocked — loading a file
// that references them still works (those globals are only named inside
// function bodies, and JS doesn't resolve a body's free variables until it
// runs), but calling doPost
// from a test using this sandbox throws ReferenceError by design.
//
// GmailApp's absence is worth keeping. No cas-ccps code calls it, and
// nothing should start: GmailApp needs a real Gmail OAuth scope declared
// in the calling project's manifest (leader-hub's EmailBridge.gs — the
// one real consumer — declares gmail.readonly + gmail.compose for
// exactly the methods it calls; a project needing to send/modify/delete
// would need more, see tools/gas-lint/scope-map.json's own GmailApp
// note), where MailApp needs only script.send_mail, which every
// mail-sending cas-ccps project already declares. A ReferenceError here
// is a cheaper way to discover a missing scope than a scope-consent
// prompt in production. (cas-ccps:family-sentinel reads mail through the
// advanced Gmail service instead, `Gmail`, in its own project with its
// own gmail.modify scope; its test passes a fake `Gmail` as an extra
// global rather than this harness growing one.)

// In Apps Script, JavaScript's local time zone is the script's time zone.
// Session.getScriptTimeZone() below reports America/New_York, so the host
// process runs in it too; otherwise `new Date('2026-03-04T00:00:00')` is
// UTC midnight here but New York midnight in production, and
// Utilities.formatDate() (which honors its timeZone argument) shows the
// wrong day.
const HARNESS_SCRIPT_TIME_ZONE = 'America/New_York';
process.env.TZ = HARNESS_SCRIPT_TIME_ZONE;

const vm = require('vm');
const fs = require('fs');
const crypto = require('crypto');

// See tests/harness/vm-run.js's crossRealmSafe for why this exists: a
// plain object/array returned by a function that ran inside the vm
// context has a different realm than the test file calling it, which
// makes assert.deepStrictEqual report a false mismatch even when the
// value is correct. structuredClone rebuilds it using the caller's own
// built-ins before handing it back.
//
// CONSEQUENCE FOR CALLERS: every non-function name on `exported` (CFG
// included) goes through this clone, so it is a SNAPSHOT — mutating
// exported.CFG.SOME_VALUE from a test changes nothing the code under
// test reads, and a mock object with methods (e.g. a Sheet returned by
// exported._getOrCreateSheet()) comes back stripped down to plain data,
// with every method gone (found via 10_Turnstile.gs's own test file,
// which needs a live sheet to keep calling appendRow() on).
// For a sheet, get it from the live spreadsheet instead — call
// ss.getSheetByName()/insertSheet() directly on an `ss` obtained via
// sandbox.SpreadsheetApp, never through `exported`. For a value like CFG,
// `sandbox.__exported.<name>` is the same object the vm code itself
// reads, grabbed here before the clone — mutate that instead.
function crossRealmSafe(value) {
  if (value === null || typeof value !== 'object') return value;
  return structuredClone(value);
}

class FakeRange {
  // Validated the way real Sheets does, with its messages. The mock used to
  // accept a 0-row range and hand back [], so removing a
  // `getLastRow() <= 1` guard passed every test while production threw on
  // any empty tab.
  constructor(sheet, row, col, numRows, numCols) {
    if (!(row >= 1)) throw new Error('The starting row of the range is too small.');
    if (!(col >= 1)) throw new Error('The starting column of the range is too small.');
    if (!(numRows >= 1)) throw new Error('The number of rows in the range must be at least 1.');
    if (!(numCols >= 1)) throw new Error('The number of columns in the range must be at least 1.');
    this.sheet = sheet;
    this.row = row;
    this.col = col;
    this.numRows = numRows;
    this.numCols = numCols;
  }
  setValues(values) {
    // Real Sheets refuses data whose shape doesn't match the range; the mock
    // used to truncate it, or write undefined, silently.
    if (!Array.isArray(values) || values.length !== this.numRows) {
      throw new Error('The number of rows in the data does not match the number of rows in the range. ' +
        'The data has ' + (Array.isArray(values) ? values.length : 0) + ' but the range has ' + this.numRows + '.');
    }
    values.forEach((line) => {
      if (!Array.isArray(line) || line.length !== this.numCols) {
        throw new Error('The number of columns in the data does not match the number of columns in the range. ' +
          'The data has ' + (Array.isArray(line) ? line.length : 0) + ' but the range has ' + this.numCols + '.');
      }
    });
    for (let r = 0; r < this.numRows; r++) {
      const targetRow = this.row - 1 + r;
      while (this.sheet.rows.length <= targetRow) this.sheet.rows.push([]);
      for (let c = 0; c < this.numCols; c++) {
        this.sheet.rows[targetRow][this.col - 1 + c] = values[r][c];
      }
    }
    return this;
  }
  // "" for a cell that holds no formula.
  getFormulas() {
    return this.getValues().map((row) => row.map((v) => (typeof v === 'string' && v[0] === '=' ? v : '')));
  }
  getValues() {
    const out = [];
    for (let r = 0; r < this.numRows; r++) {
      const sourceRow = this.sheet.rows[this.row - 1 + r] || [];
      const line = [];
      for (let c = 0; c < this.numCols; c++) {
        const v = sourceRow[this.col - 1 + c];
        line.push(v === undefined ? '' : v);
      }
      out.push(line);
    }
    return out;
  }
  // Single-cell convenience API — real Range.setValue()/getValue() act on
  // the top-left cell of the range regardless of its size. Several cas-ccps
  // files call sheet.getRange(row, col) (a single cell, no numRows/numCols)
  // then .setValue()/.getValue() directly, rather than the array-shaped
  // setValues()/getValues() above.
  setValue(value) {
    const targetRow = this.row - 1;
    while (this.sheet.rows.length <= targetRow) this.sheet.rows.push([]);
    this.sheet.rows[targetRow][this.col - 1] = value;
    return this;
  }
  getValue() {
    const sourceRow = this.sheet.rows[this.row - 1] || [];
    const v = sourceRow[this.col - 1];
    return v === undefined ? '' : v;
  }
  // Real Apps Script API — blanks every cell in the range without
  // shifting any other row (unlike Sheet.deleteRow(), which removes the
  // row entirely and shifts everything below it up by one — see
  // 35_FlowPreflightAndCanary.js's own header on exactly this
  // distinction: cleanUpFlow1Canary() needs row numbers below the
  // cleared row to stay stable for anything else that tracks rows by
  // absolute position).
  clearContent() {
    return this.setValues(
      Array.from({ length: this.numRows }, () => Array.from({ length: this.numCols }, () => ''))
    );
  }
  // Real Apps Script API — cosmetic formatting calls. Every setup/tab-
  // creation function in this repo chains these right after writing a
  // header row (setFontWeight('bold'), setBackground('#f3f3f3')) or
  // forces a column to plain-text format (setNumberFormat('@'), see
  // 22_LessonContextHandler.js's own comment on the ISO-date-autoconvert
  // bug this prevents). No test in this repo asserts on formatting
  // itself — these exist only so a file that calls them can load and
  // run at all, chainable no-ops like the rest of this mock.
  setFontWeight() { return this; }
  setFontSize() { return this; }
  setBackground() { return this; }
  setNumberFormat() { return this; }
}

function _cellHasContent_(v) { return v !== '' && v !== null && v !== undefined; }
function _rowHasContent_(r) { return !!r && r.some(_cellHasContent_); }

class FakeSheet {
  constructor(name) {
    this.name = name;
    this.rows = [];
    this.frozenRows = 0;
  }
  getName() { return this.name; }
  setName(n) { this.name = n; return this; }
  // Real Apps Script API — Sheet.getParent(), the spreadsheet holding it.
  // First needed by cas-ccps 68's _lpShare_ (a form part's snapshot doc is
  // found in the same spreadsheet's FormSnapshots tab, Phase 4b).
  getParent() { return this._parent || null; }
  // Real Sheets appends after the last row with content, not after rows
  // that were cleared.
  appendRow(arr) {
    this.rows.length = this.getLastRow();
    this.rows.push(arr.slice());
    return this;
  }
  // Real Sheets: the last row with any content. A row whose cells were
  // cleared (clearContent, setValue('')) no longer counts, which this mock
  // used to miss: it counted every row ever written.
  getLastRow() {
    for (let i = this.rows.length - 1; i >= 0; i--) {
      if (_rowHasContent_(this.rows[i])) return i + 1;
    }
    return 0;
  }
  getRange(row, col, numRows = 1, numCols = 1) {
    if (typeof row === 'string') return this._a1Range_(row);
    return new FakeRange(this, row, col, numRows, numCols);
  }
  // Real Apps Script API — getRange(a1Notation): "A1", "A1:C3", "1:1" (whole
  // rows) and "A:C" (whole columns). Whole rows span the sheet's used width,
  // whole columns its used height, at least one cell either way.
  _a1Range_(a1) {
    const colNum = (letters) => letters.toUpperCase().split('').reduce((n, ch) => n * 26 + (ch.charCodeAt(0) - 64), 0);
    const width = Math.max(1, this.getLastColumn());
    const height = Math.max(1, this.getLastRow());
    const parts = String(a1).trim().split(':');
    const parse = (ref) => {
      const m = /^([A-Za-z]*)(\d*)$/.exec(ref);
      if (!m || (!m[1] && !m[2])) throw new Error('Range not found');
      return { col: m[1] ? colNum(m[1]) : null, row: m[2] ? parseInt(m[2], 10) : null };
    };
    const a = parse(parts[0]);
    const b = parts[1] !== undefined ? parse(parts[1]) : a;
    const r1 = a.row || 1, r2 = b.row || (a.row ? r1 : height);
    const c1 = a.col || 1, c2 = b.col || (a.col ? c1 : width);
    return new FakeRange(this, r1, c1, r2 - r1 + 1, c2 - c1 + 1);
  }
  // Real Sheets: A1 to the last row and column with content; an empty
  // sheet's data range is A1, never 0 rows.
  getDataRange() {
    return new FakeRange(this, 1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn()));
  }
  setFrozenRows(n) { this.frozenRows = n; return this; }
  // Real Apps Script API — Sheet.getMaxRows(), every row the grid has, used
  // or not: a new sheet has 1000. First needed by cas-ccps 23's
  // createWarmUpTabs_ (it formats a column as text down the whole grid),
  // which the nightly-jobs tests use to make the warm-up tabs.
  getMaxRows() { return Math.max(1000, this.rows.length); }
  // Recorded rather than ignored, like setFrozenRows above: which columns an
  // export freezes is a real assertion a test may want to make (the SCR
  // export freezes both identifying columns, not just the name).
  setFrozenColumns(n) { this.frozenColumns = n; return this; }
  clear() { this.rows = []; return this; }
  // Real Apps Script API — Sheet.clearContents(): the cells emptied, the
  // formats and frozen rows kept (31's and 32's imports).
  clearContents() { this.rows = []; return this; }
  deleteRow(rowNum1Based) { this.rows.splice(rowNum1Based - 1, 1); }
  // Real Apps Script API — Sheet.deleteRows(rowPosition, howMany), the
  // bulk form of deleteRow() above. archiveErrorLog() needs it: sweeping a
  // 15,000-row backlog one deleteRow() call at a time does not finish
  // inside Apps Script's 6-minute ceiling.
  deleteRows(rowNum1Based, howMany) { this.rows.splice(rowNum1Based - 1, howMany); }
  // Real Apps Script API — the sheet's used-range column count. Same
  // width calculation as getDataRange() above (the widest row seen so
  // far), 0 rather than 1 on a genuinely empty sheet (matching real
  // Sheets: getLastColumn() on a blank sheet is 0, unlike getDataRange()
  // which always returns at least a 1x1 range).
  getLastColumn() {
    let last = 0;
    for (const r of this.rows) {
      for (let c = r.length - 1; c >= last; c--) {
        if (_cellHasContent_(r[c])) { last = c + 1; break; }
      }
    }
    return last;
  }
  // Real Apps Script API — Sheet.createTextFinder(text).findAll(): the cells
  // whose shown text contains it, in any case (a TextFinder's defaults), or is
  // the whole of it with matchEntireCell(true).
  createTextFinder(text) {
    const want = String(text).toLowerCase();
    let whole = false;
    const finder = {
      matchEntireCell: (on) => { whole = on; return finder; },
      findAll: () => {
        const found = [];
        this.rows.forEach((row, r) => row.forEach((v, c) => {
          const shown = String(v === null || v === undefined ? '' : v).toLowerCase();
          if (whole ? shown === want : shown.includes(want)) found.push(this.getRange(r + 1, c + 1));
        }));
        return found;
      },
    };
    return finder;
  }
  // Cosmetic only — no test in this repo asserts on column width.
  autoResizeColumns() { return this; }
  // Real Apps Script API — inserts a blank column before the given 1-based
  // column index, shifting every later column in every row right by one.
  // kos-personal/4_Vector_Router.gs's promotion paths
  // (_checkPromotionCandidates, pinThemeToCore) use this to grow
  // VECTOR_MATRIX by one theme column when a theme graduates.
  insertColumnBefore(colPos1Based) {
    this.rows.forEach((row) => { row.splice(colPos1Based - 1, 0, ''); });
    return this;
  }
  // Real Apps Script API — the inverse of insertColumnBefore above.
  // cas-ccps/scripts/38_LedgerSchemaGuard.js's repairLedgerSchema() uses
  // deleteColumns() to remove one drifted column and pull every later
  // field back into its canonical position.
  deleteColumns(colPos1Based, howMany) {
    const n = howMany === undefined ? 1 : howMany;
    this.rows.forEach((row) => { row.splice(colPos1Based - 1, n); });
    return this;
  }
  deleteColumn(colPos1Based) { return this.deleteColumns(colPos1Based, 1); }
}

class FakeSpreadsheet {
  constructor(name) {
    this.name = name;
    this.id = 'fake-ss-' + (++FakeSpreadsheet._counter);
    this.sheets = [new FakeSheet('Sheet1')];
    this.sheets[0]._parent = this;
  }
  getId() { return this.id; }
  getName() { return this.name; }
  getUrl() { return 'https://docs.google.com/spreadsheets/d/' + this.id + '/edit'; }
  getSheets() { return this.sheets; }
  getSheetByName(name) { return this.sheets.find((s) => s.name === name) || null; }
  // Real Sheets refuses a duplicate name, and names an unnamed sheet
  // "SheetN" with the next free N.
  insertSheet(name) {
    if (name === undefined || name === null || name === '') {
      let n = this.sheets.length + 1;
      while (this.getSheetByName('Sheet' + n)) n++;
      name = 'Sheet' + n;
    }
    if (this.getSheetByName(name)) {
      throw new Error('A sheet with the name "' + name + '" already exists. Please enter another name.');
    }
    const s = new FakeSheet(name);
    s._parent = this;
    this.sheets.push(s);
    return s;
  }
  // A newly created spreadsheet's default first sheet. Real GAS returns
  // whichever sheet is currently selected; with no UI there is no selection,
  // so the first sheet is the only sensible answer — and it is what the one
  // pattern that uses this actually means. exportToWorkbookGrid_() calls
  // getActiveSheet() on a spreadsheet it just created, to rename Sheet1 into
  // the first real tab rather than leave an empty one behind.
  getActiveSheet() { return this.sheets[0]; }
}
FakeSpreadsheet._counter = 0;

// Real Apps Script API — the modal-dialog UI object SpreadsheetApp.getUi()/
// DocumentApp.getUi() return. Several admin-facing entry points (e.g.
// 35_FlowPreflightAndCanary.js's runFlowPreflightCheckNow()/
// runFlow1CanaryNow()) call .alert() as their one visible side effect —
// this mock records every call (text and button choice) so a test can
// assert on what the user would have seen, rather than needing to mock
// it away silently. alert() supports both the single-message form and
// the (title, message, buttonSet) form real Apps Script accepts;
// promptResponse lets a test script a canned Button answer for any
// alert with an OK_CANCEL/YES_NO button set, defaulting to OK/YES so a
// script that doesn't care about the branch still proceeds.
function makeUiMock(promptResponse) {
  const calls = [];
  const ButtonSet = { OK: 'OK', OK_CANCEL: 'OK_CANCEL', YES_NO: 'YES_NO' };
  const Button = { OK: 'OK', CANCEL: 'CANCEL', YES: 'YES', NO: 'NO', CLOSE: 'CLOSE' };
  return {
    _calls: calls,
    ButtonSet,
    Button,
    alert(...args) {
      const call = args.length >= 2
        ? { title: args[0], message: args[1], buttonSet: args[2] }
        : { title: null, message: args[0], buttonSet: null };
      calls.push(call);
      return promptResponse !== undefined ? promptResponse : Button.OK;
    },
  };
}

function makeSpreadsheetAppMock() {
  const registry = new Map();
  const ui = makeUiMock();
  return {
    _registry: registry,
    create(name) {
      const ss = new FakeSpreadsheet(name);
      registry.set(ss.getId(), ss);
      return ss;
    },
    openById(id) {
      if (!registry.has(id)) throw new Error('Spreadsheet not found: ' + id);
      return registry.get(id);
    },
    // Real Apps Script API — several files call SpreadsheetApp.flush()
    // after a batch of writes to force them out before the next read. A
    // no-op here is correct: this mock's writes (FakeRange.setValue(s))
    // already apply synchronously, so there is nothing to flush.
    flush() {},
    getUi() { return ui; },
  };
}

function makePropertiesServiceMock() {
  const store = new Map();
  const scriptProperties = {
    getProperty(key) { return store.has(key) ? store.get(key) : null; },
    setProperty(key, value) { store.set(key, String(value)); return scriptProperties; },
    deleteProperty(key) { store.delete(key); return scriptProperties; },
    // Real Apps Script API — getConfig_() (00_SharedConfig.js) reads every
    // Script Property at once via getProperties(), and several cron-style
    // functions (e.g. 25_WarmUpWriter.js's _checkCronHealth_) batch-write
    // several keys at once via setProperties(). Both were missing here,
    // which made any file calling either throw "is not a function" for a
    // reason that had nothing to do with the logic actually under test.
    getProperties() { return Object.fromEntries(store); },
    setProperties(properties, deleteAllOthers) {
      if (deleteAllOthers) store.clear();
      Object.keys(properties || {}).forEach((k) => store.set(k, String(properties[k])));
      return scriptProperties;
    },
  };
  return { getScriptProperties() { return scriptProperties; } };
}

function makeSessionMock(email = 'teacher@example.com') {
  return {
    getActiveUser() { return { getEmail() { return email; } }; },
    getEffectiveUser() { return { getEmail() { return email; } }; },
    // Real Apps Script API — needs no OAuth scope (unlike
    // getActiveUser()/getEffectiveUser()), which is exactly why
    // CreateWarmUpDocStep.gs uses this rather than a hardcoded timezone
    // string; see that file's own header. A fixed value is enough here —
    // no test in this repo needs real per-environment timezone behavior.
    getScriptTimeZone() { return HARNESS_SCRIPT_TIME_ZONE; },
  };
}

// Real Apps Script API — get()/put()/remove() on getScriptCache(). No TTL
// enforcement (a unit test controls its own clock only via explicit
// remove() calls, not real elapsed time) — good enough for testing the
// cache-hit/cache-miss/invalidation logic itself, not for testing expiry
// timing, which no test in this repo needs.
function makeCacheServiceMock() {
  const store = new Map();
  const cache = {
    get(key) { return store.has(key) ? store.get(key) : null; },
    put(key, value /* , ttlSeconds — ignored, see comment above */) { store.set(key, String(value)); },
    remove(key) { store.delete(key); },
  };
  return { getScriptCache() { return cache; }, getUserCache() { return cache; } };
}

// Real Apps Script API — a no-op lock. A synchronous VM sandbox can never
// exercise real cross-request contention (there's only ever one thread of
// execution), so this exists purely so a file that calls
// LockService.getScriptLock().waitLock()/.releaseLock() (e.g. SCR.gs,
// guarding its read-modify-write of the scores sheet against two
// overlapping flushes) can load and run at all. A test of two runs at the
// same moment uses two-at-once.js.
function makeLockServiceMock() {
  // hasLock() tracks the real state: true only between an acquire and a
  // release. It used to always return true, which hid a nested-lock bug in
  // kos-personal (an inner releaseLock() freeing the caller's lock).
  let held = false;
  const lock = {
    waitLock() { held = true; },
    tryLock() { held = true; return true; },
    releaseLock() { held = false; },
    hasLock() { return held; },
  };
  return { getScriptLock() { return lock; }, getUserLock() { return lock; }, getDocumentLock() { return lock; } };
}

// Real Workspace Add-ons API — the Studio custom-step output wrapper
// (cas-ccps/studio-steps/*.gs, archive/2026-27-Q1/kos-personal/archive/studio-steps/*.gs). A step's
// onXExecute never returns its output values directly; every one funnels
// them through StepsShared.gs's stringVar_()/intVar_() ->
// buildOutputRenderAction_() chain, built on top of
// AddOnsResponseService.newVariableData()/newReturnOutputVariablesAction()/
// newHostAppAction()/newRenderActionBuilder(). This mock keeps each
// variable's value in the same { stringValues: [...] } / { intValues: [...] }
// shape the real API uses (and the same shape these steps themselves read
// *inputs* in via inStr_()) so a test can assert on
// result.variables.someOutputId.stringValues[0] without needing to know
// anything about the real API's internal wiring.
function makeAddOnsResponseServiceMock() {
  function newVariableData() {
    const data = {};
    return {
      addStringValue(v) { data.stringValues = [String(v)]; return data; },
      addIntegerValue(v) { data.intValues = [Math.trunc(Number(v) || 0)]; return data; },
    };
  }
  function newReturnOutputVariablesAction() {
    let map = {};
    const self = { setVariableDataMap(m) { map = m; return self; }, _map() { return map; } };
    return self;
  }
  function newHostAppAction() {
    let workflowAction = null;
    const self = { setWorkflowAction(wa) { workflowAction = wa; return self; }, _action() { return workflowAction; } };
    return self;
  }
  function newRenderActionBuilder() {
    let hostAppAction = null;
    const self = {
      setHostAppAction(a) { hostAppAction = a; return self; },
      build() { return { variables: hostAppAction._action()._map() }; },
    };
    return self;
  }
  return { newVariableData, newReturnOutputVariablesAction, newHostAppAction, newRenderActionBuilder };
}

// Real Apps Script API — Drive folder/file tree, deep enough for
// CreateWarmUpDocStep.gs's resolveWarmUpFolderPath_()/getOrCreateFolder_()
// (getFolderById, getFoldersByName/createFolder, getRootFolder,
// addFile/removeFile) and its post-create sharing calls
// (setSharing/addEditor on a file). Folder/file identity is by object
// reference within a single test's registry, same spirit as
// FakeSpreadsheet's id-keyed registry above — good enough to exercise the
// real folder-chain logic without a real Drive account.
// Real Apps Script API — Drive sharing on a File or Folder, following the
// real rules: one role per user (editor > commenter > viewer); addViewer()
// never downgrades and addCommenter() never downgrades an editor;
// removeViewer() removes viewers AND commenters and does nothing to an
// editor; removeEditor() removes an editor only; getViewers() returns
// viewers and commenters, as the real one does. Folders have no commenter
// role in Apps Script, so addCommenter() exists on files only.
function _fakeUser_(email) { return { getEmail() { return email; } }; }
const FakeSharingMixin = {
  _roles() { if (!this._roleMap) this._roleMap = new Map(); return this._roleMap; },
  _roleOf(email) { return this._roles().get(String(email).toLowerCase()) || null; },
  _setRole(email, role) { this._roles().set(String(email).toLowerCase(), role); },
  addEditor(email) { this._setRole(email, 'editor'); return this; },
  addViewer(email) { if (!this._roleOf(email)) this._setRole(email, 'viewer'); return this; },
  removeEditor(user) {
    const email = typeof user === 'string' ? user : user.getEmail();
    if (this._roleOf(email) === 'editor') this._roles().delete(String(email).toLowerCase());
    return this;
  },
  removeViewer(user) {
    const email = typeof user === 'string' ? user : user.getEmail();
    const role = this._roleOf(email);
    if (role === 'viewer' || role === 'commenter') this._roles().delete(String(email).toLowerCase());
    return this;
  },
  getEditors() { return [...this._roles()].filter(([, r]) => r === 'editor').map(([e]) => _fakeUser_(e)); },
  getViewers() { return [...this._roles()].filter(([, r]) => r !== 'editor').map(([e]) => _fakeUser_(e)); },
  getOwner() { return _fakeUser_(this.ownerEmail || 'admin@example.com'); },
  getSharingAccess() { return this.sharingAccess || 'PRIVATE'; },
  getSharingPermission() { return this.sharingPermission || 'NONE'; },
  setSharing(access, permission) { this.sharingAccess = access; this.sharingPermission = permission; return this; },
  // Real Apps Script API: whether editors can share the file on or change who
  // sees it; true for a new file.
  isShareableByEditors() { return this.shareableByEditors !== false; },
  setShareableByEditors(shareable) { this.shareableByEditors = shareable === true; return this; },
  // Test-only: the role a user holds, or null. Not a real API.
  _access(email) { return this._roleOf(email); },
};

// The title a Drive search query asks for exactly: title = '...'.
function driveQueryTitle(query) {
  const m = /title = '((?:[^'\\]|\\.)*)'/.exec(String(query));
  if (!m) throw new Error('This fake Drive only searches by exact title: ' + query);
  return m[1].replace(/\\(.)/g, '$1');
}

// A search across Drive. A test marks an item as someone else's, shared with
// this account, by setting its `sharedWithMe`; "'me' in owners" leaves it out.
function driveSearch(items, query) {
  const q = String(query);
  const part = /title contains "([^"]*)"/.exec(q);
  const title = part ? null : driveQueryTitle(q);
  const matches = items.filter((f) => (part ? String(f.name).includes(part[1]) : f.name === title) &&
    !(f.trashed && q.includes('trashed = false')) && !(f.sharedWithMe && q.includes("'me' in owners")));
  let i = 0;
  return { hasNext() { return i < matches.length; }, next() { return matches[i++]; } };
}

class FakeDriveFolder {
  constructor(name, id) {
    this.name = name;
    this.id = id;
    this.children = []; // sub-folders
    this.files = [];
  }
  getId() { return this.id; }
  getName() { return this.name; }
  // Real Apps Script API — Folder.isTrashed()/setTrashed(). First needed by
  // kos-personal's _findSystemAssetByName_(), which ignores trashed items.
  isTrashed() { return !!this.trashed; }
  setTrashed(trashed) { this.trashed = !!trashed; return this; }
  getFoldersByName(name) {
    const matches = this.children.filter((f) => f.name === name);
    let i = 0;
    return { hasNext() { return i < matches.length; }, next() { return matches[i++]; } };
  }
  // Real Apps Script API — Folder.getFilesByName(name), scoped to this
  // folder's own direct children (distinct from DriveApp.getFilesByName,
  // which searches flat across all of Drive). First needed by
  // 2_Ingestion_Sensors.gs's _archiveRawLog_() "already archived?" guard.
  getFilesByName(name) {
    const matches = this.files.filter((f) => f.name === name);
    let i = 0;
    return { hasNext() { return i < matches.length; }, next() { return matches[i++]; } };
  }
  // Real Apps Script API — Folder.searchFiles(query), this folder's own files.
  // Only the "title = '...'" form; every fake file is the account's own.
  searchFiles(query) { return this.getFilesByName(driveQueryTitle(query)); }
  createFolder(name) {
    const f = new FakeDriveFolder(name, 'fake-folder-' + (++FakeDriveFolder._counter));
    f._parent = this; // so getParents() below can walk back up, same as FakeDriveFile
    this.children.push(f);
    return f;
  }
  addFile(file) { if (!this.files.includes(file)) this.files.push(file); return this; }
  // Real Apps Script API — Folder.createFile(name, content, mimeType): a new
  // file in this folder holding the text. First needed by cas-ccps
  // 74_TurnInCanvasCheck.js, which saves the Canvas upload CSV beside the
  // gradebook export. Not registered with DriveApp.getFileById (a folder
  // here doesn't know its DriveApp); read it back through this folder.
  // Also the blob form, Folder.createFile(blob) (cas-ccps 79's weekly Canvas
  // cartridge, 2026-11-19): the file takes the blob's name and keeps the blob
  // (a Utilities.zip() result keeps its entries, readable as _zipEntries).
  createFile(name, content, mimeType) {
    if (name && typeof name === 'object' && typeof name.getName === 'function') {
      const blob = name;
      const fb = new FakeDriveFile('fake-file-' + (++FakeDriveFolder._counter), blob.getName(),
        (blob.getContentType && blob.getContentType()) || 'application/octet-stream');
      fb._blob = blob;
      fb._zipEntries = blob._zipEntries;
      fb._parent = this;
      this.files.push(fb);
      return fb;
    }
    const f = new FakeDriveFile('fake-file-' + (++FakeDriveFolder._counter), name, mimeType || 'text/plain');
    f._content = String(content === undefined || content === null ? '' : content);
    f._parent = this;
    this.files.push(f);
    return f;
  }
  // Real Apps Script API — Folder.getFolders(), direct sub-folders only.
  getFolders() {
    const snapshot = this.children.slice();
    let i = 0;
    return { hasNext() { return i < snapshot.length; }, next() { return snapshot[i++]; } };
  }
  removeFile(file) { this.files = this.files.filter((f) => f !== file); return this; }
  // Real Apps Script API — Folder.getParents(). First needed by
  // kos-personal's applyMutation() ownership check (6_Governance.gs),
  // which walks a target doc's folder chain up to the system's own root
  // folder before allowing a mutation. Root itself (DriveApp.getRootFolder(),
  // "My Drive") has no _parent, so this returns an empty iterator there —
  // matching real Drive, where My Drive's own getParents() is also empty.
  getParents() {
    const parents = this._parent ? [this._parent] : [];
    let i = 0;
    return { hasNext() { return i < parents.length; }, next() { return parents[i++]; } };
  }
  // Real Apps Script API — Folder.getFiles(), non-recursive, same
  // hasNext()/next() iterator shape as getFoldersByName. First needed by
  // sensor1_scanInboundSessions()'s inbound-folder scan. Snapshots
  // this.files at call time (real Drive's iterator is similarly a
  // snapshot, not live) — a file moved out mid-scan by the caller itself
  // (this loop's own moveTo() calls) doesn't retroactively shrink an
  // iterator already in progress, matching how the production code
  // relies on `scanned`/the loop's own bookkeeping, not re-querying Drive.
  getFiles() {
    const snapshot = this.files.slice();
    let i = 0;
    return { hasNext() { return i < snapshot.length; }, next() { return snapshot[i++]; } };
  }
}
FakeDriveFolder._counter = 0;
Object.assign(FakeDriveFolder.prototype, FakeSharingMixin);

class FakeDriveFile {
  constructor(id, name, mimeType) {
    this.id = id;
    this.name = name;
    this.sharingAccess = null;
    this.sharingPermission = null;
    // Real Drive stamps this at creation; tests that exercise a
    // last-updated guard (see getLastUpdated below) can overwrite it to
    // simulate an older or newer file without waiting on wall-clock time.
    this.lastUpdated = new Date();
    this.trashed = false;
    // Real Apps Script API — File.getMimeType(). First needed by
    // 2_Ingestion_Sensors.gs's sensor1_scanInboundSessions(), which skips
    // any inbound file that isn't MimeType.GOOGLE_DOCS. Defaults to that
    // same value below (DocumentApp.create() always makes a real Google
    // Doc); a test simulating a non-Doc file passed in the inbound folder
    // sets this explicitly.
    this.mimeType = mimeType || 'application/vnd.google-apps.document';
  }
  getId() { return this.id; }
  getName() { return this.name; }
  getMimeType() { return this.mimeType; }
  // Real Apps Script API — File.getDescription()/setDescription(). First
  // needed by cas-ccps 68b_WorkTemplates.js, which labels each template it makes.
  getDescription() { return this.description || null; }
  setDescription(text) { this.description = String(text); return this; }
  // Real Apps Script API — File.getBlob(). The text a test or createFile()
  // put in _content, or the blob a test set as _blob (a Utilities.zip() result, say).
  getBlob() { return this._blob || makeFakeBlob(this._content || '', this.mimeType, this.name); }
  getUrl() { return 'https://fake-drive.example/file/' + this.id; }
  addCommenter(email) { if (this._roleOf(email) !== 'editor') this._setRole(email, 'commenter'); return this; }
  removeCommenter(user) {
    const email = typeof user === 'string' ? user : user.getEmail();
    if (this._roleOf(email) === 'commenter') this._roles().delete(String(email).toLowerCase());
    return this;
  }
  // `editors` kept for older assertions: the emails holding edit access.
  get editors() { return this.getEditors().map((u) => u.getEmail()); }
  // Real Apps Script API — File.isTrashed()/setTrashed(trashed). First
  // needed by 6_Governance.gs's _writeLatestPrimer_(), which treats a
  // trashed stored-ID file the same as a missing one (falls through to
  // recreate). Defaults to false — a test simulating a manually-deleted
  // doc calls setTrashed(true) rather than this mock guessing when.
  isTrashed() { return this.trashed; }
  setTrashed(trashed) { this.trashed = !!trashed; return this; }
  // Real Apps Script API — read by kos-personal (26_WeeklyReview.gs) to tell
  // a fresh file from a stale one, so a test has to be able to both read and
  // control it.
  getLastUpdated() { return this.lastUpdated; }
  // Real Apps Script API — moves the file to `folder`, removing it from
  // whatever folder currently holds it. Every doc-producing function in
  // kos-personal follows DocumentApp.create() with a moveTo() into its
  // destination folder (RAW_EXHAUST, CURRENT_STATE, …), since create()
  // always lands the file in root first.
  moveTo(folder) {
    if (this._parent && typeof this._parent.removeFile === 'function') {
      this._parent.removeFile(this);
    }
    if (folder && typeof folder.addFile === 'function') {
      folder.addFile(this);
      this._parent = folder;
    }
    return this;
  }
  // Real Apps Script API — File.getParents(). See FakeDriveFolder.getParents()
  // above for why this exists; a file's parent chain starts here and
  // continues through folders.
  getParents() {
    const parents = this._parent ? [this._parent] : [];
    let i = 0;
    return { hasNext() { return i < parents.length; }, next() { return parents[i++]; } };
  }
}

Object.keys(FakeSharingMixin).forEach((k) => {
  if (!Object.prototype.hasOwnProperty.call(FakeDriveFile.prototype, k)) FakeDriveFile.prototype[k] = FakeSharingMixin[k];
});

// A Blob holding text: getDataAsString(), getName()/setName() and
// getContentType(), the parts of the real Blob that code here reads.
function makeFakeBlob(text, contentType, name) {
  let n = name === undefined ? null : name;
  return {
    getDataAsString: () => String(text),
    getBytes: () => Array.from(Buffer.from(String(text), 'utf8'), (b) => (b > 127 ? b - 256 : b)),
    getName: () => n,
    setName(v) { n = v; return this; },
    getContentType: () => contentType || null,
  };
}

// A real ZIP archive, base64, the way a page's FileReader sends a dropped
// file: entries [{ name, text }], stored uncompressed. Test setup, not a real
// API; Utilities.unzip() below reads it back from newBlob(base64Decode(...)).
function zipBase64(entries) {
  const zlib = require('zlib');
  const local = [], central = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const data = Buffer.from(String(e.text || ''), 'utf8');
    const crc = zlib.crc32(data);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x0800, 6);
    head.writeUInt32LE(crc, 14); head.writeUInt32LE(data.length, 18); head.writeUInt32LE(data.length, 22);
    head.writeUInt16LE(name.length, 26);
    local.push(head, name, data);
    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0); dir.writeUInt16LE(20, 4); dir.writeUInt16LE(20, 6); dir.writeUInt16LE(0x0800, 8);
    dir.writeUInt32LE(crc, 16); dir.writeUInt32LE(data.length, 20); dir.writeUInt32LE(data.length, 24);
    dir.writeUInt16LE(name.length, 28); dir.writeUInt32LE(offset, 42);
    central.push(dir, name);
    offset += head.length + name.length + data.length;
  }
  const dirBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(dirBuf.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat(local.concat([dirBuf, end])).toString('base64');
}

// The entries of real ZIP bytes (stored or deflated), from the central
// directory: [{ name, text }]. Throws on bytes that aren't a ZIP.
function readZipBytes(buf) {
  const zlib = require('zlib');
  let end = -1;
  for (let i = buf.length - 22; i >= 0; i--) if (buf.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  if (end === -1) throw new Error('Could not unzip: not a zip archive.');
  const count = buf.readUInt16LE(end + 10);
  let at = buf.readUInt32LE(end + 16);
  const out = [];
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(at) !== 0x02014b50) throw new Error('Could not unzip: a broken directory.');
    const method = buf.readUInt16LE(at + 10), size = buf.readUInt32LE(at + 20);
    const nameLen = buf.readUInt16LE(at + 28), extraLen = buf.readUInt16LE(at + 30), commentLen = buf.readUInt16LE(at + 32);
    const name = buf.toString('utf8', at + 46, at + 46 + nameLen);
    const lh = buf.readUInt32LE(at + 42);
    const start = lh + 30 + buf.readUInt16LE(lh + 26) + buf.readUInt16LE(lh + 28);
    const raw = buf.subarray(start, start + size);
    const data = method === 8 ? zlib.inflateRawSync(raw) : raw;
    out.push({ name: name, text: data.toString('utf8') });
    at += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

function makeDriveAppMock() {
  const folders = new Map();
  const files = new Map();
  const root = new FakeDriveFolder('My Drive', 'fake-root');
  folders.set(root.id, root);
  return {
    _folders: folders,
    _files: files,
    Access: { PRIVATE: 'PRIVATE', ANYONE: 'ANYONE', ANYONE_WITH_LINK: 'ANYONE_WITH_LINK', DOMAIN: 'DOMAIN' },
    Permission: { NONE: 'NONE', VIEW: 'VIEW', EDIT: 'EDIT', COMMENT: 'COMMENT' },
    getRootFolder() { return root; },
    // Real Apps Script API — DriveApp.createFolder(name): a new folder in My
    // Drive, found again by getFoldersByName and getFolderById. First needed
    // by the run record's monthly Doc (shared/run-record).
    createFolder(name) {
      const f = root.createFolder(name);
      folders.set(f.id, f);
      return f;
    },
    getFolderById(id) {
      if (!folders.has(id)) throw new Error('Folder not found: ' + id);
      return folders.get(id);
    },
    // Registers a pre-made folder under a given id — a test's setup hook,
    // not a real DriveApp method, for seeding the admin-root folder a
    // step's config references before the step runs.
    _registerFolder(folder) { folders.set(folder.id, folder); },
    getFileById(id) {
      if (!files.has(id)) throw new Error('File not found: ' + id);
      return files.get(id);
    },
    // Real Apps Script API — flat, top-level name search across all of
    // Drive (unlike FakeDriveFolder.getFoldersByName, which is scoped to
    // one folder's direct children). 9_UI_Diagnostics.gs's
    // buildSessionContext() uses this to look up an optional file
    // (RTP_USER_MANUAL_v1.0) by name with no folder ID on hand — same
    // hasNext()/next() iterator shape as getFoldersByName.
    getFilesByName(name) {
      const matches = [...files.values()].filter((f) => f.name === name);
      let i = 0;
      return { hasNext() { return i < matches.length; }, next() { return matches[i++]; } };
    },
    // Real Apps Script API — flat, top-level name search across all
    // folders in Drive, the folder-side counterpart to getFilesByName
    // above. First needed by _getSystemAsset(..., isFolder=true)
    // (5_Error_And_Utilities.gs), called from kos-personal's
    // applyMutation() ownership check when no cached PropertiesService ID
    // exists yet for the system's own root folder.
    getFoldersByName(name) {
      const matches = [...folders.values()].filter((f) => f.name === name);
      let i = 0;
      return { hasNext() { return i < matches.length; }, next() { return matches[i++]; } };
    },
    // Real Apps Script API — DriveApp.searchFolders(query), "title = '...'" only.
    searchFolders(query) { return driveSearch([...folders.values()], query); },
    _registerFile(file) { files.set(file.id, file); },
    // Real Apps Script API — DriveApp.searchFiles(query). Only the
    // 'title contains "..."' and "title = '...'" forms are supported, which
    // is all this repo uses.
    searchFiles(query) { return driveSearch([...files.values()], query); },
  };
}

// Real Apps Script API — enough of Docs to exercise
// CreateWarmUpDocStep.gs's createWarmUpDoc_(), FinalizeWarmUpScoreStep.gs's
// appendWarmUpFeedbackToDoc_(), and both kos-personal steps'
// overwriteDocBody_(): create/openById, getBody, clear/setText/
// appendParagraph, and the editAsText() chain (setFontSize/
// setForegroundColor/setItalic — accepted and ignored; no test in this
// repo asserts on formatting, only on the resulting text). Wired to the
// same DriveApp mock's file registry, since DocumentApp.create() in real
// Apps Script always creates a matching Drive file with the same ID.
class FakeParagraph {
  constructor(text) { this.text = text; }
  getText() { return this.text; }
  // Real Apps Script API — Element.getType(), compared against
  // DocumentApp.ElementType (mocked below).
  getType() { return 'PARAGRAPH'; }
  // Real Apps Script API — chained directly off appendParagraph() by
  // every doc-building function in kos-personal (e.g. 30_SmpReview.gs's
  // _smrStartReviews_() sets HEADING1/HEADING2 on its section titles).
  // Chainable no-ops
  // returning the paragraph: no test in this repo asserts on formatting,
  // only on the resulting text, but a file that calls them has to be able
  // to run at all. Note these live on the paragraph itself — distinct
  // from the editAsText() sub-object below, which has its own setBold().
  // Recorded so a test can check which paragraphs are headings (they make
  // the Docs outline a student navigates by).
  setHeading(h) { this.heading = h; return this; }
  getHeading() { return this.heading; }
  setBold() { return this; }
  // Added when 26_CompetencyAlignmentLog.js's generateAlignmentReport()
  // got its first test coverage (tests/cas-ccps/lesson-frame-generator.test.js
  // — it reuses that file's registerReport_()) — that function calls all
  // three directly on a paragraph, same no-op convention as setHeading/setBold.
  appendHorizontalRule() { return this; }
  setIndentStart() { return this; }
  setItalic() { return this; }
  // Real Apps Script API — Paragraph.setFontSize(size), chained by 29's
  // weekly Student Context section. Recorded like editAsText()'s.
  setFontSize(size) { this.fontSize = size; return this; }
  // Real Apps Script API — Paragraph.getAttributes()/setAttributes(). Kept as
  // an opaque map so a test can assert one paragraph was given another's
  // formatting (37's evaluation block takes the feedback zone's).
  getAttributes() { return Object.assign({}, this.attributes || {}); }
  setAttributes(attrs) { this.attributes = Object.assign({}, attrs); return this; }
  editAsText() {
    const self = {
      // Size and color are recorded (the last call wins) so a test can
      // check a doc header's small, color-coded status line.
      setFontSize: (...a) => { this.fontSize = a[a.length - 1]; return self; },
      setForegroundColor: (...a) => { this.color = a[a.length - 1]; return self; },
      setItalic() { return self; },
      setBold() { return self; },
      // Real Apps Script API — Text.setLinkUrl(start, endInclusive, url).
      // Recorded on the paragraph so a test can assert which text links
      // where (cas-ccps 60_FamilyMailSentinel.js's "open" links).
      setLinkUrl: (start, end, url) => {
        (this.links = this.links || []).push({ text: this.text.slice(start, end + 1), url });
        return self;
      },
      // Real Apps Script API — Text.getLinkUrl(offset): the link at that
      // character, or null. Found by where each recorded link's text sits.
      getLinkUrl: (offset) => {
        const hit = (this.links || []).find((l) => {
          const at = this.text.indexOf(l.text);
          return at !== -1 && offset >= at && offset < at + l.text.length;
        });
        return hit ? hit.url : null;
      },
    };
    return self;
  }
  // Real Apps Script API — Paragraph.setText(text) and the Element cast
  // Body.getChild(i).asParagraph() needs before it (getChild() returns a
  // generic Element type in real GAS; every FakeDocBody child IS already
  // a paragraph here, so the cast is a same-object no-op). Added for
  // 6_Governance.gs's _clearDocBody_() — the Body.clear()-can-throw
  // workaround (see that function's own header) removes every child but
  // the last, then clears the survivor's text via exactly this path
  // rather than removing it.
  asParagraph() { return this; }
  // Real Apps Script API — Paragraph.setSpacingBefore(points); recorded.
  setSpacingBefore(pt) { this.spacingBefore = pt; return this; }
  // Real Docs drops the old text's formatting, links included.
  setText(text) { this.text = text; this.links = []; return this; }
  // Real Apps Script API — Paragraph.appendText(text): adds a run at the end
  // and returns it as a Text element. First needed by cas-ccps 16's summary
  // pages ("Label:  value", the label bold).
  appendText(text) { this.text += text; return this.editAsText(); }
  setGlyphType() { return this; }
  // Real Apps Script API — Element.asText(), the Text-typed view
  // findText()'s callers mutate through (deleteText/insertText), rather
  // than paragraph.setText() directly. First needed by 6_Governance.gs's
  // applyMutation(), which does exactly that find/delete/insert sequence
  // on the RangeElement findText() below returns.
  asText() {
    const para = this;
    return {
      getText() { return para.text; },
      deleteText(startOffset, endOffsetInclusive) {
        para.text = para.text.slice(0, startOffset) + para.text.slice(endOffsetInclusive + 1);
        return this;
      },
      insertText(offset, str) {
        para.text = para.text.slice(0, offset) + str + para.text.slice(offset);
        return this;
      },
    };
  }
}

// Real Apps Script API — a ListItem is its own Element type, not a
// Paragraph: getChild(i).asParagraph() on one throws in real GAS. This
// mock used to treat list items as paragraphs, so _clearDocBody_()'s
// asParagraph() call on a list item could never fail here.
class FakeListItem extends FakeParagraph {
  getType() { return 'LIST_ITEM'; }
  asParagraph() { throw new Error('Cannot cast a ListItem to a Paragraph.'); }
  asListItem() { return this; }
  // Real Apps Script API — ListItem.setNestingLevel(n) / getNestingLevel()
  // (0 at the top). First needed by cas-ccps 29: a lesson's parts nest
  // under it in the Student Context doc, and 13 reads the level back.
  setNestingLevel(n) { this.nestingLevel = n; return this; }
  getNestingLevel() { return this.nestingLevel || 0; }
}

// Real Docs: a body always holds at least one paragraph. A new document's
// body is one empty paragraph, and clear() leaves one, so appendParagraph()
// on a fresh doc gives getText() === "\n" + text. This mock used to start
// (and clear to) no paragraphs at all.
class FakeDocBody {
  constructor() { this.paragraphs = [new FakeParagraph('')]; }
  clear() { this.paragraphs = [new FakeParagraph('')]; return this; }
  appendParagraph(text) {
    const p = new FakeParagraph(text);
    this.paragraphs.push(p);
    return p;
  }
  // Real Apps Script API — Body.appendListItem(text). Treated as a
  // paragraph here (same as every other FakeDocBody child): no test in
  // this repo asserts on list-vs-paragraph rendering, only on the
  // resulting text (getText() below joins every child the same way).
  // First needed by 6_Governance.gs's _writePrimerBody_().
  appendListItem(text) {
    const p = new FakeListItem(text);
    this.paragraphs.push(p);
    return p;
  }
  // Real Apps Script API — Body.insertParagraph(childIndex, text). First
  // needed by 6_Governance.gs's _writeStableDoc_(), which writes a
  // briefing doc's title and stamp at the top after its content.
  insertParagraph(index, text) {
    const p = new FakeParagraph(text);
    this.paragraphs.splice(index, 0, p);
    return p;
  }
  // Real Apps Script API — Body.appendPageBreak(): a new paragraph holding
  // the break, with no text of its own. First needed by 02's stampDocument_
  // (the response on its own page, 2026-10-28).
  appendPageBreak() {
    const p = new FakeParagraph('');
    p.pageBreak = true;
    this.paragraphs.push(p);
    return { getType: () => 'PAGE_BREAK', getParent: () => p };
  }
  setText(text) { this.paragraphs = [new FakeParagraph(text)]; return this; }
  getText() { return this.paragraphs.map((p) => p.text).join('\n'); }
  // Real Apps Script API — Body.appendTable(). See FakeTable.
  appendTable() { const t = new FakeTable(); this.paragraphs.push(t); return t; }
  // Real Apps Script API, backing _clearDocBody_()'s workaround above —
  // getNumChildren()/getChild(i)/removeChild() rather than clear(), since
  // real GAS's Body.clear() can throw "Can't remove the last paragraph in
  // a document section" depending on document state (not reproduced by
  // this mock — clear() above never throws — so this only exercises that
  // the workaround's own child-management logic is correct, not the real
  // exception path itself).
  getNumChildren() { return this.paragraphs.length; }
  getChild(i) { return this.paragraphs[i]; }
  // Real Apps Script API — Body.getImages(): the inline images; a test sets `images`.
  getImages() { return this.images || []; }
  // Real Docs refuses to remove a body's final element, and throws exactly
  // this message; 6_Governance.gs's _clearDocBody_() removed from the end
  // and failed every morning from Sept 18 because this mock allowed it.
  removeChild(child) {
    const idx = this.paragraphs.indexOf(child);
    if (idx !== -1 && idx === this.paragraphs.length - 1) {
      throw new Error("Can't remove the last paragraph in a document section.");
    }
    if (idx !== -1) this.paragraphs.splice(idx, 1);
    return this;
  }
  // Real Apps Script API — Body.findText(searchPattern), regex-based
  // (same as real GAS — 6_Governance.gs's applyMutation() relies on this,
  // pre-escaping literal operator input via _escapeRegexForFindText_()
  // before calling in). Returns a RangeElement (getElement/getStartOffset/
  // getEndOffsetInclusive) for the first match across paragraphs in
  // order, or null — same shape and null-on-miss behavior as real Docs.
  // No `from` RangeElement argument support (no caller in this repo needs
  // a search-after-position resumed scan).
  findText(searchPattern) {
    const re = new RegExp(searchPattern);
    for (const p of this.paragraphs) {
      const m = re.exec(p.text);
      if (m) {
        const start = m.index;
        const end = start + m[0].length - 1;
        return {
          getElement() { return p; },
          getStartOffset() { return start; },
          getEndOffsetInclusive() { return end; },
        };
      }
    }
    return null;
  }
}

// Real Apps Script API — a Table in a body (Body.appendTable(),
// Table.appendTableRow(), TableRow.appendTableCell(text)). A cell is a
// container like the body: it starts with one paragraph holding its text and
// takes appendParagraph/appendListItem/removeChild. Its text is part of the
// body's getText(), as in real Docs, which every response reader relies on.
// Background colors and borders are recorded so a test can check the layout.
// First needed by 02's stampDocument_ (the assignment table, 2026-10-24).
class FakeTableCell extends FakeDocBody {
  constructor(text) { super(); this.paragraphs = [new FakeParagraph(String(text || ''))]; }
  setBackgroundColor(c) { this.background = c; return this; }
  getBackgroundColor() { return this.background || null; }
  setPaddingTop() { return this; }
  setPaddingBottom() { return this; }
  setPaddingLeft() { return this; }
  setPaddingRight() { return this; }
  getType() { return 'TABLE_CELL'; }
}
class FakeTableRow {
  constructor() { this.cells = []; }
  appendTableCell(text) { const c = new FakeTableCell(text); this.cells.push(c); return c; }
  getNumCells() { return this.cells.length; }
  getCell(i) { return this.cells[i]; }
  getText() { return this.cells.map((c) => c.getText()).join('\n'); }
}
class FakeTable {
  constructor() { this.rows = []; }
  appendTableRow() { const r = new FakeTableRow(); this.rows.push(r); return r; }
  getNumRows() { return this.rows.length; }
  getRow(i) { return this.rows[i]; }
  getCell(r, c) { return this.rows[r].cells[c]; }
  getText() { return this.rows.map((r) => r.getText()).join('\n'); }
  get text() { return this.getText(); }
  getType() { return 'TABLE'; }
  setBorderColor(c) { this.borderColor = c; return this; }
  setBorderWidth(w) { this.borderWidth = w; return this; }
  getAttributes() { return {}; }
}

class FakeDoc {
  constructor(id, title) {
    this.id = id;
    this.title = title;
    this.body = new FakeDocBody();
    this.header = null;
    this.footer = null;
  }
  getId() { return this.id; }
  // Real Apps Script API — the page header (a HeaderSection: clear,
  // appendParagraph, getText, getNumChildren/getChild, as the body).
  getHeader() { return this.header; }
  addHeader() {
    if (this.header) throw new Error('The document already has a header.');
    this.header = new FakeDocBody();
    return this.header;
  }
  // Real Apps Script API — the page footer, a section like the header.
  getFooter() { return this.footer; }
  addFooter() {
    if (this.footer) throw new Error('The document already has a footer.');
    this.footer = new FakeDocBody();
    return this.footer;
  }
  getUrl() { return 'https://docs.google.com/document/d/' + this.id + '/edit'; }
  getBody() { return this.body; }
  // Real Apps Script API — Document.newPosition(element, offset) and
  // addBookmark(position); a bookmark's id is what a "#bookmark=<id>" link
  // jumps to. Recorded on the doc so a test can follow a link to its target.
  newPosition(element, offset) { return { element, offset, getElement: () => element, getOffset: () => offset }; }
  addBookmark(position) {
    const id = 'id.' + ((this.bookmarks = this.bookmarks || []).length + 1);
    const bookmark = { getId: () => id, getPosition: () => position, position };
    this.bookmarks.push(bookmark);
    return bookmark;
  }
  getBookmark(id) { return (this.bookmarks || []).find((b) => b.getId() === id) || null; }
  // Real Apps Script API — Document.getBookmarks(). A position's element is
  // the paragraph it was made at (real Docs may give its Text instead; the
  // readers handle both).
  getBookmarks() { return (this.bookmarks || []).slice(); }
  saveAndClose() {}
}

function makeDocumentAppMock(driveAppMock) {
  const docs = new Map();
  return {
    _docs: docs,
    // Real Apps Script API — the heading enum passed to
    // Paragraph.setHeading(). Values are opaque to this mock (setHeading
    // is a no-op); it exists so `DocumentApp.ParagraphHeading.HEADING1`
    // resolves instead of throwing on undefined.
    // Real Apps Script API — the Element.getType() enum.
    ElementType: { PARAGRAPH: 'PARAGRAPH', LIST_ITEM: 'LIST_ITEM', TABLE: 'TABLE', TEXT: 'TEXT' },
    // Real Apps Script API — ListItem.setGlyphType()'s enum.
    GlyphType: { BULLET: 'BULLET', HOLLOW_BULLET: 'HOLLOW_BULLET', SQUARE_BULLET: 'SQUARE_BULLET', NUMBER: 'NUMBER' },
    // Real Apps Script API — the attribute keys for Paragraph.setAttributes().
    Attribute: { FONT_SIZE: 'FONT_SIZE', FOREGROUND_COLOR: 'FOREGROUND_COLOR', BOLD: 'BOLD' },
    ParagraphHeading: {
      NORMAL: 'NORMAL', TITLE: 'TITLE', SUBTITLE: 'SUBTITLE',
      HEADING1: 'HEADING1', HEADING2: 'HEADING2', HEADING3: 'HEADING3',
      HEADING4: 'HEADING4', HEADING5: 'HEADING5', HEADING6: 'HEADING6',
    },
    create(title) {
      const id = 'fake-doc-' + (++makeDocumentAppMock._counter);
      const doc = new FakeDoc(id, title);
      docs.set(id, doc);
      const file = new FakeDriveFile(id, title);
      driveAppMock._registerFile(file);
      const root = driveAppMock.getRootFolder();
      root.addFile(file); // DocumentApp.create() lands in root first, same as real Docs
      file._parent = root; // so a later moveTo() removes it from root, as real Drive does
      return doc;
    },
    openById(id) {
      if (!docs.has(id)) throw new Error('Document not found: ' + id);
      return docs.get(id);
    },
    // DELIBERATELY ABSENT: flush(). Real DocumentApp has no such method —
    // only SpreadsheetApp does. This mock used to define one, described as
    // "Real Apps Script API", so _archiveRawLog_()'s DocumentApp.flush()
    // call passed every test here while throwing "DocumentApp.flush is not
    // a function" 57 times in production. A mock that invents a method the
    // real API lacks cannot fail the one test that would matter, so this
    // surface stays honest: Document changes commit via
    // Document.saveAndClose(), and nothing else.
  };
}
makeDocumentAppMock._counter = 0;

// FormApp — reading a form's structure only. First needed by cas-ccps
// 75_FormReader.js (Phase 4b, the Form reader at Submit). A test builds a
// form from a plain spec with FormApp._add(id, spec):
//   { title, description, collectsEmail, emailCollectionType, limitOne, quiz,
//     items: [{ type, title, helpText, required, choices, other, rows,
//               columns, low, high, lowLabel, highLabel, ratingLevel }] }
// (type is an ItemType name: "CHECKBOX", "SCALE", "TEXT", "SECTION_HEADER"…).
// Only the real API's getters exist. Setters, responses (getResponses,
// getDestinationId, the summary) and everything else are deliberately
// absent, so code that calls one throws a TypeError here. Every call on a
// form or an item is recorded in FormApp._calls ("form.getItems",
// "item.asCheckboxItem", "checkbox.getChoices"…), so a test can hold the
// reader to a fixed list: it must never touch responses.
function makeFormAppMock() {
  const forms = new Map();
  const calls = [];
  const rec = (name, fn) => (...a) => { calls.push(name); return fn(...a); };
  const ItemType = {};
  ['CHECKBOX', 'CHECKBOX_GRID', 'DATE', 'DATETIME', 'DURATION', 'GRID', 'IMAGE', 'LIST', 'MULTIPLE_CHOICE',
    'PAGE_BREAK', 'PARAGRAPH_TEXT', 'RATING', 'SCALE', 'SECTION_HEADER', 'TEXT', 'TIME', 'VIDEO']
    .forEach((t) => { ItemType[t] = t; });
  const CAST = { TEXT: 'asTextItem', PARAGRAPH_TEXT: 'asParagraphTextItem', MULTIPLE_CHOICE: 'asMultipleChoiceItem',
    CHECKBOX: 'asCheckboxItem', LIST: 'asListItem', SCALE: 'asScaleItem', RATING: 'asRatingItem', GRID: 'asGridItem',
    CHECKBOX_GRID: 'asCheckboxGridItem', DATE: 'asDateItem', TIME: 'asTimeItem', DATETIME: 'asDateTimeItem',
    DURATION: 'asDurationItem' };
  function typed(it) {
    const k = it.type.toLowerCase();
    const q = { isRequired: rec(k + '.isRequired', () => !!it.required) };
    if (['MULTIPLE_CHOICE', 'CHECKBOX', 'LIST'].includes(it.type)) {
      q.getChoices = rec(k + '.getChoices', () => (it.choices || []).map((v) => ({ getValue: rec('choice.getValue', () => v) })));
      if (it.type !== 'LIST') q.hasOtherOption = rec(k + '.hasOtherOption', () => !!it.other);
    }
    if (['GRID', 'CHECKBOX_GRID'].includes(it.type)) {
      q.getRows = rec(k + '.getRows', () => (it.rows || []).slice());
      q.getColumns = rec(k + '.getColumns', () => (it.columns || []).slice());
    }
    if (it.type === 'SCALE') {
      q.getLowerBound = rec(k + '.getLowerBound', () => (it.low === undefined ? 1 : it.low));
      q.getUpperBound = rec(k + '.getUpperBound', () => (it.high === undefined ? 5 : it.high));
      q.getLeftLabel = rec(k + '.getLeftLabel', () => it.lowLabel || '');
      q.getRightLabel = rec(k + '.getRightLabel', () => it.highLabel || '');
    }
    if (it.type === 'RATING') q.getRatingScaleLevel = rec(k + '.getRatingScaleLevel', () => it.ratingLevel || 5);
    return q;
  }
  function item(it) {
    const o = {
      getType: rec('item.getType', () => ItemType[it.type]),
      getTitle: rec('item.getTitle', () => it.title || ''),
      getHelpText: rec('item.getHelpText', () => it.helpText || ''),
    };
    if (CAST[it.type]) o[CAST[it.type]] = rec('item.' + CAST[it.type], () => typed(it));
    return o;
  }
  function form(spec) {
    return {
      getTitle: rec('form.getTitle', () => spec.title || ''),
      getDescription: rec('form.getDescription', () => spec.description || ''),
      collectsEmail: rec('form.collectsEmail', () => !!spec.collectsEmail),
      getEmailCollectionType: rec('form.getEmailCollectionType',
        () => spec.emailCollectionType || (spec.collectsEmail ? 'VERIFIED' : 'DO_NOT_COLLECT')),
      hasLimitOneResponsePerUser: rec('form.hasLimitOneResponsePerUser', () => !!spec.limitOne),
      isQuiz: rec('form.isQuiz', () => !!spec.quiz),
      getItems: rec('form.getItems', () => (spec.items || []).map(item)),
    };
  }
  return {
    ItemType,
    openById: rec('FormApp.openById', (id) => {
      if (!forms.has(id)) throw new Error('No item with the given ID could be found, or you do not have permission to access it.');
      return form(forms.get(id));
    }),
    // Test setup, not a real API.
    _add(id, spec) { forms.set(id, spec); return id; },
    _calls: calls,
  };
}

// SlidesApp — reading a deck's structure only. First needed by cas-ccps
// 77_SlidesReader.js (Phase 4c, the Slides reader at Submit). A test builds
// a deck from a plain spec with SlidesApp._add(id, spec):
//   { slides: [{ title, titleType ("TITLE" default, or "CENTERED_TITLE"),
//                titleColor, texts: [string | { text, color, runs: [{ text,
//                color }], fill, fillAlpha, fillType, box }], subtitle,
//                notes, images, charts, videos (counts), imageBoxes: [box],
//                tables: [[[cell]]], groups: [{ texts, images }],
//                altImages: [{ title, description }] (images with alt text),
//                wordArt: [string], lines,
//                background, layoutBackground, masterBackground, theme }] }
// A color is "#rrggbb", "theme:DARK1" (resolved through theme, default
// DARK1 #000000 / LIGHT1 #ffffff), or "none" (a getter that returns null);
// unset text is theme:DARK1. A background is a color, "picture", or unset
// (inherits). A box is { left, top, width, height }. Elements are listed
// title, subtitle, images with a box, texts, tables, word art, groups, the
// other images, charts, videos, lines (z-order: later is on top). Only the
// real API's getters exist; setters, the deck's name and everything else
// are absent, so code that calls one throws a TypeError here. Every element
// has the real PageElement.getTitle() and getDescription() (its alt text,
// "" unless altImages sets it). Every call is
// recorded in SlidesApp._calls ("deck.getSlides", "element.asShape",
// "text.asString"…), so a test can hold the reader to a fixed list.
function makeSlidesAppMock() {
  const decks = new Map();
  const calls = [];
  const rec = (name, fn) => (...a) => { calls.push(name); return fn(...a); };
  const enumOf = (names) => { const e = {}; names.forEach((t) => { e[t] = t; }); return e; };
  const PageElementType = enumOf(['GROUP', 'IMAGE', 'LINE', 'SHAPE', 'SHEETS_CHART', 'SPEAKER_SPOTLIGHT', 'TABLE',
    'UNSUPPORTED', 'VIDEO', 'WORD_ART']);
  const PlaceholderType = enumOf(['BODY', 'CENTERED_TITLE', 'CHART', 'DATE_AND_TIME', 'FOOTER', 'HEADER', 'NONE', 'OBJECT',
    'PICTURE', 'SLIDE_IMAGE', 'SLIDE_NUMBER', 'SUBTITLE', 'TABLE', 'TITLE', 'UNSUPPORTED']);
  const ColorType = enumOf(['RGB', 'THEME', 'UNSUPPORTED']);
  const PageBackgroundType = enumOf(['NONE', 'PICTURE', 'SOLID', 'UNSUPPORTED']);
  const FillType = enumOf(['NONE', 'SOLID', 'UNSUPPORTED']);
  const THEME = { DARK1: '#000000', LIGHT1: '#ffffff', DARK2: '#333333', LIGHT2: '#eeeeee', ACCENT1: '#4285f4' };
  function color(c) {
    if (c === 'none' || c === null) return null;
    const v = c === undefined ? 'theme:DARK1' : c;
    if (v.startsWith('theme:')) {
      return { getColorType: rec('color.getColorType', () => 'THEME'),
        asThemeColor: rec('color.asThemeColor', () => ({ getThemeColorType: rec('theme.getThemeColorType', () => v.slice(6)) })) };
    }
    return { getColorType: rec('color.getColorType', () => 'RGB'),
      asRgbColor: rec('color.asRgbColor', () => ({ asHexString: rec('rgb.asHexString', () => v.toUpperCase()) })) };
  }
  const textRange = (t, runs) => ({
    // Real Slides text always ends with a newline.
    asString: rec('text.asString', () => (t === undefined || t === null ? '' : String(t)) + '\n'),
    getRuns: rec('text.getRuns', () => (runs || [{ text: t }]).map((r) => ({
      asString: rec('run.asString', () => String(r.text === undefined ? '' : r.text)),
      getTextStyle: rec('run.getTextStyle', () => ({ getForegroundColor: rec('style.getForegroundColor', () => color(r.color)) })),
    }))),
  });
  const geometry = (box) => {
    const b = box || {};
    return { getLeft: rec('element.getLeft', () => b.left || 0), getTop: rec('element.getTop', () => b.top || 0),
      getWidth: rec('element.getWidth', () => (box ? b.width : 0)), getHeight: rec('element.getHeight', () => (box ? b.height : 0)) };
  };
  function shape(t, ph) {
    const o = typeof t === 'object' && t !== null ? t : { text: t };
    const runs = o.runs || [{ text: o.text, color: o.color }];
    const text = o.runs ? o.runs.map((r) => r.text).join('') : o.text;
    return {
      getText: rec('shape.getText', () => textRange(text, runs)),
      getPlaceholderType: rec('shape.getPlaceholderType', () => ph),
      getFill: rec('shape.getFill', () => ({
        getType: rec('fill.getType', () => o.fillType || (o.fill ? 'SOLID' : 'NONE')),
        getSolidFill: rec('fill.getSolidFill', () => ({ getColor: rec('solidFill.getColor', () => color(o.fill)),
          getAlpha: rec('solidFill.getAlpha', () => (o.fillAlpha === undefined ? 1 : o.fillAlpha)) })),
      })),
      _box: o.box || { left: 0, top: 0, width: 100, height: 50 },
    };
  }
  function element(type, inner, box, alt) {
    const a = alt || {};
    const o = Object.assign({ getPageElementType: rec('element.getPageElementType', () => type),
      getTitle: rec('element.getTitle', () => (a.title === undefined ? '' : a.title)),
      getDescription: rec('element.getDescription', () => (a.description === undefined ? '' : a.description)) },
    geometry(box || (inner && inner._box)));
    if (type === 'SHAPE') o.asShape = rec('element.asShape', () => inner);
    if (type === 'GROUP') o.asGroup = rec('element.asGroup', () => inner);
    if (type === 'TABLE') o.asTable = rec('element.asTable', () => inner);
    if (type === 'WORD_ART') o.asWordArt = rec('element.asWordArt', () => inner);
    return o;
  }
  const n = (k) => Array.from({ length: k || 0 });
  function elements(sp) {
    const out = [];
    if (sp.title !== undefined) out.push(element('SHAPE', shape({ text: sp.title, color: sp.titleColor }, sp.titleType || 'TITLE')));
    if (sp.subtitle !== undefined) out.push(element('SHAPE', shape(sp.subtitle, 'SUBTITLE')));
    (sp.imageBoxes || []).forEach((box) => out.push(element('IMAGE', null, box)));
    (sp.texts || []).forEach((t) => out.push(element('SHAPE', shape(t, 'NONE'))));
    (sp.tables || []).forEach((rows) => out.push(element('TABLE', {
      getNumRows: rec('table.getNumRows', () => rows.length),
      getNumColumns: rec('table.getNumColumns', () => (rows[0] || []).length),
      getCell: rec('table.getCell', (r, c) => ({ getText: rec('cell.getText', () => textRange(rows[r][c])) })),
    })));
    (sp.wordArt || []).forEach((t) => out.push(element('WORD_ART', { getRenderedText: rec('wordArt.getRenderedText', () => t) })));
    (sp.groups || []).forEach((g) => out.push(element('GROUP', { getChildren: rec('group.getChildren', () => elements(g)) })));
    n(sp.images).forEach(() => out.push(element('IMAGE')));
    (sp.altImages || []).forEach((alt) => out.push(element('IMAGE', null, null, alt)));
    n(sp.charts).forEach(() => out.push(element('SHEETS_CHART')));
    n(sp.videos).forEach(() => out.push(element('VIDEO')));
    n(sp.lines).forEach(() => out.push(element('LINE')));
    return out;
  }
  function background(bg) {
    return {
      getType: rec('background.getType', () => (bg === undefined ? 'NONE' : bg === 'picture' ? 'PICTURE' : 'SOLID')),
      getSolidFill: rec('background.getSolidFill', () => ({ getColor: rec('solidFill.getColor', () => color(bg)),
        getAlpha: rec('solidFill.getAlpha', () => 1) })),
    };
  }
  function slide(sp) {
    const theme = Object.assign({}, THEME, sp.theme || {});
    return {
      getPageElements: rec('slide.getPageElements', () => elements(sp)),
      getNotesPage: rec('slide.getNotesPage', () => ({
        getSpeakerNotesShape: rec('notes.getSpeakerNotesShape', () => ({ getText: rec('shape.getText', () => textRange(sp.notes || '')) })),
      })),
      getBackground: rec('slide.getBackground', () => background(sp.background)),
      getColorScheme: rec('slide.getColorScheme', () => ({
        getConcreteColor: rec('scheme.getConcreteColor', (t) => color(theme[t] || '#000000')),
      })),
      getLayout: rec('slide.getLayout', () => ({
        getBackground: rec('layout.getBackground', () => background(sp.layoutBackground)),
        getMaster: rec('layout.getMaster', () => ({ getBackground: rec('master.getBackground', () => background(sp.masterBackground)) })),
      })),
    };
  }
  return {
    PageElementType, PlaceholderType, ColorType, PageBackgroundType, FillType,
    openById: rec('SlidesApp.openById', (id) => {
      if (!decks.has(id)) throw new Error('Requested entity was not found.');
      const spec = decks.get(id);
      return { getSlides: rec('deck.getSlides', () => (spec.slides || []).map(slide)) };
    }),
    // Test setup, not a real API.
    _add(id, spec) { decks.set(id, spec); return id; },
    _calls: calls,
  };
}

// A student's Google Sheet for cas-ccps 78_SheetReader.js (Phase 4d), read
// only. Register it where SpreadsheetApp.openById finds it:
//   sandbox.SpreadsheetApp._registry.set(id, makeWorkSheetMock(spec, calls))
// spec: { tabs: [{ name, rows: [[cell]], charts: [{ type, title, ranges }],
//         lastRow, lastColumn }] }, a cell a shown value (string or
// number) or { v, f } (shown value and formula). Only the getters the reader
// may use exist (no setters, no getName on the file), and each call is
// pushed to `calls` ("ss.getSheets", "range.getFormulas"…), so a test can
// hold the reader to a fixed list.
function makeWorkSheetMock(spec, calls) {
  const rec = (name, fn) => (...a) => { calls.push(name); return fn(...a); };
  const tab = (t) => {
    const rows = t.rows || [];
    const width = rows.reduce((w, r) => Math.max(w, r.length), 0);
    const cell = (r, c) => { const x = (rows[r] || [])[c]; return x === undefined || x === null ? '' : x; };
    const sheet = {
      getName: rec('sheet.getName', () => t.name),
      getLastRow: rec('sheet.getLastRow', () => (t.lastRow !== undefined ? t.lastRow : rows.length)),
      getLastColumn: rec('sheet.getLastColumn', () => (t.lastColumn !== undefined ? t.lastColumn : width)),
      getRange: rec('sheet.getRange', (r0, c0, nr, nc) => {
        const grid = (pick) => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => pick(cell(r0 - 1 + i, c0 - 1 + j))));
        return {
          getDisplayValues: rec('range.getDisplayValues', () => grid((x) => (typeof x === 'object' ? String(x.v === undefined ? '' : x.v) : String(x)))),
          getFormulas: rec('range.getFormulas', () => grid((x) => (typeof x === 'object' && x.f ? x.f : ''))),
        };
      }),
      getCharts: rec('sheet.getCharts', () => (t.charts || []).map((ch) => ({
        modify: rec('chart.modify', () => ({ getChartType: rec('builder.getChartType', () => ch.type || 'COLUMN') })),
        getOptions: rec('chart.getOptions', () => ({ get: rec('options.get', (k) => (k === 'title' ? ch.title || null : null)) })),
        getRanges: rec('chart.getRanges', () => (ch.ranges || []).map((r) => ({
          getSheet: rec('range.getSheet', () => ({ getName: rec('sheet.getName', () => r.split('!')[0]) })),
          getA1Notation: rec('range.getA1Notation', () => r.split('!')[1]),
        }))),
      }))),
    };
    return sheet;
  };
  return { getSheets: rec('ss.getSheets', () => (spec.tabs || []).map(tab)) };
}

// Real Apps Script API — Utilities.formatDate(date, timeZone, format).
// Implements the SimpleDateFormat tokens this repo actually uses (yyyy,
// MMMM, MMM, MM, dd, d, EEEE, EEE, HH, h, mm, ss, a) — enough to exercise real
// date-formatting call sites without pulling in a full date-format
// library. timeZone is applied (several past bugs in this repo were
// hardcoded timezone strings — see CreateWarmUpDocStep.gs's own header).
function formatDateMock(date, timeZone, format) {
  const months = ['January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'];
  const pad2 = (n) => String(n).padStart(2, '0');
  // The date's fields in timeZone, as real Apps Script computes them. This
  // mock used to read the host's local fields and ignore timeZone, so a
  // late-evening date in America/New_York formatted as the next day on a
  // UTC CI runner, and a code path that passed the wrong zone was never
  // caught.
  let fields;
  try {
    fields = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
      timeZone: timeZone, hourCycle: 'h23',
      year: 'numeric', month: 'numeric', day: 'numeric',
      hour: 'numeric', minute: 'numeric', second: 'numeric', weekday: 'short',
    }).formatToParts(date).map((p) => [p.type, p.value]));
  } catch (e) {
    throw new Error('formatDateMock: invalid time zone "' + timeZone + '": ' + e.message);
  }
  const y = +fields.year, M = +fields.month, d = +fields.day;
  const H = +fields.hour % 24, m = +fields.minute, sec = +fields.second;
  const tokens = {
    yyyy: String(y), MMMM: months[M - 1], MMM: months[M - 1].slice(0, 3),
    MM: pad2(M), dd: pad2(d), d: String(d), EEE: fields.weekday,
    EEEE: { Sun: 'Sunday', Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday', Fri: 'Friday', Sat: 'Saturday' }[fields.weekday],
    HH: pad2(H),
    h: String(H % 12 === 0 ? 12 : H % 12), mm: pad2(m), ss: pad2(sec), a: H < 12 ? 'AM' : 'PM',
  };
  // SimpleDateFormat-style: runs of one letter are a token; anything else
  // is literal, as is text in single quotes ('at'; '' is one quote). An
  // unsupported token throws rather than guessing.
  return String(format).replace(/'([^']*)'|([A-Za-z])\2*/g, (run, quoted) => {
    if (run[0] === "'") return quoted || "'";
    if (Object.prototype.hasOwnProperty.call(tokens, run)) return tokens[run];
    throw new Error('formatDateMock: unsupported format token "' + run + '" in "' + format +
      '" — add it to tests/harness/gas-sandbox.js');
  });
}

// Loads a real .gs file's source into a fresh vm context with the mocks
// above, then exposes the functions named in `exposeNames` for direct
// calling. Returns { exported, sandbox } — `sandbox` is the full vm context
// (so a test can reach into PropertiesService/SpreadsheetApp directly to
// set up or inspect state the public API doesn't expose, e.g. backdating a
// queue row's timestamp to simulate staleness).
function loadGasFile(absPath, exposeNames, extraGlobals = {}) {
  return loadGasFiles([absPath], exposeNames, extraGlobals);
}

// Same as loadGasFile, but concatenates multiple files' source before
// running it — mirrors how a real Apps Script project actually works
// (every file bound to the same project shares one global scope; see
// tools/gas-lint/project-map.json). Needed whenever the function under
// test calls a helper declared in a sibling file of the same GAS project
// (e.g. cas-ccps's 30_SCRSuggestionEngine.js calling 00_SharedConfig.js's
// getConfig_()) — loading either file alone would throw a ReferenceError
// that has nothing to do with the logic actually being tested.
// MailApp — records instead of sending.
//
// Apps Script accepts two shapes, and cas-ccps uses both:
// sendEmail(recipient, subject, body) in most call sites, and the object
// form sendEmail({to, subject, body}) in 25_WarmUpWriter.js. Both normalize
// to the same recorded entry so a test asserting on the recipient doesn't
// have to know which shape the code under test happened to pick.
//
// getSentMessages() is the assertion surface. It exists because the single
// highest-value test of any outbound feature is "who did this actually go
// to" — a question the code can only be trusted on if the harness can see
// the answer.
function makeMailAppMock() {
  const sent = [];
  return {
    sendEmail(...args) {
      if (args.length === 1 && args[0] && typeof args[0] === 'object') {
        const m = args[0];
        sent.push({
          to: m.to, subject: m.subject, body: m.body,
          htmlBody: m.htmlBody, noReply: m.noReply, name: m.name,
        });
      } else {
        sent.push({ to: args[0], subject: args[1], body: args[2] });
      }
    },
    // Real API, occasionally read before sending in bulk. Large enough that
    // no test trips a quota check it wasn't written to exercise.
    getRemainingDailyQuota: () => 1500,
    getSentMessages: () => sent.slice(),
    __sent: sent,
  };
}

// Drive — the advanced service (Drive API v3), only what cas-ccps uses:
// Permissions.create, to share without Drive's "shared with you" email (02's
// shareWithoutEmail_, plan L7), and Permissions.list and update, to change a
// role in one step (02's lowerFileRole_). Not in the sandbox by default, so a
// test sees the advanced service turned off (Drive undefined) unless it
// passes { Drive: makeDriveAdvancedMock() } as an extra global. It gives the
// same file in the DriveApp mock the role (writer -> editor, commenter,
// reader -> viewer) and records each call in __calls, options included.
// failWith: a message every create throws, to exercise a fallback. An update
// is recorded in __updates; failUpdate(email, role) returns the message it
// throws, or nothing.
function makeDriveAdvancedMock(opts = {}) {
  const calls = [];
  const updates = [];
  let driveApp = null;
  const roleOf = { writer: 'editor', commenter: 'commenter', reader: 'viewer' };
  return {
    _bind(d) { driveApp = d; },
    Permissions: {
      create(resource, fileId, optionalArgs) {
        calls.push({ resource, fileId, optionalArgs });
        if (opts.failWith) throw new Error(opts.failWith);
        if (!roleOf[resource.role]) throw new Error('Drive mock: unsupported role ' + resource.role);
        driveApp.getFileById(fileId)._setRole(resource.emailAddress, roleOf[resource.role]);
        return { id: 'perm-' + calls.length, role: resource.role, type: resource.type };
      },
      list(fileId, { pageSize = 100, pageToken = 0 } = {}) {
        const file = driveApp.getFileById(fileId);
        const all = file.getEditors().concat(file.getViewers()).map((u) => ({ id: 'of:' + u.getEmail(), emailAddress: u.getEmail() }));
        const end = Number(pageToken) + pageSize;
        return Object.assign({ permissions: all.slice(Number(pageToken), end) }, end < all.length ? { nextPageToken: String(end) } : {});
      },
      update(resource, fileId, permissionId, optionalArgs) {
        const email = permissionId.replace(/^of:/, '');
        const refused = opts.failUpdate && opts.failUpdate(email, resource.role);
        if (refused) throw new Error(refused);
        updates.push({ resource, fileId, email, optionalArgs });
        driveApp.getFileById(fileId)._setRole(email, roleOf[resource.role]);
        return { id: permissionId, role: resource.role };
      },
    },
    __calls: calls,
    __updates: updates,
  };
}

// ScriptApp — trigger installation, recorded rather than performed.
//
// Enough to exercise an installer's own logic: does it check for an
// existing trigger before adding a second one, and does it build the
// schedule it claims to? getProjectTriggers() returns objects carrying
// getHandlerFunction()/getUniqueId(), which is what the two existing
// cas-ccps installers filter on. The builder is chainable and records the
// calls made against it, so a test can assert onWeekDay(FRIDAY) was used
// rather than everyDays(7) without needing a live Apps Script project.
// HtmlService: createHtmlOutput, and createTemplateFromFile for a project's
// .html pages (structure audit 4.5: the dashboards' pages moved out of their
// .js files). A template is found beside the files the test loaded. Only the
// scriptlets the pages use are supported: <?!= expr ?> prints as-is and
// <?= expr ?> HTML-escapes, each expr evaluated against the template's own
// properties, as Apps Script does; any other scriptlet throws, so a page can't
// grow one these tests silently ignore.
function makeHtmlOutput(content) {
  return {
    _content: content, _title: '',
    getContent() { return this._content; },
    setTitle(t) { this._title = t; return this; },
    getTitle() { return this._title; },
    addMetaTag() { return this; },
    setWidth(w) { this._width = w; return this; },
    setHeight(h) { this._height = h; return this; },
  };
}
function renderTemplateText(text, scope) {
  const keys = Object.keys(scope);
  const vals = keys.map((k) => scope[k]);
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  return text.replace(/<\?(!=|=)?([\s\S]*?)\?>/g, (m, kind, expr) => {
    if (!kind) throw new Error('gas-sandbox HtmlService: unsupported scriptlet ' + m.slice(0, 40));
    // eslint-disable-next-line no-new-func
    const v = new Function(...keys, 'return (' + expr + ');')(...vals);
    return kind === '!=' ? String(v) : esc(v);
  });
}
// project-map.json's "data" files, which a push carries as <name>.html.
function projectDataFiles(name) {
  const path = require('path');
  const { ROOT, projectMap, dataFileName } = require('../../tools/lib/repo.js');
  return Object.values(projectMap()).flatMap((p) => p.data || [])
    .filter((f) => dataFileName(f) === name + '.html').map((f) => path.join(ROOT, f));
}
function makeHtmlServiceMock(absPaths) {
  const dirs = [...new Set((absPaths || []).map((p) => require('path').dirname(p)))];
  return {
    _files: {},
    createHtmlOutput: (html) => makeHtmlOutput(String(html == null ? '' : html)),
    createTemplateFromFile(name) {
      const fs = require('fs');
      const path = require('path');
      // _files: a test's own { name: text }, or null for a file the project lacks.
      let text = this._files[name];
      if (text === undefined) {
        const file = dirs.map((d) => path.join(d, name + '.html')).concat(projectDataFiles(name)).find((f) => fs.existsSync(f));
        text = file ? fs.readFileSync(file, 'utf8') : null;
      }
      if (text === null) throw new Error('gas-sandbox HtmlService: no ' + name + '.html beside the loaded files');
      const t = {};
      Object.defineProperty(t, 'getRawContent', { enumerable: false, value: () => text });
      Object.defineProperty(t, 'evaluate', { enumerable: false, value: () => {
        const scope = {}; Object.keys(t).forEach((k) => { scope[k] = t[k]; });
        return makeHtmlOutput(renderTemplateText(text, scope));
      } });
      return t;
    },
  };
}

function makeScriptAppMock() {
  const triggers = [];
  let nextId = 1;

  function makeTriggerBuilder(handlerFunction) {
    const calls = [];
    const builder = {};
    for (const name of [
      'timeBased', 'everyDays', 'everyHours', 'everyMinutes', 'everyWeeks',
      'atHour', 'nearMinute', 'onWeekDay', 'onMonthDay', 'inTimezone', 'after',
      'forSpreadsheet', 'onFormSubmit', 'onEdit', 'onOpen', 'onChange',
    ]) {
      builder[name] = (...args) => { calls.push({ method: name, args }); return builder; };
    }
    builder.create = () => {
      const id = String(nextId++);
      const trigger = {
        getHandlerFunction: () => handlerFunction,
        getUniqueId: () => id,
        getEventType: () => {
          const ev = { onFormSubmit: 'ON_FORM_SUBMIT', onEdit: 'ON_EDIT', onOpen: 'ON_OPEN', onChange: 'ON_CHANGE' };
          const hit = calls.find((c) => ev[c.method]);
          return hit ? ev[hit.method] : 'CLOCK';
        },
        __calls: calls,
      };
      triggers.push(trigger);
      return trigger;
    };
    return builder;
  }

  return {
    newTrigger: (handlerFunction) => makeTriggerBuilder(handlerFunction),
    getProjectTriggers: () => triggers.slice(),
    deleteTrigger(trigger) {
      const i = triggers.indexOf(trigger);
      if (i >= 0) triggers.splice(i, 1);
    },
    // Real enum values are opaque objects; string values are enough here and
    // make an assertion failure readable.
    EventType: {
      CLOCK: 'CLOCK', ON_FORM_SUBMIT: 'ON_FORM_SUBMIT', ON_EDIT: 'ON_EDIT',
      ON_OPEN: 'ON_OPEN', ON_CHANGE: 'ON_CHANGE',
    },
    WeekDay: {
      SUNDAY: 'SUNDAY', MONDAY: 'MONDAY', TUESDAY: 'TUESDAY',
      WEDNESDAY: 'WEDNESDAY', THURSDAY: 'THURSDAY', FRIDAY: 'FRIDAY',
      SATURDAY: 'SATURDAY',
    },
    __triggers: triggers,
  };
}

function loadGasFiles(absPaths, exposeNames, extraGlobals = {}) {
  const driveAppMock = makeDriveAppMock();
  const sandbox = {
    console,
    PropertiesService: makePropertiesServiceMock(),
    SpreadsheetApp: makeSpreadsheetAppMock(),
    Session: makeSessionMock(),
    CacheService: makeCacheServiceMock(),
    LockService: makeLockServiceMock(),
    AddOnsResponseService: makeAddOnsResponseServiceMock(),
    DriveApp: driveAppMock,
    DocumentApp: makeDocumentAppMock(driveAppMock),
    FormApp: makeFormAppMock(),
    SlidesApp: makeSlidesAppMock(),
    MailApp: makeMailAppMock(),
    ScriptApp: makeScriptAppMock(),
    HtmlService: makeHtmlServiceMock(absPaths),
    Utilities: {
      // FIXED: used to return 'fake-uuid-' + a base36 tail — after any
      // caller's own hyphen-stripping (e.g. _generateEvidenceId_()'s
      // Utilities.getUuid().replace(/-/g,"").substring(0,6)) the first 6
      // characters were the fixed, non-hex literal "fakeuu" on every call,
      // which would make a uniqueness/collision test against that slice
      // meaningless. Now emits a realistic UUIDv4-shaped hex string
      // (8-4-4-4-12), matching what real GAS actually returns.
      getUuid: () => {
        const hex = (n) => {
          let s = '';
          for (let i = 0; i < n; i++) s += Math.floor(Math.random() * 16).toString(16);
          return s;
        };
        return hex(8) + '-' + hex(4) + '-' + hex(4) + '-' + hex(4) + '-' + hex(12);
      },
      formatDate: formatDateMock,
      // Real Apps Script API — blocks for real inside a live GAS
      // execution. A no-op here, not a real setTimeout/delay: a
      // synchronous VM sandbox test needs a polling loop (e.g.
      // 35_FlowPreflightAndCanary.js's runFlow1Canary()) to run through
      // all its iterations instantly, not actually wait real wall-clock
      // seconds per attempt.
      sleep() {},
      base64EncodeWebSafe(data) { return Buffer.from(Array.isArray(data) ? Buffer.from(data) : String(data), 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_'); },
      // Real Apps Script API — Utilities.parseCsv(csv), RFC 4180: quoted
      // fields may hold commas, doubled quotes and newlines. First needed by
      // cas-ccps 52_CanvasRosterImport.js (Canvas gradebook exports).
      parseCsv(csv) {
        const text = String(csv);
        const rows = [];
        let row = [], cell = '', quoted = false;
        for (let i = 0; i < text.length; i++) {
          const c = text[i];
          if (quoted) {
            if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
            else if (c === '"') quoted = false;
            else cell += c;
          } else if (c === '"') quoted = true;
          else if (c === ',') { row.push(cell); cell = ''; }
          else if (c === '\n' || c === '\r') {
            if (c === '\r' && text[i + 1] === '\n') i++;
            row.push(cell); rows.push(row); row = []; cell = '';
          } else cell += c;
        }
        if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
        return rows;
      },
      // Real Apps Script API — Utilities.computeDigest(algorithm, value).
      // First needed by kos-personal's 4_Vector_Router.gs
      // (_computeMatrixRowChecksum_, the Vector Weight Calculation Engine's
      // row-integrity hash). Real GAS returns a byte array of SIGNED bytes
      // (-128..127, matching Java's byte type) — Node's Buffer is unsigned
      // (0..255), so each byte is re-signed the same way real GAS would
      // produce it, matching the >127 ? b-256 : b conversion callers
      // already apply on the read side (e.g. that same function's own
      // hex-encoding step).
      // Real Apps Script API — base64DecodeWebSafe(string) returns a byte
      // array, and newBlob(bytes).getDataAsString(charset) turns it back into
      // text. First needed by cas-ccps 60_FamilyMailSentinel.js, which
      // decodes Gmail API message bodies (base64url) this way.
      base64DecodeWebSafe(data) {
        return Array.from(Buffer.from(String(data), 'base64url'), b => (b > 127 ? b - 256 : b));
      },
      // Real Apps Script API: standard base64, the same signed bytes. First
      // needed by cas-ccps 67_AgendaDeck.js (the emblem's PNG, 00j).
      base64Decode(data) {
        return Array.from(Buffer.from(String(data), 'base64'), b => (b > 127 ? b - 256 : b));
      },
      // Real Apps Script API: standard base64 of a byte array or a string.
      // First needed by cas-ccps 07c_DashboardPack.js (the packed roster).
      base64Encode(data) {
        return (typeof data === 'string' ? Buffer.from(data, 'utf8') : Buffer.from(Array.from(data, (b) => (b < 0 ? b + 256 : b)))).toString('base64');
      },
      // Real Apps Script API: Utilities.gzip(blob), a blob of the gzipped bytes.
      // First needed by cas-ccps 07c_DashboardPack.js.
      gzip(blob) {
        const buf = require('zlib').gzipSync(Buffer.from(blob.getBytes().map((b) => (b < 0 ? b + 256 : b))));
        return { getBytes: () => Array.from(buf, (b) => (b > 127 ? b - 256 : b)), getContentType: () => 'application/x-gzip', getName: () => null };
      },
      newBlob(bytes, contentType, name) {
        if (typeof bytes === 'string') return makeFakeBlob(bytes, contentType, name);
        // setContentType: Blob.setContentType(type), first needed by cas-ccps 51c (an export unzipped as a zip).
        const buf = Buffer.from(Array.from(bytes, b => (b < 0 ? b + 256 : b)));
        return { getDataAsString: () => buf.toString('utf8'), getBytes: () => Array.from(buf, b => (b > 127 ? b - 256 : b)),
          getContentType: () => contentType || null, getName: () => name || null,
          setContentType(t) { contentType = t; return this; } };
      },
      // Real Apps Script API — Utilities.unzip(blob): one blob per file in
      // the archive. First needed by cas-ccps 74_TurnInCanvasCheck.js (the
      // Canvas submissions ZIP, dropped on the panel: real bytes, from
      // newBlob(base64Decode(...)); zipBase64() below builds them). It also
      // reads back what the zip() mock below makes. Anything else throws, as
      // a real call on a blob that isn't a zip does.
      unzip(blob) {
        if (blob && Array.isArray(blob._zipEntries)) return blob._zipEntries.map((e) => makeFakeBlob(e.text, null, e.name));
        if (!blob || typeof blob.getBytes !== 'function') throw new Error('Could not unzip: not a zip archive.');
        const buf = Buffer.from(blob.getBytes().map((b) => (b < 0 ? b + 256 : b)));
        return readZipBytes(buf).map((e) => makeFakeBlob(e.text, null, e.name));
      },
      // Real Apps Script API — Utilities.zip(blobs, name): one zip blob, each
      // blob's name its path in the archive. First needed by cas-ccps 79 (the
      // weekly Canvas cartridge). The mock keeps the entries as { name, text },
      // which Utilities.unzip() reads back.
      zip(blobs, name) {
        const entries = (blobs || []).map((b) => ({ name: b.getName(), text: b.getDataAsString() }));
        return { _zipEntries: entries, getName: () => name || 'archive.zip', getContentType: () => 'application/zip',
          getDataAsString: () => { throw new Error('A zip is not text.'); } };
      },
      DigestAlgorithm: { MD5: 'MD5', SHA_1: 'SHA_1', SHA_256: 'SHA_256', SHA_512: 'SHA_512' },
      Charset: { US_ASCII: 'US_ASCII', UTF_8: 'UTF_8' },
      computeDigest(algorithm, value) {
        const nodeAlgo = { MD5: 'md5', SHA_1: 'sha1', SHA_256: 'sha256', SHA_512: 'sha512' }[algorithm];
        if (!nodeAlgo) throw new Error('computeDigest mock: unsupported algorithm "' + algorithm + '"');
        const bytes = crypto.createHash(nodeAlgo).update(String(value), 'utf8').digest();
        return Array.from(bytes, b => (b > 127 ? b - 256 : b));
      },
    },
    // Every cas-ccps file logs through Logger.log(...) (Apps Script's
    // built-in logger, distinct from console) on essentially every code
    // path, including ones this harness exists to exercise — without a
    // mock, calling any of them throws "Logger is not defined" for a
    // reason that has nothing to do with the logic under test.
    Logger: { log: () => {} },
    // Real Apps Script API — the top-level MimeType global (distinct from
    // DriveApp.Access/Permission, which are namespaced under DriveApp).
    // Only GOOGLE_DOCS is real so far — the one value
    // sensor1_scanInboundSessions() checks against.
    MimeType: { GOOGLE_DOCS: 'application/vnd.google-apps.document', CSV: 'text/csv' },
    ...extraGlobals,
  };
  if (sandbox.Drive && typeof sandbox.Drive._bind === 'function') sandbox.Drive._bind(sandbox.DriveApp);
  const context = vm.createContext(sandbox);
  const footer = `\n;globalThis.__exported = { ${exposeNames.join(', ')} };`;
  // One script per file, each under its own filename, so V8 coverage (and
  // stack traces) credit code to the file it lives in. The files used to be
  // concatenated and run as the LAST file, which credited everything to it;
  // tools/coverage-gaps then misreported which file a test covered. Separate
  // scripts in one context still share a global scope, top-level const/let
  // included, the same as the files of one Apps Script project.
  for (const p of absPaths) {
    vm.runInContext(fs.readFileSync(p, 'utf8'), context, { filename: p });
  }
  vm.runInContext(footer, context, { filename: 'gas-sandbox-exports.js' });

  // vm.createContext's sandbox object does NOT gain standard built-ins
  // (Date, Array, ...) as ordinary properties just by being contextified —
  // `context.Date` is undefined even though `Date` resolves fine to code
  // running *inside* the context. A test that needs to construct a value
  // the loaded file will `instanceof`-check (e.g. a Date cell) has to use
  // the context's OWN Date constructor, not this file's — so pull it out
  // here as a plain, directly-usable property on the returned `sandbox`.
  context.Date = vm.runInContext('Date', context);

  const raw = context.__exported || {};
  const exported = {};
  for (const name of exposeNames) {
    const value = raw[name];
    exported[name] = typeof value === 'function'
      ? (...args) => crossRealmSafe(value(...args))
      : crossRealmSafe(value);
  }
  return { exported, sandbox: context };
}

// Builds a fake Workspace Studio step-execution event: every
// cas-ccps/studio-steps and archive/2026-27-Q1/kos-personal/archive/studio-steps file reads its
// inputs from event.workflow.actionInvocation.inputs[name].stringValues[0]
// (via StepsShared.gs's inStr_()). inputMap's values become each input's
// sole stringValues entry; pass null (not "") for a field to leave it
// genuinely unmapped — the shape a real unmapped Studio input actually
// has (no stringValues at all), so a test can exercise inStr_()'s
// default-value fallback the same way a live flow with a field left
// unmapped would.
function makeStudioEvent(inputMap) {
  const inputs = {};
  for (const [key, value] of Object.entries(inputMap)) {
    if (value === null) continue; // unmapped — omit the key entirely
    inputs[key] = { stringValues: [String(value)] };
  }
  return { workflow: { actionInvocation: { inputs } } };
}

// New Forms, decks and sheets as Drive files, for code that makes them
// (cas-ccps 68b_WorkTemplates.js). A test asks for it: the FormApp and
// SlidesApp mocks above only read, so a script that makes a file where no
// test expects one throws. Returns { made: FakeDriveFile[], forms }.
// opts.formFails: FormApp.create throws that message.
function letScriptsMakeFiles(sandbox, opts = {}) {
  const made = [], forms = [];
  const register = (id, name, type) => {
    const f = new FakeDriveFile(id || 'made-' + (made.length + 1), name, 'application/vnd.google-apps.' + type);
    sandbox.DriveApp._registerFile(f);
    made.push(f);
    return f;
  };
  sandbox.SlidesApp.create = (title) => { const f = register('', title, 'presentation'); return { getId: () => f.getId() }; };
  sandbox.FormApp.create = (title) => {
    if (opts.formFails) throw new Error(opts.formFails);
    const f = register('', title, 'form');
    const form = { collectEmail: true, getId: () => f.getId(), setCollectEmail(v) { this.collectEmail = v; return this; } };
    forms.push(form);
    return form;
  };
  const createSheet = sandbox.SpreadsheetApp.create.bind(sandbox.SpreadsheetApp);
  sandbox.SpreadsheetApp.create = (name) => { const s = createSheet(name); register(s.getId(), name, 'spreadsheet'); return s; };
  return { made, forms };
}

module.exports = {
  makeHtmlServiceMock, letScriptsMakeFiles,
  loadGasFile, loadGasFiles, FakeSheet, FakeSpreadsheet,
  FakeDriveFolder, FakeDriveFile, FakeDoc, makeStudioEvent, zipBase64,
  makeDriveAdvancedMock, makeWorkSheetMock,
};
