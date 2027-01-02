// ================================================================
// 2_Ingestion_Sensors.gs — KOS v8.0
// BOUND TO: kos-personal (main flat-folder project)
// ================================================================
//
// SENSOR MAP
// ─────────────────────────────────────────────────────────────
//  Sensor 1 — SESSION_LOG
//    Trigger : time-driven, every 5 min (setupAllTriggers)
//    Handler : sensor1_scanInboundSessions()
//    Web path: submitSessionLog(text)     ← Ingest tab, direct
//    Source  : 03.5_INBOUND_SESSIONS folder (folder-drop path)
//              OR web app paste (direct path — no folder scan)
//    Output  : chunk docs → 03.4_RAW_EXHAUST
//              STAGING rows: Payload_Type = SESSION_LOG
//
//  Sensor 2 — COG_EXHAUST
//    Trigger : doPost() endpoint — no installable trigger needed
//    Handler : handleCogExhaust(payload) ← called by 7_WebApp.gs
//    Source  : POST { cog_name, task_id, verdict, artifact_text }
//    Output  : single doc → 03.4_RAW_EXHAUST
//              STAGING row: Payload_Type = COG_EXHAUST
//
//  Sensor 3 — EXTERNAL_DATA
//    Trigger : onChange on BRAIN_TRUST_INDEX (setupAllTriggers)
//    Handler : sensor3_externalTelemetry(e)
//    Web path: submitExternalData(text, title) ← Ingest tab, direct
//    Source  : EXTERNAL_TELEMETRY sheet rows (onChange path)
//              OR web app paste (direct path)
//    Output  : single doc → 03.4_RAW_EXHAUST
//              STAGING row: Payload_Type = EXTERNAL_DATA
//
//  Sensor 3b — COG_VERDICT (Seven Bridges council review, SMP-002)
//    Trigger : none — direct web app call only
//    Handler : submitCogVerdict(councilId, cogName, status, summary)
//    Web path: same "Cog Verdict" Ingest-tab type as Sensor 2, distinct
//              action — see this function's own full doc comment below
//              for why it deliberately skips PENDING_FLOW/STUDIO_ACTIVE
//              and doesn't reuse Sensor 1/3's dedup-by-content-hash guard.
//    Output  : COG_REGISTRY row; compileCouncilVerdict_() (6_Governance.gs)
//              reads these once a council's verdicts are all in.
//    Reuses the "Sensor 3" label on its own doc comment below (a
//    numbering collision, not a hierarchy claim) — kept as "3b" here so
//    this map doesn't silently omit it.
//
// SHARED HELPERS
//   _queuePayload()             → writes a single STAGING_PIPELINE row
//   _chunkAndQueue()            → splits text and calls _queuePayload per chunk
//   _archiveRawLog_()           → writes the untouched raw log doc both
//                                 Sensor 1 paths used to duplicate
//                                 (incident diagnosis #4/#5)
//   _groupLinesForArchiveWrite_() → _archiveRawLog_()'s line-safe chunking
//   _recordSensor1Failure_() / _clearSensor1Failure_() → per-file failure
//                                 counter backing sensor1's quarantine
//                                 escalation (incident diagnosis #4)
//
// DEPENDENCIES (defined in 5_Error_And_Utilities.gs)
//   _semanticChunker(text)
//   _generateLogUUID(text)
//   _getSystemAsset(name, propKey, isFolder)
//   _getOrCreateSheet(ss, name)
//   _getOrCreateFolder(name, parent)
//   _reportError(context, error, ui)
// ================================================================


// ================================================================
// SENSOR 1 — SESSION LOG (Time-Driven Folder Scan)
// ================================================================

/**
 * Scans 03.5_INBOUND_SESSIONS for unprocessed Google Docs.
 * For each doc found: chunks → creates chunk docs in RAW_EXHAUST
 * → queues each chunk in STAGING_PIPELINE → moves source to
 * a _PROCESSED subfolder so it is excluded from future scans.
 *
 * This is the FOLDER-DROP path. Drop any Google Doc or plain-text
 * file into 03.5_INBOUND_SESSIONS and this trigger picks it up
 * within 5 minutes.
 *
 * The WEB APP path (submitSessionLog) chunks directly for
 * immediate queue confirmation — it does not use this folder scan.
 *
 * FIX (incident diagnosis #4, closed): stops after
 * CFG.SENSOR1_MAX_FILES_PER_RUN files (the rest wait for the next run),
 * sleeps CFG.SENSOR1_PACING_MS between files, and quarantines a file
 * that's failed CFG.SENSOR1_QUARANTINE_THRESHOLD times instead of
 * retrying it forever — see this file's SHARED HELPERS list above for
 * the functions backing each.
 *
 * Fires: every 5 min via time-driven trigger.
 */
function sensor1_scanInboundSessions() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    console.log('[Sensor1] Could not acquire lock — another run is active. Skipping.');
    return;
  }
  try {
    _coldEngineGate('sensor1_scanInboundSessions', 'TIER_1');

    const props     = PropertiesService.getScriptProperties();
    const inboundId = props.getProperty('ID_03_5_INBOUND_SESSIONS');
    const rawId     = props.getProperty('ID_00_RAW_EXHAUST');

    if (!inboundId || !rawId) {
      _reportError('sensor1_scanInboundSessions',
        new Error('ID_03_5_INBOUND_SESSIONS or ID_00_RAW_EXHAUST not set. Run deployFullSystem().'),
        null);
      return;
    }

    const inboundFolder   = DriveApp.getFolderById(inboundId);
    const rawFolder       = DriveApp.getFolderById(rawId);
    // _PROCESSED subfolder: processed docs move here so getFiles()
    // (non-recursive) excludes them on all subsequent trigger runs.
    const processedFolder = _getOrCreateFolder('_PROCESSED', inboundFolder);
    // _QUARANTINE subfolder: same exclusion effect, for a file that's
    // failed CFG.SENSOR1_QUARANTINE_THRESHOLD times — see the failure
    // branch below (incident diagnosis #4's missing-escalation-path fix).
    const quarantineFolder = _getOrCreateFolder('_QUARANTINE', inboundFolder);

    const ss      = _getSystemAsset(CFG.INDEX_NAME, 'INDEX_ID', false);
    const staging = _getOrCreateSheet(ss, CFG.STAGING_SHEET);

    const files = inboundFolder.getFiles();
    let scanned = 0, queued = 0, skipped = 0;
    // Read once per run, and only if a file gets that far.
    let archivedUids = null;

    while (files.hasNext()) {
      const file = files.next();
      if (file.getMimeType() !== MimeType.GOOGLE_DOCS) continue;
      scanned++;

      try {
        const rawText = DocumentApp.openById(file.getId()).getBody().getText().trim();
        if (rawText.length < 50) {
          console.log('[Sensor1] Skipping near-empty doc: ' + file.getName());
          file.moveTo(processedFolder);
          skipped++;
          continue;
        }

        const logUUID = _generateLogUUID(rawText);

        // Duplicate guard: check Payload_UID column for this logUUID prefix,
        // in STAGING_PIPELINE and in STAGING_ARCHIVE (see _archivedPayloadUids_).
        if (archivedUids === null) archivedUids = _archivedPayloadUids_(ss);
        const stagedUids = _stagingPayloadUids_(staging);
        if (stagedUids.concat(archivedUids).some(u => u.startsWith(logUUID))) {
          console.log('[Sensor1] Duplicate skipped: ' + file.getName());
          file.moveTo(processedFolder);
          skipped++;
          continue;
        }

        // Archive full raw log as a single reference doc
        _archiveRawLog_(rawFolder, '[RAW]_' + logUUID, rawText);

        const n = _chunkAndQueue(rawText, 'SESSION_LOG', logUUID, rawFolder, staging, ss);
        queued += n;

        _afterSessionLogQueued_(logUUID, rawText, 'sensor1', file.getName());

        // Move source to _PROCESSED — excluded from all future scans
        file.moveTo(processedFolder);
        _clearSensor1Failure_(file.getId());

      } catch (docErr) {
        _reportError('sensor1:doc:' + file.getName(), docErr, null);
        const failureCount = _recordSensor1Failure_(file.getId());
        if (failureCount >= CFG.SENSOR1_QUARANTINE_THRESHOLD) {
          // FIX (incident diagnosis #4): every other stage in this
          // pipeline escalates a repeatedly-failing item to a terminal
          // state instead of retrying it forever (Turnstile's
          // STUDIO_TIMEOUT, harvestStudioReturns' FAILED). This file had
          // no such path — it just sat in the inbound folder and got
          // retried in full every 5 minutes. Quarantining stops that
          // without silently losing the file: it's still in Drive, just
          // out of the scan loop, for a human to look at.
          try {
            file.moveTo(quarantineFolder);
            console.log('[Sensor1] Quarantined after ' + failureCount +
              ' failures: ' + file.getName());
          } catch (moveErr) {
            _reportError('sensor1:quarantine:' + file.getName(), moveErr, null);
          }
          _clearSensor1Failure_(file.getId());
        }
      } finally {
        // Deliberately in `finally`, `break` included — not after the
        // try/catch. The near-empty and duplicate branches above both
        // `continue` from inside the try block, which would skip any
        // code placed after the try/catch entirely; a `finally` still
        // always runs (and per JS spec, a `break` inside it overrides
        // whatever `continue` was pending), so this is the one place
        // that reliably runs once per file regardless of which branch
        // it took above.
        //
        // FIX (incident diagnosis #4): no cap meant a burst of files in
        // one run could trip Drive's own rate limit ("Service Documents
        // failed while accessing document with id X") — every file this
        // loop reaches called DocumentApp.openById() at least once
        // (line ~121), skip branches included, so pacing has to apply to
        // all of them, not just fully-processed ones. Files left
        // unprocessed this run are untouched (still in inboundFolder,
        // not moved), so the next 5-minute run picks them up — same
        // natural continuation the folder-scan already relies on.
        Utilities.sleep(CFG.SENSOR1_PACING_MS);
        if (scanned >= CFG.SENSOR1_MAX_FILES_PER_RUN) {
          console.log('[Sensor1] Reached SENSOR1_MAX_FILES_PER_RUN (' +
            CFG.SENSOR1_MAX_FILES_PER_RUN + ') for this run — remaining files wait for the next.');
          break;
        }
      }
    }

    if (queued > 0) SpreadsheetApp.flush();
    console.log(
      '[Sensor1] scanned=' + scanned +
      ' queued=' + queued +
      ' skipped=' + skipped
    );

  } catch (e) {
    _reportError('sensor1_scanInboundSessions', e, null);
  } finally {
    lock.releaseLock();
  }
}


/**
 * What every newly queued session log gets, from either entry point (the
 * inbound folder scan or the web app's Ingest tab). Called after the
 * duplicate guard, so a log counts once. Each step is non-fatal.
 *
 * Until 2026-11-08 this lived inline in sensor1_scanInboundSessions(), and
 * submitSessionLog() had only the fidelity draw: a log pasted into the web
 * app never reached the moral debt counter (SMP-019) or the hardening
 * audit. One function keeps the two paths from drifting again.
 */
// source names the entry point in error reports; name is the log's file
// name (or "the web app submission") in messages.
function _afterSessionLogQueued_(logUUID, rawText, source, name) {
  // Hardening audit: non-fatal (a session log can quote a weight or
  // threshold), but a hit is logged rather than silently discarded.
  try { runHardeningAudit(rawText); } catch (e) {
    console.log('[Sensor1] Hardening audit flagged ' + name + ': ' + e.message);
  }
  // SMP-019: the log's PROCEED answers add to the moral debt counter
  // (23_MoralDebt.gs).
  try { recordMoralDebt_(rawText, new Date()); } catch (mdErr) {
    _reportError(source + ':moralDebt:' + name, mdErr, null);
  }
  // Threshold B's streak: the closeout's relational check-in, yes or no.
  try { recordRelationalCheckIn_(rawText, new Date()); } catch (rcErr) {
    _reportError(source + ':relational:' + name, rcErr, null);
  }
  // The randomized fidelity draw (27_FidelitySample.gs), after the RTP
  // wrote the log, so it can't know which logs are checked.
  try { sampleSessionLogForFidelity_(logUUID, rawText, new Date()); } catch (fsErr) {
    _reportError(source + ':fidelity:' + name, fsErr, null);
  }
  // The brief's Last session block (28_GeminiBrief.gs): what this log left open.
  try { recordLastSession_(rawText); } catch (lsErr) {
    _reportError(source + ':lastSession:' + name, lsErr, null);
  }
  // The closeout's "How I work" findings (40_HowIWork.gs); nothing while it is off.
  try { stageHowIWork_(logUUID, rawText, new Date()); } catch (hwErr) {
    _reportError(source + ':howIWork:' + name, hwErr, null);
  }
}


// ================================================================
// SENSOR 1 — WEB APP ENTRY POINT
// ================================================================

/**
 * Chunks and queues a session log submitted via the web app
 * Ingest tab. Does NOT use the INBOUND_SESSIONS folder — runs
 * the full chunk pipeline inline for immediate feedback.
 *
 * Called by the web app via:
 *   google.script.run
 *     .withSuccessHandler(fn)
 *     .submitSessionLog(text)
 *
 * @param  {string} text  Raw session log text.
 * @returns {Object} { success, uid, chunks, message }
 */
function submitSessionLog(text) {
  // FIXED: the duplicate-guard read (below) and the eventual STAGING_PIPELINE
  // append (inside _chunkAndQueue) were unlocked — two near-simultaneous
  // submissions of the same content (a retried google.script.run call, the
  // same session pasted from two open tabs) could both pass the "not a
  // duplicate" check before either had appended, creating two queued copies
  // of what's meant to be deduplicated as one. Held for the whole
  // check-through-queue span, same as processIntakePayload's lock in
  // 3_Queue_Processor.gs.
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) {
    return { success: false, message: 'System busy — try again in a moment.' };
  }
  try {
    if (!text || text.trim().length < 50) {
      return { success: false, message: 'Payload too short. Paste a full session log.' };
    }

    _coldEngineGate('submitSessionLog', 'TIER_1');

    const rawText = text.trim();
    const logUUID = _generateLogUUID(rawText);

    const props = PropertiesService.getScriptProperties();
    const rawId = props.getProperty('ID_00_RAW_EXHAUST');
    if (!rawId) {
      return { success: false, message: 'RAW_EXHAUST folder not set. Run deployFullSystem().' };
    }

    const rawFolder = DriveApp.getFolderById(rawId);
    const ss        = _getSystemAsset(CFG.INDEX_NAME, 'INDEX_ID', false);
    const staging   = _getOrCreateSheet(ss, CFG.STAGING_SHEET);

    // Duplicate guard, live and archived rows (see _archivedPayloadUids_)
    const knownUids = _stagingPayloadUids_(staging).concat(_archivedPayloadUids_(ss));
    if (knownUids.some(u => u.startsWith(logUUID))) {
      // duplicate:true lets the web app style this as "already handled,
      // no action needed" rather than a real failure — the pipeline did
      // exactly what it should here, this isn't an error.
      return { success: false, duplicate: true, message: 'Duplicate: this session log has already been queued.' };
    }

    // Archive full raw log as a reference doc (not surfaced in queue)
    _archiveRawLog_(rawFolder, '[RAW]_' + logUUID, rawText);

    const chunksQueued = _chunkAndQueue(rawText, 'SESSION_LOG', logUUID, rawFolder, staging, ss);
    _afterSessionLogQueued_(logUUID, rawText, 'submitSessionLog', 'the web app submission');
    SpreadsheetApp.flush();

    return {
      success: true,
      uid:     logUUID,
      chunks:  chunksQueued,
      message: chunksQueued + ' chunk(s) queued as PENDING_FLOW',
    };

  } catch (e) {
    _reportError('submitSessionLog', e, null);
    return { success: false, message: e.message };
  } finally {
    lock.releaseLock();
  }
}


// ================================================================
// SENSOR 2 — COG EXHAUST (Webhook Handler)
// ================================================================

/**
 * Internal handler for COG_EXHAUST payloads arriving via doPost.
 * Called by doPost(e) in 7_WebApp.gs after JSON parsing and
 * basic field validation.
 *
 * Creates one formatted doc per cog exhaust payload.
 * COG_EXHAUST is not chunked — the verdict artifact is kept whole.
 *
 * Expected payload shape:
 *   { cog_name: string, task_id: string,
 *     verdict: string, artifact_text: string }
 *
 * @param  {Object} payload Parsed JSON from the POST body.
 * @returns {Object} { success, uid, docUrl, message }
 */
function handleCogExhaust(payload) {
  // Same unlocked check-then-append race as submitSessionLog/
  // submitExternalData — see the comment on submitSessionLog. The lock makes
  // the content-hash duplicate check below atomic against a concurrent
  // webhook delivery of the same payload.
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) {
    return { success: false, message: 'System busy — try again in a moment.' };
  }
  try {
    const { cog_name, task_id, verdict, artifact_text } = payload;
    if (!cog_name || !artifact_text) {
      return { success: false, message: 'cog_name and artifact_text are required.' };
    }

    const props = PropertiesService.getScriptProperties();
    const rawId = props.getProperty('ID_00_RAW_EXHAUST');
    if (!rawId) {
      return { success: false, message: 'RAW_EXHAUST folder not set. Run deployFullSystem().' };
    }

    const rawFolder = DriveApp.getFolderById(rawId);
    const ts        = Utilities.formatDate(
      new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
    const safeTaskId  = (task_id  || 'NOTASK').replace(/[^a-zA-Z0-9_-]/g, '');
    const safeCogName = (cog_name || 'COG').replace(/[^a-zA-Z0-9_-]/g,    '');
    // The UID is the payload's content hash (2026-10-29, ingestion
    // hardening D), the same deterministic check submitSessionLog and
    // submitExternalData use: a webhook delivered twice used to queue twice,
    // because the UID was a timestamp and _queuePayload's fileId check
    // compares a Drive doc made fresh on every call.
    const hash = _generateLogUUID([cog_name, task_id || '', verdict || '', artifact_text.trim()].join('\n'))
      .replace(/^LOG-/, '');
    const uid  = 'COG-' + hash + '-' + safeTaskId;
    const ss      = _getSystemAsset(CFG.INDEX_NAME, 'INDEX_ID', false);
    const staging = _getOrCreateSheet(ss, CFG.STAGING_SHEET);
    if (_stagingPayloadUids_(staging).concat(_archivedPayloadUids_(ss)).includes(uid)) {
      return { success: false, duplicate: true, message: 'Duplicate: this COG_EXHAUST has already been queued.' };
    }

    const content = [
      '=== COG EXHAUST ===',
      'Cog      : ' + (cog_name || ''),
      'Task ID  : ' + (task_id  || ''),
      'Verdict  : ' + (verdict  || ''),
      'Timestamp: ' + ts,
      '===================',
      '',
      artifact_text.trim(),
    ].join('\n');

    const docName = '[COG]_' + uid + '_' + safeCogName;
    const doc     = DocumentApp.create(docName);
    const dId     = doc.getId();
    doc.getBody().setText(content);
    doc.saveAndClose();
    DriveApp.getFileById(dId).moveTo(rawFolder);

    const docUrl  = DriveApp.getFileById(dId).getUrl();
    const queued  = _queuePayload(uid, 'COG_EXHAUST', docUrl, dId, staging);
    SpreadsheetApp.flush();

    if (!queued) {
      return { success: false, message: 'Duplicate: COG_EXHAUST with this ID already queued.' };
    }

    console.log('[Sensor2] COG_EXHAUST queued: ' + uid + ' cog=' + cog_name);
    return { success: true, uid, docUrl, message: 'COG_EXHAUST queued as PENDING_FLOW' };

  } catch (e) {
    _reportError('handleCogExhaust', e, null);
    return { success: false, message: e.message };
  } finally {
    lock.releaseLock();
  }
}


// ================================================================
// SENSOR 3 — EXTERNAL TELEMETRY (onChange Trigger)
// ================================================================

/**
 * Fires on any spreadsheet change to BRAIN_TRUST_INDEX.
 * Scans the EXTERNAL_TELEMETRY sheet for rows where the Status
 * column (col D) is blank, converts each to a doc in RAW_EXHAUST,
 * and queues it as EXTERNAL_DATA.
 *
 * EXTERNAL_TELEMETRY sheet schema (set by _getOrCreateSheet):
 *   [Timestamp, Title, Content, Status, Payload_UID]
 *   col A         B      C        D       E
 *
 * A row is unprocessed when col D (Status) is empty.
 * After queuing: col D = 'QUEUED', col E = Payload_UID.
 *
 * The onChange event object does not identify which sheet changed.
 * The Status guard ensures each row is processed exactly once.
 *
 * Fires: on INSERT_ROW / OTHER_CHANGE on BRAIN_TRUST_INDEX.
 */
function sensor3_externalTelemetry(e) {
  // Filter to row-insertion events to avoid unnecessary scans on
  // every cell edit. Remove this guard if rows arrive via paste or
  // formula (which may fire OTHER_CHANGE instead of INSERT_ROW).
  if (e && e.changeType &&
      e.changeType !== 'INSERT_ROW' &&
      e.changeType !== 'OTHER_CHANGE') return;

  try {
    const props = PropertiesService.getScriptProperties();
    const rawId = props.getProperty('ID_00_RAW_EXHAUST');
    if (!rawId) return;

    const rawFolder = DriveApp.getFolderById(rawId);
    const ss        = _getSystemAsset(CFG.INDEX_NAME, 'INDEX_ID', false);
    const telSheet  = ss.getSheetByName(CFG.EXTERNAL_TELEMETRY_SHEET);
    if (!telSheet || telSheet.getLastRow() <= 1) return;

    // Cursor-based scan: only read rows added since the last successful run.
    // Without this, sensor3 reads the entire EXTERNAL_TELEMETRY sheet on
    // every onChange event across the whole spreadsheet — including edits
    // to unrelated tabs — and scales with total row count over time.
    // Backported from an earlier draft found in the reupload batch; the
    // rest of this system's sensors already avoid full-sheet rescans, this
    // one just hadn't been updated to match.
    const cursorKey   = 'KOS_SENSOR3_LAST_ROW';
    const lastKnown   = parseInt(props.getProperty(cursorKey) || '1');
    const currentLast = telSheet.getLastRow();

    // Cursor reset guard: if the sheet was manually cleared or truncated,
    // currentLast will be less than the stored lastKnown high-water mark.
    // Without resetting, the early-return below fires forever and sensor3
    // goes permanently silent after any manual sheet truncation.
    const effectiveLast = currentLast < lastKnown ? 1 : lastKnown;
    if (effectiveLast !== lastKnown) {
      props.setProperty(cursorKey, '1');
      console.log('[Sensor3] Cursor reset: sheet appears cleared ' +
        '(currentLast=' + currentLast + ' < lastKnown=' + lastKnown + ').');
    }

    // Nothing new since last scan
    if (currentLast <= effectiveLast) return;

    // Read only unscanned rows (from lastKnown+1 to currentLast)
    const scanFrom = Math.max(2, effectiveLast + 1);
    const scanRows = currentLast - scanFrom + 1;
    const data    = telSheet.getRange(scanFrom, 1, scanRows, 5).getValues();
    const staging = _getOrCreateSheet(ss, CFG.STAGING_SHEET);
    const ts      = Utilities.formatDate(
      new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
    let queued = 0;

    for (let i = 0; i < data.length; i++) {
      const [, title, content, status] = data[i];
      // Row offset in sheet = scanFrom + i (1-indexed)
      if (String(status).trim() !== '') continue;  // already handled

      const contentStr = String(content || '').trim();
      if (!contentStr) continue;

      const sheetRow = scanFrom + i;  // absolute sheet row (1-indexed)
      try {
        const uid       = _generateLogUUID(contentStr + sheetRow);
        const safeTitle = String(title || 'Untitled')
          .replace(/[^a-zA-Z0-9 _-]/g, '').substring(0, 40);
        const docName   = '[EXT]_' + uid + '_' + safeTitle;

        const docContent = [
          'EXTERNAL DATA INTAKE',
          'UID      : ' + uid,
          'Title    : ' + String(title || ''),
          'Ingested : ' + ts,
          '─────────────────────────────',
          '',
          contentStr,
        ].join('\n');

        const doc  = DocumentApp.create(docName);
        const dId  = doc.getId();
        doc.getBody().setText(docContent);
        doc.saveAndClose();
        DriveApp.getFileById(dId).moveTo(rawFolder);

        const docUrl   = DriveApp.getFileById(dId).getUrl();
        const didQueue = _queuePayload(uid, 'EXTERNAL_DATA', docUrl, dId, staging);

        telSheet.getRange(sheetRow, 4).setValue(didQueue ? 'QUEUED'     : 'DUPLICATE');
        telSheet.getRange(sheetRow, 5).setValue(didQueue ? uid          : '');
        if (didQueue) queued++;

      } catch (rowErr) {
        telSheet.getRange(sheetRow, 4)
          .setValue('ERROR: ' + rowErr.message.substring(0, 80));
        _reportError('sensor3:row' + sheetRow, rowErr, null);
      }
    }

    // Advance cursor to the last row we scanned, regardless of whether
    // rows were queued — prevents re-scanning already-processed empty rows.
    props.setProperty(cursorKey, String(currentLast));

    if (queued > 0) {
      SpreadsheetApp.flush();
      console.log('[Sensor3] EXTERNAL_DATA queued=' + queued);
    }

  } catch (e) {
    _reportError('sensor3_externalTelemetry', e, null);
  }
}


// ================================================================
// SENSOR 3 — WEB APP ENTRY POINT
// ================================================================

/**
 * Creates a single doc from text paste and queues it as
 * EXTERNAL_DATA. Also writes an audit row to EXTERNAL_TELEMETRY
 * with Status pre-set to 'QUEUED' so sensor3's onChange guard
 * skips it.
 *
 * Called by the web app via:
 *   google.script.run
 *     .withSuccessHandler(fn)
 *     .submitExternalData(text, title)
 *
 * @param  {string} text  Article, data, or research notes.
 * @param  {string} title Source name or title (optional).
 * @returns {Object} { success, uid, docUrl, message }
 */
function submitExternalData(text, title) {
  // Same unlocked check-then-append race as submitSessionLog — see the
  // comment there. Held across the whole duplicate-check-through-queue span.
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) {
    return { success: false, message: 'System busy — try again in a moment.' };
  }
  try {
    if (!text || text.trim().length < 20) {
      return { success: false, message: 'Content too short. Paste a full article or data block.' };
    }

    const contentStr = text.trim();
    // (title || 'Untitled').trim() only catches a falsy title — a
    // whitespace-only title (e.g. pasted from a form that always sends a
    // string) survives the `||` check, then trims down to '', bypassing
    // the 'Untitled' fallback entirely. Trim first, then fall back.
    const titleStr   = ((title || '').trim() || 'Untitled').substring(0, 100);
    const uid        = _generateLogUUID(contentStr);
    const ts         = Utilities.formatDate(
      new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');

    const props = PropertiesService.getScriptProperties();
    const rawId = props.getProperty('ID_00_RAW_EXHAUST');
    if (!rawId) {
      return { success: false, message: 'RAW_EXHAUST folder not set. Run deployFullSystem().' };
    }

    const ss      = _getSystemAsset(CFG.INDEX_NAME, 'INDEX_ID', false);
    const staging = _getOrCreateSheet(ss, CFG.STAGING_SHEET);

    // Duplicate guard — checked BEFORE creating a Doc, same pattern as
    // sensor1_scanInboundSessions/submitSessionLog. FIXED: this used to
    // rely on _queuePayload's fileId check below, which compares the
    // brand-new Doc's Drive file ID (always unique — freshly created
    // every call) against existing FILE_ID values, so it could never
    // fire; the "Duplicate" branch was unreachable dead code. Now checks
    // PAYLOAD_UID directly against this content's deterministic hash,
    // same as the session-log dedup checks.
    // Archived rows count too (see _archivedPayloadUids_).
    if (_stagingPayloadUids_(staging).concat(_archivedPayloadUids_(ss)).includes(uid)) {
      // duplicate:true lets the web app style this as "already handled,
      // no action needed" rather than a real failure.
      return { success: false, duplicate: true, message: 'Duplicate: this content has already been queued.' };
    }

    const rawFolder = DriveApp.getFolderById(rawId);
    const safeTitle = titleStr.replace(/[^a-zA-Z0-9 _-]/g, '').substring(0, 40);
    const docName   = '[EXT]_' + uid + '_' + safeTitle;

    const docContent = [
      'EXTERNAL DATA INTAKE',
      'UID      : ' + uid,
      'Title    : ' + titleStr,
      'Ingested : ' + ts,
      '─────────────────────────────',
      '',
      contentStr,
    ].join('\n');

    const doc  = DocumentApp.create(docName);
    const dId  = doc.getId();
    doc.getBody().setText(docContent);
    doc.saveAndClose();
    DriveApp.getFileById(dId).moveTo(rawFolder);

    const docUrl  = DriveApp.getFileById(dId).getUrl();
    const queued  = _queuePayload(uid, 'EXTERNAL_DATA', docUrl, dId, staging);

    if (!queued) {
      // Defensive fallback — should be unreachable now that the PAYLOAD_UID
      // check above runs first, but _queuePayload's own fileId check stays
      // in place as a second line of defense, same as everywhere else it's used.
      return { success: false, duplicate: true, message: 'Duplicate: this content has already been queued.' };
    }

    // Audit row in EXTERNAL_TELEMETRY — Status=QUEUED prevents sensor3 re-processing
    const telSheet = _getOrCreateSheet(ss, CFG.EXTERNAL_TELEMETRY_SHEET);
    telSheet.appendRow([new Date(), titleStr, contentStr, 'QUEUED', uid]);

    SpreadsheetApp.flush();

    return {
      success: true,
      uid,
      docUrl,
      message: 'EXTERNAL_DATA queued as PENDING_FLOW',
    };

  } catch (e) {
    _reportError('submitExternalData', e, null);
    return { success: false, message: e.message };
  } finally {
    lock.releaseLock();
  }
}


/**
 * SENSOR 3 — WEB APP ENTRY POINT: COG VERDICT (Seven Bridges council review)
 *
 * Records one cog's independent verdict on a shared council review
 * (SMP-002 — see 1_Config_And_Deploy.gs's scaffold doc + 6_Governance.gs's
 * compileCouncilVerdict_()). The Cog Review flow (30_SmpReview.gs) records
 * each cog's Studio verdict through it, and the web app's verdict form
 * records one by hand (a cog the flow couldn't review). It never
 * reads or compares against any other cog's verdict for the same council;
 * that's compileCouncilVerdict_()'s job, run only once all verdicts are in.
 *
 * Deliberately does NOT reuse submitSessionLog()/submitExternalData()'s
 * content-hash duplicate guard (_generateLogUUID() + "does this uid
 * already exist" check) — that logic assumes same-uid-means-duplicate-
 * content, which is backwards here: multiple verdicts are meant to SHARE
 * one council ID by design (BRIDGE_FIDELITY_001's "3+ non-APPROVED halts"
 * rule only means anything once several verdicts are grouped under the
 * same uid). The uid is the caller-supplied councilId directly, never a
 * content hash.
 *
 * Also intentionally skips the PENDING_FLOW → Studio → FLOW_COMPLETE
 * round-trip every other sensor in this file uses: a cog verdict arrives
 * already structured (the web app has the operator pick cogName/status
 * from a field/dropdown, not paste a blob of raw text needing AI
 * extraction), so there is nothing for Studio to do with it. The
 * STAGING_PIPELINE row is still written — queued straight into
 * FLOW_COMPLETE rather than PENDING_FLOW — purely so this submission shows
 * up in the same Queue tab / audit trail as every other payload type.
 * processInferenceQueue()'s regular sweep (3_Queue_Processor.gs) picks it
 * up on its next run like any other FLOW_COMPLETE row and appends the
 * COG_REGISTRY row via the normal processIntakePayload() path — no
 * special-casing needed there, since 'COG_VERDICT' isn't 'VECTOR_CLASSIFY'
 * and already falls through to processIntakePayload() as-is.
 *
 * Called by the web app via:
 *   google.script.run
 *     .withSuccessHandler(fn)
 *     .submitCogVerdict(councilId, cogName, status, summary)
 *
 * @param  {string} councilId  Shared ID for one council review run — the
 *   operator enters it once and reuses it for every verdict from that run.
 * @param  {string} cogName    Cog/persona name (the web app suggests
 *   CFG.PERSONAS via a datalist, not a hardcoded 7-option dropdown — the
 *   real persona count has drifted from "seven" at least once already;
 *   see CFG.PERSONAS's own naming note).
 * @param  {string} status     APPROVED | FLAG | VETO — the real documented
 *   Final_Status vocabulary (not "REJECTED").
 * @param  {string} summary    Free-text rationale for the verdict.
 * @returns {Object} { success, uid, docUrl, message }
 */
function submitCogVerdict(councilId, cogName, status, summary) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) {
    return { success: false, message: 'System busy — try again in a moment.' };
  }
  try {
    const councilIdStr = String(councilId || '').trim();
    const cogNameStr   = String(cogName   || '').trim();
    const statusStr    = String(status    || '').trim().toUpperCase();
    const summaryStr   = String(summary   || '').trim();

    if (!councilIdStr) {
      return { success: false, message: 'Council ID is required — use the same ID for every verdict from one review.' };
    }
    if (!cogNameStr) {
      return { success: false, message: 'Cog name is required.' };
    }
    if (['APPROVED', 'FLAG', 'VETO'].indexOf(statusStr) === -1) {
      return { success: false, message: 'Status must be APPROVED, FLAG, or VETO.' };
    }

    const props = PropertiesService.getScriptProperties();
    const rawId = props.getProperty('ID_00_RAW_EXHAUST');
    if (!rawId) {
      return { success: false, message: 'RAW_EXHAUST folder not set. Run deployFullSystem().' };
    }

    const ss      = _getSystemAsset(CFG.INDEX_NAME, 'INDEX_ID', false);
    const staging = _getOrCreateSheet(ss, CFG.STAGING_SHEET);

    // councilId IS the uid — shared on purpose across every verdict for
    // this review. See the function doc comment above for why this is
    // correct here even though it's backwards for every other sensor.
    const payload = {
      cog_registry: {
        cog_verdicts: [{ cog: cogNameStr, final_status: statusStr, summary: summaryStr }],
      },
    };
    const payloadJson = JSON.stringify(payload, null, 2);

    const rawFolder = DriveApp.getFolderById(rawId);
    const safeCog   = cogNameStr.replace(/[^a-zA-Z0-9 _-]/g, '').substring(0, 40);
    const docName   = '[COG_VERDICT]_' + councilIdStr + '_' + safeCog;

    const doc = DocumentApp.create(docName);
    const dId = doc.getId();
    // Doc content IS the final structured JSON, not raw text — no Studio
    // pass needed, since processInferenceQueue() reads FLOW_COMPLETE rows'
    // doc bodies as JSON directly (3_Queue_Processor.gs).
    doc.getBody().setText(payloadJson);
    doc.saveAndClose();
    DriveApp.getFileById(dId).moveTo(rawFolder);

    const docUrl = DriveApp.getFileById(dId).getUrl();

    // Queued directly as FLOW_COMPLETE (skipping PENDING_FLOW) — see the
    // function doc comment above. Not routed through _queuePayload(),
    // since that helper hardcodes PENDING_FLOW.
    staging.appendRow([
      new Date(),
      councilIdStr,
      'COG_VERDICT',
      docUrl,
      dId,
      'FLOW_COMPLETE',
      0,
    ]);

    SpreadsheetApp.flush();

    return {
      success: true,
      uid: councilIdStr,
      docUrl,
      message: 'Verdict recorded for council ' + councilIdStr + '. Will land in COG_REGISTRY on the next queue run.',
    };

  } catch (e) {
    _reportError('submitCogVerdict', e, null);
    return { success: false, message: e.message };
  } finally {
    lock.releaseLock();
  }
}


// ================================================================
// SHARED PIPELINE HELPERS
// ================================================================

/** Every Payload_UID in STAGING_PIPELINE, as strings. */
function _stagingPayloadUids_(staging) {
  if (staging.getLastRow() <= 1) return [];
  return staging
    .getRange(2, CFG.STAGING_COLS.PAYLOAD_UID + 1, staging.getLastRow() - 1, 1)
    .getValues().flat().map(String);
}

/**
 * Payload_UIDs in STAGING_ARCHIVE whose row did not end in failure.
 * archiveStagingPipeline() moves finished rows there, and the duplicate
 * guards used to read STAGING_PIPELINE alone, so once a log's rows were
 * archived the same log could be ingested again. A row archived with a
 * TERMINAL_FAILED_STATUSES status doesn't count, so a log that failed can
 * still be resubmitted.
 * STAGING_ARCHIVE columns: Archived_At, then STAGING_PIPELINE's seven.
 */
function _archivedPayloadUids_(ss) {
  const archive = ss.getSheetByName('STAGING_ARCHIVE');
  if (!archive || archive.getLastRow() <= 1) return [];
  const uidCol = CFG.STAGING_COLS.PAYLOAD_UID + 1;
  const statusCol = CFG.STAGING_COLS.STATUS + 1;
  return archive.getRange(2, 1, archive.getLastRow() - 1, statusCol + 1).getValues()
    .filter(r => {
      const status = String(r[statusCol]);
      return !TERMINAL_FAILED_STATUSES.some(p => status.startsWith(p));
    })
    .map(r => String(r[uidCol]));
}

/**
 * Appends a single row to STAGING_PIPELINE.
 * Guards against duplicate File_IDs before writing.
 *
 * @param  {string} payloadUid   Unique ID for this payload.
 * @param  {string} payloadType  SESSION_LOG | COG_EXHAUST | EXTERNAL_DATA
 * @param  {string} docUrl       Google Drive URL of the payload doc.
 * @param  {string} fileId       Google Drive File ID of the payload doc.
 * @param  {Sheet}  staging      Already-open STAGING_PIPELINE sheet.
 * @returns {boolean} true = row written; false = duplicate skipped.
 */
function _queuePayload(payloadUid, payloadType, docUrl, fileId, staging) {
  if (staging.getLastRow() > 1) {
    const existingIds = staging
      .getRange(2, CFG.STAGING_COLS.FILE_ID + 1, staging.getLastRow() - 1, 1)
      .getValues().flat().map(String);
    if (existingIds.includes(fileId)) return false;
  }
  staging.appendRow([
    new Date(),
    payloadUid,
    payloadType,
    docUrl,
    fileId,
    'PENDING_FLOW',
    0,
  ]);
  return true;
}


/**
 * Chunks raw text via _semanticChunker, creates one Drive doc
 * per chunk in rawFolder, and queues each via _queuePayload.
 *
 * Used by: sensor1_scanInboundSessions, submitSessionLog.
 * Not used for COG_EXHAUST or EXTERNAL_DATA (single-doc payloads).
 *
 * Also appends a SESSION_LOG intake event row for traceability.
 *
 * @param  {string} rawText      Full session log text.
 * @param  {string} payloadType  Payload type string (SESSION_LOG).
 * @param  {string} logUUID      Base UUID from _generateLogUUID.
 * @param  {Folder} rawFolder    03.4_RAW_EXHAUST Drive folder.
 * @param  {Sheet}  staging      Open STAGING_PIPELINE sheet.
 * @param  {Spreadsheet} ss      Open BRAIN_TRUST_INDEX spreadsheet.
 * @returns {number} Number of chunks queued: all of them, or it throws.
 */
function _chunkAndQueue(rawText, payloadType, logUUID, rawFolder, staging, ss) {
  const chunks = _semanticChunker(rawText);

  // All or nothing. Every chunk's doc is created before any is queued. A
  // chunk used to fail on its own (a Docs rate limit, say), get logged, and
  // be skipped, while the caller still moved the inbound file to _PROCESSED.
  // The duplicate check (any Payload_UID starting with this logUUID) then
  // refused a resubmission, so that part of the session was lost for good.
  // Now a failure trashes the docs already made and throws: nothing is
  // queued, the inbound file stays where it is, and the next run retries it
  // (sensor1 quarantines it after CFG.SENSOR1_QUARANTINE_THRESHOLD tries).
  const made = [];
  let current = 0;
  try {
    chunks.forEach((chunkText, idx) => {
      current = idx + 1;
      const padded = (idx + 1).toString().padStart(2, '0');
      const doc = DocumentApp.create('[CHUNK_' + padded + ']_' + logUUID);
      const dId = doc.getId();              // BUG-03 pattern: capture ID first
      made.push({ uid: logUUID + '_CH' + padded, id: dId });
      doc.getBody().setText(chunkText);
      doc.saveAndClose();
      DriveApp.getFileById(dId).moveTo(rawFolder);
    });
  } catch (chunkErr) {
    made.forEach((m) => {
      try { DriveApp.getFileById(m.id).setTrashed(true); } catch (_) {}
    });
    throw new Error('Could not create chunk ' + current + ' of ' + chunks.length +
      ' for ' + logUUID + ' (' + chunkErr.message + '). Nothing was queued; the log will be retried.');
  }

  // One write for every chunk row, so a session is never left half-queued.
  const rows = made.map((m) => [
    new Date(), m.uid, payloadType, DriveApp.getFileById(m.id).getUrl(), m.id, 'PENDING_FLOW', 0,
  ]);
  staging.getRange(staging.getLastRow() + 1, 1, rows.length, 7).setValues(rows);
  const queued = rows.length;

  // One VECTOR_MATRIX row per session: queue the session's classification
  // parts alongside its Curator chunks (20_VectorClassifySessions.gs). A
  // failure here never blocks intake; the backfill can queue it later.
  if (payloadType === 'SESSION_LOG') {
    try {
      _queueClassifyParts_(rawText, logUUID, rawFolder, staging);
    } catch (vcErr) {
      _reportError('_chunkAndQueue:VECTOR_CLASSIFY:' + logUUID, vcErr, null);
    }
  }

  // SESSION_LOG row for intake traceability (non-critical). Its columns
  // follow the sheet's header: Session_Type is SENSOR_INTAKE, which tells
  // it from a processed session.
  try {
    const sessionLog = _getOrCreateSheet(ss, CFG.SESSION_LOG_SHEET);
    sessionHarnessHeader_(sessionLog); // 37: which harness wrote the log
    sessionLog.appendRow([
      logUUID, new Date(), 'SENSOR_INTAKE', '',
      CFG.SYSTEM_VERSION,
      chunks.length + ' chunk(s) created (' + payloadType + ')',
      sessionHarness_(rawText),
    ]);
  } catch (_) {}

  return queued;
}


/**
 * Splits rawText into groups of consecutive lines, each group under
 * ~maxChars, WITHOUT ever splitting inside a line — a group boundary only
 * ever falls where a '\n' already was in the original text. That's what
 * lets _archiveRawLog_() write in bounded pieces and still reconstruct
 * the exact original byte content: groups.join('\n') === rawText always,
 * for any maxChars, because splitting rawText by '\n' and regrouping
 * those same lines (never re-slicing a line itself) can only ever put
 * '\n' back exactly where split() removed one.
 *
 * A single line longer than maxChars becomes its own (oversized) group
 * rather than being cut mid-line — acceptable: the goal is bounding the
 * NUMBER of edits each commit spans, not an absolute
 * per-write ceiling, and real session logs are line-oriented text, not
 * one unbroken multi-megabyte line.
 */
function _groupLinesForArchiveWrite_(rawText, maxChars) {
  maxChars = maxChars || CFG.ARCHIVE_WRITE_CHUNK_CHARS;
  const lines = rawText.split('\n');
  const groups = [];
  let current = [];
  let currentLen = 0;

  lines.forEach((line) => {
    current.push(line);
    currentLen += line.length + 1; // +1 for the '\n' this line needs when rejoined
    if (currentLen >= maxChars) {
      groups.push(current.join('\n'));
      current = [];
      currentLen = 0;
    }
  });
  if (current.length > 0) groups.push(current.join('\n'));
  return groups;
}

/**
 * Archives rawText as a new Drive doc named rawDocName in rawFolder — the
 * shared write both sensor1_scanInboundSessions() and submitSessionLog()
 * used to duplicate (incident diagnosis #5: "the second copy would
 * otherwise be one more place future changes have to remember to make").
 *
 * FIX (incident diagnosis #4): the original single
 * `doc.getBody().setText(wholeRawText)` call can throw "Too many changes
 * applied before saving document..." once a log is large or emoji-dense
 * enough — a real Google Docs internal change-tracking limit, not a logic
 * bug. Writes in bounded, line-safe groups (_groupLinesForArchiveWrite_())
 * instead, committing every CFG.ARCHIVE_WRITE_FLUSH_EVERY groups to force
 * incremental persistence rather than accumulating the whole write as one
 * uncommitted batch.
 *
 * That commit is saveAndClose() followed by a reopen, which is the only
 * mechanism DocumentApp actually has. This used to call
 * `DocumentApp.flush()` — a method that does not exist on DocumentApp
 * (only SpreadsheetApp has flush()), so every archive write past the
 * first CFG.ARCHIVE_WRITE_FLUSH_EVERY groups threw "DocumentApp.flush is
 * not a function" instead of the change-limit error it was added to
 * prevent. saveAndClose() invalidates its own Document and Body handles,
 * so both are re-fetched after each commit.
 *
 * A brand-new Body starts with exactly one (empty) paragraph in real Docs
 * — the first group reuses that paragraph via setText() instead of
 * appendParagraph(), so the archived doc never gains a stray leading
 * empty line. (This sandbox's DocumentApp mock starts a fresh Body with
 * ZERO paragraphs rather than one, unlike real Docs — the
 * body.getNumChildren() > 0 check below is what makes this function
 * correct either way, not a mock-specific accommodation.)
 *
 * Same not-already-archived guard both call sites already had, now in
 * one place: a no-op if rawDocName already exists in rawFolder.
 *
 * @param  {Folder} rawFolder   03.4_RAW_EXHAUST Drive folder.
 * @param  {string} rawDocName  '[RAW]_' + logUUID.
 * @param  {string} rawText     Full, untouched raw log text.
 * @returns {boolean} true if a new doc was written; false if rawDocName
 *          already existed (nothing written — same guard as before).
 */
function _archiveRawLog_(rawFolder, rawDocName, rawText) {
  if (rawFolder.getFilesByName(rawDocName).hasNext()) return false;

  let rawDoc = DocumentApp.create(rawDocName);
  const rawDId = rawDoc.getId();
  let body   = rawDoc.getBody();

  const groups = _groupLinesForArchiveWrite_(rawText);
  let sinceFlush = 0;
  groups.forEach((groupText, idx) => {
    if (idx === 0 && body.getNumChildren() > 0) {
      body.getChild(0).asParagraph().setText(groupText);
    } else {
      body.appendParagraph(groupText);
    }
    sinceFlush++;
    if (sinceFlush >= CFG.ARCHIVE_WRITE_FLUSH_EVERY) {
      rawDoc.saveAndClose();
      rawDoc = DocumentApp.openById(rawDId);
      body = rawDoc.getBody();
      sinceFlush = 0;
    }
  });

  rawDoc.saveAndClose();
  DriveApp.getFileById(rawDId).moveTo(rawFolder);
  DriveApp.getFileById(rawDId).setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.EDIT);
  return true;
}


/**
 * Per-file failure counter for sensor1_scanInboundSessions(), backing its
 * quarantine escalation (incident diagnosis #4: "a file that fails once
 * stays in the inbound folder and gets retried in full on every future
 * run, forever" — every other stage in this pipeline has an escalation
 * path; this sensor didn't). Stored as one small JSON blob keyed by Drive
 * file ID, same shape KOS_PROMOTED_VECTORS already uses — a per-file
 * Script Property would work too, but this is one property to reason
 * about instead of one per ever-failed file.
 *
 * @returns {number} the new failure count for fileId, after incrementing.
 */
function _recordSensor1Failure_(fileId) {
  const props = PropertiesService.getScriptProperties();
  const counts = JSON.parse(props.getProperty(CFG.PROP.SENSOR1_FAILURE_COUNTS) || '{}');
  counts[fileId] = (counts[fileId] || 0) + 1;
  props.setProperty(CFG.PROP.SENSOR1_FAILURE_COUNTS, JSON.stringify(counts));
  return counts[fileId];
}

/** Clears fileId's failure count — called once it's quarantined (or on
 * eventual success, so a transient failure doesn't count against a file
 * that later processes cleanly). */
function _clearSensor1Failure_(fileId) {
  const props = PropertiesService.getScriptProperties();
  const counts = JSON.parse(props.getProperty(CFG.PROP.SENSOR1_FAILURE_COUNTS) || '{}');
  if (fileId in counts) {
    delete counts[fileId];
    props.setProperty(CFG.PROP.SENSOR1_FAILURE_COUNTS, JSON.stringify(counts));
  }
}


// ================================================================
// END 2_Ingestion_Sensors.gs
// KOS v8.0 — The Headless Studio Edition
// Next file: 3_Queue_Processor.gs
// ================================================================
