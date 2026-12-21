/**
 * ================================================================
 * 20_VectorClassifySessions.gs — KOS v8.0
 * BOUND TO: kos-personal (main flat-folder project)
 * ================================================================
 *
 * Gives every real session exactly one VECTOR_MATRIX row. Before this, no
 * code path queued a VECTOR_CLASSIFY row for a real session, so
 * VECTOR_MATRIX held only the install fixtures (STUDIO_INTEGRATION_SPEC.md's
 * "Open integration question").
 *
 * WHY THE SESSION IS CLASSIFIED IN PARTS. A whole session does not fit
 * through the Flow. A Sheets cell holds 50,000 characters, the input rides
 * in one VectorClassifyInput cell and the output in one STUDIO_RETURN cell,
 * and the classifier's per-sentence JSON runs about twice the length of the
 * text it reads. So the session is split into parts of at most
 * VCS_PART_MAX_CHARS, each classified on its own, and Apps Script joins
 * them. That join is exact, not an approximation:
 * _aggregateSentenceVectors_() sums per-sentence scores over every exchange
 * and divides by the total, so classifying the parts and concatenating
 * their exchange arrays gives the same weights as classifying the whole
 * session at once. One row per session also matters for the matrix itself:
 * _writeMatrixRow() decays every theme a row doesn't score, so one row per
 * part would decay the session's absent themes once per part.
 *
 * THE SHAPE.
 *   Session UID  = the log's own UUID (LOG-xxxxxxxx), the same stem its
 *                  Curator chunks carry (LOG-xxxxxxxx_CH01, ...).
 *   Part UID     = LOG-xxxxxxxx_VC01of03. One STAGING_PIPELINE row per
 *                  part, Payload_Type VECTOR_CLASSIFY, each with its own doc
 *                  in the raw-exhaust folder. The part count is in the UID,
 *                  so nothing else has to record how many parts to expect.
 *   VectorClassifyParts tab = each finished part's exchange array, held
 *                  until the last part lands, then aggregated into one
 *                  VECTOR_MATRIX row under the session UID and removed.
 *                  Held here, not read back from STUDIO_RETURN, because
 *                  harvested return rows are pruned after 7 days and a
 *                  session's parts can finish further apart than that
 *                  (a requeue, say).
 *
 * A session's parts are queued all or nothing: if any part's doc fails to
 * create, none are queued, so a session is never left waiting on a part
 * that doesn't exist. The backfill below picks it up later.
 *
 * ENTRY POINTS (no trailing underscore, so they show in the Run dropdown):
 *   checkVectorClassifySessions()      — read-only: sessions with parts
 *                                        stored but still waiting on others.
 *   explainUnclassifiedSessions()      — read-only: why each session the
 *                                        primer counts has no matrix row,
 *                                        and what to run.
 *   previewVectorClassifyBackfill()    — dry run of the next backfill batch.
 *   queueVectorClassifyBackfillBatch() — queue it.
 *   queueVectorClassifyBackfill(opts)  — { apply: bool, limit: number }.
 *   installClassifyBackfillTrigger()   — run the batch every 15 minutes
 *                                        until nothing is left to queue.
 *   removeClassifyBackfillTrigger()    — stop it early.
 *
 * The backfill is for sessions ingested before this file existed. It reads
 * each session's chunks from STAGING_PIPELINE and STAGING_ARCHIVE, its text
 * back from CuratorInput in chunk order, and refuses to start a batch while
 * an earlier batch's parts are still in flight, so the queue never floods.
 * VECTOR_MATRIX rows land in the order sessions finish, so backfilled
 * sessions append after whatever is already there; run the backfill before
 * new sessions arrive to keep the decay baseline roughly chronological.
 *
 * installClassifyBackfillTrigger() runs the batch every 15 minutes, so the
 * backfill drains without someone at the editor. Each run is the same batch
 * as queueVectorClassifyBackfillBatch(), and the trigger removes itself once
 * no session is left to queue. removeClassifyBackfillTrigger() stops it
 * early. It is deliberately not in KOS_TRIGGER_HANDLERS: it is temporary,
 * and the preflight would flag it as missing once it has removed itself.
 */

const VCS_PART_MAX_CHARS = 8000;
const VCS_PARTS_TAB = 'VectorClassifyParts';
const VCS_PARTS_HEADERS = ['Stored_At', 'Session_UID', 'Part_UID', 'Part', 'Of', 'Exchanges_JSON'];
const VCS_PARTS_COLS = { STORED_AT: 0, SESSION_UID: 1, PART_UID: 2, PART: 3, OF: 4, EXCHANGES_JSON: 5 };
const VCS_BACKFILL_BATCH = 3;
const VCS_IN_FLIGHT = ['PENDING_FLOW', 'STUDIO_ACTIVE', 'FLOW_COMPLETE'];
const VCS_BACKFILL_TRIGGER_HANDLER = 'runClassifyBackfillTrigger';
const VCS_BACKFILL_TRIGGER_MINUTES = 15;
// A session UID's content hash: LOG-{hash} or the older LOG-{epoch}-{hash}
// (same shape as VMR_LOG_UID_RE in 21_VectorMatrixRepair.gs).
const VCS_LOG_HASH_RE = /^LOG-(?:\d{12,}-)?([0-9a-f]{8})$/;

// ================================================================
// UIDS
// ================================================================

function _vcsPad2_(n) {
  return (n < 10 ? '0' : '') + n;
}

function _vcsPartUid_(sessionUid, part, of) {
  return sessionUid + '_VC' + _vcsPad2_(part) + 'of' + _vcsPad2_(of);
}

/** { sessionUid, part, of } for a part UID, or null for any other UID. */
function _vcsParsePartUid_(uid) {
  const m = /^(.+)_VC(\d+)of(\d+)$/.exec(String(uid || '').trim());
  if (!m) return null;
  const part = parseInt(m[2], 10), of = parseInt(m[3], 10);
  if (!(part >= 1 && of >= 1 && part <= of)) return null;
  return { sessionUid: m[1], part: part, of: of };
}

// ================================================================
// QUEUE — called at intake (_chunkAndQueue) and by the backfill
// ================================================================

/**
 * Splits `text` into parts and queues one VECTOR_CLASSIFY staging row per
 * part. All or nothing: returns the number of parts queued, or 0 if any
 * part's doc could not be created (those docs are trashed again).
 */
function _queueClassifyParts_(text, sessionUid, rawFolder, staging) {
  const parts = _semanticChunker(String(text), VCS_PART_MAX_CHARS)
    .filter(function (p) { return p.trim(); });
  if (!parts.length) return 0;
  const of = parts.length;

  const docs = [];
  try {
    parts.forEach(function (partText, idx) {
      const doc = DocumentApp.create('[VC_' + _vcsPad2_(idx + 1) + 'of' + _vcsPad2_(of) + ']_' + sessionUid);
      const id = doc.getId();
      docs.push(id);
      doc.getBody().setText(partText);
      doc.saveAndClose();
      DriveApp.getFileById(id).moveTo(rawFolder);
    });
  } catch (e) {
    docs.forEach(function (id) {
      try { DriveApp.getFileById(id).setTrashed(true); } catch (_) {}
    });
    _reportError('_queueClassifyParts_:' + sessionUid, e, null);
    return 0;
  }

  let queued = 0;
  docs.forEach(function (id, idx) {
    const url = DriveApp.getFileById(id).getUrl();
    if (_queuePayload(_vcsPartUid_(sessionUid, idx + 1, of), 'VECTOR_CLASSIFY', url, id, staging)) queued++;
  });
  console.log('[VectorClassify] ' + sessionUid + ': queued ' + queued + ' part(s)');
  return queued;
}

// ================================================================
// COMPLETE — called by processInferenceQueue() for VECTOR_CLASSIFY rows
// ================================================================

/**
 * Handles one finished VECTOR_CLASSIFY row. A part row is stored; once the
 * session's last part is stored, all parts are aggregated into one
 * VECTOR_MATRIX row under the session UID. Any other VECTOR_CLASSIFY UID
 * (the install fixture) keeps the old one-row-one-matrix-row behavior.
 *
 * Idempotent: a part stored twice is replaced, and a session that already
 * has a VECTOR_MATRIX row is never written again.
 *
 * @returns {{status: string, message?: string, pending?: boolean}} the
 *   same status contract as processVectorClassificationPayload().
 */
function _processVectorClassifyPart_(exchanges, payloadUid, timestamp) {
  const p = _vcsParsePartUid_(payloadUid);
  if (!p) return processVectorClassificationPayload(JSON.stringify(exchanges), payloadUid, timestamp);

  if (!Array.isArray(exchanges)) {
    return { status: 'ERROR', message: 'Expected a top-level JSON array of exchanges.' };
  }

  const ss = _getSystemAsset(CFG.INDEX_NAME, 'INDEX_ID', false);
  const partsSheet = _vcsPartsSheet_(ss);

  if (_vcsMatrixHasSession_(ss, p.sessionUid)) {
    _vcsDeleteSessionParts_(partsSheet, p.sessionUid);
    return { status: 'SUCCESS', message: 'Session ' + p.sessionUid + ' already classified.' };
  }

  _vcsUpsertPart_(partsSheet, p, payloadUid, JSON.stringify(exchanges));

  const stored = _vcsReadSessionParts_(partsSheet, p.sessionUid);
  const have = Object.keys(stored).length;
  if (have < p.of) {
    return { status: 'SUCCESS', pending: true,
      message: p.sessionUid + ': part ' + p.part + ' of ' + p.of + ' stored (' + have + ' so far).' };
  }

  let all = [];
  for (let n = 1; n <= p.of; n++) {
    if (!stored[n]) {
      return { status: 'ERROR', message: p.sessionUid + ': part ' + n + ' of ' + p.of + ' is missing.' };
    }
    all = all.concat(JSON.parse(stored[n]));
  }

  const result = processVectorClassificationPayload(JSON.stringify(all), p.sessionUid, timestamp);
  if (result.status === 'SUCCESS') {
    _vcsDeleteSessionParts_(partsSheet, p.sessionUid);
    console.log('[VectorClassify] ' + p.sessionUid + ': ' + p.of + ' part(s) aggregated into one VECTOR_MATRIX row');
  }
  return result;
}

// ================================================================
// PARTS TAB + MATRIX HELPERS
// ================================================================

function _vcsPartsSheet_(ss) {
  const sheet = _getOrCreateSheet(ss, VCS_PARTS_TAB);
  if (sheet.getLastRow() === 0) sheet.appendRow(VCS_PARTS_HEADERS);
  return sheet;
}

function _vcsPartRows_(sheet) {
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return [];
  return sheet.getRange(2, 1, lastRow - 1, VCS_PARTS_HEADERS.length).getValues();
}

function _vcsUpsertPart_(sheet, p, partUid, json) {
  const rows = _vcsPartRows_(sheet);
  for (let i = 0; i < rows.length; i++) {
    if (String(rows[i][VCS_PARTS_COLS.PART_UID]).trim() === partUid) {
      sheet.getRange(i + 2, VCS_PARTS_COLS.EXCHANGES_JSON + 1).setValue(json);
      sheet.getRange(i + 2, VCS_PARTS_COLS.STORED_AT + 1).setValue(new Date());
      return;
    }
  }
  sheet.appendRow([new Date(), p.sessionUid, partUid, p.part, p.of, json]);
}

/** { partNumber: exchangesJson } for one session. */
function _vcsReadSessionParts_(sheet, sessionUid) {
  const out = {};
  _vcsPartRows_(sheet).forEach(function (r) {
    if (String(r[VCS_PARTS_COLS.SESSION_UID]).trim() !== sessionUid) return;
    out[Number(r[VCS_PARTS_COLS.PART])] = String(r[VCS_PARTS_COLS.EXCHANGES_JSON]);
  });
  return out;
}

function _vcsDeleteSessionParts_(sheet, sessionUid) {
  const rows = _vcsPartRows_(sheet);
  for (let i = rows.length - 1; i >= 0; i--) {
    if (String(rows[i][VCS_PARTS_COLS.SESSION_UID]).trim() === sessionUid) sheet.deleteRow(i + 2);
  }
}

function _vcsMatrixSessions_(ss) {
  const set = {};
  const sheet = ss.getSheetByName(CFG.VECTOR_MATRIX_SHEET);
  if (!sheet || sheet.getLastRow() <= 1) return set;
  sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues().forEach(function (r) {
    const uid = String(r[0] || '').trim();
    if (uid) set[uid] = true;
  });
  return set;
}

/** { sessionUid: chunkCount } from the intake's SESSION_LOG rows, where present. */
function _vcsIntakeChunkCounts_(ss) {
  const out = {};
  const sheet = ss.getSheetByName(CFG.SESSION_LOG_SHEET);
  if (!sheet || sheet.getLastRow() <= 1) return out;
  sheet.getRange(2, 1, sheet.getLastRow() - 1, 6).getValues().forEach(function (r) {
    // Session_Type (C) since the intake row's columns were fixed;
    // Cold_Start (D) in rows written before that.
    if (!_isIntakeSessionLogRow_(r)) return;
    const m = /^(\d+) chunk\(s\) created/.exec(String(r[5]));
    if (m) out[String(r[0]).trim()] = parseInt(m[1], 10);
  });
  return out;
}

function _vcsMatrixHasSession_(ss, sessionUid) {
  return !!_vcsMatrixSessions_(ss)[sessionUid];
}

/**
 * The sessions with no VECTOR_MATRIX row, as the primer's Data Quality
 * block counts them: every SESSION_LOG Curator row's session (one row per
 * chunk) that has no matrix row, minus copies findDuplicateSessions() would
 * drop (`dropped`) and copies marked DUPLICATE, live or archived.
 *
 * Each entry's twinOf names another copy of the same content (same hash)
 * that is classified or has classify parts. Such a copy isn't missing: the
 * backfill skips it as DUPLICATE_HASH, so the block doesn't count it
 * (2026-10-23: before, it counted these, and no requeue or backfill would
 * ever clear the flag). Same rule as the backfill's hashOwner.
 *
 * @returns {{sessionUid: string, twinOf: string}[]}
 */
function _vcsSessionsWithoutRow_(ss, inMatrix, dropped) {
  const SC = CFG.STAGING_COLS;
  const resolvedDup = {};
  const withParts = {};
  const scan = function (sheet, offset) {
    if (!sheet || sheet.getLastRow() <= 1) return;
    sheet.getRange(2, 1, sheet.getLastRow() - 1, 7 + offset).getValues().forEach(function (r) {
      const uid = String(r[offset + SC.PAYLOAD_UID] || '').trim();
      const status = String(r[offset + SC.STATUS]).trim();
      if (status === 'DUPLICATE') resolvedDup[uid.replace(/_(?:CH\d+|VC\d+of\d+)$/, '')] = true;
      const part = _vcsParsePartUid_(uid);
      if (part && status !== 'SUPERSEDED') withParts[part.sessionUid] = true;
    });
  };
  scan(ss.getSheetByName(CFG.STAGING_SHEET), 0);
  scan(ss.getSheetByName('STAGING_ARCHIVE'), 1);

  const hashOwner = {};
  Object.keys(inMatrix).concat(Object.keys(withParts)).forEach(function (uid) {
    const h = VCS_LOG_HASH_RE.exec(uid);
    if (h && !hashOwner[h[1]]) hashOwner[h[1]] = uid;
  });

  const out = {};
  const log = ss.getSheetByName(CFG.SESSION_LOG_SHEET);
  if (log && log.getLastRow() > 1) {
    log.getRange(2, 1, log.getLastRow() - 1, 6).getValues().forEach(function (r) {
      if (_isIntakeSessionLogRow_(r)) return;
      const stem = String(r[0]).trim().replace(/_CH\d+$/, '');
      if (!/^LOG-/.test(stem) || inMatrix[stem] || (dropped || {})[stem] || resolvedDup[stem] || out[stem]) return;
      const h = VCS_LOG_HASH_RE.exec(stem);
      const owner = h && hashOwner[h[1]];
      out[stem] = { sessionUid: stem, twinOf: owner && owner !== stem ? owner : '' };
    });
  }
  return Object.keys(out).sort().map(function (k) { return out[k]; });
}

// ================================================================
// REPORT
// ================================================================

/**
 * Read-only. Lists sessions with some parts stored and others still
 * outstanding, and where each outstanding part's staging row stands, so a
 * part that died (STUDIO_TIMEOUT, FAILED_PARSE) is visible rather than
 * holding its session back silently. 19_StagingRequeue.gs requeues it:
 * STUDIO_TIMEOUT by default, any other status by passing opts.statuses.
 */
function checkVectorClassifySessions() { return runRecorded_("checkVectorClassifySessions", checkVectorClassifySessionsRecorded_, this, arguments); }
function checkVectorClassifySessionsRecorded_() {
  const ss = _getSystemAsset(CFG.INDEX_NAME, 'INDEX_ID', false);
  const partsSheet = _vcsPartsSheet_(ss);
  const staging = _getOrCreateSheet(ss, CFG.STAGING_SHEET);
  const SC = CFG.STAGING_COLS;

  const statusByUid = {};
  if (staging.getLastRow() > 1) {
    staging.getRange(2, 1, staging.getLastRow() - 1, 7).getValues().forEach(function (r) {
      statusByUid[String(r[SC.PAYLOAD_UID]).trim()] = String(r[SC.STATUS]).trim();
    });
  }

  const sessions = {};
  _vcsPartRows_(partsSheet).forEach(function (r) {
    const sid = String(r[VCS_PARTS_COLS.SESSION_UID]).trim();
    const s = sessions[sid] = sessions[sid] || { sessionUid: sid, of: Number(r[VCS_PARTS_COLS.OF]), stored: [] };
    s.stored.push(Number(r[VCS_PARTS_COLS.PART]));
  });

  const report = Object.keys(sessions).map(function (sid) {
    const s = sessions[sid];
    const waiting = [];
    for (let n = 1; n <= s.of; n++) {
      if (s.stored.indexOf(n) !== -1) continue;
      const uid = _vcsPartUid_(sid, n, s.of);
      waiting.push({ uid: uid, status: statusByUid[uid] || 'NO_STAGING_ROW' });
    }
    // All parts stored but no matrix row: the final aggregation failed
    // (its row reads INTAKE_ERROR). Re-deliver any one part to retry it.
    return { sessionUid: sid, of: s.of, stored: s.stored.length, waiting: waiting,
      aggregationFailed: waiting.length === 0 };
  });

  console.log('[VectorClassify] ' + report.length + ' session(s) partly classified');
  report.forEach(function (s) {
    console.log('[VectorClassify]   ' + s.sessionUid + ': ' + s.stored + ' of ' + s.of + ' stored; ' +
      (s.aggregationFailed
        ? 'every part is in but aggregation failed. Fix the cause (see ERROR_LOG), then requeue ' +
          'one part: requeueStagingRows({apply: true, uids: [...], statuses: [<its status>]}).'
        : 'waiting on ' + s.waiting.map(function (w) { return w.uid + ' (' + w.status + ')'; }).join(', ')));
  });
  return report;
}

// ================================================================
// BACKFILL — sessions ingested before this file existed
// ================================================================

function previewVectorClassifyBackfill() { return runRecorded_("previewVectorClassifyBackfill", previewVectorClassifyBackfillRecorded_, this, arguments); }
function previewVectorClassifyBackfillRecorded_() {
  return queueVectorClassifyBackfill({ apply: false });
}

function queueVectorClassifyBackfillBatch() {
  return queueVectorClassifyBackfill({ apply: true });
}

/**
 * @param {{apply?: boolean, limit?: number}} opts
 * @returns {{apply: boolean, inFlight: number, eligible: number, selected: number,
 *            skipped: Object[], sessions: Object[], message: string}}
 */
function queueVectorClassifyBackfill(opts) {
  opts = opts || {};
  const apply = opts.apply === true;
  const limit = Math.max(0, Number(opts.limit != null ? opts.limit : VCS_BACKFILL_BATCH));

  const ss       = _getSystemAsset(CFG.INDEX_NAME, 'INDEX_ID', false);
  const staging  = _getOrCreateSheet(ss, CFG.STAGING_SHEET);
  const curator  = _getOrCreateSheet(ss, CI_CURATOR_TAB);
  const SC = CFG.STAGING_COLS;
  const rows = staging.getLastRow() > 1
    ? staging.getRange(2, 1, staging.getLastRow() - 1, 7).getValues()
    : [];
  // archiveStagingPipeline() moves PROCESSED chunk rows to STAGING_ARCHIVE
  // (Archived_At, then STAGING_PIPELINE's seven), so a session's chunks can
  // be split between the two sheets or be archived entirely. The text comes
  // from CuratorInput either way.
  const archive = ss.getSheetByName('STAGING_ARCHIVE');
  const archived = archive && archive.getLastRow() > 1
    ? archive.getRange(2, 2, archive.getLastRow() - 1, 7).getValues()
    : [];

  // Sessions from their SESSION_LOG chunk rows, and which already have parts.
  const sessions = {};
  const hasParts = {};
  const duplicate = {};
  let inFlight = 0;
  const addRow = function (r, live) {
    const uid = String(r[SC.PAYLOAD_UID] || '').trim();
    const type = String(r[SC.PAYLOAD_TYPE] || '').trim();
    const status = String(r[SC.STATUS]).trim();
    const part = _vcsParsePartUid_(uid);
    if (type === 'VECTOR_CLASSIFY' && part) {
      // An archived part the unrebuildable reset SUPERSEDED was replaced by
      // a new split; it doesn't mean the session is queued.
      if (live || status !== 'SUPERSEDED') hasParts[part.sessionUid] = true;
      if (live && VCS_IN_FLIGHT.indexOf(status) !== -1) inFlight++;
      return;
    }
    const m = /^(.+)_CH(\d+)$/.exec(uid);
    if (type !== 'SESSION_LOG' || !m) return;
    if (status === 'DUPLICATE') duplicate[m[1]] = true;
    const s = sessions[m[1]] = sessions[m[1]] || { sessionUid: m[1], chunks: [], seen: {}, firstAt: r[SC.TIMESTAMP] };
    if (new Date(r[SC.TIMESTAMP]) < new Date(s.firstAt)) s.firstAt = r[SC.TIMESTAMP];
    // A chunk can be in both sheets, or archived twice after a requeue.
    if (s.seen[uid]) return;
    s.seen[uid] = true;
    s.chunks.push({ uid: uid, n: parseInt(m[2], 10) });
  };
  rows.forEach(function (r) { addRow(r, true); });
  archived.forEach(function (r) { addRow(r, false); });

  const sourceByUid = {};
  if (curator.getLastRow() > 1) {
    curator.getRange(2, 1, curator.getLastRow() - 1, Object.keys(CI_COLS).length).getValues()
      .forEach(function (r) {
        sourceByUid[String(r[CI_COLS.PAYLOAD_UID]).trim()] = String(r[CI_COLS.SOURCE_TEXT]);
      });
  }
  const classified = _vcsMatrixSessions_(ss);
  const expectedChunks = _vcsIntakeChunkCounts_(ss);

  const ordered = Object.keys(sessions).map(function (k) { return sessions[k]; })
    .sort(function (a, b) { return new Date(a.firstAt) - new Date(b.firstAt); });

  // One session per content hash. A copy the duplicate repair resolved while
  // its chunks were archived has no DUPLICATE row to find (the repair only
  // marks live rows), so without this the backfill classifies it again once
  // its matrix row is gone. Seen 2026-10-06: LOG-1789059068989-edd1075a came
  // back next to LOG-1789058964096-edd1075a.
  const hashOwner = {};
  const claimHash = function (uid) {
    const h = VCS_LOG_HASH_RE.exec(uid);
    if (h && !hashOwner[h[1]]) hashOwner[h[1]] = uid;
  };
  Object.keys(classified).forEach(claimHash);
  Object.keys(hasParts).forEach(claimHash);

  const skipped = [];
  const eligible = [];
  ordered.forEach(function (s) {
    if (_rqIsTestUid_(s.sessionUid)) return;
    if (duplicate[s.sessionUid])  return skipped.push({ sessionUid: s.sessionUid, reason: 'DUPLICATE' });
    if (classified[s.sessionUid]) return skipped.push({ sessionUid: s.sessionUid, reason: 'ALREADY_CLASSIFIED' });
    // Same content before "has parts" (BACKLOG, 2026-10-26): a copy of a
    // classified session that still has old part rows is a copy, and read
    // ALREADY_QUEUED when this came second.
    const hash = VCS_LOG_HASH_RE.exec(s.sessionUid);
    if (hash && hashOwner[hash[1]] && hashOwner[hash[1]] !== s.sessionUid) {
      return skipped.push({ sessionUid: s.sessionUid, reason: 'DUPLICATE_HASH: same content as ' + hashOwner[hash[1]] });
    }
    if (hasParts[s.sessionUid])   return skipped.push({ sessionUid: s.sessionUid, reason: 'ALREADY_QUEUED' });
    s.chunks.sort(function (a, b) { return a.n - b.n; });
    // Every chunk must be here, live or archived: classifying the chunks
    // that happen to remain would mark a partial session done for good.
    // Chunks run 1..N with no gaps, and N matches the intake's own
    // "N chunk(s) created" note when it has one.
    const expected = expectedChunks[s.sessionUid];
    const last = s.chunks[s.chunks.length - 1].n;
    const gapless = s.chunks.every(function (c, idx) { return c.n === idx + 1; });
    if (!gapless || (expected && expected !== last)) {
      return skipped.push({ sessionUid: s.sessionUid, reason: 'CHUNKS_INCOMPLETE: have ' +
        s.chunks.map(function (c) { return c.n; }).join(',') +
        (expected ? ' of ' + expected : '') + ', in STAGING_PIPELINE and STAGING_ARCHIVE' });
    }
    const missing = s.chunks.filter(function (c) { return !sourceByUid[c.uid]; });
    if (missing.length) {
      return skipped.push({ sessionUid: s.sessionUid, reason: 'SOURCE_INCOMPLETE: no CuratorInput text for ' +
        missing.map(function (c) { return c.uid; }).join(', ') });
    }
    s.text = s.chunks.map(function (c) { return sourceByUid[c.uid]; }).join('\n\n');
    claimHash(s.sessionUid);
    eligible.push(s);
  });

  const room = inFlight > 0 ? 0 : limit;
  const batch = eligible.slice(0, room);
  const planned = batch.map(function (s) {
    return { sessionUid: s.sessionUid, chunks: s.chunks.length, chars: s.text.length,
      parts: _semanticChunker(s.text, VCS_PART_MAX_CHARS).filter(function (p) { return p.trim(); }).length };
  });

  let queuedSessions = 0;
  if (apply && batch.length) {
    const rawId = PropertiesService.getScriptProperties().getProperty('ID_00_RAW_EXHAUST');
    if (!rawId) throw new Error('ID_00_RAW_EXHAUST not set. Run deployFullSystem().');
    const rawFolder = DriveApp.getFolderById(rawId);
    batch.forEach(function (s, i) {
      planned[i].queuedParts = _queueClassifyParts_(s.text, s.sessionUid, rawFolder, staging);
      if (planned[i].queuedParts) queuedSessions++;
    });
    SpreadsheetApp.flush();
    if (queuedSessions) {
      PropertiesService.getScriptProperties().setProperty(CFG.PROP.VC_LAST_BACKFILL_AT, new Date().toISOString());
    }
  }

  const message = (apply ? 'Queued ' + queuedSessions : 'DRY RUN, would queue ' + batch.length) +
    ' of ' + eligible.length + ' unclassified session(s); ' + skipped.length + ' skipped' +
    (inFlight > 0 ? '. ' + inFlight + ' part(s) from an earlier batch are still in flight: ' +
      'wait for them to finish, then run again.' : '.');
  console.log('[VectorClassify] backfill: ' + message);
  planned.forEach(function (p) {
    console.log('[VectorClassify]   ' + p.sessionUid + ': ' + p.chunks + ' chunk(s), ' + p.chars +
      ' chars → ' + p.parts + ' part(s)');
  });
  skipped.forEach(function (s) { console.log('[VectorClassify]   skip ' + s.sessionUid + ': ' + s.reason); });

  return { apply: apply, inFlight: inFlight, eligible: eligible.length, selected: batch.length,
    eligibleUids: eligible.map(function (s) { return s.sessionUid; }),
    skipped: skipped, sessions: planned, message: message };
}

// ================================================================
// WHY A SESSION HAS NO ROW — the Data Quality flag, explained
// ================================================================

/**
 * Read-only. For each session the primer's Data Quality block counts as
 * having no Vector State row ("N processed session(s) have no Vector State
 * row yet"), says why, and the one thing to run, if anything. Written
 * 2026-10-23: the flag named two sessions, and neither requeueStagingBatch()
 * (STUDIO_TIMEOUT and AUDIT_REJECTED rows only) nor the backfill (sessions
 * with no classify parts only) picked either up. The answers:
 *
 *   READY              the backfill will queue it: queueVectorClassifyBackfillBatch().
 *   IN_FLIGHT          its parts are at Studio, or a batch is: wait.
 *   PART_TIMED_OUT     a part ended STUDIO_TIMEOUT/AUDIT_REJECTED: requeueStagingBatch().
 *   PART_FAILED        a part ended in another status (FAILED_PARSE,
 *                      INTAKE_ERROR, ...), which the default requeue skips:
 *                      the requeueStagingRows() call with its statuses.
 *   AGGREGATION_FAILED every part is stored but the row wasn't written: fix
 *                      the cause in ERROR_LOG, then requeue one part.
 *   PARTS_DONE_NO_ROW  its parts are in STAGING_ARCHIVE (finished, or failed
 *                      rows the old "Archive finished and failed rows" moved
 *                      before 2026-10-22, out of the requeue's reach) and
 *                      there is no row: the resetUnrebuildableRows() call
 *                      that classifies it again from its CuratorInput text.
 *   DUPLICATE_COPY     another copy of the same content has its row: not
 *                      missing (the block no longer counts these).
 *   TEXT_INCOMPLETE    a chunk or its CuratorInput text is gone, so it can't
 *                      be classified: nothing to run.
 *   NOT_IN_STAGING     no SESSION_LOG chunk rows in STAGING_PIPELINE or
 *                      STAGING_ARCHIVE, so nothing can read its text back.
 *
 * Logs one line per session (UIDs and counts only) and returns the list.
 */
function explainUnclassifiedSessions() {
  const ss = _getSystemAsset(CFG.INDEX_NAME, 'INDEX_ID', false);
  const SC = CFG.STAGING_COLS;
  const inMatrix = _vcsMatrixSessions_(ss);
  const dropped = {};
  findDuplicateSessions({ apply: false }).groups.forEach(function (g) {
    g.drop.forEach(function (u) { dropped[u] = true; });
  });
  const sessions = _vcsSessionsWithoutRow_(ss, inMatrix, dropped);
  const backfill = queueVectorClassifyBackfill({ apply: false, limit: 0 });
  const eligible = {};
  backfill.eligibleUids.forEach(function (u) { eligible[u] = true; });
  const skipReason = {};
  backfill.skipped.forEach(function (s) { skipReason[s.sessionUid] = s.reason; });

  // Each session's classify part rows, live and archived.
  const partRows = {};
  const scan = function (sheet, offset, live) {
    if (!sheet || sheet.getLastRow() <= 1) return;
    sheet.getRange(2, 1, sheet.getLastRow() - 1, 7 + offset).getValues().forEach(function (r) {
      const uid = String(r[offset + SC.PAYLOAD_UID] || '').trim();
      const p = _vcsParsePartUid_(uid);
      if (!p) return;
      (partRows[p.sessionUid] = partRows[p.sessionUid] || [])
        .push({ uid: uid, of: p.of, status: String(r[offset + SC.STATUS]).trim(), live: live });
    });
  };
  scan(ss.getSheetByName(CFG.STAGING_SHEET), 0, true);
  scan(ss.getSheetByName('STAGING_ARCHIVE'), 1, false);
  const stored = {};
  _vcsPartRows_(_vcsPartsSheet_(ss)).forEach(function (r) {
    const sid = String(r[VCS_PARTS_COLS.SESSION_UID]).trim();
    stored[sid] = (stored[sid] || 0) + 1;
  });

  const quote = function (list) { return list.map(function (x) { return "'" + x + "'"; }).join(', '); };
  const report = sessions.map(function (s) {
    const uid = s.sessionUid;
    const e = { sessionUid: uid, counted: !s.twinOf };
    const live = (partRows[uid] || []).filter(function (p) { return p.live && p.status !== 'SUPERSEDED'; });
    const inFlight = live.filter(function (p) { return VCS_IN_FLIGHT.indexOf(p.status) !== -1; });
    const timedOut = live.filter(function (p) { return RQ_STATUSES.indexOf(p.status) !== -1; });
    const failed = live.filter(function (p) {
      return p.status !== 'PROCESSED' && VCS_IN_FLIGHT.indexOf(p.status) === -1 && RQ_STATUSES.indexOf(p.status) === -1;
    });
    const reason = skipReason[uid] || '';
    if (s.twinOf) {
      e.state = 'DUPLICATE_COPY';
      e.detail = 'same content as ' + s.twinOf + ', which is classified or queued. Not missing; nothing to run.';
    } else if (eligible[uid]) {
      e.state = backfill.inFlight > 0 ? 'IN_FLIGHT' : 'READY';
      e.detail = backfill.inFlight > 0
        ? 'the backfill will queue it once the ' + backfill.inFlight + ' part(s) in flight finish.'
        : 'run queueVectorClassifyBackfillBatch() (3 sessions a run).';
    } else if (inFlight.length) {
      e.state = 'IN_FLIGHT';
      e.detail = inFlight.length + ' part(s) at Studio (' + inFlight.map(function (p) { return p.status; }).join(', ') + '): wait.';
    } else if (timedOut.length) {
      e.state = 'PART_TIMED_OUT';
      e.detail = 'requeueStagingRows({apply: true, uids: [' + quote(timedOut.map(function (p) { return p.uid; })) + ']})';
    } else if (failed.length) {
      const statuses = failed.map(function (p) { return p.status; }).filter(function (x, i, a) { return a.indexOf(x) === i; });
      e.state = 'PART_FAILED';
      e.detail = failed.length + ' part(s) ended ' + statuses.join('/') + '. Check ERROR_LOG for the cause, then ' +
        'requeueStagingRows({apply: true, uids: [' + quote(failed.map(function (p) { return p.uid; })) +
        '], statuses: [' + quote(statuses) + ']})';
    } else if (live.length && stored[uid] && stored[uid] >= live[0].of) {
      e.state = 'AGGREGATION_FAILED';
      e.detail = 'every part is stored but no row was written. Fix the cause in ERROR_LOG, then requeue one part: ' +
        'requeueStagingRows({apply: true, uids: [' + quote([live[0].uid]) + '], statuses: [' + quote([live[0].status]) + ']})';
    } else if (/^ALREADY_QUEUED/.test(reason) || (partRows[uid] || []).length) {
      // Archived parts: finished (PROCESSED), or failed rows the web app's
      // old "Archive finished and failed rows" moved before 2026-10-22,
      // which requeueStagingRows() can't reach (it reads STAGING_PIPELINE).
      const archivedStatuses = (partRows[uid] || []).filter(function (p) { return !p.live; })
        .map(function (p) { return p.status; }).filter(function (x, i, a) { return a.indexOf(x) === i; });
      e.state = 'PARTS_DONE_NO_ROW';
      e.detail = 'its parts are archived' + (archivedStatuses.length ? ' (' + archivedStatuses.join('/') + ')' : '') +
        ', so no requeue reaches them, and there is no row and nothing stored to build one. Classify it again: ' +
        "resetUnrebuildableRows({apply: true, uids: ['" + uid + "']})";
    } else if (/^(CHUNKS|SOURCE)_INCOMPLETE/.test(reason)) {
      e.state = 'TEXT_INCOMPLETE';
      e.detail = reason + '. Its text is gone, so it cannot be classified; nothing to run.';
    } else if (/^DUPLICATE/.test(reason)) {
      e.state = 'DUPLICATE_COPY';
      e.detail = reason + '. Not missing; nothing to run.';
    } else {
      e.state = 'NOT_IN_STAGING';
      e.detail = 'no SESSION_LOG chunk rows in STAGING_PIPELINE or STAGING_ARCHIVE, so its text cannot be read back.';
    }
    return e;
  });

  const counted = report.filter(function (e) { return e.counted; }).length;
  console.log('[VectorClassify] ' + counted + ' session(s) counted as having no Vector State row' +
    (report.length > counted ? ' (' + (report.length - counted) + ' more are copies of classified content, not counted)' : '') + ':');
  report.forEach(function (e) { console.log('[VectorClassify]   ' + e.sessionUid + ': ' + e.state + ', ' + e.detail); });
  return report;
}

// ================================================================
// BACKFILL TRIGGER — drains the backfill one batch at a time
// ================================================================

/** Idempotent: a second install leaves the existing trigger alone. */
function installClassifyBackfillTrigger() {
  const existing = _vcsBackfillTriggers_();
  if (existing.length) {
    console.log('[VectorClassify] backfill trigger already installed (' + existing.length + ')');
    return { installed: false, existing: existing.length };
  }
  // A literal name, so coverage-gaps can check the handler is tested.
  ScriptApp.newTrigger('runClassifyBackfillTrigger').timeBased()
    .everyMinutes(VCS_BACKFILL_TRIGGER_MINUTES).create();
  console.log('[VectorClassify] installed ' + VCS_BACKFILL_TRIGGER_HANDLER + ' every ' +
    VCS_BACKFILL_TRIGGER_MINUTES + ' minutes; it removes itself when the backfill is done');
  return { installed: true, existing: 0 };
}

function removeClassifyBackfillTrigger() {
  const existing = _vcsBackfillTriggers_();
  existing.forEach(function (t) { ScriptApp.deleteTrigger(t); });
  console.log('[VectorClassify] removed ' + existing.length + ' backfill trigger(s)');
  return existing.length;
}

/**
 * The trigger's handler: one backfill batch, under the script lock so it
 * can't overlap a manual run or itself. When no session is left to queue it
 * removes its own trigger; parts already queued still finish through the
 * Classify Flow as usual.
 */
function runClassifyBackfillTrigger() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    console.log('[VectorClassify] backfill trigger: script lock busy; trying again next run');
    return { ran: false, removed: false };
  }
  try {
    const r = queueVectorClassifyBackfill({ apply: true });
    if (r.eligible === 0) {
      const removed = removeClassifyBackfillTrigger();
      console.log('[VectorClassify] backfill trigger: nothing left to queue; trigger removed');
      return { ran: true, removed: removed > 0, result: r };
    }
    return { ran: true, removed: false, result: r };
  } catch (e) {
    _reportError('runClassifyBackfillTrigger', e, null);
    return { ran: false, removed: false, error: e.message };
  } finally {
    lock.releaseLock();
  }
}

function _vcsBackfillTriggers_() {
  return ScriptApp.getProjectTriggers().filter(function (t) {
    return t.getHandlerFunction() === VCS_BACKFILL_TRIGGER_HANDLER;
  });
}
