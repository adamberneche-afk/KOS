/**
 * ================================================================
 * 12_StudioReturnHarvest.gs — KOS v8.0
 * BOUND TO: kos-personal (main flat-folder project)
 * ================================================================
 *
 * Replaces `kos-personal/studio-steps/`'s two custom Workspace Studio
 * steps with an Apps Script harvest, because those steps cannot run.
 *
 * WHY. Publishing a Workspace Add-on — which is what a custom Studio step
 * is — needs a standard, non-default Google Cloud project, and GCP access
 * is switched off org-wide for the `ccpsnet.net` account by the district.
 * kos-personal is deployed on that same account (SMP-004 describes a
 * separate personal account; that is not what exists), so
 * `WriteCuratorOutputStep` and `WriteClassificationOutputStep` are
 * unreachable exactly the way cas-ccps's 8 steps are: the install completes,
 * the step never appears in Studio's picker, and nothing errors anywhere.
 * See `tools/gas-lint/gcp-map.json` and that folder's own README banner.
 *
 * THE SHAPE OF THE PORT, AS ORIGINALLY LANDED. Only the write-back half
 * moved here — the Sheets trigger, the Docs read, and both Gemini passes
 * stayed native. `13_StudioInputBuilder.gs` (added later, after Round 17)
 * moved the Docs read too: see its own header for why. Two properties
 * made the write-back-only port far smaller than cas-ccps's equivalent
 * redesign (`cas-ccps/scripts/37_FlowInputBuilder.js`) at the time:
 *
 *   - The fixed-picker wall doesn't apply. What forced cas-ccps to
 *     materialize a whole lookup chain into a flat row was that a native
 *     Sheets step targets a spreadsheet through a fixed picker and never a
 *     variable — fatal when the target is a per-teacher TeacherMatrix.
 *     STAGING_PIPELINE is one spreadsheet, so native steps can reach it.
 *   - Only the doc-body overwrite genuinely needs script. A native
 *     insert-text step is not documented as able to CLEAR a document's
 *     existing content first, and at this point in the flow the body is
 *     still the raw source text, not empty.
 *
 * SO THE FLOW'S LAST STEP BECOMES A NATIVE "add row to sheet" INTO
 * `STUDIO_RETURN`, and this file does the rest on a time trigger.
 *
 * WHY A SEPARATE TAB AND NOT NEW STAGING_PIPELINE COLUMNS. Because
 * `10_Turnstile.gs`'s header already settled this: an 8th STAGING_PIPELINE
 * column would mean touching every hardcoded 7-column `getRange()` call
 * across `2/3/9_*.gs`, which is why release timestamps live in
 * PropertiesService instead of a column. A new tab adds no positional risk
 * to anything that already reads that sheet.
 *
 * AND WHY THE STATUS MACHINE IS UNCHANGED. A row stays `STUDIO_ACTIVE`
 * until this harvest sets `FLOW_COMPLETE` — there is no new intermediate
 * status. That is deliberate: the Turnstile's release gate, its staleness
 * reset, and `_alertOnUnknownStatuses_()` all keep working untouched, and
 * adding a status would have meant editing all three. The cost is that the
 * staleness guard (CFG.TURNSTILE_STALE_MINS, default 30) can reset a row
 * whose return row is still waiting, so this runs every 5 minutes, well
 * inside that window, and handles a reset row rather than assuming one
 * can't happen (see `_srApplyReturn_`).
 *
 * FAILURE PHILOSOPHY, CARRIED OVER VERBATIM. KOS's spec wants the opposite
 * of cas-ccps's Flow 2: on failure, touch NOTHING — leave the staging row
 * at `STUDIO_ACTIVE` so the staleness guard resets it for a retry. There is
 * no failure marker in this design, by the spec's own choice. Every failure
 * path below returns without writing the doc or the staging row.
 *
 * THE GROUNDEDNESS GATE (added after the Round 17 incident — see
 * HISTORY.md). A Curator-type return is checked for shared vocabulary
 * with its own source document BEFORE the doc is ever overwritten. Round
 * 17's first real Studio build had Gemini proceed without reading the
 * source doc at all ("Workspace sources is turned off") and return
 * well-formed, schema-valid JSON that had nothing to do with the real
 * content — the one failure mode that looks identical to success from
 * every check that existed before this one. See `_srCheckGroundedness_`
 * for the mechanics. A row that fails the gate is marked
 * `SUSPECT_FABRICATION` in `STUDIO_RETURN`; the source doc is left
 * untouched and the staging row stays `STUDIO_ACTIVE` for the staleness
 * guard to recycle, exactly like every other failure path here.
 *
 * STILL WORTH KEEPING NOW THAT 13_StudioInputBuilder.gs EXISTS. That file
 * closes the SPECIFIC mechanism Round 17 hit — a live Studio Docs-read
 * permission toggle — structurally: there is no longer a live Docs-read
 * step for that toggle to break. This gate is not made redundant by that;
 * it is now defense-in-depth against the broader class that mechanism was
 * one instance of — a model that ignores or fabricates past whatever text
 * it was actually handed, materialized or not. Cheap insurance, kept.
 *
 * THE ONE STATE THAT IS NOT CLEANLY RETRYABLE, and which this file handles
 * better than the custom step could. Once the doc body is overwritten, the
 * original source text is GONE — replaced by the model's JSON. If the
 * staging row then fails to reach `FLOW_COMPLETE`, a retry would re-run
 * inference against a document that is already JSON rather than the session
 * text. The custom step could only flag this
 * (`STAGING_ROW_NOT_FOUND_AFTER_DOC_WRITE`) and hope a human noticed.
 * Running inside the main project, this can do better: a breadcrumb is
 * written to PropertiesService immediately after the doc write and before
 * the staging mark, keyed by Payload_UID, following the same
 * transient-state pattern as `_readReleaseMap()`. A later pass that sees
 * the breadcrumb skips the doc write and only re-attempts the mark, so the
 * awkward state resolves itself instead of needing to be noticed.
 *
 * ENTRY POINTS (no trailing underscore — GAS hides those from the Run
 * dropdown):
 *   harvestStudioReturns()        — the time-driven worker
 *   checkStudioReturns()          — read-only report, makes no writes
 *   installStudioReturnTrigger()  — for an instance deployed before this
 *                                   file existed; setupAllTriggers() also
 *                                   installs it on a fresh deploy
 *   checkStudioFlowLiveness()     — has any Flow EVER written back? the only
 *                                   thing that answers that
 *   checkStudioFlowBinding()      — are the Flow's output columns bound right,
 *                                   and is Payload_Type the queued one? also
 *                                   logs the binding to copy
 *   installStudioFlowFixture()    — plant a scratch doc + PENDING_FLOW row so
 *                                   a real Flow has something to match
 *   removeStudioFlowFixtures()    — take them back out, docs included
 *   runStudioReturnCanary()       — end-to-end test of this file with the
 *                                   Flow and Gemini both stubbed, including
 *                                   the groundedness gate below
 */

// STUDIO_RETURN column indices. A new tab, so these were safe to define
// here originally. No longer true in one direction — processInferenceQueue()
// (3_Queue_Processor.gs) now reads this sheet too, via
// _srGetHarvestedPayloadText_ below, as the race-free source of a row's
// payload text. Everything else about this sheet (writing return rows,
// harvesting them) is still owned entirely by this file.
const SR_COLS = {
  RETURNED_AT:    0,
  PAYLOAD_UID:    1,
  PAYLOAD_TYPE:   2,
  PRIMARY_JSON:   3, // Curator output, or Classification output
  AUDITOR_JSON:   4, // optional; Curator flow only
  HARVEST_STATUS: 5,
  ATTEMPTS:       6,
  ERROR:          7,
};

const SR_SHEET = 'STUDIO_RETURN';
const SR_DOC_WRITTEN_PROP = 'KOS_STUDIO_DOC_WRITTEN';
const SR_MAX_ATTEMPTS = 3;
const SR_PRUNE_AFTER_DAYS = 7;
const SR_FIXTURE_UID_PREFIX = 'FIXTURE-SR-';

// Payload types whose output is a merged Curator (+ optional Auditor)
// object. Anything else is treated as the Classification contract, which
// differs in two ways that are NOT interchangeable — see _srApplyReturn_.
const SR_CURATOR_TYPES = ['SESSION_LOG', 'EXTERNAL_DATA', 'COG_EXHAUST', 'COG_STIMULUS'];

// ================================================================
// HARVEST — TIME-DRIVEN ENTRY POINT
// ================================================================

/**
 * Applies every unharvested STUDIO_RETURN row: overwrite the source doc
 * with the model's output, then mark the STAGING_PIPELINE row
 * FLOW_COMPLETE. Installed on a 5-minute trigger.
 *
 * FIX (process-hardening sprint, Phase 1c): this had no LockService guard
 * at all — unlike sensor1_scanInboundSessions()/runMatrixTurnstile(),
 * which both do — so an overlapping run (this one ever taking longer than
 * its own 5-minute trigger interval) could double-process the same
 * STUDIO_RETURN row. Narrow risk in practice, closed while already deep in
 * this file for an unrelated reason, same pattern those two already use.
 */
function harvestStudioReturns() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    console.log('[StudioReturn] Could not acquire lock — another run is active. Skipping.');
    return { applied: 0, skipped: 0, failed: 0, attention: 0, suspectFabrication: 0, pruned: 0 };
  }
  try {
    const result = { applied: 0, skipped: 0, failed: 0, attention: 0, suspectFabrication: 0, pruned: 0 };

    const ss = _getSystemAsset(CFG.INDEX_NAME, 'INDEX_ID', false);
    const sheet = _getOrCreateSheet(ss, SR_SHEET);
    const lastRow = sheet.getLastRow();
    if (lastRow <= 1) return result;

    const width = Object.keys(SR_COLS).length;
    const data = sheet.getRange(2, 1, lastRow - 1, width).getValues();
    const staging = _getOrCreateSheet(ss, CFG.STAGING_SHEET);

    for (let i = 0; i < data.length; i++) {
      const row = data[i];
      const sheetRow = i + 2;
      const status = String(row[SR_COLS.HARVEST_STATUS] || '').trim();
      if (status === 'HARVESTED' || status === 'NEEDS_ATTENTION' || status === 'FAILED' ||
          status === 'SUSPECT_FABRICATION') {
        result.skipped++;
        continue;
      }

      const uid = String(row[SR_COLS.PAYLOAD_UID] || '').trim();
      if (!uid) {
        _srMarkReturnRow_(sheet, sheetRow, 'FAILED', 'No Payload_UID', SR_MAX_ATTEMPTS);
        result.failed++;
        continue;
      }

      const outcome = _srApplyReturn_(staging, uid, row);
      const attempts = Number(row[SR_COLS.ATTEMPTS] || 0) + 1;

      if (outcome.ok) {
        _srMarkReturnRow_(sheet, sheetRow, 'HARVESTED', '', attempts);
        _srClearDocWritten_(uid);
        result.applied++;
        console.log('[StudioReturn] ' + uid + ' applied — staging row FLOW_COMPLETE');
        continue;
      }

      if (outcome.needsAttention) {
        // Doc written, staging row unreachable, and the breadcrumb could not
        // carry us through either. This is the one state a retry cannot fix
        // blindly, so it stops here rather than looping.
        _srMarkReturnRow_(sheet, sheetRow, 'NEEDS_ATTENTION', outcome.error, attempts);
        result.attention++;
        _reportError('harvestStudioReturns',
          new Error('Payload ' + uid + ' needs attention: ' + outcome.error), null);
        continue;
      }

      if (outcome.suspectFabrication) {
        // The doc was never touched — the whole point of running the
        // groundedness gate BEFORE the overwrite. No retry loop: a Flow
        // that isn't actually reading its source document won't fix itself
        // on attempt 2, so there's no reason to wait for SR_MAX_ATTEMPTS
        // before surfacing it.
        _srMarkReturnRow_(sheet, sheetRow, 'SUSPECT_FABRICATION', outcome.error, attempts);
        result.suspectFabrication++;
        _reportError('harvestStudioReturns',
          new Error('Payload ' + uid + ' SUSPECT_FABRICATION: ' + outcome.error), null);
        continue;
      }

      if (outcome.unretryable) {
        // FIX (incident diagnosis #3, "downstream" half, closed): a JSON
        // parse failure here is exactly as unrecoverable as
        // SUSPECT_FABRICATION above, for the same reason — this function
        // re-parses the ALREADY-STORED return text on every attempt, it
        // never asks Studio to run again (see this file's header). Three
        // retries on identical text fail identically three times by
        // construction. The staging row used to sit occupying the one
        // Turnstile concurrency slot for up to
        // TURNSTILE_STUCK_THRESHOLD × TURNSTILE_STALE_MINS ≈ 90 minutes
        // waiting on a staleness guard that was never going to fix THIS
        // failure — reused the FAILED status (not a new one) since, unlike
        // SUSPECT_FABRICATION, this is a single bad attempt with no
        // recurring-flow-config angle that needs different pruning
        // treatment; see _srPruneHarvested_()'s own header.
        _srMarkReturnRow_(sheet, sheetRow, 'FAILED', outcome.error, attempts);
        result.failed++;
        // The staging row is known dead too: the answer Studio gave for this
        // release can't be used, and waiting out TURNSTILE_STALE_MINS cost
        // the queue 30 minutes for each one (observed: Gemini answering with
        // follow-up questions instead of JSON). Expiring the release lets
        // the Turnstile's next pass treat it as stale at once. The Turnstile
        // still makes the call, with its own counting, deprioritizing and
        // terminal-status rules; the doc was never touched.
        const expired = _srExpireRelease_(staging, uid);
        _reportError('harvestStudioReturns',
          new Error('Payload ' + uid + ' unretryable (' + outcome.error + ') — not waiting for ' +
            'SR_MAX_ATTEMPTS, a retry re-parses the same stored text.' +
            (expired ? ' Release expired so the Turnstile recycles the row on its next pass.' : '')), null);
        continue;
      }

      if (attempts >= SR_MAX_ATTEMPTS) {
        // Give up on the RETURN row only. The staging row is deliberately
        // left alone — the staleness guard owns retrying the inference, and
        // that separation is what keeps this file from fighting the Turnstile.
        _srMarkReturnRow_(sheet, sheetRow, 'FAILED', outcome.error, attempts);
        result.failed++;
        _reportError('harvestStudioReturns',
          new Error('Payload ' + uid + ' failed after ' + attempts + ' attempt(s): ' + outcome.error +
            '. Staging row untouched for the staleness guard.'), null);
        continue;
      }

      _srMarkReturnRow_(sheet, sheetRow, '', outcome.error, attempts);
      result.failed++;
      console.warn('[StudioReturn] ' + uid + ' attempt ' + attempts + ' failed: ' + outcome.error);
    }

    result.pruned = _srPruneHarvested_(sheet) + _srPruneResolvedSuspectFabrication_(sheet, staging);
    console.log('[StudioReturn] harvest: ' + JSON.stringify(result));
    return result;
  } finally {
    lock.releaseLock();
  }
}

/**
 * Applies one return row. Returns {ok} or {ok:false, error, needsAttention}.
 * Writes nothing at all on a recoverable failure — see the file header's
 * failure philosophy.
 */
function _srApplyReturn_(staging, uid, row) {
  const payloadType = String(row[SR_COLS.PAYLOAD_TYPE] || '').trim();
  const primary = String(row[SR_COLS.PRIMARY_JSON] || '');
  const auditor = String(row[SR_COLS.AUDITOR_JSON] || '');

  const found = _srFindStagingRow_(staging, uid);
  if (!found) return { ok: false, error: 'No STAGING_PIPELINE row for Payload_UID ' + uid };

  // A duplicate return. Reachable for real: the staleness guard can reset a
  // row whose return is still queued, the Turnstile re-releases it, and a
  // second Flow run returns later. Consuming it is correct — the row is
  // already done — and silently re-writing the doc would clobber a good
  // result with an older one.
  if (found.status === 'FLOW_COMPLETE') {
    return { ok: true, duplicate: true };
  }

  const alreadyWritten = _srIsDocWritten_(uid);
  if (!alreadyWritten) {
    const prepared = _srPrepareDocText_(payloadType, primary, auditor);
    if (!prepared.ok) return { ok: false, error: prepared.error, unretryable: prepared.unretryable };

    // Groundedness gate — Curator types only (SR_CURATOR_TYPES). The
    // classification contract has no narrative text of its own to compare
    // (see _srCheckGroundedness_), so it would only ever produce false
    // positives there.
    if (SR_CURATOR_TYPES.indexOf(payloadType) !== -1) {
      const ground = _srCheckGroundedness_(found.fileId, prepared.text);
      if (!ground.grounded) return { ok: false, suspectFabrication: true, error: ground.reason };
    }

    try {
      _srOverwriteDocBody_(found.fileId, prepared.text);
    } catch (e) {
      // Nothing written, nothing marked — cleanly retryable.
      return { ok: false, error: 'DOC_WRITE_FAILED: ' + e.message };
    }
    // Breadcrumb BEFORE the staging mark, so a crash in between is
    // recoverable rather than the unretryable state described in the header.
    _srMarkDocWritten_(uid);
  }

  try {
    staging.getRange(found.sheetRow, CFG.STAGING_COLS.STATUS + 1).setValue('FLOW_COMPLETE');
    SpreadsheetApp.flush();
  } catch (e) {
    return {
      ok: false,
      needsAttention: true,
      error: 'STAGING_MARK_FAILED_AFTER_DOC_WRITE: ' + e.message +
        ' — the doc body is already the model output, so the original source text is gone. ' +
        'Do NOT let this row be re-inferred; set its Status to FLOW_COMPLETE by hand.',
    };
  }

  return { ok: true, docWasAlreadyWritten: alreadyWritten };
}

/**
 * Builds the exact text to write to the doc. The two contracts differ in
 * ways that look cosmetic and are not — both are carried over verbatim from
 * the custom steps they replace.
 *
 * FIX (incident diagnosis #3, "upstream" half): every *_JSON_PARSE_FAILED
 * error below now falls back to _srExtractJsonLoose_() before giving up —
 * real observed failures were the model returning a persona-styled
 * narrative report ("[🧹 THE CURATOR..." — a formatted write-up, not the
 * raw JSON the contract requires) with a valid JSON payload still present
 * somewhere inside it. See that function's own header for exactly what
 * this can and can't recover.
 *
 * Every failure this function returns is also tagged `unretryable: true` —
 * see harvestStudioReturns()'s own header for why: these are deterministic
 * given the SAME stored text a retry re-parses, not a fresh inference, so
 * "wait and try again" was never going to help (diagnosis #3, "downstream"
 * half).
 */
function _srPrepareDocText_(payloadType, primary, auditor) {
  if (String(primary).trim() === '') return { ok: false, error: 'Empty model output', unretryable: true };

  const isCurator = SR_CURATOR_TYPES.indexOf(payloadType) !== -1;

  if (!isCurator) {
    // CLASSIFICATION CONTRACT (archive/2026-27-Q1/kos-personal/archive/studio-steps/WriteClassificationOutputStep.gs). Two rules:
    //   1. The ORIGINAL, unstripped text is what gets written — the fence is
    //      stripped only for the copy being validated. Re-serializing risks
    //      subtly reformatting floats or key order differently from what the
    //      model produced, and there is nothing to merge here, so there is no
    //      reason to reconstruct it at all. This rule assumes the model's
    //      output IS the contract's JSON, just fenced — it does NOT hold once
    //      _srExtractJsonLoose_() below has to recover a payload from inside
    //      a narrative wrapper, since the original text then also contains
    //      prose the doc must not receive; that path re-serializes instead.
    //   2. The parsed result must be an Array, or nothing is written.
    const stripped = _srStripJsonFence_(primary);
    let parsed;
    let recoveredFromNarrative = false;
    try {
      parsed = JSON.parse(stripped);
    } catch (e) {
      parsed = _srExtractJsonLoose_(stripped, 'array');
      if (parsed === null) return { ok: false, error: 'CLASSIFICATION_JSON_PARSE_FAILED: ' + e.message, unretryable: true };
      recoveredFromNarrative = true;
    }
    if (!Array.isArray(parsed)) return { ok: false, error: 'CLASSIFICATION_JSON_NOT_ARRAY', unretryable: true };
    return { ok: true, text: recoveredFromNarrative ? JSON.stringify(parsed) : primary };
  }

  // CURATOR CONTRACT (archive/2026-27-Q1/kos-personal/archive/studio-steps/WriteCuratorOutputStep.gs). Here the output IS
  // reconstructed, because the Auditor pass has to be merged in — so
  // whether curatorParsed came from a direct parse or the narrative-
  // recovery fallback, the final JSON.stringify() below already discards
  // any surrounding prose either way. No rule-1-style distinction needed
  // here, unlike the classification branch above.
  let curatorParsed;
  const curatorText = _srUnwrapStudioLinks_(_srStripJsonFence_(primary));
  try {
    curatorParsed = _srParseJson_(curatorText);
  } catch (e) {
    curatorParsed = _srExtractJsonLoose_(curatorText, 'object');
    if (curatorParsed === null) return { ok: false, error: 'CURATOR_JSON_PARSE_FAILED: ' + e.message, unretryable: true };
  }

  _srNormalizeCuratorPayload_(curatorParsed);

  if (String(auditor).trim() !== '') {
    let auditorParsed;
    const auditorText = _srUnwrapStudioLinks_(_srStripJsonFence_(auditor));
    try {
      auditorParsed = _srParseJson_(auditorText);
    } catch (e) {
      auditorParsed = _srExtractJsonLoose_(auditorText, 'object');
      if (auditorParsed === null) {
        // A malformed Auditor pass is a FULL failure, not a reason to drop
        // the audit and write an un-audited result. CURATOR_PROMPT.md's
        // rule against a fabricated sign-off implies a broken one must not
        // be papered over either.
        return { ok: false, error: 'AUDITOR_JSON_PARSE_FAILED: ' + e.message, unretryable: true };
      }
    }
    // CURATOR_PROMPT.md Rule 8 / Section 4: a single top-level key holding
    // the Auditor output verbatim — never a second JSON object appended
    // after the Curator's own.
    curatorParsed.auditor_sign_off = auditorParsed;
  }

  return { ok: true, text: JSON.stringify(curatorParsed) };
}

// CURATOR_PROMPT.md Rules 1 and 2, enforced on the harvest side. On real
// sessions the Curator has copied the RTP Curator JSON block the transcript
// itself ends with (schema_version 5.0, build_state, numeric vector_weights,
// no alignment_observations). Those numbers are made up: theme scores come
// only from a VECTOR_CLASSIFY row, so the intake never sees one. A
// missing alignment_observations gets the empty skeleton, which reads as
// "no evidence this session" (all deltas 0.0).
//
// This does NOT change the audit verdict. The Auditor ran in Studio on the
// Curator's raw output, and its sign-off is merged below unchanged, so a
// FAILED audit is still rejected by _isAuditFailure_ and still uses a retry.
function _srNormalizeCuratorPayload_(pd) {
  if (!pd || typeof pd !== 'object' || Array.isArray(pd)) return pd;
  pd.vector_weights = null;
  if (!pd.alignment_observations || typeof pd.alignment_observations !== 'object') {
    pd.alignment_observations = {
      admin_ghost_signal: null,
      relational_signal: null,
      necessary_struggle_signal: null,
      prime_directive_signal: null,
      temporal_signal: null,
      confidence_deltas: {
        admin_ghost: 0,
        relational_targets: 0,
        necessary_struggle: 0,
        prime_directive: 0,
        temporal_constraints: 0,
      },
    };
  }
  return pd;
}

/**
 * Drops a STUDIO_ACTIVE row's release time, so 10_Turnstile.gs's next pass
 * sees it as stale and resets it. Returns true when there was one to drop.
 */
function _srExpireRelease_(staging, uid) {
  const found = _srFindStagingRow_(staging, uid);
  if (!found || found.status !== 'STUDIO_ACTIVE') return false;
  const released = _readReleaseMap();
  if (!Object.prototype.hasOwnProperty.call(released, uid)) return false;
  delete released[uid];
  _writeReleaseMap(released);
  return true;
}

// Fallback for the *_JSON_PARSE_FAILED cases above: the model returned a
// persona-styled narrative report instead of raw JSON, with a valid JSON
// payload still embedded somewhere inside it (real observed failures all
// started "[🧹 THE CUR..." — a formatted write-up, not a parse-breaking
// typo). Finds the first `{`/`[` and the LAST matching `}`/`]` in the text
// and tries parsing just that slice.
//
// A BOUNDED HEURISTIC, NOT A JSON-IN-PROSE PARSER — tried only as a
// fallback after a direct parse already failed, never in place of one.
// It can be fooled by a stray closing bracket inside the narrative
// wrapper itself (e.g. prose that happens to contain a literal "}"
// after the real JSON ends) — that would grab too much text and fail to
// parse, which just falls through to the original *_JSON_PARSE_FAILED
// error exactly as before this fix existed. It cannot silently produce a
// WRONG result: JSON.parse() either accepts the sliced substring as
// exactly what it claims to be, or this returns null and the caller's
// original failure stands.
function _srExtractJsonLoose_(text, kind) {
  const open = kind === 'array' ? '[' : '{';
  const close = kind === 'array' ? ']' : '}';
  const start = text.indexOf(open);
  const end = text.lastIndexOf(close);
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return _srParseJson_(text.slice(start, end + 1));
  } catch (e) {
    return null;
  }
}

// JSON.parse, plus one repair models need often: \' is not a JSON escape,
// and an Auditor writing "Auditor\'s threshold" lost a whole sign-off to
// AUDITOR_JSON_PARSE_FAILED. Only tried after a plain parse fails, and the
// first error is the one thrown, so a real problem reads the same as before.
function _srParseJson_(text) {
  try {
    return JSON.parse(text);
  } catch (e) {
    if (text.indexOf("\\'") === -1) throw e;
    try {
      return JSON.parse(text.replace(/\\'/g, "'"));
    } catch (e2) {
      throw e;
    }
  }
}

// Workspace Studio rewrites anything that looks like a web address into a
// Google redirect link when it fills a variable: "smart_drop_zone.gs"
// becomes https://www.google.com/url?q=https://smart_drop_zone.gs&sa=E&source=workflows,
// and a value that passes through two steps is wrapped twice, the inner
// link URL-encoded. Each one is replaced with what it wraps, so the doc and
// the ledgers say smart_drop_zone.gs. The https:// Studio added is dropped
// only when what's left can't be a real host (it has an underscore, or ends
// in a code-file extension); a real link keeps its scheme.
const SR_STUDIO_LINK_RE = /https?:\/\/www\.google\.com\/url\?q=([^&\s"\\]+)&sa=E&source=workflows/g;
const SR_FILE_EXT_RE = /\.(gs|md|js|ts|py|json|html|css|sh|txt|csv|ya?ml)$/i;

function _srUnwrapStudioLinks_(text) {
  let out = String(text == null ? '' : text);
  for (let pass = 0; pass < 5; pass++) {
    const next = out.replace(SR_STUDIO_LINK_RE, function (link, q) {
      let target;
      try {
        target = decodeURIComponent(q);
      } catch (e) {
        return link;
      }
      if (/["\\]/.test(target)) return link;
      const bare = /^https?:\/\/([^\/\s?#]+)$/.exec(target);
      if (bare && (bare[1].indexOf('_') !== -1 || SR_FILE_EXT_RE.test(bare[1]))) return bare[1];
      return target;
    });
    if (next === out) break;
    out = next;
  }
  return out;
}

// ================================================================
// HELPERS
// ================================================================

// Gemini routinely wraps JSON in a ```json ... ``` markdown fence even when
// asked for raw JSON, so a perfectly well-formed response would otherwise
// fail parsing for a formatting reason unrelated to its content. Same
// treatment cas-ccps/scripts/25_WarmUpWriter.js applies before its own
// JSON.parse.
function _srStripJsonFence_(text) {
  let t = String(text == null ? '' : text).trim();
  if (t.indexOf('```') !== 0) return t;
  t = t.replace(/^```[A-Za-z0-9_-]*\s*/, '');
  const close = t.lastIndexOf('```');
  if (close !== -1) t = t.substring(0, close);
  return t.trim();
}

// Single-key match on Payload_UID is genuinely safe here, unlike cas-ccps's
// Ledger/ConfigID situation: the spec documents Payload_UID as "Unique
// identifier for this chunk," not a key shared across rows. Scans by UID
// rather than trusting a trigger-row reference, matching the spec's own
// Step 7 sample — by this point several steps have run and a row index may
// no longer mean what it did.
function _srFindStagingRow_(staging, uid) {
  const lastRow = staging.getLastRow();
  if (lastRow <= 1) return null;
  const SC = CFG.STAGING_COLS;
  const data = staging.getRange(2, 1, lastRow - 1, 7).getValues();
  for (let i = 0; i < data.length; i++) {
    if (String(data[i][SC.PAYLOAD_UID]).trim() === uid) {
      return {
        sheetRow: i + 2,
        status: String(data[i][SC.STATUS]).trim(),
        fileId: String(data[i][SC.FILE_ID]).trim(),
        payloadType: String(data[i][SC.PAYLOAD_TYPE]).trim(),
      };
    }
  }
  return null;
}

/**
 * Finds the STUDIO_RETURN row for a given Payload_UID and reconstructs the
 * exact payload text processInferenceQueue() should parse for it — the same
 * text _srApplyReturn_ built (or would build) for that row's own doc write,
 * via the same _srPrepareDocText_ contract logic (Curator-merge or
 * Classification-array), so the two can never drift apart.
 *
 * WHY THIS EXISTS (found verifying the rebuilt kos-personal Studio
 * integration): a Payload_UID's File_ID is not exclusive to that UID — two
 * different Payload_Type rows for the same session deliberately share one
 * File_ID (see installStudioFlowFixture()'s header above), and
 * _srOverwriteDocBody_ replaces that doc's ENTIRE body on every harvest. If
 * processInferenceQueue() re-reads the doc instead, and the companion row's
 * return gets harvested later, it silently reads the companion's payload
 * instead of its own. STUDIO_RETURN's own row is keyed by Payload_UID and
 * is never overwritten by a different UID's harvest — reading from there is
 * race-free regardless of what has happened to the shared doc since.
 *
 * @param  {string} uid  The STAGING_PIPELINE row's own Payload_UID.
 * @returns {{ok:true, text:string}|{ok:false, error:string}}
 */
function _srGetHarvestedPayloadText_(uid) {
  const ss    = _getSystemAsset(CFG.INDEX_NAME, 'INDEX_ID', false);
  const sheet = _getOrCreateSheet(ss, SR_SHEET);
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return { ok: false, error: 'STUDIO_RETURN is empty' };

  const width = Object.keys(SR_COLS).length;
  const data  = sheet.getRange(2, 1, lastRow - 1, width).getValues();
  // A retried row has one return row per attempt, and the earlier ones are
  // the answers that were rejected. Take the newest HARVESTED row (the one
  // whose harvest set FLOW_COMPLETE), else the newest row at all. Taking the
  // first used to re-read the rejected answer on every retry.
  let pick = -1;
  for (let i = data.length - 1; i >= 0; i--) {
    if (String(data[i][SR_COLS.PAYLOAD_UID]).trim() !== uid) continue;
    if (pick === -1) pick = i;
    if (String(data[i][SR_COLS.HARVEST_STATUS] || '').trim() === 'HARVESTED') { pick = i; break; }
  }
  if (pick !== -1) {
    const payloadType = String(data[pick][SR_COLS.PAYLOAD_TYPE] || '').trim();
    const primary      = String(data[pick][SR_COLS.PRIMARY_JSON] || '');
    const auditor      = String(data[pick][SR_COLS.AUDITOR_JSON] || '');
    return _srPrepareDocText_(payloadType, primary, auditor);
  }
  return { ok: false, error: 'No STUDIO_RETURN row for Payload_UID ' + uid };
}

// DocumentApp rather than a native connector: body.clear() before
// setText() is the one guarantee "replace the whole body" needs and a
// native insert-text step is not documented as providing. Matches
// STUDIO_INTEGRATION_SPEC.md's own Step 6 sample.
function _srOverwriteDocBody_(fileId, text) {
  const doc = DocumentApp.openById(fileId);
  const body = doc.getBody();
  body.clear();
  body.setText(text);
  doc.saveAndClose();
}

// Transient state in PropertiesService, keyed by Payload_UID, pruned as it
// is consumed — the pattern 10_Turnstile.gs's release map established for
// exactly this reason (no new column on a 7-column sheet).
function _srReadDocWrittenMap_() {
  try {
    const raw = PropertiesService.getScriptProperties().getProperty(SR_DOC_WRITTEN_PROP);
    return raw ? JSON.parse(raw) : {};
  } catch (e) {
    console.warn('[StudioReturn] doc-written map corrupt — resetting. ' + e.message);
    return {};
  }
}

function _srSaveDocWrittenMap_(map) {
  PropertiesService.getScriptProperties().setProperty(SR_DOC_WRITTEN_PROP, JSON.stringify(map));
}

function _srIsDocWritten_(uid) {
  return !!_srReadDocWrittenMap_()[uid];
}

function _srMarkDocWritten_(uid) {
  const map = _srReadDocWrittenMap_();
  map[uid] = new Date().getTime();
  _srSaveDocWrittenMap_(map);
}

function _srClearDocWritten_(uid) {
  const map = _srReadDocWrittenMap_();
  if (map[uid]) { delete map[uid]; _srSaveDocWrittenMap_(map); }
}

function _srMarkReturnRow_(sheet, sheetRow, harvestStatus, error, attempts) {
  sheet.getRange(sheetRow, SR_COLS.HARVEST_STATUS + 1).setValue(harvestStatus);
  sheet.getRange(sheetRow, SR_COLS.ATTEMPTS + 1).setValue(attempts);
  sheet.getRange(sheetRow, SR_COLS.ERROR + 1).setValue(error || '');
}

// HARVESTED rows are kept as an audit trail rather than deleted on success,
// then pruned by age — the same trade STAGING_ARCHIVE already makes.
// NEEDS_ATTENTION and FAILED rows are never pruned: they are the ones a
// human still has to look at, and nothing else in this file ever revisits
// them. SUSPECT_FABRICATION is NOT in that group — see
// _srPruneResolvedSuspectFabrication_ below for why it gets different
// treatment.
function _srPruneHarvested_(sheet) {
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return 0;
  const width = Object.keys(SR_COLS).length;
  const data = sheet.getRange(2, 1, lastRow - 1, width).getValues();
  const cutoff = new Date().getTime() - (SR_PRUNE_AFTER_DAYS * 24 * 60 * 60 * 1000);
  let pruned = 0;
  for (let i = data.length - 1; i >= 0; i--) {
    if (String(data[i][SR_COLS.HARVEST_STATUS] || '').trim() !== 'HARVESTED') continue;
    const at = sheetTimestampMs_(data[i][SR_COLS.RETURNED_AT]); // the flow's text "Now." too (31)
    if (!at || isNaN(at) || at > cutoff) continue;
    sheet.deleteRow(i + 2);
    pruned++;
  }
  return pruned;
}

/**
 * Prunes SUSPECT_FABRICATION rows once they stop being an open item — i.e.
 * once the STAGING_PIPELINE row they belong to has moved past
 * STUDIO_ACTIVE, or no longer exists at all.
 *
 * WHY THIS IS SAFE, UNLIKE FAILED/NEEDS_ATTENTION STAYING FOREVER. Those
 * two are each about ONE bad attempt, and nothing else ever revisits them
 * — they stay as a standing "a human has not looked at this" flag.
 * SUSPECT_FABRICATION is different in kind: the SAME broken Flow
 * configuration re-fires it every staleness cycle for as long as the
 * payload keeps cycling, and it is 10_Turnstile.gs's own STUDIO_TIMEOUT
 * escalation (CFG.TURNSTILE_STUCK_THRESHOLD resets) — not this row — that
 * actually surfaces the problem for human review, with its own alert. So
 * once the staging row has EITHER reached that terminal STUDIO_TIMEOUT
 * (already alerted) OR simply succeeded on a later attempt
 * (FLOW_COMPLETE), the older flagged rows for that UID are history, not an
 * open item — keeping them forever would just be clutter from a bounded,
 * self-resolving failure mode. A staging row that has vanished entirely
 * (archived or removed elsewhere) is treated the same way: there is
 * nothing left to investigate it against.
 *
 * A row whose STAGING_PIPELINE status is STILL STUDIO_ACTIVE is left
 * alone — that payload hasn't resolved yet, and its SUSPECT_FABRICATION
 * history may be the only evidence of why it keeps failing.
 */
function _srPruneResolvedSuspectFabrication_(sheet, staging) {
  const stagingStatuses = {};
  const sLast = staging.getLastRow();
  if (sLast > 1) {
    const SC = CFG.STAGING_COLS;
    staging.getRange(2, 1, sLast - 1, 7).getValues().forEach(function (r) {
      const uid = String(r[SC.PAYLOAD_UID]).trim();
      if (uid) stagingStatuses[uid] = String(r[SC.STATUS]).trim();
    });
  }

  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return 0;
  const width = Object.keys(SR_COLS).length;
  const data = sheet.getRange(2, 1, lastRow - 1, width).getValues();
  let pruned = 0;
  for (let i = data.length - 1; i >= 0; i--) {
    if (String(data[i][SR_COLS.HARVEST_STATUS] || '').trim() !== 'SUSPECT_FABRICATION') continue;
    const uid = String(data[i][SR_COLS.PAYLOAD_UID] || '').trim();
    const stagingStatus = stagingStatuses[uid]; // undefined means the staging row is gone entirely
    const resolved = stagingStatus === 'FLOW_COMPLETE' || stagingStatus === 'STUDIO_TIMEOUT' ||
      stagingStatus === undefined;
    if (!resolved) continue;
    console.log('[StudioReturn] pruning resolved SUSPECT_FABRICATION row for ' + uid +
      ' (staging is now ' + (stagingStatus || 'gone') + ')');
    sheet.deleteRow(i + 2);
    pruned++;
  }
  return pruned;
}

// ================================================================
// GROUNDEDNESS GATE
// ================================================================
//
// WHY THIS EXISTS. Round 17's first real Curator build (HISTORY.md) hit a
// run where Gemini's log said outright it proceeded without ever reading
// the source document ("Workspace sources is turned off... Request was
// sent without file references from variables") and still returned
// well-formed, schema-valid JSON — a generic, plausible-sounding summary
// bearing no relation to the real content. Had that reached this file, it
// would have overwritten the real source document permanently, and every
// check that existed before this one (a green "Run Completed" banner,
// checkStudioFlowBinding()'s column-placement probe) would have called it
// a pass. This is the one thing available to check for real, automatically,
// at this point in the pipeline: the source document has NOT been
// overwritten yet (see the file header — the Flow's last step never
// touches it), so it is still here to compare against.
//
// A flagged row does not stay in STUDIO_RETURN forever the way
// FAILED/NEEDS_ATTENTION do — see _srPruneResolvedSuspectFabrication_
// below: once the payload's STAGING_PIPELINE row resolves (a later
// attempt reaches FLOW_COMPLETE, or Turnstile's own staleness escalation
// reaches the terminal STUDIO_TIMEOUT and has already alerted), the older
// flagged rows for that UID are pruned as history rather than kept as
// clutter from what is, by then, a resolved problem.

// Below this length, a source document has no real "distinguishing"
// vocabulary to check against at all — every fixture/canary scratch doc in
// this file is far short of this, deliberately, so the gate never fires
// against them. Real session logs run up to CFG.MAX_CHUNK_SIZE (25,000
// characters by default) — this floor only ever engages on real content.
const SR_GROUNDEDNESS_MIN_CHARS = 500;
// GENERATED from shared/flow-harness/plausibility-phrases.json.
const SR_GROUNDEDNESS_MAX_CANDIDATES = 40;

// GENERATED from shared/flow-harness/plausibility-phrases.json — do not
// hand-edit; run `node tools/flow-harness-sync/sync-plausibility-phrases.js`.
// Common English words that say nothing about whether a document was read:
// left in, almost any generic prose would "match" almost any document.
const SR_GROUNDEDNESS_STOPWORDS = {
  actually: 1, additional: 1, although: 1, another: 1, basically: 1, because: 1,
  between: 1, content: 1, context: 1, covered: 1, covering: 1, definition: 1,
  different: 1, discuss: 1, discussed: 1, discussion: 1, document: 1, eventually: 1,
  everything: 1, follow: 1, following: 1, follows: 1, general: 1, generally: 1,
  however: 1, important: 1, involved: 1, milestone: 1, operator: 1, overall: 1,
  process: 1, produce: 1, produced: 1, project: 1, regarding: 1, session: 1,
  should: 1, something: 1, specific: 1, student: 1, summary: 1, system: 1,
  teacher: 1, therefore: 1, through: 1, various: 1, without: 1, working: 1,
};

// GENERATED from shared/flow-harness/plausibility-phrases.json — see
// above. The model saying it couldn't read its own input, not someone else's.
const SR_NON_ACCESS_PATTERNS = [
  /(?:\b(?:i|we|(?:gemini|(?:the|this)\s+(?:ai(?:\s+assistant)?|model|evaluator|grader|reviewer|assistant|summary)))(?:['’](?:m|ve|re))?(?:,[^,.\n]{0,40},)?(?:\s+(?:am|was|were|are|have|had|been|currently|still|also|simply|unfortunately|therefore|actually|just))*\s+|(?:^|[.!?:;"“({\[*]|--|—|\\n)[^\S\n]*(?:(?:sorry|unfortunately|note)[,:][^\S\n]*)?|\b(?:with|given)\s+)(cannot\s+access|can['’]t\s+access|could\s+not\s+open|couldn['’]t\s+open|unable\s+to\s+(?:access|open|view)|(?:do\s+not|don['’]t)\s+have\s+access|no\s+access\s+to)(?:(?:\s+(?!my\b|for\b|on\b|in\b|at\b|with\b|about\b|because\b|so\b|and\b|but\b|when\b|if\b|from\b)[\w'’-]+){0,6}?\s+\.?(?:documents?|docs?|(?:google\s+)?drive|folder|files?|(?:pdf|pptx|docx)s?|report|sample|logo|curriculum|attachments?|links?|submissions?|responses?|answers?|text|work|writing|essay|draft|paper|reflection|transcripts?|slides?|slide[^\S\n]?deck|deck|slideshow|presentation|poster|flyer|video|recording|images?|photo|screenshot|spreadsheet|plan|pitch|contents?|lesson|reading|rubric|log|notes|(?:source\s+|session\s+|reference\s+|referenced\s+|provided\s+)?materials?|what\s+(?:you|the\s+student)\s+(?:wrote|submitted))\b|(?:\s+to)?[^\S\n]?(?:it|them|this|that)?(?=[.,;!?)"”]|$|\s+so\b|\s+but\b|\s+and\b))/im,
  /(?:^|[.:;][^\S\n]*)(?:the\s+)?(?:file|document|doc|attachment|link|pdf)s?\s+(could\s+not\s+open)(?=[.,;]|$)/im,
  /\bi\s+(do\s+not\s+have|don['’]t\s+have)\s+(?:the\s+(?:ability|capability)\s+to\s+(?:access|open|view|read|see)|(?:enough\s+of\s+)?(?:the|your|this|that|any|its|(?:today|yesterday)['’]s)(?:\s+student(?:['’]s)?)?(?:\s+(?:actual|original|full|source|session|work|rest\s+of\s+the|submitted|attached|referenced|requested|written|marketing|uploaded))?\s+(?:documents?|docs?|(?:google\s+)?drive|folder|files?|(?:pdf|pptx|docx)s?|report|sample|logo|curriculum|attachments?|links?|submissions?|responses?|answers?|text|work|writing|essay|draft|paper|reflection|transcripts?|slides?|slide[^\S\n]?deck|deck|slideshow|presentation|poster|flyer|video|recording|images?|photo|screenshot|spreadsheet|plan|pitch|contents?|lesson|reading|rubric|log|notes|(?:source\s+|session\s+|reference\s+|referenced\s+|provided\s+)?materials?|what\s+(?:you|the\s+student)\s+(?:wrote|submitted))\b)/im,
  /\b(?:i|we|(?:gemini|(?:the|this)\s+(?:ai(?:\s+assistant)?|model|evaluator|grader|reviewer|assistant|summary)))(?:['’](?:m|ve|re))?(?:,[^,.\n]{0,40},)?(?:\s+(?:am|was|were|are|have|had|been|currently|still|also|simply|unfortunately|therefore|actually|just))*\s+(insufficient\s+context|not\s+enough\s+context|(?:do\s+not|don['’]t)\s+have\s+(?:enough|sufficient)\s+context)\s+to\s+(?:(?:properly|accurately|fully|meaningfully)\s+)?(?:evaluate|assess|grade|score|review|answer|respond|generate|write|draft|summarize)/im,
  /(insufficient\s+(?:context|information)|not\s+enough\s+(?:context|information))\s+(?:about\s+what\s+(?:you|the\s+student)\s+(?:actually\s+)?(?:submitted|wrote)|for\s+(?:me|us)\s+to\s+(?:evaluate|assess|grade|score|judge|summarize|review|write|answer|generate)\b|(?:for\s+(?:me|us|an?\s+\w+)\s+)?to\s+(?:(?:properly|accurately|fully|fairly)\s+)?(?:evaluate|assess|grade|score|judge|summarize|review)\s+(?:the\s+(?:student|work|submission|response|document|session)\b|it\b|this(?=\s+(?:session|submission|response|work|document|fairly|properly|accurately|fully)\b|[.,;:])))/im,
  /(?:\b(?:i|we|(?:gemini|(?:the|this)\s+(?:ai(?:\s+assistant)?|model|evaluator|grader|reviewer|assistant|summary)))(?:['’](?:m|ve|re))?(?:,[^,.\n]{0,40},)?(?:\s+(?:am|was|were|are|have|had|been|currently|still|also|simply|unfortunately|therefore|actually|just))*\s+|(?:^|[.!?:;"“({\[*]|--|—|\\n)[^\S\n]*(?:(?:sorry|unfortunately|note)[,:][^\S\n]*)?)(insufficient\s+information|not\s+enough\s+information|(?:do\s+not|don['’]t)\s+have\s+(?:enough|sufficient)\s+information)\s+to\s+(?:generate|draft|summarize|respond)\b/im,
  /(?<!\b(?:when|if|where|unless|whether)\s+)(?:the|your|this|that|any|its|(?:today|yesterday)['’]s)(?:\s+student(?:['’]s)?)?(?:\s+(?:actual|original|full|source|session|work|rest\s+of\s+the|submitted|attached|referenced|requested|written|marketing|uploaded))?\s+(?:document|doc|file|submission|text|transcript|materials?|attachment|writing|work|response|draft|essay|analysis|log|lesson|slides?|pdf|recording|(?<=student['’]s\s+)answer|(?<=work\s+)sample)(?:\s+(?:text|content|itself))?\s+(was\s+not\s+(?:given|provided))/im,
  /\b(?:i|we|(?:gemini|(?:the|this)\s+(?:ai(?:\s+assistant)?|model|evaluator|grader|reviewer|assistant|summary)))\s+(was\s+not\s+(?:given|provided))(?:\s+with)?\s+(?:the|your|this|that|any|its|(?:today|yesterday)['’]s)(?:\s+student(?:['’]s)?)?(?:\s+(?:actual|original|full|source|session|work|rest\s+of\s+the|submitted|attached|referenced|requested|written|marketing|uploaded))?(?:\s+(?!for\b|on\b|in\b|at\b|to\b|about\b|because\b)[\w'’-]+){0,2}?\s+(?:documents?|docs?|(?:google\s+)?drive|folder|files?|(?:pdf|pptx|docx)s?|report|sample|logo|curriculum|attachments?|links?|submissions?|responses?|answers?|text|work|writing|essay|draft|paper|reflection|transcripts?|slides?|slide[^\S\n]?deck|deck|slideshow|presentation|poster|flyer|video|recording|images?|photo|screenshot|spreadsheet|plan|pitch|contents?|lesson|reading|rubric|log|notes|(?:source\s+|session\s+|reference\s+|referenced\s+|provided\s+)?materials?|what\s+(?:you|the\s+student)\s+(?:wrote|submitted))\b/im,
  /(?:\b(?:i|we|(?:gemini|(?:the|this)\s+(?:ai(?:\s+assistant)?|model|evaluator|grader|reviewer|assistant|summary)))(?:['’](?:m|ve|re))?(?:,[^,.\n]{0,40},)?(?:\s+(?:am|was|were|are|have|had|been|currently|still|also|simply|unfortunately|therefore|actually|just))*\s+|(?:^|[.!?:;"“({\[*]|--|—|\\n)[^\S\n]*(?:(?:sorry|unfortunately|note)[,:][^\S\n]*)?)(unable\s+to\s+generate)(?:\s+[\w'’-]+){0,4}?\s+(?:responses?|evaluation|feedback|summary|assessment|output|draft|answer|question|email|letter|warm-?up|analysis|review|this|it)\b/im,
  /(?:\b(?:i|we|evaluation|feedback|assessment|summary|analysis|review|score|rating)\b[^.!?\n]{0,80}|(?:^|[.!?:;"“({\[*]|--|—|\\n)[^\S\n]*(?:(?:sorry|unfortunately|note)[,:][^\S\n]*)?)(without\s+reading)\s+(?:the|your|this|that|any|its|(?:today|yesterday)['’]s)(?:\s+student(?:['’]s)?)?(?:\s+(?:actual|original|full|source|session|work|rest\s+of\s+the|submitted|attached|referenced|requested|written|marketing|uploaded))?\s+(?:documents?|docs?|files?|submission|response|transcript|work|draft|essay|pitch|plan)\b/im,
  /(workspace\s+sources)(?:\s+(?:is|are|was|were)\s+(?:turned\s+|switched\s+)?(?:off|disabled|unavailable|not)\b|(?<=\b(?:the|your)(?:\s+\w+)?\s+workspace\s+sources))/im,
  /((?:can['’]t\s+access|cannot\s+access|could\s+not\s+open|couldn['’]t\s+open|(?:do\s+not|don['’]t)\s+have(?!(?<=\b(?:you|fans|customers|buyers|sponsors|readers)(?:\s+(?:still|also|really|just|currently|clearly|yet))?\s+(?:do\s+not|don['’]t)\s+have)(?:\s+(?:a|an|the|your|any|enough|one|clear|final|strong|real|good|specific|exact))*\s+(?:price|cost|budget|total|number|reason|source|proof|example|benefit|call\s+to\s+action|slogan|tagline|title|headline|caption|hook|logo|sponsor|buyer|target\s+market|audience|goal|date|account|way\s+to|time\s+to|money)s?\b)|insufficient\s+(?:context|information)|no\s+access\s+to|not\s+enough\s+(?:context|information)|unable\s+to\s+(?:access|generate|open|view)|was\s+not\s+(?:given|provided)(?<!\b(?:sponsor|customer|buyer|reader|fan)\s+was\s+not\s+(?:given|provided))|without\s+reading))[^\n]{0,200}?\b(?:what\s+(?:i|we)\s+(?:received|got|was\s+given|were\s+given)|(?:came|come)\s+through(?<!(?:^|[.,;:!?]\s+|\b(?:and|but|so|because)\s+)your\s+(?:\w+\s+)?(?:voice|excitement|love|energy|personality|passion|enthusiasm|pride|humor)(?:\s+for\s+the\s+team)?(?:\s+(?:has|have|really|clearly))?\s+(?:came|come)\s+through)|(?:did\s+not|didn['’]t|failed\s+to|would\s+not|wouldn['’]t)\s+(?:load|come\s+through|render|attach)|missing\s+from\s+(?:the|this|your)\s+(?:prompt|request|message|input)|passed\s+in\b|on\s+my\s+end|in\s+front\s+of\s+me|broken\s+(?:icon|link|file)|(?:log-?in|sign-?in|permissions?)\s+(?:page|screen|prompt|error)|(?:file|document|attachment|submission|response|field|text|prompt|upload|pdf|transcript|log|link)\s+(?:was|is|appears|appeared|looks|came\s+back)(?:\s+to\s+be)?\s+(?:empty|blank|truncated|unreadable|cut\s+off)|(?:an?\s+)?(?:empty|blank|unreadable)\s+(?:file|document|attachment|page|submission)|appears?\s+to\s+be\s+(?:empty|blank|truncated|cut\s+off)|(?:is|was|as)\s+an?\s+(?:estimate|default|placeholder)|provisional|(?:general|generic)\s+(?:advice|feedback|terms|comments|guidance)|(?:only|just)\s+(?:speak|comment)\s+(?:broadly|generally|in\s+general))/im,
  /\b(?:what\s+(?:i|we)\s+(?:received|got|was\s+given|were\s+given)|(?:came|come)\s+through(?<!(?:^|[.,;:!?]\s+|\b(?:and|but|so|because)\s+)your\s+(?:\w+\s+)?(?:voice|excitement|love|energy|personality|passion|enthusiasm|pride|humor)(?:\s+for\s+the\s+team)?(?:\s+(?:has|have|really|clearly))?\s+(?:came|come)\s+through)|(?:did\s+not|didn['’]t|failed\s+to|would\s+not|wouldn['’]t)\s+(?:load|come\s+through|render|attach)|missing\s+from\s+(?:the|this|your)\s+(?:prompt|request|message|input)|passed\s+in\b|on\s+my\s+end|in\s+front\s+of\s+me|broken\s+(?:icon|link|file)|(?:log-?in|sign-?in|permissions?)\s+(?:page|screen|prompt|error)|(?:file|document|attachment|submission|response|field|text|prompt|upload|pdf|transcript|log|link)\s+(?:was|is|appears|appeared|looks|came\s+back)(?:\s+to\s+be)?\s+(?:empty|blank|truncated|unreadable|cut\s+off)|(?:an?\s+)?(?:empty|blank|unreadable)\s+(?:file|document|attachment|page|submission)|appears?\s+to\s+be\s+(?:empty|blank|truncated|cut\s+off)|(?:is|was|as)\s+an?\s+(?:estimate|default|placeholder)|provisional|(?:general|generic)\s+(?:advice|feedback|terms|comments|guidance)|(?:only|just)\s+(?:speak|comment)\s+(?:broadly|generally|in\s+general))[^\n]{0,200}?\b((?:can['’]t\s+access|cannot\s+access|could\s+not\s+open|couldn['’]t\s+open|(?:do\s+not|don['’]t)\s+have(?!(?<=\b(?:you|fans|customers|buyers|sponsors|readers)(?:\s+(?:still|also|really|just|currently|clearly|yet))?\s+(?:do\s+not|don['’]t)\s+have)(?:\s+(?:a|an|the|your|any|enough|one|clear|final|strong|real|good|specific|exact))*\s+(?:price|cost|budget|total|number|reason|source|proof|example|benefit|call\s+to\s+action|slogan|tagline|title|headline|caption|hook|logo|sponsor|buyer|target\s+market|audience|goal|date|account|way\s+to|time\s+to|money)s?\b)|insufficient\s+(?:context|information)|no\s+access\s+to|not\s+enough\s+(?:context|information)|unable\s+to\s+(?:access|generate|open|view)|was\s+not\s+(?:given|provided)(?<!\b(?:sponsor|customer|buyer|reader|fan)\s+was\s+not\s+(?:given|provided))|without\s+reading))/im,
];

// The phrase with which `text` says so, or undefined (24 asks too).
function srNonAccessHit_(text) {
  return SR_NON_ACCESS_PATTERNS.map(function (re) { return (re.exec(String(text)) || [])[1]; }).filter(Boolean)[0];
}

// Longest-unique-word-first: rare, specific terms (proper nouns, IDs, domain
// vocabulary) tend to run longer than common English filler, so this is a
// cheap proxy for "distinguishing" without any real NLP.
//
// Code identifiers (camelCase, snake_case) come last. A session that pastes
// code is full of them, and as the longest tokens they would fill all 40
// places with function names, while a faithful summary uses the session's
// prose words. A summary rarely repeats a function name; a model that never
// read the document doesn't share its prose words either, so prose words
// first keeps the gate.
// Identifiers still fill any places the prose leaves, so a source that is
// almost all code is still checked.
function _srDistinguishingWords_(text) {
  const seen = {};
  const prose = [];
  const code = [];
  const matches = String(text).match(/[A-Za-z0-9_]{6,}/g) || [];
  matches.forEach(function (tok) {
    const isCode = /[a-z][A-Z]/.test(tok) || tok.indexOf('_') !== -1;
    // Score a snake_case identifier's parts as words too, as the old
    // [a-z0-9] split did.
    const parts = isCode && tok.indexOf('_') !== -1
      ? [tok].concat(tok.split('_').filter(function (p) { return p.length >= 6; }))
      : [tok];
    parts.forEach(function (part, i) {
      const w = part.toLowerCase();
      if (w.length < 6 || seen[w] || SR_GROUNDEDNESS_STOPWORDS[w]) return;
      seen[w] = true;
      (isCode && i === 0 ? code : prose).push(w);
    });
  });
  const byLength = function (a, b) { return b.length - a.length; };
  prose.sort(byLength);
  code.sort(byLength);
  return prose.concat(code).slice(0, SR_GROUNDEDNESS_MAX_CANDIDATES);
}

/**
 * The groundedness gate. NOT a fact-checker — two cheap checks, neither a
 * real NLP model:
 *
 *   1. A phrase check (srNonAccessHit_) against the model's own output: did it say, in its own
 *      words, that it couldn't access something? This is the exact shape
 *      of Round 17's incident log ("Workspace sources is turned off...
 *      sent without file references") — cheaper and more direct than the
 *      vocabulary-overlap check below, and the only one of this gate's two
 *      checks that fires even on a very short, otherwise-passing output.
 *   2. Vocabulary-overlap: does the model's output contain even one of the
 *      source document's most distinguishing words? A model that actually
 *      read the document almost always echoes at least one specific term
 *      from it; one that never saw it essentially never does by chance.
 *
 * Together these catch "never read the document at all" (Round 17's
 * failure), not "read it and summarized it wrong" — this gate is not
 * trying to be more than that.
 *
 * The vocabulary-overlap half is deliberately permissive below
 * SR_GROUNDEDNESS_MIN_CHARS, so every fixture and canary scratch doc in
 * this file passes through ungated — the phrase check has no such floor
 * and always runs, since a self-reported non-access phrase is exactly as
 * meaningful in a short output as a long one.
 *
 * @returns {ok object} { grounded: true } or { grounded: false, reason }.
 */
function _srCheckGroundedness_(fileId, outputText) {
  const nonAccessHit = srNonAccessHit_(outputText);
  if (nonAccessHit) {
    return {
      grounded: false,
      reason: 'the model\'s own output contains a self-reported non-access phrase ("' +
        nonAccessHit + '") — the same shape as this project\'s own Round 17 incident, where ' +
        'Gemini proceeded without reading its source material and said so in its own text.',
    };
  }

  let sourceText;
  try {
    sourceText = DocumentApp.openById(fileId).getBody().getText();
  } catch (e) {
    // Can't read the source to compare — not this gate's problem to solve;
    // the overwrite attempt right after this call will surface its own
    // DOC_WRITE_FAILED if the doc is genuinely unreachable.
    return { grounded: true };
  }

  if (sourceText.length < SR_GROUNDEDNESS_MIN_CHARS) return { grounded: true };

  const candidates = _srDistinguishingWords_(sourceText);
  if (!candidates.length) return { grounded: true }; // nothing distinctive to check against

  const haystack = String(outputText).toLowerCase();
  const matched = candidates.some(function (w) { return haystack.indexOf(w) !== -1; });
  if (matched) return { grounded: true };

  return {
    grounded: false,
    reason: 'the model output shares none of the source document\'s ' + candidates.length +
      ' most distinguishing word(s) (e.g. ' + candidates.slice(0, 6).join(', ') + '). This is the ' +
      'exact shape of the Round 17 incident: Gemini proceeding without reading the document (look ' +
      'for a "Workspace sources is turned off" warning in the Flow\'s run log) and returning ' +
      'well-formed JSON unrelated to the real content. The source document has NOT been touched.',
  };
}

// ================================================================
// REPORTING, FIXTURES, CANARY
// ================================================================

/** Read-only. Safe to run against a live deployment at any time. */
function checkStudioReturns() { return runRecorded_("checkStudioReturns", checkStudioReturnsRecorded_, this, arguments); }
function checkStudioReturnsRecorded_() {
  const ss = _getSystemAsset(CFG.INDEX_NAME, 'INDEX_ID', false);
  const sheet = _getOrCreateSheet(ss, SR_SHEET);
  const report = { total: 0, unharvested: 0, harvested: 0, needsAttention: 0, failed: 0,
                   suspectFabrication: 0, fixtures: 0, rows: [] };
  const lastRow = sheet.getLastRow();

  if (lastRow > 1) {
    const width = Object.keys(SR_COLS).length;
    const data = sheet.getRange(2, 1, lastRow - 1, width).getValues();
    data.forEach(function (row) {
      const status = String(row[SR_COLS.HARVEST_STATUS] || '').trim() || 'UNHARVESTED';
      const uid = String(row[SR_COLS.PAYLOAD_UID] || '').trim();
      report.total++;
      if (status === 'HARVESTED') report.harvested++;
      else if (status === 'NEEDS_ATTENTION') report.needsAttention++;
      else if (status === 'FAILED') report.failed++;
      else if (status === 'SUSPECT_FABRICATION') report.suspectFabrication++;
      else report.unharvested++;
      if (uid.indexOf(SR_FIXTURE_UID_PREFIX) === 0) report.fixtures++;
      report.rows.push({ uid: uid, type: String(row[SR_COLS.PAYLOAD_TYPE] || ''), status: status,
        attempts: Number(row[SR_COLS.ATTEMPTS] || 0), error: String(row[SR_COLS.ERROR] || '') });
    });
  }

  const stranded = Object.keys(_srReadDocWrittenMap_());
  console.log('[StudioReturn] check: ' + JSON.stringify({
    total: report.total, unharvested: report.unharvested, harvested: report.harvested,
    needsAttention: report.needsAttention, failed: report.failed,
    suspectFabrication: report.suspectFabrication, fixtures: report.fixtures,
  }));
  if (report.needsAttention) {
    console.warn('[StudioReturn] ' + report.needsAttention + ' row(s) NEED ATTENTION — their doc ' +
      'body is already model output, so the original source text is gone. Set the matching ' +
      'STAGING_PIPELINE Status to FLOW_COMPLETE by hand; do not let them be re-inferred.');
  }
  if (report.suspectFabrication) {
    console.warn('[StudioReturn] ' + report.suspectFabrication + ' row(s) SUSPECT_FABRICATION — ' +
      'the model output shared none of its source document\'s distinguishing vocabulary, the exact ' +
      'shape of the Round 17 incident (Gemini proceeding without reading the doc). The source ' +
      'document was left untouched. Check the Flow\'s run log for a "Workspace sources is turned ' +
      'off" warning before re-running.');
  }
  if (stranded.length) {
    console.log('[StudioReturn] doc-written breadcrumbs outstanding for: ' + stranded.join(', ') +
      ' — a harvest pass will skip the doc write for these and only re-attempt the staging mark.');
  }
  report.strandedBreadcrumbs = stranded;
  return report;
}

/**
 * Installs the 5-minute trigger on an instance deployed before this file
 * existed. setupAllTriggers() also installs it on a fresh deploy; this is
 * the catch-up path, and it is idempotent.
 */
function installStudioReturnTrigger() {
  const existing = ScriptApp.getProjectTriggers().filter(function (t) {
    return t.getHandlerFunction() === 'harvestStudioReturns';
  });
  if (existing.length) {
    console.log('[StudioReturn] trigger already installed (' + existing.length + ')');
    return { installed: false, existing: existing.length };
  }
  ScriptApp.newTrigger('harvestStudioReturns').timeBased().everyMinutes(5).create();
  console.log('[StudioReturn] installed harvestStudioReturns on a 5-minute trigger');
  return { installed: true, existing: 0 };
}

/**
 * Plants one scratch document plus TWO PENDING_FLOW staging rows — a
 * SESSION_LOG row for the Curator flow and a paired VECTOR_CLASSIFY row for
 * the classification flow — so the Turnstile releases both and each real
 * Workspace Flow has something to match.
 *
 * THIS IS THE ONLY THING THAT ANSWERS "IS THE FLOW LIVE?". A Studio Flow that
 * matched zero rows reports a green "Run Completed", indistinguishable from
 * working — the lesson that cost a cas-ccps session. Nothing on this side of
 * the boundary can tell you a Flow ran; the only evidence is a row appearing
 * in STUDIO_RETURN that this code did not put there.
 *
 * WHY BOTH TYPES, AND WHY THEY SHARE A DOCUMENT. There are two independent
 * flows here, and the first version of this fixture only fed one of them —
 * the classification flow had nothing to latch onto at all, and its output
 * contract (write the ORIGINAL unstripped text, validate it parses to an
 * Array) had never been exercised against a real queued row. The two rows
 * share one FileID because that is what the design intends:
 * CURATOR_PROMPT.md's Rule 1 has the Curator citing a completed, independent
 * VECTOR_CLASSIFY row *for the same session*. Real sessions now get theirs
 * from 20_VectorClassifySessions.gs, in a different shape: separate part
 * docs (LOG-xxxxxxxx_VC01of03) aggregated into one matrix row per session.
 * This fixture's single shared-doc pair still works, because a UID that
 * isn't a part UID keeps the one-row-one-matrix-row path.
 *
 * An earlier version planted a STUDIO_RETURN row instead, which was the wrong
 * side of the handshake: STUDIO_RETURN is where the Flow WRITES, so a fixture
 * there tests this file's harvest (the canary already does that, more
 * thoroughly) and says nothing about the Flow. Worse, it used a prefixed
 * Payload_UID no staging row could match, so it would have exercised the
 * not-found path while looking like a passing test.
 *
 * The document is scratch and its body is disposable — being overwritten by
 * the model's output is the expected outcome, not a side effect to avoid.
 */
function installStudioFlowFixture() {
  const ss = _getSystemAsset(CFG.INDEX_NAME, 'INDEX_ID', false);
  const staging = _getOrCreateSheet(ss, CFG.STAGING_SHEET);
  const stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd-HHmmss');

  const doc = DocumentApp.create('KOS Fixture — StudioReturn ' + stamp);
  doc.getBody().setText(
    'FIXTURE SESSION LOG — planted by installStudioFlowFixture() to give both Studio flows ' +
    'something to match. This body is disposable; a Flow is expected to replace it with JSON.\n\n' +
    'Discussed the Studio integration: the custom-step path is blocked on this account, so the ' +
    'write-back moved into Apps Script as a harvest over a STUDIO_RETURN tab. Also covered why ' +
    'widening STAGING_PIPELINE was refused, and how the doc-written breadcrumb makes the ' +
    'partial state recoverable.');
  doc.saveAndClose();
  const fileId = doc.getId();
  const docUrl = 'https://docs.google.com/document/d/' + fileId;

  // One stem, two rows — the shared stem is what makes the pair visibly one
  // session rather than two unrelated fixtures.
  const stem = SR_FIXTURE_UID_PREFIX + stamp;
  const rows = [
    { uid: stem + '-SESSION_LOG', type: 'SESSION_LOG' },
    { uid: stem + '-VECTOR_CLASSIFY', type: 'VECTOR_CLASSIFY' },
  ];
  rows.forEach(function (r) {
    staging.appendRow([new Date(), r.uid, r.type, docUrl, fileId, 'PENDING_FLOW', 0]);
  });

  console.log('[StudioReturn] fixture installed: doc ' + fileId + ', rows ' +
    rows.map(function (r) { return r.type; }).join(' + '));
  console.log('[StudioReturn] Next: runMatrixTurnstile() releases them to STUDIO_ACTIVE ' +
    '(it is TIER_1 gated, so a cold engine warns but still passes through), then ' +
    'buildStudioInputRows() (13_StudioInputBuilder.gs) materializes them into CuratorInput/ ' +
    'VectorClassifyInput — that is what a real Flow now triggers on, not STAGING_PIPELINE ' +
    'directly. A real Flow should then write a STUDIO_RETURN row for each. ' +
    'checkStudioFlowLiveness() reports whether that ever happened, per payload type; ' +
    'checkStudioInputBuilder() reports whether the materialization step itself ran. Nothing ' +
    'else can tell you either.');
  return { installed: true, fileId: fileId, uids: rows.map(function (r) { return r.uid; }) };
}

/** Removes fixture staging rows, their returns, and trashes their scratch docs. */
function removeStudioFlowFixtures() {
  const ss = _getSystemAsset(CFG.INDEX_NAME, 'INDEX_ID', false);
  const staging = _getOrCreateSheet(ss, CFG.STAGING_SHEET);
  const returns = _getOrCreateSheet(ss, SR_SHEET);
  const SC = CFG.STAGING_COLS;
  let removedRows = 0, trashedDocs = 0, removedReturns = 0;

  const sLast = staging.getLastRow();
  if (sLast > 1) {
    const sData = staging.getRange(2, 1, sLast - 1, 7).getValues();
    for (let i = sData.length - 1; i >= 0; i--) {
      if (String(sData[i][SC.PAYLOAD_UID] || '').indexOf(SR_FIXTURE_UID_PREFIX) !== 0) continue;
      const fileId = String(sData[i][SC.FILE_ID] || '').trim();
      if (fileId) {
        try { DriveApp.getFileById(fileId).setTrashed(true); trashedDocs++; }
        catch (e) { console.warn('[StudioReturn] could not trash ' + fileId + ': ' + e.message); }
      }
      staging.deleteRow(i + 2);
      removedRows++;
    }
  }

  const rLast = returns.getLastRow();
  if (rLast > 1) {
    const width = Object.keys(SR_COLS).length;
    const rData = returns.getRange(2, 1, rLast - 1, width).getValues();
    for (let i = rData.length - 1; i >= 0; i--) {
      if (String(rData[i][SR_COLS.PAYLOAD_UID] || '').indexOf(SR_FIXTURE_UID_PREFIX) !== 0) continue;
      returns.deleteRow(i + 2);
      removedReturns++;
    }
  }

  console.log('[StudioReturn] removed ' + removedRows + ' fixture staging row(s), ' +
    removedReturns + ' return row(s), trashed ' + trashedDocs + ' doc(s)');
  return { removedRows: removedRows, removedReturns: removedReturns, trashedDocs: trashedDocs };
}

/**
 * Pairs rows released for inference against returns actually received, and
 * says plainly whether anything is writing back.
 *
 * This is the report to run when someone asks "is the Studio flow working?".
 * `checkStudioReturns()` describes the returns that arrived;
 * this one is about the ones that did not.
 */
function checkStudioFlowLiveness() { return runRecorded_("checkStudioFlowLiveness", checkStudioFlowLivenessRecorded_, this, arguments); }
function checkStudioFlowLivenessRecorded_() {
  const ss = _getSystemAsset(CFG.INDEX_NAME, 'INDEX_ID', false);
  const staging = _getOrCreateSheet(ss, CFG.STAGING_SHEET);
  const returns = _getOrCreateSheet(ss, SR_SHEET);
  const SC = CFG.STAGING_COLS;

  const seenUids = {};
  const rLast = returns.getLastRow();
  let returnCount = 0;
  // Per payload type, because there are TWO independent flows here and a
  // single "has anything ever returned" number cannot tell you which one is
  // live. A Curator flow working while the classification flow was never
  // built looks identical in the aggregate.
  const returnsByType = {};
  if (rLast > 1) {
    const width = Object.keys(SR_COLS).length;
    returns.getRange(2, 1, rLast - 1, width).getValues().forEach(function (row) {
      const uid = String(row[SR_COLS.PAYLOAD_UID] || '').trim();
      if (!uid) return;
      seenUids[uid] = true; returnCount++;
      const type = String(row[SR_COLS.PAYLOAD_TYPE] || '').trim() || 'UNKNOWN';
      returnsByType[type] = (returnsByType[type] || 0) + 1;
    });
  }

  const report = { released: 0, awaitingReturn: [], completed: 0, returnRows: returnCount,
                   flowEverReturned: returnCount > 0, oldestAwaitingMins: 0,
                   returnsByType: returnsByType, releasedByType: {}, unreadableTimestamps: 0 };
  const sLast = staging.getLastRow();
  const nowMs = new Date().getTime();
  if (sLast > 1) {
    staging.getRange(2, 1, sLast - 1, 7).getValues().forEach(function (row) {
      const status = String(row[SC.STATUS]).trim();
      const uid = String(row[SC.PAYLOAD_UID]).trim();
      if (status === 'FLOW_COMPLETE') { report.completed++; return; }
      if (status !== 'STUDIO_ACTIVE') return;
      report.released++;
      const relType = String(row[SC.PAYLOAD_TYPE]).trim() || 'UNKNOWN';
      report.releasedByType[relType] = (report.releasedByType[relType] || 0) + 1;
      if (seenUids[uid]) return;
      const at = sheetTimestampMs_(row[SC.TIMESTAMP]); if (isNaN(at)) { report.unreadableTimestamps++; return; } // counted, never a zero wait (CAS 5.12)
      const ageMins = Math.round((nowMs - at) / 60000);
      report.awaitingReturn.push({ uid: uid, type: String(row[SC.PAYLOAD_TYPE]).trim(), ageMins: ageMins });
      if (ageMins > report.oldestAwaitingMins) report.oldestAwaitingMins = ageMins;
    });
  }

  console.log('[StudioReturn] liveness: ' + report.released + ' row(s) STUDIO_ACTIVE, ' +
    report.awaitingReturn.length + ' with no return yet, ' + returnCount +
    ' return row(s) ever seen, ' + report.completed + ' row(s) FLOW_COMPLETE' + (report.unreadableTimestamps ? '; ' + report.unreadableTimestamps + ' with an unreadable Timestamp (wait unknown)' : ''));
  console.log('[StudioReturn]   returns by payload type: ' +
    (Object.keys(returnsByType).length ? JSON.stringify(returnsByType) : 'none'));
  console.log('[StudioReturn]   released by payload type: ' +
    (Object.keys(report.releasedByType).length ? JSON.stringify(report.releasedByType) : 'none'));
  // Per type, name the ones that have been handed work and never answered.
  // This is the line that separates "the Curator flow works and the
  // classification flow was never built" from "nothing works".
  Object.keys(report.releasedByType).forEach(function (type) {
    if (!returnsByType[type]) {
      console.warn('[StudioReturn]   payload type ' + type + ': ' + report.releasedByType[type] +
        ' row(s) released and NOT ONE return, ever. That flow specifically is not writing back.');
    }
  });

  if (!report.flowEverReturned && report.released > 0) {
    console.warn('[StudioReturn] NO Workspace Flow has EVER written to ' + SR_SHEET + ', but ' +
      report.released + ' row(s) have been released for inference (oldest ' +
      report.oldestAwaitingMins + ' min). Either the Flow is not built, or its last step is not ' +
      'the native "add row to sheet" into ' + SR_SHEET + ' this harvest reads. A green ' +
      '"Run Completed" in the Studio UI does not rule either out — a Flow that matched zero rows ' +
      'reports exactly the same thing.');
  } else if (!report.flowEverReturned) {
    console.log('[StudioReturn] no returns yet and nothing released for inference — nothing to ' +
      'conclude. installStudioFlowFixture() then runMatrixTurnstile() gives the Flow something ' +
      'to match.');
  } else if (report.oldestAwaitingMins > CFG.TURNSTILE_STALE_MINS) {
    console.warn('[StudioReturn] a Flow HAS written before, but ' + report.awaitingReturn.length +
      ' row(s) have been waiting longer than TURNSTILE_STALE_MINS (' + CFG.TURNSTILE_STALE_MINS +
      ') — the staleness guard will recycle them. Look for a Flow erroring rather than a Flow ' +
      'that was never built.');
  }
  return report;
}

// ── Binding probe ────────────────────────────────────────────────────────────

// Every Payload_Type the pipeline queues. The Curator subset is
// SR_CURATOR_TYPES; anything else takes the Classification contract.
const SR_KNOWN_TYPES = SR_CURATOR_TYPES.concat(['VECTOR_CLASSIFY']);

/**
 * Diagnoses whether a Flow's final "add row to sheet" step is bound to the
 * right columns of STUDIO_RETURN.
 *
 * WHY THIS EXISTS. checkStudioFlowLiveness() answers "has anything ever come
 * back", which covers four causes at once: the Flow was never built, its
 * trigger matches no rows, it writes into the wrong columns, or Gemini is
 * erroring. The third looks exactly like the first, and STUDIO_RETURN's
 * columns are bound one at a time in a picker.
 *
 * ONE DIAGNOSIS HERE HAS NO EQUIVALENT IN cas-ccps, and it is the reason this
 * is not a copy of that probe: Payload_Type is not just a label, it SELECTS A
 * CONTRACT. _srPrepareDocText_ routes a Curator type through a merge and
 * re-serialization, and anything else through "write the original text
 * verbatim, and require it to parse as an Array". So a classification result
 * arriving labelled SESSION_LOG is not a cosmetic error — it gets the wrong
 * treatment, and the failure surfaces as a parse error about the wrong thing,
 * or worse, as a silently re-serialized array.
 *
 * Read-only. Also logs the binding to copy, generated from the header
 * constants the harvest reads rather than transcribed.
 */
function checkStudioFlowBinding() { return runRecorded_("checkStudioFlowBinding", checkStudioFlowBindingRecorded_, this, arguments); }
function checkStudioFlowBindingRecorded_() {
  const ss = _getSystemAsset(CFG.INDEX_NAME, 'INDEX_ID', false);
  const returns = _getOrCreateSheet(ss, SR_SHEET);
  const staging = _getOrCreateSheet(ss, CFG.STAGING_SHEET);
  const report = { rows: 0, ok: 0, problems: [], expected: [] };

  const headers = ['Returned_At', 'Payload_UID', 'Payload_Type', 'Primary_JSON',
                   'Auditor_JSON', 'Harvest_Status', 'Attempts', 'Error'];
  headers.forEach(function (name, idx) {
    const owner = (idx <= SR_COLS.AUDITOR_JSON)
      ? 'the Flow writes this'
      : 'leave EMPTY — the harvest owns it';
    report.expected.push({ column: idx + 1, header: name, owner: owner });
  });
  console.log('[StudioReturn] Expected binding for the final "add row to sheet" step, into ' +
    SR_SHEET + ':');
  report.expected.forEach(function (e) {
    console.log('[StudioReturn]   col ' + e.column + '  ' + e.header + '  — ' + e.owner);
  });
  console.log('[StudioReturn]   Payload_UID and Payload_Type must both come from the TRIGGER ' +
    'ROW, unchanged. Payload_Type selects which output contract the harvest applies, so a ' +
    'wrong value there is not cosmetic. Auditor_JSON is for the Curator flow\'s optional ' +
    'second pass only — leave it empty otherwise.');

  const knownUids = {};
  const stagingTypes = {};
  if (staging.getLastRow() > 1) {
    const SC = CFG.STAGING_COLS;
    staging.getRange(2, 1, staging.getLastRow() - 1, 7).getValues().forEach(function (r) {
      const uid = String(r[SC.PAYLOAD_UID]).trim();
      if (!uid) return;
      knownUids[uid] = true;
      stagingTypes[uid] = String(r[SC.PAYLOAD_TYPE]).trim();
    });
  }

  if (returns.getLastRow() <= 1) {
    console.log('[StudioReturn] No rows in ' + SR_SHEET + ' yet, so there is no binding to ' +
      'diagnose — that is "never built" or "trigger matches nothing", which ' +
      'checkStudioFlowLiveness() covers.');
    return report;
  }

  const width = Object.keys(SR_COLS).length;
  const data = returns.getRange(2, 1, returns.getLastRow() - 1, width).getValues();
  for (let i = 0; i < data.length; i++) {
    report.rows++;
    const issues = _srDiagnoseReturnRow_(data[i], knownUids, stagingTypes);
    if (!issues.length) { report.ok++; continue; }
    report.problems.push({ row: i + 2, issues: issues });
  }

  console.log('[StudioReturn] checkStudioFlowBinding: ' + report.ok + '/' + report.rows +
    ' return row(s) correctly bound');
  report.problems.forEach(function (p) {
    console.log('[StudioReturn]   row ' + p.row + ':');
    p.issues.forEach(function (msg) { console.log('[StudioReturn]     - ' + msg); });
  });
  if (!report.problems.length && report.rows) {
    console.log('[StudioReturn] Every row is bound correctly, so a flow still producing nothing ' +
      'is failing inside the Flow itself rather than writing to the wrong place.');
  }
  return report;
}

/**
 * Per-row diagnosis. Returns a list of problems, empty when correctly bound.
 *
 * `stagingTypes` maps Payload_UID to the type the pipeline queued, which is
 * what makes the type check possible at all: comparing the returned type
 * against the queued one catches a mis-bound Payload_Type even when the value
 * is a perfectly valid type name.
 */
function _srDiagnoseReturnRow_(row, knownUids, stagingTypes) {
  const issues = [];
  const cell = function (idx) { return String(row[idx] === undefined ? '' : row[idx]).trim(); };

  // Where did a known Payload_UID land?
  let uidAt = -1;
  for (let i = 0; i < row.length; i++) {
    if (knownUids[cell(i)]) { uidAt = i; break; }
  }
  // Where did a known payload type land?
  let typeAt = -1;
  for (let i = 0; i < row.length; i++) {
    if (SR_KNOWN_TYPES.indexOf(cell(i)) !== -1) { typeAt = i; break; }
  }
  // Where did the model output land?
  //
  // If Primary_JSON holds ANYTHING, that is the answer and no guessing is
  // needed. The longest-cell heuristic exists only to LOCATE misplaced
  // output, so running it when the output is already in the right place just
  // invents false positives — a terse but perfectly valid result
  // ('{"summary":"s"}', a one-line bridge sentence) is shorter than the
  // threshold and read as "nothing is arriving". Caught by its own test.
  //
  // Returned_At is excluded from the fallback scan: a Date stringifies to
  // about fifty characters, so including it made an empty Primary_JSON read
  // as "your output landed in Returned_At" — a confident wrong answer where
  // "nothing is arriving" is the useful one. Same two bugs, same two fixes,
  // as cas-ccps's equivalent probe.
  // ...but only when Primary_JSON's content is not better explained as some
  // OTHER field's value. On a one-column shift, Primary_JSON holds the
  // Payload_Type, and short-circuiting on "non-empty" would trust that and
  // hide the shift.
  const primaryCell = cell(SR_COLS.PRIMARY_JSON);
  const primaryLooksLikeAnotherField = !!primaryCell &&
    (knownUids[primaryCell] || SR_KNOWN_TYPES.indexOf(primaryCell) !== -1);
  let blobAt = -1;
  if (primaryCell && !primaryLooksLikeAnotherField) {
    blobAt = SR_COLS.PRIMARY_JSON;
  } else {
    let blobLen = 0;
    for (let i = 0; i < row.length; i++) {
      if (i === SR_COLS.RETURNED_AT) continue;
      const len = cell(i).length;
      if (len > blobLen && len > 20) { blobLen = len; blobAt = i; }
    }
  }

  if (uidAt === -1) {
    const present = cell(SR_COLS.PAYLOAD_UID);
    issues.push(present
      ? 'Payload_UID holds "' + present + '", which matches no STAGING_PIPELINE row. Bind it ' +
        'to the trigger row\'s Payload_UID, not to a row number or a generated id.'
      : 'Payload_UID is empty — the harvest cannot find the staging row to apply this to.');
  } else if (uidAt !== SR_COLS.PAYLOAD_UID) {
    issues.push('The Payload_UID is in column ' + (uidAt + 1) + ', expected column ' +
      (SR_COLS.PAYLOAD_UID + 1) + ' — your binding is shifted by ' +
      (uidAt - SR_COLS.PAYLOAD_UID) + ' column(s).');
  }

  if (typeAt === -1) {
    const present = cell(SR_COLS.PAYLOAD_TYPE);
    issues.push(present
      ? 'Payload_Type holds "' + present + '", which is not one of ' + SR_KNOWN_TYPES.join(', ') +
        '. The harvest routes anything unrecognized through the CLASSIFICATION contract, which ' +
        'requires the output to parse as an Array — so a Curator result mislabelled this way ' +
        'fails with a confusing NOT_ARRAY error.'
      : 'Payload_Type is empty. An empty type takes the classification contract by default, ' +
        'which is almost certainly not what this row is.');
  } else if (typeAt !== SR_COLS.PAYLOAD_TYPE) {
    issues.push('The payload type is in column ' + (typeAt + 1) + ', expected column ' +
      (SR_COLS.PAYLOAD_TYPE + 1) + '.');
  } else if (uidAt === SR_COLS.PAYLOAD_UID) {
    // Both bound to the right columns — now is the type the RIGHT one? This
    // is the check with no cas-ccps equivalent: a valid type name that does
    // not match what was queued selects the wrong contract silently.
    const queued = stagingTypes[cell(SR_COLS.PAYLOAD_UID)];
    const returned = cell(SR_COLS.PAYLOAD_TYPE);
    if (queued && queued !== returned) {
      const queuedIsCurator = SR_CURATOR_TYPES.indexOf(queued) !== -1;
      const returnedIsCurator = SR_CURATOR_TYPES.indexOf(returned) !== -1;
      issues.push('Payload_Type is "' + returned + '" but this UID was queued as "' + queued +
        '". Bind it from the trigger row rather than typing a constant.' +
        (queuedIsCurator === returnedIsCurator
          ? ' Both take the same output contract, so nothing breaks today — but the value is ' +
            'still wrong and will mislead anyone reading the tab.'
          : ' These take DIFFERENT output contracts, so the harvest will apply the wrong one: ' +
            'a merge and re-serialize where verbatim was needed, or the reverse.'));
    }
  }

  if (blobAt === -1) {
    issues.push('No cell holds anything long enough to be model output — the Gemini step\'s ' +
      'result is not reaching this row at all.');
  } else if (blobAt !== SR_COLS.PRIMARY_JSON && blobAt !== SR_COLS.AUDITOR_JSON) {
    issues.push('The model output landed in column ' + (blobAt + 1) + ', expected column ' +
      (SR_COLS.PRIMARY_JSON + 1) + ' (Primary_JSON). Everything from Harvest_Status onward ' +
      'belongs to the harvest, and writing there also means the harvest reads your output as ' +
      'its own bookkeeping and skips the row.');
  }

  // An Auditor pass on a classification row is meaningless — that contract
  // has nothing to merge into.
  const returnedType = cell(SR_COLS.PAYLOAD_TYPE);
  if (cell(SR_COLS.AUDITOR_JSON) && returnedType &&
      SR_CURATOR_TYPES.indexOf(returnedType) === -1) {
    issues.push('Auditor_JSON is filled on a "' + returnedType + '" row. The classification ' +
      'contract writes its output verbatim with nothing to merge, so an auditor value here is ' +
      'either a mis-binding or a leftover from copying the Curator flow\'s step.');
  }

  // The Auditor step bound to the wrong prompt. Every column can be bound
  // perfectly and the row still fails, because the value itself is the chat
  // persona's prose report rather than the sign-off JSON — the cause behind
  // 95 of 113 unretryable AUDITOR_JSON_PARSE_FAILED rows in the live tab,
  // and invisible to every binding check above. Reuses the harvest's own
  // extractor rather than a second heuristic: if that cannot find a JSON
  // object anywhere in the cell, neither can _srPrepareDocText_().
  const auditorCell = cell(SR_COLS.AUDITOR_JSON);
  if (auditorCell && returnedType && SR_CURATOR_TYPES.indexOf(returnedType) !== -1 &&
      _srExtractJsonLoose_(_srStripJsonFence_(auditorCell), 'object') === null) {
    issues.push('Auditor_JSON holds no JSON object at all — it starts "' +
      auditorCell.substring(0, 24).replace(/\s+/g, ' ') + '". The Auditor step is bound to a ' +
      'prompt that returns a prose report (rtp-core-router/PERSONA_AUDITOR_V5_1.md mandates ' +
      'exactly that shape); it needs CURATOR_AUDITOR_SYSTEM_PROMPT from the FlowPrompts tab, ' +
      'which returns one raw JSON object. Every row from this step fails as ' +
      'AUDITOR_JSON_PARSE_FAILED and no retry can recover it — see the "prompt (auditor)" row ' +
      'in FlowBuildSpec.');
  }

  // The harvest's own columns must arrive empty, unless it has already run.
  const processed = ['HARVESTED', 'FAILED', 'NEEDS_ATTENTION']
    .indexOf(cell(SR_COLS.HARVEST_STATUS)) !== -1;
  if (!processed) {
    [SR_COLS.HARVEST_STATUS, SR_COLS.ATTEMPTS, SR_COLS.ERROR].forEach(function (idx) {
      const v = cell(idx);
      if (v && idx !== blobAt && String(Number(v)) !== v) {
        issues.push('Column ' + (idx + 1) + ' arrived holding "' + v.substring(0, 40) +
          '" — the Flow should leave it empty.');
      }
    });
  }

  return issues;
}

/**
 * Exercises this file end to end against a scratch doc and a scratch
 * staging row, with the Flow and Gemini both stubbed. Cleans up after
 * itself.
 *
 * What it proves: both output contracts, the doc overwrite, the staging
 * mark, the duplicate-return path, and that a malformed Auditor pass writes
 * nothing. What it does NOT prove: that any Workspace Flow exists — nothing
 * here touches one. A pass means the Apps Script half is sound, so a
 * remaining failure is in the Flow.
 */
function runStudioReturnCanary() {
  const steps = [];
  function step(name, pass, detail) { steps.push({ name: name, pass: !!pass, detail: detail || '' }); }

  const ss = _getSystemAsset(CFG.INDEX_NAME, 'INDEX_ID', false);
  const staging = _getOrCreateSheet(ss, CFG.STAGING_SHEET);
  const returns = _getOrCreateSheet(ss, SR_SHEET);
  const stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd-HHmmss');
  const uid = 'CANARY-SR-' + stamp + '-' + Utilities.getUuid().substring(0, 6).toUpperCase();
  let doc = null;
  let fileId = null; // hoisted: the groundedness section below (a separate try block) needs it too

  try {
    doc = DocumentApp.create('KOS Canary — StudioReturn ' + stamp);
    doc.getBody().setText('ORIGINAL SOURCE TEXT — the harvest should replace this.');
    doc.saveAndClose();
    fileId = doc.getId();
    step('scratch doc created', !!fileId, fileId);

    staging.appendRow([new Date(), uid, 'SESSION_LOG', 'https://docs.google.com/document/d/' + fileId,
      fileId, 'STUDIO_ACTIVE', 0]);
    step('scratch STAGING_PIPELINE row created', !!_srFindStagingRow_(staging, uid), uid);

    // Curator contract, with an Auditor pass and a markdown fence — the
    // shape a real Gemini response actually arrives in.
    const curator = '```json\n{"summary":"canary","themes":["ARCHITECTURE"]}\n```';
    const auditor = '{"verdict":"PASS"}';
    const prepared = _srPrepareDocText_('SESSION_LOG', curator, auditor);
    step('fence stripped and Auditor merged under auditor_sign_off',
      prepared.ok && JSON.parse(prepared.text).auditor_sign_off &&
      JSON.parse(prepared.text).auditor_sign_off.verdict === 'PASS',
      prepared.ok ? prepared.text : prepared.error);

    const badAuditor = _srPrepareDocText_('SESSION_LOG', curator, 'not json at all');
    step('a malformed Auditor pass fails instead of writing un-audited output',
      !badAuditor.ok && badAuditor.error.indexOf('AUDITOR_JSON_PARSE_FAILED') === 0,
      JSON.stringify(badAuditor));

    const classification = _srPrepareDocText_('VECTOR_CLASSIFY', '```json\n[{"theme":"UI"}]\n```', '');
    step('classification output is written verbatim, fence and all',
      classification.ok && classification.text.indexOf('```') === 0,
      'the original text is written; the fence is stripped only to validate');

    const notArray = _srPrepareDocText_('VECTOR_CLASSIFY', '{"theme":"UI"}', '');
    step('non-array classification output is rejected',
      !notArray.ok && notArray.error === 'CLASSIFICATION_JSON_NOT_ARRAY', JSON.stringify(notArray));

    returns.appendRow([new Date(), uid, 'SESSION_LOG', curator, auditor, '', 0, '']);
    const first = harvestStudioReturns();
    step('harvest applied the return', first.applied >= 1, JSON.stringify(first));

    const after = _srFindStagingRow_(staging, uid);
    step('staging row reached FLOW_COMPLETE', after && after.status === 'FLOW_COMPLETE',
      after ? after.status : 'row missing');

    const bodyNow = DocumentApp.openById(fileId).getBody().getText();
    step('doc body was replaced with the merged JSON',
      bodyNow.indexOf('ORIGINAL SOURCE TEXT') === -1 && bodyNow.indexOf('auditor_sign_off') !== -1,
      bodyNow.substring(0, 80));

    step('no doc-written breadcrumb left behind', !_srIsDocWritten_(uid),
      'the breadcrumb is cleared once the staging mark succeeds');

    // A duplicate return, which the staleness guard can genuinely produce.
    returns.appendRow([new Date(), uid, 'SESSION_LOG',
      '{"summary":"a stale second result that must not clobber the first"}', '', '', 0, '']);
    harvestStudioReturns();
    const bodyAfterDup = DocumentApp.openById(fileId).getBody().getText();
    step('a duplicate return is consumed without re-writing the doc',
      bodyAfterDup === bodyNow, 'body unchanged');
  } catch (e) {
    step('canary ran without throwing', false, e.message);
  }

  // ── Groundedness gate ──────────────────────────────────────────────────
  // Round 17's incident: Gemini proceeded without reading the source doc
  // and returned well-formed but unrelated JSON. Unit-level first (direct
  // calls, no sheet rows needed), then one integration pass through the
  // real harvest path to prove the wiring, not just the standalone check.
  let fabDoc = null;
  const fabUid = 'CANARY-SR-FAB-' + stamp;
  try {
    const distinctive = 'canarytoken' + stamp.replace(/[^0-9]/g, '');
    const sentence = 'A real session discussing ' + distinctive + ' and its rollout plan, ' +
      'covering the risks involved and the follow-up owner for each one. ';
    // Actually repeated this time — one unrepeated copy of `sentence` alone is only ~140
    // chars, well under SR_GROUNDEDNESS_MIN_CHARS (500), which silently routed both
    // assertions below through the gate's permissive short-circuit instead of its real
    // word-overlap check. Padding past the floor is the whole point of this sub-test.
    const longSource = sentence.repeat(4) +
      'This scratch document is deliberately padded past the groundedness length floor so ' +
      'this canary actually exercises the real word-overlap check, not the permissive ' +
      'short-circuit a shorter scratch doc would silently hit instead.';
    step('scratch source text clears the groundedness length floor',
      longSource.length >= SR_GROUNDEDNESS_MIN_CHARS, longSource.length + ' chars');

    fabDoc = DocumentApp.create('KOS Canary — Groundedness ' + stamp);
    fabDoc.getBody().setText(longSource);
    fabDoc.saveAndClose();
    const fabFileId = fabDoc.getId();

    const groundedOut = '{"summary":"Session covered ' + distinctive + ' rollout."}';
    const fabricatedOut = '{"summary":"A generic session about something unrelated entirely."}';

    const groundedCheck = _srCheckGroundedness_(fabFileId, groundedOut);
    step('output sharing a source word passes the gate', groundedCheck.grounded,
      JSON.stringify(groundedCheck));

    const fabCheck = _srCheckGroundedness_(fabFileId, fabricatedOut);
    step('output sharing no source word is caught by the gate',
      !fabCheck.grounded, fabCheck.reason);

    const shortCheck = _srCheckGroundedness_(fileId, fabricatedOut); // fileId: the short canary doc above
    step('a source doc under the length floor is never gated', shortCheck.grounded, '');

    // Integration pass: a real fabricated return through the real harvest path.
    staging.appendRow([new Date(), fabUid, 'SESSION_LOG',
      'https://docs.google.com/document/d/' + fabFileId, fabFileId, 'STUDIO_ACTIVE', 0]);
    returns.appendRow([new Date(), fabUid, 'SESSION_LOG', fabricatedOut, '', '', 0, '']);
    const fabResult = harvestStudioReturns();
    step('the harvest flags a fabricated return instead of applying it',
      fabResult.suspectFabrication >= 1, JSON.stringify(fabResult));

    const fabStaging = _srFindStagingRow_(staging, fabUid);
    step('the staging row is left untouched at STUDIO_ACTIVE, not advanced',
      fabStaging && fabStaging.status === 'STUDIO_ACTIVE', fabStaging ? fabStaging.status : 'row missing');

    const fabDocBody = DocumentApp.openById(fabFileId).getBody().getText();
    step('the source document body was NOT overwritten',
      fabDocBody === longSource, fabDocBody.substring(0, 60));
  } catch (e) {
    step('groundedness gate canary ran without throwing', false, e.message);
  } finally {
    _srCanaryCleanUp_(staging, returns, [uid, fabUid], [doc, fabDoc]);
  }

  const passed = steps.filter(function (s) { return s.pass; }).length;
  const ok = passed === steps.length;
  console.log('[StudioReturn] canary: ' + passed + '/' + steps.length + ' step(s) passed');
  steps.forEach(function (s) {
    console.log('[StudioReturn]   ' + (s.pass ? 'PASS' : 'FAIL') + '  ' + s.name +
      (s.detail ? ' — ' + s.detail : ''));
  });
  console.log('[StudioReturn] This exercised the Apps Script half ONLY — no Workspace Flow was ' +
    'involved. Use installStudioReturnFixture() to find out whether a real Flow returns anything.');
  return { ok: ok, passed: passed, total: steps.length, steps: steps };
}

/** uids and docs may each be a single value or an array — cleans up all of them. */
function _srCanaryCleanUp_(staging, returns, uids, docs) {
  uids = [].concat(uids);
  docs = [].concat(docs).filter(Boolean);
  try {
    const width = Object.keys(SR_COLS).length;
    const lastRow = returns.getLastRow();
    if (lastRow > 1) {
      const data = returns.getRange(2, 1, lastRow - 1, width).getValues();
      for (let i = data.length - 1; i >= 0; i--) {
        if (uids.indexOf(String(data[i][SR_COLS.PAYLOAD_UID]).trim()) !== -1) returns.deleteRow(i + 2);
      }
    }
    const sLast = staging.getLastRow();
    if (sLast > 1) {
      const sData = staging.getRange(2, 1, sLast - 1, 7).getValues();
      for (let i = sData.length - 1; i >= 0; i--) {
        if (uids.indexOf(String(sData[i][CFG.STAGING_COLS.PAYLOAD_UID]).trim()) !== -1) staging.deleteRow(i + 2);
      }
    }
    uids.forEach(function (u) { _srClearDocWritten_(u); });
    docs.forEach(function (d) {
      try { DriveApp.getFileById(d.getId()).setTrashed(true); } catch (e) { /* best-effort */ }
    });
  } catch (e) {
    console.warn('[StudioReturn] canary cleanup incomplete: ' + e.message +
      ' — look for Payload_UID(s) ' + uids.join(', '));
  }
}
