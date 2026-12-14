// =============================================================================
// FILE: 52d_CanvasIdBridge.js
// BOUND TO: Central Ledger (cas-ccps:central-ledger: 52's refresh and 58's
//   nightly one) AND the Teacher Dashboard (cas-ccps:teacher-dashboard: 74's
//   Canvas check reads it, and a dropped export refreshes it).
// PURPOSE: The bridge from Canvas's IDs (SIS User ID, Canvas's own ID) to each student's school account, from the gradebook exports.
//
// Canvas names a submission's file by the student's SIS User ID (or its own
// ID), not by the student ID in their school Google account, which is what
// CAS knows them by. Each gradebook export lists all three for every
// student: "SIS User ID", "ID" and "SIS Login ID" (the student ID; 00's
// canvasLoginAccount_ builds the account from it, as 52 enrols). The
// CanvasIdBridge tab keeps them, one row per account, so the Canvas check
// (74) matches a file with the submissions ZIP alone.
//
// Written by: the nightly rollout (58, from the newest export of each
// course, the ones it already reads), refreshCanvasIdBridge() in 52 from the
// editor, and an export dropped on the Teacher Dashboard's Check Canvas tab.
// A row is updated when an export lists the account again; rows are never
// removed during the year (a student who left still matches their old
// submissions), and the tab is cleared at the school year's end with
// Unenrolled (meta/RUNBOOK.md).
//
//   canvasIdBridgeEntries_(text)            [{ account, sisUserId, canvasId }]
//   updateCanvasIdBridge_(ss, entries, now) { added, changed, rows }
//   canvasIdBridgeIndex_(ss)                the tab, read once for lookups
//   canvasIdBridgeMatch_(index, id)         { ok, account, via } or { ok: false, why }
//
// A lookup never guesses: an ID that two accounts share is no match.
// FERPA: the tab holds accounts and Canvas's IDs, never a name; logs are
// counts.
// =============================================================================

const CANVAS_ID_BRIDGE_TAB = "CanvasIdBridge";
const CANVAS_ID_BRIDGE_HEADERS = ["Account", "SisUserId", "CanvasId", "UpdatedAt"];

// The students of one gradebook export: rows with a SIS Login ID only (not
// Canvas's Points Possible row or its Test Student, which have none).
function canvasIdBridgeEntries_(text) {
  const rows = canvasCsvRows_(text);
  if (!rows.length) return [];
  const low = rows[0].map(function (h) { return String(h).trim().toLowerCase(); });
  const iLogin = low.indexOf("sis login id"), iSis = low.indexOf("sis user id"), iId = low.indexOf("id");
  if (iLogin === -1) return [];
  const cell = function (r, i) { return i === -1 ? "" : String(r[i] === undefined ? "" : r[i]).trim(); };
  const out = [];
  rows.slice(1).forEach(function (r) {
    const login = cell(r, iLogin);
    if (!login) return;
    out.push({ account: canvasLoginAccount_(login), sisUserId: cell(r, iSis), canvasId: cell(r, iId) });
  });
  return out;
}

// Adds or updates one row per account. An empty ID in the export leaves the
// row's ID as it is.
function updateCanvasIdBridge_(ss, entries, now) {
  const sheet = ensureTab_(ss, CANVAS_ID_BRIDGE_TAB, CANVAS_ID_BRIDGE_HEADERS);
  const last = sheet.getLastRow();
  const data = last >= 2 ? sheet.getRange(2, 1, last - 1, CANVAS_ID_BRIDGE_HEADERS.length).getValues() : [];
  const at = {};
  data.forEach(function (r, i) { at[String(r[0]).trim().toLowerCase()] = i; });
  const stamp = (now || new Date()).toISOString();
  let added = 0, changed = 0;
  (entries || []).forEach(function (e) {
    const account = String(e.account || "").trim().toLowerCase();
    if (!account) return;
    const i = at[account];
    if (i === undefined) {
      at[account] = data.length;
      data.push([account, e.sisUserId || "", e.canvasId || "", stamp]);
      added++;
      return;
    }
    const r = data[i];
    const sis = e.sisUserId || String(r[1]), cid = e.canvasId || String(r[2]);
    if (sis !== String(r[1]) || cid !== String(r[2])) {
      data[i] = [account, sis, cid, stamp];
      changed++;
    }
  });
  if (added || changed) {
    const range = sheet.getRange(2, 1, data.length, CANVAS_ID_BRIDGE_HEADERS.length);
    range.setNumberFormat("@"); // IDs keep their leading zeros
    range.setValues(data.map(function (r) { return r.map(function (v) { return String(v); }); }));
  }
  return { added: added, changed: changed, rows: data.length };
}

// { sis: { id: account | null }, canvas: {...}, login: {...}, rows }, IDs
// in lower case: null marks an ID two accounts share.
function canvasIdBridgeIndex_(ss) {
  const out = { sis: {}, canvas: {}, login: {}, rows: 0 };
  const sheet = ss.getSheetByName(CANVAS_ID_BRIDGE_TAB);
  if (!sheet || sheet.getLastRow() < 2) return out;
  const put = function (map, id, account) {
    id = id.toLowerCase();
    if (!id) return;
    if (map[id] === undefined) map[id] = account;
    else if (map[id] !== account) map[id] = null;
  };
  sheet.getRange(2, 1, sheet.getLastRow() - 1, CANVAS_ID_BRIDGE_HEADERS.length).getValues().forEach(function (r) {
    const account = String(r[0]).trim().toLowerCase();
    if (!account) return;
    out.rows++;
    put(out.sis, String(r[1]).trim(), account);
    put(out.canvas, String(r[2]).trim(), account);
    put(out.login, account.split("@")[0], account);
  });
  return out;
}

// A file's ID: SIS User ID first, then Canvas's ID, then the student ID
// itself (when Canvas names files by it).
function canvasIdBridgeMatch_(index, id) {
  const key = String(id || "").trim();
  if (!key) return { ok: false, why: "NO_ID" };
  const order = [["sis", "SIS User ID"], ["canvas", "Canvas ID"], ["login", "student ID"]];
  for (let i = 0; i < order.length; i++) {
    const hit = index[order[i][0]][key.toLowerCase()];
    if (hit === undefined) continue;
    if (hit === null) return { ok: false, why: "INCONSISTENT" };
    return { ok: true, rows: [], account: hit, via: order[i][1] };
  }
  return { ok: false, why: "NOT_IN_BRIDGE" };
}
