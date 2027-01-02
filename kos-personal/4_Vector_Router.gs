// ================================================================
// 4_Vector_Router.gs — KOS v8.0
// BOUND TO: kos-personal (main flat-folder project)
// ================================================================
//
// Replaces: PART 12 (routeVectorWeights and sub-functions) from
//           KOS_MASTER_v3_1.gs. (The transitional versions in
//           KOS_PHASE0_PATCHES.gs are gone with that file.)
//
// ARCHITECTURE NOTE — TWO PARALLEL SHEETS
// ─────────────────────────────────────────────────────────────
// Updated for the CE-SMP Vector Weight Calculation Engine v1.0
// ("Bifurcation Boundary") — GAS computes all quantitative math;
// Studio (THE_CURATOR / VECTOR_CLASSIFY) only classifies.
//
// VECTOR_MATRIX (written by _writeMatrixRow here)
//   Purpose : Living state matrix. Current DECAYED scores.
//   Schema  : Dynamic — Session_UID, Timestamp, [known themes...],
//             INCUBATOR_SIGNALS, CHECKSUM. Grows when themes are
//             promoted. CHECKSUM (row-integrity hash) is always last.
//   Decay   : Each run applies CFG.DECAY_FACTOR to any theme
//             not present in the current session's vector_weights.
//   This is the sheet the Diagnostics tab reads for display.
//
// INCUBATOR (written by _logToIncubator here)
//   Purpose : Staging area for emerging themes that haven't yet
//             met promotion thresholds. Cumulative-score + half-life
//             decay lifecycle, not a running average.
//   Schema  : Theme, First_Detected, Last_Touched, Session_Count,
//             Cumulative_Score, Raw_Score_Log, Status, Core_Fact
//             (Core_Fact, column 8, is added self-healingly by
//             _ensureIncubatorCoreFactColumn_() and holds the asserted
//             fact text for an operator pin — see pinThemeToCore)
//
// PUBLIC ENTRY POINTS
//   processVectorClassificationPayload()  VECTOR_CLASSIFY flow entry
//   getVectorState()         web app Diagnostics tab
//   runPromotionCheck()      web app Diagnostics tab button
//   pinThemeToCore(theme, note)  operator Core promotion — bypasses
//                            CFG.INCUBATOR_PROMOTION_THRESHOLD, writes
//                            PROMOTED_MANUAL + the asserted Core_Fact
//   getManuallyPinnedCoreFacts()  the pinned {theme, fact} pairs, read by
//                            buildSessionContext() (9_UI_Diagnostics.gs)
//                            to inject the CORE FACTS block that makes
//                            Threshold D (Value-Consistency Drift)
//                            checkable
//   dumpVectorState()        console-only debugging dump
//   migrateVectorSchema_v2() ONE-TIME manual run — upgrades an existing
//                            live VECTOR_MATRIX/INCUBATOR sheet pair
//                            created before this engine landed. See its
//                            own header comment before running it.
//
// BUG FIXES CARRIED FROM PHASE 0
//   BUG-04  Persistence: _checkPromotionCandidates uses
//           _persistPromotedVector + _getKnownVectors
// ================================================================


// ================================================================
// PUBLIC ENTRY POINTS
// ================================================================

// ================================================================
// SENTENCE-LEVEL VECTOR CLASSIFICATION (Bifurcation Boundary)
// ================================================================
// Operator decision: the Inference Flow (Studio) is a qualitative
// classifier only — it never computes a session-level vector weight.
// It receives individual sentences and returns a relevance signal per
// known vector, plus an exchange_type (DECISION | EXPLORATORY) per
// exchange. GAS performs every quantitative step: the multiplier,
// the summation, the normalization, the decay, and the promotion math.
// See STUDIO_INTEGRATION_SPEC.md's "Inference Flow — Sentence
// Classification" section for the exact Studio-side contract this
// consumes, and CE-SMP Vector Weight Calculation Engine v1.0 for the
// full design rationale.

/**
 * Handles a completed VECTOR_CLASSIFY payload from processInferenceQueue.
 * Runs the deterministic aggregation, writes VECTOR_MATRIX + INCUBATOR,
 * and applies decay/promotion — all independent of the main SESSION_LOG
 * Curator payload for the same session. If the Curator's own payload
 * arrives before this one, processIntakePayload's existing "vector_weights
 * must be a real object" check already degrades gracefully (see
 * 3_Queue_Processor.gs) — there is no hard ordering dependency between
 * the two Studio flows.
 *
 * @param  {string} rawJSONPayload  JSON string — top-level array of
 *   exchange objects: [{ exchange_type: 'DECISION'|'EXPLORATORY',
 *   sentences: [{ sentence_id, vectors: {THEME: 0.0-1.0, ...},
 *   unmapped_signals: [{theme, weight}] }] }].
 * @param  {string} sessionUid
 * @param  {string} timestamp
 * @returns {Object} { status: 'SUCCESS'|'LOCKED'|'ERROR', matrixRow?, promotions?, message? }
 */
function processVectorClassificationPayload(rawJSONPayload, sessionUid, timestamp) {
  // processInferenceQueue() already holds the script lock when it calls
  // this. Apps Script locks aren't counted, so releasing here would free
  // the caller's lock partway through its loop. Only take and release the
  // lock when nobody up the stack holds it.
  const lock = LockService.getScriptLock();
  const ownsLock = !lock.hasLock();
  if (ownsLock && !lock.tryLock(15000)) return { status: 'LOCKED', message: 'System busy.' };
  try {
    let exchanges;
    try { exchanges = JSON.parse(rawJSONPayload); }
    catch (pe) {
      _reportError('processVectorClassificationPayload:parse', pe, null);
      return { status: 'ERROR', message: 'Malformed JSON: ' + pe.message, reported: true };
    }
    if (!Array.isArray(exchanges)) {
      return { status: 'ERROR', message: 'Expected a top-level JSON array of exchanges.' };
    }

    const aggregated = _aggregateSentenceVectors_(exchanges);

    const ss          = _getSystemAsset(CFG.INDEX_NAME, 'INDEX_ID', false);
    const matrixSheet = _getOrCreateSheet(ss, CFG.VECTOR_MATRIX_SHEET);
    const incubSheet  = _getOrCreateSheet(ss, CFG.INCUBATOR_SHEET);

    const matrixRow = _writeMatrixRow(matrixSheet, aggregated.known, sessionUid, timestamp);
    // _writeMatrixRow() writes nothing and returns {} when VECTOR_MATRIX has
    // no theme columns. Reporting SUCCESS then let callers treat the
    // session as classified (20_VectorClassifySessions.gs deletes its
    // stored parts on SUCCESS) with no row written at all.
    if (!matrixRow || !matrixRow.sessionUid) {
      return { status: 'ERROR', message: 'VECTOR_MATRIX has no theme columns; session ' + sessionUid +
        ' was not written. Run setupRoutingProperties() or deployFullSystem() to restore its headers.',
        reported: true };  // _writeMatrixRow() already logged _writeMatrixRow:NO_HEADERS
    }
    _logToIncubator(incubSheet, aggregated.unknown, sessionUid, timestamp);
    _applyIncubatorDecay_(incubSheet, timestamp);
    const promotions = _checkPromotionCandidates(incubSheet, matrixSheet);

    // Back-fill this session's own score for each theme it just promoted.
    _backfillPromotedScores_(matrixSheet, promotions, aggregated.unknown);

    SpreadsheetApp.flush();
    return { status: 'SUCCESS', matrixRow, promotions };
  } catch (e) {
    _reportError('processVectorClassificationPayload', e, null);
    return { status: 'ERROR', message: e.message, reported: true };
  } finally {
    if (ownsLock) lock.releaseLock();
  }
}


/**
 * Writes this session's own score for each theme it just promoted into
 * the session's VECTOR_MATRIX row (the last row), which was written as 0
 * before the promotion added the column. Non-fatal: on failure the next
 * session scores the theme normally.
 *
 * @param {Sheet}    matrixSheet  VECTOR_MATRIX.
 * @param {string[]} promotions   Themes promoted this session.
 * @param {Object}   unknown      This session's { THEME: score } for unmapped themes.
 */
function _backfillPromotedScores_(matrixSheet, promotions, unknown) {
  if (!promotions || promotions.length === 0) return;
  try {
    const headers     = matrixSheet.getRange(1, 1, 1, matrixSheet.getLastColumn()).getValues()[0];
    const lastDataRow = matrixSheet.getLastRow();
    if (lastDataRow <= 1) return;
    promotions.forEach(theme => {
      const colIdx = headers.indexOf(theme);
      if (colIdx === -1) return;
      const sessionScore = parseFloat(unknown[theme]) || 0;
      if (sessionScore > 0) {
        matrixSheet.getRange(lastDataRow, colIdx + 1).setValue(parseFloat(sessionScore.toFixed(4)));
      }
    });
  } catch (_) {}
}


/**
 * Pure quantitative aggregation — zero inference/LLM trust, zero
 * randomness. For each vector, sums (sentence_score × exchange_multiplier)
 * across every sentence in the session, then divides by the total
 * possible score (the sum of multipliers across every sentence,
 * DECISION-weighted), producing a normalized 0.0–1.0 weight. The same
 * session log always produces the same weights regardless of who runs
 * it or when (SMP §3.4's "key property").
 *
 * Unmapped signals aggregate the same way, keyed by theme name, and are
 * returned separately for Incubator logging — anything below
 * CFG.INCUBATOR_THRESHOLD is dropped rather than incubated, matching
 * the Inference Flow's own minimum-detection floor.
 *
 * @param  {Array<Object>} exchanges  See processVectorClassificationPayload's JSDoc.
 * @returns {Object} { known: {THEME: float}, unknown: {THEME: float} }
 */
function _aggregateSentenceVectors_(exchanges) {
  const knownList   = _getKnownVectors();
  const rawKnown    = {};   // theme -> summed weighted score
  const rawUnknown  = {};
  let totalPossible = 0;

  (Array.isArray(exchanges) ? exchanges : []).forEach(exch => {
    const multiplier = (exch && exch.exchange_type === 'DECISION')
      ? CFG.DECISION_MULTIPLIER
      : CFG.EXPLORATORY_MULTIPLIER;
    const sentences = (exch && Array.isArray(exch.sentences)) ? exch.sentences : [];

    sentences.forEach(s => {
      if (!s) return;
      totalPossible += multiplier;

      Object.entries(s.vectors || {}).forEach(([theme, val]) => {
        const score = parseFloat(val);
        if (isNaN(score) || score <= 0) return;
        const upper = String(theme).toUpperCase().trim();
        // Defensive: the Inference Flow is instructed to only use
        // known_vectors here, but a stale/mismatched flow config could
        // still send something else — route it like an unmapped signal
        // rather than silently dropping it.
        if (knownList.includes(upper)) {
          rawKnown[upper] = (rawKnown[upper] || 0) + (score * multiplier);
        }
      });

      (Array.isArray(s.unmapped_signals) ? s.unmapped_signals : []).forEach(sig => {
        const score = parseFloat(sig && sig.weight);
        const upper = String((sig && sig.theme) || '').toUpperCase().trim();
        if (!upper || isNaN(score) || score < CFG.INCUBATOR_THRESHOLD) return;
        if (knownList.includes(upper)) return;  // promoted since the Flow's known_vectors list was last synced
        rawUnknown[upper] = (rawUnknown[upper] || 0) + (score * multiplier);
      });
    });
  });

  if (totalPossible <= 0) return { known: {}, unknown: {} };

  const normalize = raw => {
    const out = {};
    Object.entries(raw).forEach(([theme, sum]) => {
      out[theme] = parseFloat(Math.min(1, sum / totalPossible).toFixed(4));
    });
    return out;
  };

  return { known: normalize(rawKnown), unknown: normalize(rawUnknown) };
}


// ================================================================
// SHEET WRITERS
// ================================================================

/**
 * Appends one row to VECTOR_MATRIX: this session's own scores.
 *
 * For each theme column in the sheet, the session's score, or 0 when it
 * didn't score that theme. Each row holds one session and nothing else.
 * This used to write DECAY_FACTOR × the previous row's score for an
 * absent theme, and the previous row was whichever session the backfill
 * happened to write last, so one session's scores leaked into the next
 * and read as its own. Decay is applied when the matrix is read, over
 * all sessions in date order: _vmDecayedState_().
 *
 * The final column (INCUBATOR_SIGNALS) records how many incoming
 * themes were routed to the incubator rather than known columns.
 *
 * @param  {Sheet}  sheet      VECTOR_MATRIX sheet.
 * @param  {Object} known      { THEME: score } — known themes only.
 * @param  {string} sessionUid UID for the new row.
 * @param  {string} timestamp  Formatted timestamp.
 * @returns {Object} { sessionUid, timestamp, [theme]: score, ... }
 */
function _writeMatrixRow(sheet, known, sessionUid, timestamp) {
  const headers    = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  const themeStart = 2;  // cols 0=Session_UID, 1=Timestamp, 2+=themes

  // Guard: if the sheet has no header columns beyond the first two, it
  // was likely created without the correct schema (e.g. manual
  // intervention or a fresh sheet that missed initialisation). Writing a
  // malformed row here would silently corrupt the matrix. Backported
  // from an earlier draft found in the reupload batch.
  //
  // Trailing columns are INCUBATOR_SIGNALS then CHECKSUM (added for the
  // Vector Weight Calculation Engine row-integrity check) — themeStart+2
  // is the minimum width with both present plus at least one theme.
  if (headers.length <= themeStart + 2) {
    _reportError(
      '_writeMatrixRow:NO_HEADERS',
      new Error(
        'VECTOR_MATRIX has no theme columns. Expected at least one theme column ' +
        'followed by INCUBATOR_SIGNALS and CHECKSUM. Run setupRoutingProperties() or ' +
        'deployFullSystem() to reinitialise the sheet headers. Session ' +
        sessionUid + ' not written.'
      ),
      null
    );
    return {};
  }

  const themes = headers.slice(themeStart, -2);  // exclude trailing INCUBATOR_SIGNALS + CHECKSUM
  const built = _buildMatrixRow_(themes, known, sessionUid, timestamp);
  const row = built.row;
  const result = built.result;

  sheet.appendRow(row);
  return result;
}


/**
 * One VECTOR_MATRIX row from a session's known-theme scores: the session's
 * score per theme column, 0 where it has none, then INCUBATOR_SIGNALS and
 * CHECKSUM. Shared by _writeMatrixRow() and rederiveVectorMatrix().
 *
 * @returns {{row: Array, result: Object}}
 */
function _buildMatrixRow_(themes, known, sessionUid, timestamp) {
  const row    = [sessionUid, timestamp];
  const result = { sessionUid, timestamp };
  themes.forEach(t => {
    const v = known[t];
    const score = (v !== undefined && !isNaN(parseFloat(v))) ? parseFloat(parseFloat(v).toFixed(4)) : 0;
    row.push(score);
    result[t] = score;
  });
  // INCUBATOR_SIGNALS: count of incoming themes that didn't map to a column
  row.push(Object.keys(known).filter(k => !themes.includes(k)).length);
  // CHECKSUM: corruption-detection only (Law 5 — Matrix Row Integrity),
  // not a security control. Hashes session_uid + every theme score in a
  // fixed order so a duplicate/altered row is detectable on audit.
  row.push(_computeMatrixRowChecksum_(sessionUid, themes.map(t => result[t])));
  return { row, result };
}


/**
 * When each session happened, for ordering VECTOR_MATRIX rows: the epoch
 * in an old-style UID (LOG-1789057924659-6c6944a8), else the earliest
 * STAGING_PIPELINE timestamp of the session's chunks or parts. Sessions
 * found in neither are left out; callers fall back to the row's own
 * timestamp.
 *
 * @returns {Object<string, number>} { sessionUid: ms }
 */
function _vmSessionDates_(ss) {
  const out = {};
  const staging = ss.getSheetByName(CFG.STAGING_SHEET);
  if (staging && staging.getLastRow() > 1) {
    const SC = CFG.STAGING_COLS;
    staging.getRange(2, 1, staging.getLastRow() - 1, 7).getValues().forEach(r => {
      const m = /^(.+?)_(?:CH\d+|VC\d+of\d+)$/.exec(String(r[SC.PAYLOAD_UID] || '').trim());
      if (!m) return;
      const t = new Date(r[SC.TIMESTAMP]).getTime();
      if (isNaN(t)) return;
      if (out[m[1]] === undefined || t < out[m[1]]) out[m[1]] = t;
    });
  }
  return out;
}

function _vmSessionTime_(sessionUid, dates, rowTimestamp) {
  const epoch = /^LOG-(\d{12,})-/.exec(String(sessionUid));
  if (epoch) return Number(epoch[1]);
  if (dates[sessionUid] !== undefined) return dates[sessionUid];
  const t = new Date(rowTimestamp).getTime();
  return isNaN(t) ? 0 : t;
}


/**
 * The decayed vector state, computed from every VECTOR_MATRIX row in
 * session date order: a theme a session scores takes that score, a theme
 * it doesn't score keeps its previous value × DECAY_FACTOR. This is the
 * rule _writeMatrixRow() used to bake into each row, now applied when the
 * matrix is read, so the rows themselves stay one session each.
 *
 * @returns {{themes: string[], scores: Object<string, number>, latest: Array|null, rowCount: number}}
 */
function _vmDecayedState_(ss, matrix) {
  const lastCol = matrix.getLastColumn();
  const headers = matrix.getRange(1, 1, 1, lastCol).getValues()[0];
  const themes = headers.slice(2).map(String)
    .filter(h => h && h !== 'INCUBATOR_SIGNALS' && h !== 'CHECKSUM');
  const scores = {};
  themes.forEach(t => { scores[t] = 0; });
  if (matrix.getLastRow() <= 1) return { themes, scores, latest: null, rowCount: 0 };

  const dates = _vmSessionDates_(ss);
  const rows = matrix.getRange(2, 1, matrix.getLastRow() - 1, lastCol).getValues()
    .filter(r => String(r[0] || '').trim())
    .map((r, i) => ({ r, i, t: _vmSessionTime_(String(r[0]).trim(), dates, r[1]) }))
    .sort((a, b) => (a.t - b.t) || (a.i - b.i));

  rows.forEach(({ r }) => {
    themes.forEach((t, k) => {
      const v = parseFloat(r[2 + k]);
      scores[t] = (!isNaN(v) && v > 0) ? v : scores[t] * CFG.DECAY_FACTOR;
    });
  });
  themes.forEach(t => { scores[t] = parseFloat(scores[t].toFixed(4)); });
  return { themes, scores, latest: rows[rows.length - 1].r, rowCount: rows.length };
}


/**
 * Row-integrity hash for one VECTOR_MATRIX row — detects duplicate
 * session_id rows or silently-corrupted float values on audit. Not a
 * security control (CFG.MATRIX_ROW_CHECKSUM_ALGO defaults to MD5, which
 * is fine here — this only needs to catch accidental corruption, not
 * resist a deliberate attacker).
 *
 * @param  {string} sessionUid
 * @param  {number[]} scores  Theme scores in header column order.
 * @returns {string} Lowercase hex digest.
 */
function _computeMatrixRowChecksum_(sessionUid, scores) {
  const algoName = CFG.MATRIX_ROW_CHECKSUM_ALGO === 'SHA_256' ? 'SHA_256' : 'MD5';
  const algo     = Utilities.DigestAlgorithm[algoName];
  const raw      = sessionUid + '|' + scores.map(s => (parseFloat(s) || 0).toFixed(4)).join(',');
  return Utilities.computeDigest(algo, raw)
    .map(b => (b < 0 ? b + 256 : b).toString(16).padStart(2, '0'))
    .join('');
}


/**
 * Tracks emerging themes in the INCUBATOR sheet (CE-SMP Vector Weight
 * Calculation Engine v1.0 schema — cumulative score + raw score log,
 * not a rolling average).
 *
 * For each unknown theme with score >= INCUBATOR_THRESHOLD:
 *   - If the theme already exists → append to Raw_Score_Log, add this
 *     session's score to Cumulative_Score, bump Session_Count and
 *     Last_Touched.
 *   - If new → append a fresh INCUBATING row.
 *
 * Half-life decay (Phase 2) and promotion (Phase 3) are separate passes
 * — see _applyIncubatorDecay_ and _checkPromotionCandidates — so this
 * function only ever adds score, never removes it.
 *
 * @param  {Sheet}  sheet      INCUBATOR sheet.
 * @param  {Object} unknown    { THEME: score } — unrecognised themes.
 * @param  {string} sessionUid Current session UID.
 * @param  {string} timestamp  ISO-ish timestamp string for this session.
 * @returns {string[]} List of theme names logged.
 */
// INCUBATOR's columns, as 5's _getOrCreateSheet header names them (a test holds the two in step).
const INCUBATOR_COLS = { THEME: 0, FIRST_DETECTED: 1, LAST_TOUCHED: 2, SESSION_COUNT: 3, CUMULATIVE_SCORE: 4, RAW_SCORE_LOG: 5, STATUS: 6, CORE_FACT: 7 };
function _logToIncubator(sheet, unknown, sessionUid, timestamp) {
  const logged = [];
  if (!Object.keys(unknown).length) return logged;

  const data = sheet.getLastRow() > 1
    ? sheet.getRange(2, 1, sheet.getLastRow() - 1, INCUBATOR_COLS.STATUS + 1).getValues()
    : [];

  Object.entries(unknown).forEach(([theme, score]) => {
    const idx = data.findIndex(r => String(r[INCUBATOR_COLS.THEME]) === theme);

    if (idx >= 0) {
      const prev = data[idx];
      // Both terminal statuses mean "already graduated, stop touching this
      // row" — PROMOTED via the algorithmic threshold below, PROMOTED_MANUAL
      // via pinThemeToCore()'s Council/operator override.
      if (String(prev[INCUBATOR_COLS.STATUS]) === 'PROMOTED' || String(prev[INCUBATOR_COLS.STATUS]) === 'PROMOTED_MANUAL') return;

      const n = (parseInt(prev[INCUBATOR_COLS.SESSION_COUNT]) || 0) + 1;
      const cumulative = parseFloat((parseFloat(prev[INCUBATOR_COLS.CUMULATIVE_SCORE]) || 0) + score);

      let log = [];
      try { log = JSON.parse(prev[INCUBATOR_COLS.RAW_SCORE_LOG] || '[]'); } catch (_) { log = []; }
      log.push({ session_id: sessionUid, raw_score: score });

      const sr = idx + 2;  // 1-indexed, skip header
      sheet.getRange(sr, INCUBATOR_COLS.LAST_TOUCHED + 1).setValue(timestamp);                       // Last_Touched
      sheet.getRange(sr, INCUBATOR_COLS.SESSION_COUNT + 1).setValue(n);                                // Session_Count
      sheet.getRange(sr, INCUBATOR_COLS.CUMULATIVE_SCORE + 1).setValue(parseFloat(cumulative.toFixed(4))); // Cumulative_Score
      sheet.getRange(sr, INCUBATOR_COLS.RAW_SCORE_LOG + 1).setValue(JSON.stringify(log));              // Raw_Score_Log
      sheet.getRange(sr, INCUBATOR_COLS.STATUS + 1).setValue('INCUBATING');                     // re-activate if it had DECAYED

      data[idx][INCUBATOR_COLS.LAST_TOUCHED] = timestamp;
      data[idx][INCUBATOR_COLS.SESSION_COUNT] = n;
      data[idx][INCUBATOR_COLS.CUMULATIVE_SCORE] = cumulative;
      data[idx][INCUBATOR_COLS.RAW_SCORE_LOG] = JSON.stringify(log);
      data[idx][INCUBATOR_COLS.STATUS] = 'INCUBATING';
    } else {
      const log = [{ session_id: sessionUid, raw_score: score }];
      sheet.appendRow([
        theme,
        timestamp,                          // First_Detected
        timestamp,                          // Last_Touched
        1,                                  // Session_Count
        parseFloat(score.toFixed(4)),       // Cumulative_Score
        JSON.stringify(log),                // Raw_Score_Log
        'INCUBATING',
      ]);
      data.push([theme, timestamp, timestamp, 1, score, JSON.stringify(log), 'INCUBATING']);
    }
    logged.push(theme);
  });

  return logged;
}


/**
 * Phase 2 (SMP §3.5) — applies half-life decay to every still-INCUBATING
 * theme, run once per session closeout before promotion is evaluated.
 * A theme that hasn't been touched in a while loses ground toward
 * promotion on a 0.5^(days/HALF_LIFE) curve; one that drops below the
 * floor is marked DECAYED (retained for audit, not deleted, and can
 * re-activate — see _logToIncubator — if it's touched again later).
 *
 * @param  {Sheet}  sheet      INCUBATOR sheet.
 * @param  {string} timestamp  Current run's timestamp (decay reference point).
 */
function _applyIncubatorDecay_(sheet, timestamp) {
  if (sheet.getLastRow() <= 1) return;

  const now  = new Date(timestamp).getTime() || Date.now();
  const data = sheet.getRange(2, 1, sheet.getLastRow() - 1, INCUBATOR_COLS.STATUS + 1).getValues();

  // The stored score is already decayed up to the last run, so each run may
  // only decay the time since then. Decaying from Last_Touched every run
  // (as this used to) re-applied the whole gap each session: a theme left
  // alone for a week lost a week's decay again on every later session.
  const props       = PropertiesService.getScriptProperties();
  const lastDecayMs = Number(props.getProperty('KOS_INCUBATOR_LAST_DECAY_MS')) || 0;

  data.forEach((row, i) => {
    const lastTouched = row[INCUBATOR_COLS.LAST_TOUCHED], cumulative = row[INCUBATOR_COLS.CUMULATIVE_SCORE], status = row[INCUBATOR_COLS.STATUS];
    if (status === 'PROMOTED' || status === 'PROMOTED_MANUAL' || status === 'DECAYED') return;

    const lastMs        = Math.max(new Date(lastTouched).getTime() || now, lastDecayMs);
    const daysSince      = Math.max(0, (now - lastMs) / 86400000);
    const decayFactor    = Math.pow(0.5, daysSince / CFG.INCUBATOR_HALF_LIFE_DAYS);
    const decayed        = parseFloat((parseFloat(cumulative) || 0) * decayFactor);
    const sr             = i + 2;

    sheet.getRange(sr, INCUBATOR_COLS.CUMULATIVE_SCORE + 1).setValue(parseFloat(decayed.toFixed(4)));
    if (decayed < CFG.INCUBATOR_DECAY_FLOOR) {
      sheet.getRange(sr, INCUBATOR_COLS.STATUS + 1).setValue('DECAYED');
    }
  });

  props.setProperty('KOS_INCUBATOR_LAST_DECAY_MS', String(Math.max(now, lastDecayMs)));
}


/**
 * Inserts a new theme column into VECTOR_MATRIX — before the trailing
 * INCUBATOR_SIGNALS + CHECKSUM columns (see _writeMatrixRow) — and migrates
 * a Raw_Score_Log JSON blob verbatim into the historical rows that
 * actually produced those scores; every other prior row gets 0 (SMP
 * Step 1 — "do not backfill"). Shared by _checkPromotionCandidates()
 * (algorithmic threshold promotion) and pinThemeToCore() (manual Council
 * override) so both promotion paths add a column the same way.
 *
 * @param  {Sheet}  matrixSheet  VECTOR_MATRIX sheet.
 * @param  {string} theme        Theme name for the new column header.
 * @param  {string} rawLogJson   JSON array of {session_id, raw_score} —
 *   pass '[]' (or anything unparseable) for a theme with no prior history.
 */
function _addThemeColumnToMatrix_(matrixSheet, theme, rawLogJson) {
  const insertAt = matrixSheet.getLastColumn() - 1;
  matrixSheet.insertColumnBefore(insertAt);
  matrixSheet.getRange(1, insertAt).setValue(theme);

  const lastDataRow = matrixSheet.getLastRow();
  if (lastDataRow > 1) {
    matrixSheet.getRange(2, insertAt, lastDataRow - 1, 1).setValue(0);
    let rawLog = [];
    try { rawLog = JSON.parse(rawLogJson || '[]'); } catch (_) { rawLog = []; }
    if (rawLog.length > 0) {
      const uidCol = matrixSheet.getRange(2, 1, lastDataRow - 1, 1).getValues().map(r => String(r[0]));
      rawLog.forEach(entry => {
        const rowIdx = uidCol.indexOf(String(entry.session_id));
        if (rowIdx === -1) return;  // that session's row has aged out or was never written
        matrixSheet.getRange(rowIdx + 2, insertAt).setValue(parseFloat(entry.raw_score) || 0);
      });
    }
  }
}


/**
 * Phase 3 (SMP §3.5) — scans the INCUBATOR sheet for themes whose
 * (decayed) cumulative score has cleared CFG.INCUBATOR_PROMOTION_THRESHOLD.
 * For each qualifying theme:
 *   1. Adds a new column to VECTOR_MATRIX with that theme's name.
 *   2. Migrates Raw_Score_Log into VECTOR_MATRIX as-is — historical
 *      incubated scores transfer verbatim, not re-normalized (SMP
 *      Step 2). Prior sessions before the theme existed stay at 0
 *      (no backfill — they were measured without this vector).
 *   3. Marks the INCUBATOR row PROMOTED (terminal — _logToIncubator
 *      skips PROMOTED rows going forward).
 *   4. Persists the theme to PropertiesService (BUG-04 fix) so
 *      _getKnownVectors() picks it up on the very next session.
 *   5. Logs an operator notification, the review step for a promotion.
 *      The theme's VECTOR_<THEME> doc is filled by 25_VectorDocs.gs.
 *
 * @param  {Sheet} incubSheet   INCUBATOR sheet.
 * @param  {Sheet} matrixSheet  VECTOR_MATRIX sheet.
 * @returns {string[]} Themes promoted in this run.
 */
function _checkPromotionCandidates(incubSheet, matrixSheet) {
  const promoted = [];
  if (incubSheet.getLastRow() <= 1) return promoted;

  const data    = incubSheet.getRange(2, 1, incubSheet.getLastRow() - 1, 7).getValues();
  const headers = matrixSheet.getRange(1, 1, 1, matrixSheet.getLastColumn()).getValues()[0];

  data.forEach((row, i) => {
    const [theme, firstDetected, , sessionCount, cumulative, rawLogJson, status] = row;
    if (
      status !== 'INCUBATING'                              ||
      parseFloat(cumulative) < CFG.INCUBATOR_PROMOTION_THRESHOLD ||
      headers.includes(theme)                              // already a column
    ) return;

    _addThemeColumnToMatrix_(matrixSheet, theme, rawLogJson);

    incubSheet.getRange(i + 2, 7).setValue('PROMOTED');

    // BUG-04 FIX: persist to PropertiesService across executions
    _persistPromotedVector(theme);

    promoted.push(theme);
    console.log(
      '[VectorRouter] Promoted theme: ' + theme +
      ' (cumulative=' + parseFloat(cumulative).toFixed(2) +
      ', sessions=' + sessionCount +
      ', first detected=' + firstDetected + '). ' +
      'A VECTOR_' + theme + ' doc will be created automatically the next time ' +
      'it scores as a known vector — review it once it appears.'
    );
  });

  return promoted;
}


/**
 * Manual "pin to Core" override — promotes a theme to full VECTOR_MATRIX
 * status immediately, bypassing CFG.INCUBATOR_PROMOTION_THRESHOLD entirely.
 * Complements, not replaces, the algorithmic path above: a one-off but
 * structurally important theme (a Council/operator decision) shouldn't
 * have to wait for enough sessions to out-accumulate CFG.DECAY_FACTOR
 * before it can be treated as permanent.
 *
 * Distinguished from the algorithmic path with its own terminal INCUBATOR
 * status — PROMOTED_MANUAL, not PROMOTED — so the audit trail always shows
 * *how* a theme graduated. _logToIncubator(), _applyIncubatorDecay_(), and
 * getVectorState()'s incubating list all treat the two statuses as equally
 * terminal, but the sheet itself keeps them visibly distinct.
 *
 * Auditable the same way everything else in the Blackboard already is:
 * files an informational row via _fileBlackboardAuditRow_() rather than a
 * separate log. Deploy_Trigger is left false and Status is written already
 * resolved (not staged for review) — this isn't a document find/replace
 * mutation, so it must never be picked up by onGovernanceEdit()
 * (6_Governance.gs), which only acts on an explicit Deploy_Trigger
 * checkbox edit.
 *
 * FIXED (roadmap 2.3 — value-consistency drift): `note` used to be folded
 * only into the Blackboard audit row's free-text Notes column — real, but
 * not retrievable in structured form. `pinThemeToCore` pins a *theme*
 * (a topic-vector label like ARCHITECTURE), not the actual asserted fact
 * behind it — TAIS's "Core Memory" concept this whole feature is modeled
 * on is specifically about untouchable *facts* ("operator does not accept
 * same-day-turnaround clients"), not topic categories. Persisting `note`
 * onto the INCUBATOR row itself (new Core_Fact column, self-healing via
 * _ensureIncubatorCoreFactColumn_) is what makes getManuallyPinnedCoreFacts()
 * below possible — without it, there was no fact text to check a future
 * decision against, only a bare theme label.
 *
 * Called by the web app via:
 *   google.script.run
 *     .withSuccessHandler(fn)
 *     .pinThemeToCore(themeName, fact)
 *
 * @param  {string} themeName  Theme to pin. Case-insensitive; stored
 *   uppercase, same normalization as every other theme name in this file.
 * @param  {string} [note]     The actual Core fact/boundary this pin
 *   asserts (e.g. "Operator will not schedule client calls after 6pm").
 *   Persisted onto the INCUBATOR row's Core_Fact column and folded into
 *   the Blackboard audit row. The web app asks for it beside each "Make it
 *   a core fact" button (optional; up to 300 characters). Without it, getManuallyPinnedCoreFacts()
 *   falls back to the bare theme name — better than nothing, but not a
 *   checkable fact.
 * @returns {{success: boolean, message: string}}
 */
function pinThemeToCore(themeName, note) {
  const theme = String(themeName || '').toUpperCase().trim();
  if (!theme) return { success: false, message: 'No theme name given.' };
  // The web app's "fact to protect" box (or an editor call). A leading = + - @
  // would be read as a formula, so it is kept as text.
  const typed = String(note || '').trim().slice(0, 300);
  const fact = /^[=+\-@]/.test(typed) ? "'" + typed : typed;

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return { success: true, message: 'System busy — try again in a moment.' };
  try {
    if (_getKnownVectors().includes(theme)) {
      return { success: true, message: '"' + theme + '" is already at Core status.' };
    }

    const ss          = _getSystemAsset(CFG.INDEX_NAME, 'INDEX_ID', false);
    const matrixSheet = _getOrCreateSheet(ss, CFG.VECTOR_MATRIX_SHEET);
    const incubSheet  = _getOrCreateSheet(ss, CFG.INCUBATOR_SHEET);
    _ensureIncubatorCoreFactColumn_(incubSheet);

    // Find any existing INCUBATOR row for this theme so its history (if
    // any) migrates into VECTOR_MATRIX the same way an algorithmic
    // promotion would — a theme that's been building toward the threshold
    // shouldn't lose its accumulated raw-score log just because an
    // operator pinned it before it got there on its own.
    const data = incubSheet.getLastRow() > 1
      ? incubSheet.getRange(2, 1, incubSheet.getLastRow() - 1, INCUBATOR_COLS.STATUS + 1).getValues()
      : [];
    const idx = data.findIndex(r => String(r[INCUBATOR_COLS.THEME]) === theme);
    const rawLogJson = idx >= 0 ? data[idx][INCUBATOR_COLS.RAW_SCORE_LOG] : '[]';

    _addThemeColumnToMatrix_(matrixSheet, theme, rawLogJson);

    if (idx >= 0) {
      incubSheet.getRange(idx + 2, INCUBATOR_COLS.STATUS + 1).setValue('PROMOTED_MANUAL');
      if (fact) incubSheet.getRange(idx + 2, INCUBATOR_COLS.CORE_FACT + 1).setValue(fact);
    } else {
      // No incubator history at all — a genuinely new Core theme declared
      // outright, never previously observed as a signal. Still file an
      // INCUBATOR row so the audit trail and Diagnostics tab have one
      // consistent place to look for how every Core theme got there.
      incubSheet.appendRow([theme, new Date(), new Date(), 0, 0, '[]', 'PROMOTED_MANUAL', fact]);
    }

    _persistPromotedVector(theme);
    _fileBlackboardAuditRow_(
      'Manual Core promotion: ' + theme,
      'Theme "' + theme + '" pinned to Core status by explicit operator/Council decision, ' +
        'bypassing CFG.INCUBATOR_PROMOTION_THRESHOLD.' + (fact ? ' Fact: ' + fact : '')
    );

    SpreadsheetApp.flush();
    console.log('[VectorRouter] Manually pinned theme to Core: ' + theme);
    return { success: true, message: '"' + theme + '" pinned to Core status.' };
  } catch (e) {
    _reportError('pinThemeToCore', e, null);
    return { success: false, message: e.message };
  } finally {
    lock.releaseLock();
  }
}


/**
 * Idempotently adds the "Core_Fact" header (column 8) to INCUBATOR if
 * missing — same self-healing pattern
 * cas-ccps/30_SCRSuggestionEngine.js's _ensureScrDecisionLogArchiveColumn_
 * established for a schema addition landing on a sheet created before it
 * existed. Only ever populated for PROMOTED_MANUAL rows (pinThemeToCore);
 * blank for every algorithmic INCUBATING/PROMOTED/DECAYED row, same as
 * archive_status is blank for a never-archived CompetencyEvidence row.
 *
 * @param {Sheet} incubSheet
 */
function _ensureIncubatorCoreFactColumn_(incubSheet) {
  const headerCell = incubSheet.getRange(1, 8);
  if (String(headerCell.getValue()).trim() !== 'Core_Fact') {
    headerCell.setValue('Core_Fact');
  }
}


/**
 * Returns every manually-pinned Core fact — the data source
 * buildSessionContext() (9_UI_Diagnostics.gs) injects into a new live
 * session so the ALIGNMENT persona's value-consistency-drift threshold
 * (PERSONA_ALIGNMENT_V5_1.md §2.2 Threshold D) has something concrete to
 * check a decision against. Only PROMOTED_MANUAL rows qualify — an
 * algorithmically PROMOTED theme is a recurring topic, not an asserted
 * boundary; only an explicit pinThemeToCore() call carries operator intent
 * strong enough to be "a fact worth a Socratic challenge if contradicted."
 *
 * @returns {{theme: string, fact: string}[]} Empty array if INCUBATOR is
 *   missing or has no manually-pinned rows. `fact` falls back to the bare
 *   theme name for a pin made before Core_Fact existed, or made with no
 *   `note` — better than nothing in the session-context block, but callers
 *   should not treat a fallback fact as a real checkable assertion.
 */
function getManuallyPinnedCoreFacts() {
  try {
    return _readPinnedCoreFacts_(_getSystemAsset(CFG.INDEX_NAME, 'INDEX_ID', false));
  } catch (e) {
    _reportError('getManuallyPinnedCoreFacts', e, null);
    return [];
  }
}

/**
 * The pinned {theme, fact} pairs, throwing on a read failure. The
 * KOS_CORE_FACTS briefing doc (22_BriefingDocs.gs) uses this rather than
 * getManuallyPinnedCoreFacts(): an empty list there tells the Gem
 * "nothing pinned", which turns ALIGNMENT Threshold D off, so a read
 * failure must fail the doc instead of looking like an empty list.
 */
function _readPinnedCoreFacts_(ss) {
  const incubSheet = ss.getSheetByName(CFG.INCUBATOR_SHEET);
  if (!incubSheet || incubSheet.getLastRow() <= 1) return [];
  return incubSheet
    .getRange(2, 1, incubSheet.getLastRow() - 1, INCUBATOR_COLS.CORE_FACT + 1)
    .getValues()
    .filter(r => r[INCUBATOR_COLS.STATUS] === 'PROMOTED_MANUAL')
    .map(r => ({
      theme: String(r[INCUBATOR_COLS.THEME]),
      fact:  String(r[INCUBATOR_COLS.CORE_FACT] || '').trim() || String(r[INCUBATOR_COLS.THEME]),
    }));
}


/**
 * Files an informational audit row into the Blackboard sheet, following
 * the same convention 3_Queue_Processor.gs's SMP-proposal logging already
 * uses (see its "BLACKBOARD — SMP proposals" block): Deploy_Trigger stays
 * false and Status is written already resolved, so onGovernanceEdit()
 * (6_Governance.gs) — which only acts on an explicit Deploy_Trigger
 * checkbox edit — never mistakes this for a pending document mutation.
 * The Find_String/Replace_Payload columns aren't literal find/replace
 * instructions here; they carry the same bracket-tagged title/summary
 * shape the SMP-proposal rows use for a purely informational log entry.
 *
 * @param {string} title  Short label, stored in Find_String as [title].
 * @param {string} notes  Longer description, stored in Replace_Payload
 *   and Notes.
 */
function _fileBlackboardAuditRow_(title, notes) {
  try {
    const ss = _getSystemAsset(CFG.INDEX_NAME, 'INDEX_ID', false);
    const bb = _getOrCreateSheet(ss, CFG.BLACKBOARD_SHEET);
    const ts = new Date();
    let filedBy = 'operator';
    try { filedBy = Session.getActiveUser().getEmail() || 'operator'; } catch (_) { /* stays 'operator' */ }

    bb.appendRow([
      '',                                // Target_Doc_ID — n/a, not a document mutation
      'VECTOR_PROMOTION',                // CE_Tag
      title,                             // Doc_Title
      '',                                // Version
      '[' + title + ']',                 // Find_String — informational marker only
      notes,                             // Replace_Payload — the actual audit content
      '',                                // Alt_Doc_ID
      notes,                             // Notes
      filedBy,                           // Filed_By
      ts,                                // Filed_Date
      'DEPLOYED: ' + ts.toISOString(),   // Status — already executed, not staged for review
      false,                             // Deploy_Trigger — must never fire onGovernanceEdit
    ]);
  } catch (e) {
    // Non-fatal — the promotion itself already succeeded; a failed audit
    // write shouldn't roll it back or surface as the operation's own error.
    console.error('[_fileBlackboardAuditRow_] Failed to file audit row: ' + e.message);
  }
}


// ================================================================
// VECTOR PERSISTENCE HELPERS  (BUG-04)
// ================================================================

/**
 * Returns CFG.KNOWN_VECTORS merged with all themes promoted from
 * the incubator in previous executions. Use this everywhere
 * instead of directly referencing CFG.KNOWN_VECTORS.
 *
 * @returns {string[]} Merged known vector list.
 */
function _getKnownVectors() {
  const base = CFG.KNOWN_VECTORS.slice();
  try {
    const raw = PropertiesService.getScriptProperties()
                  .getProperty('KOS_PROMOTED_VECTORS');
    if (raw) {
      JSON.parse(raw).forEach(t => { if (!base.includes(t)) base.push(t); });
    }
  } catch (e) {
    console.error('[_getKnownVectors] Could not read promoted vectors: ' + e.message);
  }
  return base;
}


/**
 * Writes a promoted theme to PropertiesService so it survives
 * across script executions. Idempotent.
 *
 * @param {string} theme  Uppercase theme name to persist.
 */
function _persistPromotedVector(theme) {
  const props = PropertiesService.getScriptProperties();
  try {
    const raw  = props.getProperty('KOS_PROMOTED_VECTORS');
    const list = raw ? JSON.parse(raw) : [];
    if (!list.includes(theme)) {
      list.push(theme);
      props.setProperty('KOS_PROMOTED_VECTORS', JSON.stringify(list));
    }
  } catch (e) {
    console.error('[_persistPromotedVector] Failed for "' + theme + '": ' + e.message);
  }
}


// ================================================================
// WEB APP CALLABLE — DIAGNOSTICS TAB
// ================================================================

/**
 * Returns the current vector state for the web app Diagnostics tab.
 * Reads the most recent row of VECTOR_MATRIX for decayed live scores,
 * the INCUBATOR sheet for pending candidates, and PropertiesService
 * for promoted themes beyond the base CFG.KNOWN_VECTORS list.
 *
 * Called by the web app via:
 *   google.script.run
 *     .withSuccessHandler(renderVectors)
 *     .getVectorState()
 *
 * @returns {Object} {
 *   success, vectors[], incubating[], promoted_themes[],
 *   session_uid, last_updated, message?
 * }
 */
function getVectorState() {
  try {
    const ss     = _getSystemAsset(CFG.INDEX_NAME, 'INDEX_ID', false);
    const matrix = ss.getSheetByName(CFG.VECTOR_MATRIX_SHEET);

    if (!matrix || matrix.getLastRow() <= 1) {
      // FIXED (Say/Do Ledger kos-personal finding #4): this message used
      // to read identically whether the user genuinely hadn't submitted
      // anything yet, or had submitted sessions that are sitting queued
      // in STAGING_PIPELINE but can't be processed while the engine is
      // cold — processInferenceQueue() is TIER_2 (_coldEngineGate(),
      // 1_Config_And_Deploy.gs), hard-gated until Socratic Onboarding
      // completes. Nothing already queued is lost; it's just deferred
      // until setup finishes. Computed here (same two-property check
      // getShadowMatrixStatus() already uses) so the web app doesn't need
      // its own separate cold-detection logic for this panel.
      const props   = PropertiesService.getScriptProperties();
      const armed   = !!props.getProperty('IDENTITY_KEY') &&
                       props.getProperty(CFG.PROP.THESIS_VERIFIED) === 'true';
      const staging = ss.getSheetByName(CFG.STAGING_SHEET);
      const hasQueuedSessions = !!staging && staging.getLastRow() > 1;

      return {
        success:    true,
        vectors:    _getKnownVectors().map(n => ({ name: n, score: 0 })),
        incubating: [],
        promoted_themes: [],
        session_uid:  '',
        last_updated: '',
        engine_armed: armed,
        message: (!armed && hasQueuedSessions)
          ? 'Sessions are queued but won’t be processed until you finish the one-time setup wizard — nothing is lost.'
          : (!armed
            ? 'No sessions processed yet. Calibration starts once you finish the one-time setup wizard.'
            : 'No sessions processed yet — scores initialised to 0.'),
      };
    }

    // Decayed over every session in date order, not read off the last
    // row: each row now holds one session's own scores (_writeMatrixRow).
    const state   = _vmDecayedState_(ss, matrix);
    const lastRow = state.latest || [];

    const vectors = state.themes
      .map(name => ({ name: name, score: parseFloat(state.scores[name].toFixed(2)) }))
      .sort((a, b) => b.score - a.score);

    // Incubator candidates (INCUBATING + DECAYED — exclude PROMOTED rows,
    // which have graduated to a real vector column above).
    // Schema: Theme, First_Detected, Last_Touched, Session_Count,
    // Cumulative_Score, Raw_Score_Log, Status (CE-SMP Vector Weight
    // Calculation Engine v1.0).
    const incubating = [];
    const incubSheet = ss.getSheetByName(CFG.INCUBATOR_SHEET);
    if (incubSheet && incubSheet.getLastRow() > 1) {
      incubSheet
        .getRange(2, 1, incubSheet.getLastRow() - 1, 7)
        .getValues()
        .forEach(r => {
          // Both terminal statuses have graduated to a real vector column
          // above — PROMOTED (algorithmic) and PROMOTED_MANUAL (pinThemeToCore
          // Council override).
          if (r[INCUBATOR_COLS.STATUS] !== 'PROMOTED' && r[INCUBATOR_COLS.STATUS] !== 'PROMOTED_MANUAL') {
            incubating.push({
              name:             String(r[INCUBATOR_COLS.THEME]),
              sessions:         parseInt(r[INCUBATOR_COLS.SESSION_COUNT]) || 0,
              cumulative_score: parseFloat((parseFloat(r[INCUBATOR_COLS.CUMULATIVE_SCORE]) || 0).toFixed(2)),
              status:           String(r[INCUBATOR_COLS.STATUS] || 'INCUBATING'),
            });
          }
        });
      incubating.sort((a, b) => b.cumulative_score - a.cumulative_score);
    }

    // Promoted themes beyond CFG base (persisted promotions)
    const promotedThemes = _getKnownVectors()
      .filter(v => !CFG.KNOWN_VECTORS.includes(v));

    return {
      success:             true,
      vectors,
      incubating,
      promotion_threshold: CFG.INCUBATOR_PROMOTION_THRESHOLD,
      promoted_themes:     promotedThemes,
      session_uid:         String(lastRow[0] || ''),
      last_updated:        String(lastRow[1] || ''),
    };

  } catch (e) {
    _reportError('getVectorState', e, null);
    return { success: false, message: e.message };
  }
}


/**
 * Manually triggers a promotion check on the INCUBATOR sheet.
 * Called by the "Run incubator promotion" button in the web app
 * Diagnostics tab.
 *
 * Called by the web app via:
 *   google.script.run
 *     .withSuccessHandler(fn)
 *     .runPromotionCheck()
 *
 * @returns {{success: boolean, message: string}} `success` distinguishes a
 *   genuine exception from a routine "nothing to promote" result — this
 *   used to return a bare string in both the error and no-op cases
 *   ('Error: ...' vs. 'No promotion candidates...'), and the web app
 *   rendered both in the same neutral color since there was no field to
 *   tell them apart.
 */
function runPromotionCheck() {
  try {
    const ss          = _getSystemAsset(CFG.INDEX_NAME, 'INDEX_ID', false);
    const matrixSheet = _getOrCreateSheet(ss, CFG.VECTOR_MATRIX_SHEET);
    const incubSheet  = _getOrCreateSheet(ss, CFG.INCUBATOR_SHEET);

    const lock = LockService.getScriptLock();
    if (!lock.tryLock(10000)) return { success: true, message: 'System busy — try again in a moment.' };
    try {
      const promoted = _checkPromotionCandidates(incubSheet, matrixSheet);
      if (promoted.length > 0) SpreadsheetApp.flush();
      return {
        success: true,
        message: promoted.length > 0
          ? promoted.length + ' vector' + (promoted.length === 1 ? '' : 's') + ' promoted: ' + promoted.join(', ')
          : 'No promotion candidates at this time.',
      };
    } finally {
      lock.releaseLock();
    }
  } catch (e) {
    _reportError('runPromotionCheck', e, null);
    return { success: false, message: e.message };
  }
}


/**
 * Dumps the full vector state to the console for debugging.
 * Safe to run from the Apps Script editor at any time.
 */
function dumpVectorState() {
  const state = getVectorState();
  if (!state.success) { console.log('Error: ' + state.message); return; }
  console.log('═══ VECTOR STATE (' + (state.last_updated || 'no sessions') + ') ═══');
  state.vectors.forEach(v =>
    console.log('  ' + v.name.padEnd(20) + v.score.toFixed(2))
  );
  if (state.incubating.length) {
    console.log('\n─── INCUBATOR ───');
    state.incubating.forEach(v =>
      console.log(
        '  ' + v.name.padEnd(20) +
        'cumulative=' + v.cumulative_score +
        ' sessions=' + v.sessions +
        ' status=' + v.status
      )
    );
  }
  if (state.promoted_themes.length) {
    console.log('\n─── PROMOTED (beyond CFG base) ───');
    console.log('  ' + state.promoted_themes.join(', '));
  }
  console.log('Session UID: ' + (state.session_uid || 'none'));
}


// ================================================================
// ONE-TIME SCHEMA MIGRATION (CE-SMP Vector Weight Calculation Engine)
// ================================================================

/**
 * ONE-TIME, MANUALLY-RUN migration for a live BRAIN_TRUST_INDEX
 * spreadsheet whose VECTOR_MATRIX / INCUBATOR tabs pre-date the
 * Bifurcation Boundary work (commit ff37fd5). Run this from the Apps
 * Script editor once, before deploying the current `4_Vector_Router.gs`
 * against an existing production sheet.
 *
 * WHY THIS EXISTS
 * `_getOrCreateSheet()` only sets headers when it CREATES a sheet — it
 * never touches one that already exists. A spreadsheet built before this
 * engine landed has:
 *   VECTOR_MATRIX : Session_UID, Timestamp, ARCHITECTURE, UI, SECURITY,
 *                   PEDAGOGY, GAS_DEVELOPMENT, RELATIONAL,
 *                   INCUBATOR_SIGNALS               (no DOMAIN_COMPLIANCE,
 *                                                     no CHECKSUM)
 *   INCUBATOR     : Theme, First_Seen, Last_Seen, Session_Count,
 *                   Avg_Weight, Status               (running-average
 *                                                      lifecycle, not
 *                                                      cumulative-score +
 *                                                      half-life decay)
 * Deploying the current code on top of that sheet as-is will misalign
 * columns (`_writeMatrixRow`'s NO_HEADERS guard may even refuse to write
 * at all) rather than self-heal. This function upgrades both tabs in
 * place, non-destructively — no rows are deleted, no existing scores are
 * discarded.
 *
 * WHAT IT DOES
 *  VECTOR_MATRIX:
 *   - Inserts a DOMAIN_COMPLIANCE column (if missing) immediately before
 *     INCUBATOR_SIGNALS, backfilled to 0 for every existing row — there is
 *     no historical signal to recover for a theme that didn't exist yet.
 *   - Appends a CHECKSUM column (if missing) after INCUBATOR_SIGNALS,
 *     backfilled with a real checksum computed from each row's existing
 *     theme scores via `_computeMatrixRowChecksum_` — so integrity
 *     auditing works retroactively too, not just for new rows.
 *  INCUBATOR:
 *   - Renames First_Seen → First_Detected, Last_Seen → Last_Touched
 *     (labels only — values are unchanged, same meaning).
 *   - Renames Avg_Weight → Cumulative_Score, and for each existing row
 *     overwrites the value with `avg_weight * session_count` — a
 *     best-effort reconstruction of a cumulative score from a running
 *     average. This is an APPROXIMATION: the exact per-exchange history
 *     (DECISION vs EXPLORATORY multipliers applied at the time) isn't
 *     recoverable from an average alone. Flagged in the returned log.
 *   - Inserts a Raw_Score_Log column (if missing) before Status,
 *     populated with a single synthetic entry per row noting the
 *     migration, so the column is valid JSON from the start rather than
 *     empty.
 *
 * Safe to run more than once — every step checks for the target schema
 * first and skips if already migrated.
 *
 * @returns {Object} { success, log: string[], errors: string[] }
 */
function migrateVectorSchema_v2() {
  const log = [];
  const errors = [];
  try {
    const ss = _getSystemAsset(CFG.INDEX_NAME, 'INDEX_ID', false);

    // ── VECTOR_MATRIX ──────────────────────────────────────────
    const matrixSheet = ss.getSheetByName(CFG.VECTOR_MATRIX_SHEET);
    if (!matrixSheet) {
      log.push('VECTOR_MATRIX sheet does not exist yet — nothing to migrate. ' +
                'It will be created with the current schema on first use.');
    } else {
      let headers = matrixSheet.getRange(1, 1, 1, matrixSheet.getLastColumn()).getValues()[0];
      const incubIdx = headers.indexOf('INCUBATOR_SIGNALS');

      if (incubIdx === -1) {
        errors.push('VECTOR_MATRIX header has no INCUBATOR_SIGNALS column — ' +
                     'this sheet does not match any known schema version. Skipped; review manually.');
      } else {
        const lastDataRow = matrixSheet.getLastRow();

        if (!headers.includes('DOMAIN_COMPLIANCE')) {
          matrixSheet.insertColumnBefore(incubIdx + 1);
          matrixSheet.getRange(1, incubIdx + 1).setValue('DOMAIN_COMPLIANCE');
          if (lastDataRow > 1) {
            const fill = Array(lastDataRow - 1).fill([0]);
            matrixSheet.getRange(2, incubIdx + 1, lastDataRow - 1, 1).setValues(fill);
          }
          log.push('VECTOR_MATRIX: inserted DOMAIN_COMPLIANCE column before INCUBATOR_SIGNALS, ' +
                    'backfilled 0 for ' + Math.max(0, lastDataRow - 1) + ' existing row(s).');
          headers = matrixSheet.getRange(1, 1, 1, matrixSheet.getLastColumn()).getValues()[0];
        } else {
          log.push('VECTOR_MATRIX: DOMAIN_COMPLIANCE column already present — skipped.');
        }

        if (!headers.includes('CHECKSUM')) {
          const themeStart = 2;
          const newIncubIdx = headers.indexOf('INCUBATOR_SIGNALS');
          const themes = headers.slice(themeStart, newIncubIdx);
          const checksumCol = headers.length + 1;
          matrixSheet.getRange(1, checksumCol).setValue('CHECKSUM');

          if (lastDataRow > 1) {
            const data = matrixSheet.getRange(2, 1, lastDataRow - 1, headers.length).getValues();
            const checksums = data.map(row => {
              const sessionUid = row[0];
              const scores = themes.map((_, i) => row[themeStart + i]);
              return [_computeMatrixRowChecksum_(sessionUid, scores)];
            });
            matrixSheet.getRange(2, checksumCol, checksums.length, 1).setValues(checksums);
          }
          log.push('VECTOR_MATRIX: appended CHECKSUM column, backfilled real checksums for ' +
                    Math.max(0, lastDataRow - 1) + ' existing row(s).');
        } else {
          log.push('VECTOR_MATRIX: CHECKSUM column already present — skipped.');
        }
      }
    }

    // ── INCUBATOR ──────────────────────────────────────────────
    const incubSheet = ss.getSheetByName(CFG.INCUBATOR_SHEET);
    if (!incubSheet) {
      log.push('INCUBATOR sheet does not exist yet — nothing to migrate. ' +
                'It will be created with the current schema on first use.');
    } else {
      let headers = incubSheet.getRange(1, 1, 1, incubSheet.getLastColumn()).getValues()[0];

      if (headers.includes('Cumulative_Score')) {
        log.push('INCUBATOR: already on the Cumulative_Score schema — skipped.');
      } else if (!headers.includes('Avg_Weight')) {
        errors.push('INCUBATOR header has neither Avg_Weight nor Cumulative_Score — ' +
                     'this sheet does not match any known schema version. Skipped; review manually.');
      } else {
        const lastDataRow  = incubSheet.getLastRow();
        const firstSeenCol = headers.indexOf('First_Seen') + 1;
        const lastSeenCol  = headers.indexOf('Last_Seen') + 1;
        const avgWeightCol = headers.indexOf('Avg_Weight') + 1;
        const statusCol    = headers.indexOf('Status') + 1;
        const sessCountCol = headers.indexOf('Session_Count') + 1;

        if (firstSeenCol > 0) incubSheet.getRange(1, firstSeenCol).setValue('First_Detected');
        if (lastSeenCol  > 0) incubSheet.getRange(1, lastSeenCol).setValue('Last_Touched');
        if (avgWeightCol > 0) incubSheet.getRange(1, avgWeightCol).setValue('Cumulative_Score');

        let approxNote = '';
        if (lastDataRow > 1 && avgWeightCol > 0 && sessCountCol > 0) {
          const data = incubSheet.getRange(2, 1, lastDataRow - 1, headers.length).getValues();
          const newValues = data.map(row => {
            const avg   = parseFloat(row[avgWeightCol - 1]) || 0;
            const count = parseInt(row[sessCountCol - 1], 10) || 1;
            return [parseFloat((avg * count).toFixed(4))];
          });
          incubSheet.getRange(2, avgWeightCol, newValues.length, 1).setValues(newValues);
          approxNote = ' (Cumulative_Score approximated as avg_weight × session_count — ' +
                       'exact per-exchange history is not recoverable from an average)';
        }

        // Insert Raw_Score_Log before Status, if missing.
        headers = incubSheet.getRange(1, 1, 1, incubSheet.getLastColumn()).getValues()[0];
        if (!headers.includes('Raw_Score_Log')) {
          const statusIdx = headers.indexOf('Status');
          incubSheet.insertColumnBefore(statusIdx + 1);
          incubSheet.getRange(1, statusIdx + 1).setValue('Raw_Score_Log');

          if (lastDataRow > 1) {
            const cumulCol = headers.indexOf('Cumulative_Score') + 1;
            const refreshed = incubSheet.getRange(2, 1, lastDataRow - 1, incubSheet.getLastColumn()).getValues();
            const logValues = refreshed.map(row => {
              const cumulative = parseFloat(row[cumulCol - 1]) || 0;
              return [JSON.stringify([{
                session_id: 'MIGRATED',
                raw_score: cumulative,
                note: 'Reconstructed during migrateVectorSchema_v2() from a pre-existing ' +
                      'Avg_Weight value; original per-session raw-score history was not retained.',
              }])];
            });
            incubSheet.getRange(2, statusIdx + 1, logValues.length, 1).setValues(logValues);
          }
        }

        log.push('INCUBATOR: migrated ' + Math.max(0, lastDataRow - 1) + ' existing row(s) to the ' +
                  'Cumulative_Score + Raw_Score_Log schema' + approxNote + '.');
      }
    }

    SpreadsheetApp.flush();
    log.forEach(l => console.log(l));
    errors.forEach(e => console.log('ERROR: ' + e));
    return { success: errors.length === 0, log, errors };
  } catch (e) {
    _reportError('migrateVectorSchema_v2', e, null);
    return { success: false, log, errors: errors.concat(e.message) };
  }
}


// ================================================================
// END 4_Vector_Router.gs
// KOS v8.0 — The Headless Studio Edition
// Next file: 5_Error_And_Utilities.gs
// ================================================================
