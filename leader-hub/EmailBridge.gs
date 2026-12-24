/**
 * LeaderHub EmailBridge — Apps Script (Google Apps Script)
 * Deploy as: Web App → Execute as Me → Anyone in domain
 * (appsscript.json's webapp.access is "DOMAIN" — this used to also say "or
 * Anyone with link" here, which was never actually true of the manifest and
 * would have been a materially worse exposure if it had been; fixed as part
 * of the doPost() auth-gate fix below.)
 *
 * POST endpoints (JSON body with "action" field) — FIX (security finding):
 * doPost() used to have no caller-identity check at all, so with
 * webapp.access "DOMAIN" every action below was reachable, completely
 * unauthenticated, by any signed-in ccpsnet.net account. Now gated to the
 * same owner-only check doGet() already uses (see doPost()'s own comment,
 * below the action table) for every action except the two Organization
 * Sync actions marked (†), which stay open to any SAME-DOMAIN account by
 * design — a co-advisor's own separate LeaderHub deployment calls THIS
 * owner's URL for exactly those two. That domain boundary is now enforced
 * in this file's own code (_isSameDomainAsOwner_()), not just left to
 * appsscript.json's webapp.access setting:
 *   action: "subPlan"       → Create Google Doc sub plan  → {ok, docUrl}
 *   action: "bragEmail"     → Send an email via MailApp          → {ok}
 *   action: "aiDraft"       → Queue an AI drafting job      → {ok, jobId}
 *   action: "checkAiJob"    → Poll a queued AI job          → {ok, status, result|error}
 *   action: "flowHealth"    → Lifetime per-type AI job stats → {ok, stats, types}
 *   action: "pushOrgSync"   → Publish an org snapshot       → {ok, updatedAt} | {ok:false, conflict:true, ...}  (†)
 *   action: "pullOrgSync"   → Fetch an org's synced state   → {ok, found, ...}  (†)
 *   action: "listOrgSyncs"  → List orgs shared on this bridge → {ok, orgs:[...]}
 *
 * Setup:
 *   1. script.google.com → New Project → paste this file
 *   2. Deploy → New Deployment → Web App
 *      Execute as: Me | Access: Anyone in CCPS domain
 *   3. Copy /exec URL → LeaderHub Settings → Email Bridge URL
 *   4. Project Settings → Script Properties → set OWNER_EMAIL to your own
 *      Google account (same property doGet()'s gate already requires —
 *      see Code.gs) — until set, every owner-only action above fails
 *      closed, same fail-closed convention as OWNER_EMAIL itself.
 *
 * AI drafting (optional): see LEADERHUB_AI_FLOW_SETUP.md for how "aiDraft"/
 * "checkAiJob" bifurcate into a GAS-side job queue (this file) plus a
 * separate Google Workspace Flow that does the actual Gemini call — no
 * developer API key involved anywhere, same pattern kos-personal/cas-ccps
 * use for their own Studio/Flow integrations. This file works exactly as
 * before with zero setup if you never touch that doc — aiDraft/checkAiJob
 * just sit in a PENDING queue forever with no Flow watching them, and the
 * client already falls back to its own local draft when that happens.
 *
 * Co-advisor Organization sharing (optional): see the "Organization Sync"
 * section below and leader-hub/README.md for the access model — because
 * this Web App runs "Execute as Me," whichever advisor deploys it owns the
 * backing Spreadsheet and a co-advisor never needs Google Drive sharing
 * permissions of their own; they just need this same /exec URL. Nothing
 * here is enabled until a teacher actually shares an organization from
 * Settings → Organizations, and it's a separate spreadsheet from the AI
 * Queue above — sharing one feature doesn't expose the other's data.
 */

const CONFIG = {
  subPlanFolderId: '',            // Drive folder ID for sub plans ('' = root)
  // FIXED (external product review, Finding 9 / "this month" hardcoded-
  // credentials cleanup): was a real personal email baked into committed
  // source. Blank like subPlanFolderId above — bragEmail_() (below) already
  // falls back to body.to when the client sends its own recipient, so this
  // only matters as a same-account fallback; fill in your own address here
  // in a local, uncommitted edit, same as any other Script Property you'd
  // normally set per-deployment.
  defaultBragTo:   '',
};

// ── Entry points ──────────────────────────────────────────────────────────────
//
// NOTE (server-migration Phase 2): doPost()'s action dispatch is now
// factored into _lhDispatchAction_() below, shared with Code.gs's
// lhApiCall_() (the google.script.run entry point the same-origin client
// uses instead of doPost() once served by the deployed web app) — one
// action table, not two that could silently drift apart.

function _lhDispatchAction_(action, body) {
  if (action === 'subPlan')      return createSubPlanDoc_(body);
  if (action === 'bragEmail')    return createBragDraft_(body);
  if (action === 'aiDraft')      return queueAiJob_(body);
  if (action === 'checkAiJob')   return checkAiJob_(body);
  if (action === 'flowHealth')   return getFlowHealth_();
  if (action === 'pushOrgSync')  return pushOrgSync_(body);
  if (action === 'pullOrgSync')  return pullOrgSync_(body);
  if (action === 'listOrgSyncs') return listOrgSyncs_(body);
  return { ok: false, error: 'Unknown action: ' + action };
}

// FIX (security finding — gas-lint's web-app-auth-check): doPost() used to
// have NO caller-identity check in its own body at all. appsscript.json's
// webapp.access is "DOMAIN" ("Anyone in your domain"), not "MYSELF" the way
// kos-personal's equivalent is — so, unlike there, the manifest access level
// alone was never a sufficient gate: every action below was reachable,
// completely unauthenticated, by any signed-in ccpsnet.net account that
// found this URL, including creating a real Doc in the owner's Drive
// (subPlan), sending a real email from the owner's account (bragEmail),
// and enumerating every Organization Sync org on this bridge with no
// orgId needed at all (listOrgSyncs).
//
// Gated to the same single-owner check doGet() already uses
// (_isAuthorizedOwner_()/getConfig_(), Code.gs — same GAS project/execution
// scope, so both are already in scope here) — for every action EXCEPT
// Organization Sync's push/pull, which stay open by design: a co-advisor's
// own, wholly separate LeaderHub deployment (their own OWNER_EMAIL, per
// Code.gs's header) calls THIS owner's /exec URL for exactly those two
// actions — gating them to owner-only would break the feature outright, not
// tighten it. listOrgSyncs is NOT covered by that exception: a co-advisor's
// own client already knows the specific orgId it wants to push/pull, so it
// never needs "list everything on this bridge" — only the owner's own
// Settings → Organizations page does.
//
// FIX (follow-up hardening — "tighten the org exploit, at the very least
// make it domain locked"): push/pull used to rely ENTIRELY on
// appsscript.json's webapp.access ("DOMAIN") to keep them same-domain —
// nothing in this file's own code enforced it, so a deployment later
// reconfigured to a looser access level (accidentally, by a co-advisor
// following stale setup notes, or a future edit) would have silently
// widened push/pull to the whole internet with no code change at all.
// _isSameDomainAsOwner_() below is a second, independent, in-code
// enforcement of the SAME boundary the manifest is supposed to provide —
// derived from OWNER_EMAIL's own domain rather than a hardcoded
// "ccpsnet.net", since a colleague forking this repo (Code.gs's header)
// sets their own OWNER_EMAIL on a different domain entirely. This does NOT
// fully close the exploit: orgId itself is still a short, human-chosen slug
// ("deca", "fbla" — see _parseOrgJson(), leader-hub/src/11-...html), not a
// random token, so anyone else already inside the SAME domain can still
// guess a common one. Closing that fully needs a real per-org share token —
// a larger design change, deliberately not folded into this pass; this is
// the "at the very least" floor, not the ceiling.
// 2026-11-15: the ceiling is the co-advisor allowlist above doPost()
// (ORG_SYNC_CO_ADVISORS): the owner plus named co-advisors, warn-only until
// the owner sets it.
const LH_OWNER_ONLY_ACTIONS = [
  'subPlan', 'bragEmail', 'aiDraft', 'checkAiJob',
  'flowHealth', 'listOrgSyncs',
];

const LH_DOMAIN_LOCKED_ACTIONS = ['pushOrgSync', 'pullOrgSync'];

function _isOwnerOnlyAction_(action) {
  return LH_OWNER_ONLY_ACTIONS.indexOf(action) !== -1;
}

function _isDomainLockedAction_(action) {
  return LH_DOMAIN_LOCKED_ACTIONS.indexOf(action) !== -1;
}

// Extracts the part after '@', lowercased. '' for anything without an '@'
// (an empty/malformed email) rather than throwing — every caller below
// treats '' as "no domain," which fails the comparison closed.
function _emailDomain_(email) {
  const at = String(email || '').indexOf('@');
  return at === -1 ? '' : String(email).slice(at + 1).toLowerCase();
}

// Same-domain check for the two actions a co-advisor's OWN separate
// deployment is meant to reach (see the block comment above). Deliberately
// NOT the same check as _isAuthorizedOwner_() — that requires the exact
// SAME account as OWNER_EMAIL; this only requires the SAME domain as
// OWNER_EMAIL, which is the actual boundary Organization Sync's design
// needs. Fails closed (false) if either email is missing or malformed —
// including the known Apps Script gotcha where Session.getActiveUser()
// returns '' for an external viewer under some Workspace identity-
// visibility settings, same caveat KOS_OWNER_EMAIL's own setup notes
// flag; if legitimate co-advisor push/pull calls start failing after this
// ships, check that first before assuming a logic bug here.
function _isSameDomainAsOwner_(cfg) {
  const ownerDomain  = _emailDomain_(cfg && cfg.ownerEmail);
  const callerDomain = _emailDomain_(Session.getActiveUser().getEmail());
  return !!ownerDomain && !!callerDomain && ownerDomain === callerDomain;
}

// ── Who may push and pull an organization (2026-11-15) ──────────────────────
// The domain lock above lets ANY account in the owner's domain push or pull
// any org whose id it can guess ("deca", "fbla"), and student accounts share
// that domain: a student could read a roster (members' and parents' contact
// details) or overwrite it. The legitimate callers are exactly two:
//   - the owner, from their own page (lhOrgSyncCall(), owner-gated in
//     Code.gs, which runs the action here without coming through doPost);
//   - a co-advisor, from their OWN LeaderHub deployment: its server relays
//     the call here with the co-advisor's token (lhOrgSyncCall_() below),
//     so doPost sees the co-advisor's account.
// No student-facing page calls these. So the fix is an allowlist: the owner
// plus the co-advisors named in the Script Property ORG_SYNC_CO_ADVISORS
// (emails, comma- or space-separated; "none" for the owner alone).
//
// Setting that property is the one step that turns enforcement on. Until it
// is set, an account in the domain that isn't the owner is still let
// through, as before, but counted: Logger gets one line (never the
// account), and ORG_SYNC_UNLISTED_CALLS holds {count, last} so the owner can
// see whether anyone unlisted calls before switching it on. Turning it on
// without a step would lock out a co-advisor already syncing.
const ORG_SYNC_CO_ADVISORS_PROP = 'ORG_SYNC_CO_ADVISORS';
const ORG_SYNC_UNLISTED_PROP = 'ORG_SYNC_UNLISTED_CALLS';

// The configured co-advisors, lowercased, or null when the property is unset
// (warn-only). "none" (or a value with no email in it) is an empty list:
// the owner alone.
function _orgSyncCoAdvisors_() {
  const raw = PropertiesService.getScriptProperties().getProperty(ORG_SYNC_CO_ADVISORS_PROP);
  if (raw === null || raw === undefined || String(raw).trim() === '') return null;
  return String(raw).split(/[\s,;]+/).map(function (s) { return s.trim().toLowerCase(); })
    .filter(function (s) { return s.indexOf('@') > 0; });
}

// { allowed, enforced } for the account calling doPost now. The owner is
// always allowed. Enforced only once ORG_SYNC_CO_ADVISORS is set.
function _orgSyncCallerAllowed_(cfg) {
  const who = String(Session.getActiveUser().getEmail() || '').trim().toLowerCase();
  const owner = String((cfg && cfg.ownerEmail) || '').trim().toLowerCase();
  const list = _orgSyncCoAdvisors_();
  if (who && owner && who === owner) return { allowed: true, enforced: list !== null };
  if (list === null) return { allowed: false, enforced: false };
  return { allowed: !!who && list.indexOf(who) !== -1, enforced: true };
}

// Warn-only: counts an unlisted caller. Never records who.
function _orgSyncNoteUnlisted_(action) {
  const props = PropertiesService.getScriptProperties();
  let seen = { count: 0, last: '' };
  try { seen = JSON.parse(props.getProperty(ORG_SYNC_UNLISTED_PROP) || '{}'); } catch (e) { seen = {}; }
  const next = { count: (Number(seen.count) || 0) + 1, last: new Date().toISOString() };
  props.setProperty(ORG_SYNC_UNLISTED_PROP, JSON.stringify(next));
  Logger.log('[OrgSync] ' + action + ' by an account that is not the owner and ORG_SYNC_CO_ADVISORS is not set: ' +
    'allowed (warn-only). Set ORG_SYNC_CO_ADVISORS to the co-advisors\' emails, or "none", to enforce. Unlisted calls so far: ' + next.count + '.');
}

function doPost(e) {
  try {
    const body   = JSON.parse(e.postData.contents || '{}');
    const action = body.action || '';
    const cfg    = getConfig_();

    if (_isOwnerOnlyAction_(action) && !_isAuthorizedOwner_(cfg)) {
      return jsonResponse_({ ok: false, error: 'Not authorized.' });
    }
    if (_isDomainLockedAction_(action) && !_isSameDomainAsOwner_(cfg)) {
      return jsonResponse_({ ok: false, error: 'Not authorized.' });
    }
    if (_isDomainLockedAction_(action)) {
      const gate = _orgSyncCallerAllowed_(cfg);
      if (!gate.allowed && gate.enforced) {
        return jsonResponse_({ ok: false, error: 'Not authorized: ask the advisor who shared this organization to add you as a co-advisor.' });
      }
      if (!gate.allowed) _orgSyncNoteUnlisted_(action);
    }

    return jsonResponse_(_lhDispatchAction_(action, body));
  } catch (err) {
    return jsonResponse_({ ok: false, error: err.message });
  }
}

// ── Sub plan → Google Doc ─────────────────────────────────────────────────────

function createSubPlanDoc_(body) {
  const { date, plan } = body;
  if (!plan) return { ok: false, error: 'No plan text provided' };

  const dateLabel = date
    ? Utilities.formatDate(new Date(date + 'T12:00:00'), Session.getScriptTimeZone(), 'MMMM d, yyyy')
    : Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'MMMM d, yyyy');

  const doc = DocumentApp.create('Sub Plan — ' + dateLabel);
  if (CONFIG.subPlanFolderId) {
    const file   = DriveApp.getFileById(doc.getId());
    const folder = DriveApp.getFolderById(CONFIG.subPlanFolderId);
    folder.addFile(file);
    DriveApp.getRootFolder().removeFile(file);
  }

  const b = doc.getBody();
  b.clear();
  const title = b.appendParagraph('Sub Plan — ' + dateLabel);
  title.setHeading(DocumentApp.ParagraphHeading.HEADING1);

  plan.split('\n\n').forEach(section => {
    const trimmed = section.trim();
    if (!trimmed) return;
    if (/^[A-Z][A-Z &\-\/]{3,}$/.test(trimmed)) {
      // The confidential notes start their own page, so they can be kept apart.
      if (/CONFIDENTIAL$/.test(trimmed)) b.appendPageBreak();
      b.appendParagraph(trimmed).setHeading(DocumentApp.ParagraphHeading.HEADING2);
    } else {
      trimmed.split('\n').forEach(line => { if (line.trim()) b.appendParagraph(line.trim()); });
      b.appendParagraph('');
    }
  });

  doc.saveAndClose();
  return { ok: true, docUrl: 'https://docs.google.com/document/d/' + doc.getId() + '/edit' };
}

// ── Brag email → sent via MailApp ───────────────────────────────────────────────
// HISTORY: this has moved twice now. It started as GmailApp.createDraft()
// (gmail.compose); Round 2 (chasing a live OAuth-consent-dialog crash,
// hypothesizing GmailApp/its scopes as the trigger) swapped it for a
// queue + MailApp-to-owner pattern; once the crash was traced to the
// assembled page's per-<script>-tag size — unrelated to OAuth scope
// composition — it was reverted back to GmailApp.createDraft(). Then a
// live redeploy of that size-based fix (build-time script splitting +
// let/const hoisting) STILL crashed on a brand-new project/script ID,
// which reopens the question of what's actually triggering it. Walking
// the Gmail scope back out again (this function, and gmail.compose from
// appsscript.json) is round 4 of narrowing the OAuth surface while that's
// being re-investigated — see leader-hub/HISTORY.md's newest entry.
// MailApp.sendEmail() sends immediately (no draft to review first) and
// only needs script.send_mail, the least Gmail-adjacent scope available.
function createBragDraft_(body) {
  const to      = body.to      || CONFIG.defaultBragTo;
  const subject = body.subject || 'Weekly Wins';
  const text    = body.body    || '(No content)';
  MailApp.sendEmail(to, subject, text);
  return { ok: true };
}

// ── AI job queue — bifurcated backend for AI drafting ─────────────────────────
// This file (GAS) only ever does deterministic work: create the job row,
// hand back a jobId, and later read whatever row a Flow wrote into.
// It never calls Gemini itself and never holds an API key. The actual
// generation happens in a separate Google Workspace Flow (built by hand in
// the Workspace UI, not code — see LEADERHUB_AI_FLOW_SETUP.md) that polls
// this sheet for PENDING rows, calls Gemini via its own "Generate content"
// connector step (using the Workspace account's built-in Gemini access,
// not a developer API key), and writes the result back. Same Bifurcation
// Boundary kos-personal/cas-ccps already use for their own Studio/Flow
// integrations — GAS orchestrates state, the Flow only ever generates text.

const AI_QUEUE_SHEET_PROP = 'AI_QUEUE_SHEET_ID';
const AI_QUEUE_SHEET_NAME = 'AI_Queue';
const AI_QUEUE_HEADERS    = ['Timestamp', 'JobId', 'Type', 'Payload', 'Status', 'Result', 'Error'];
// Column indices (0-based) matching the header row above.
const AIQ_COL = { TIMESTAMP: 0, JOB_ID: 1, TYPE: 2, PAYLOAD: 3, STATUS: 4, RESULT: 5, ERROR: 6 };
// Rows older than this are swept on every checkAiJob_ call, whether or not
// they were ever claimed — a Flow that's never been built (or is
// mid-setup) would otherwise let PENDING rows accumulate forever with
// nothing ever reading them back out.
const AI_QUEUE_MAX_AGE_MS = 2 * 60 * 60 * 1000; // 2 hours

function _getAiQueueSheet_() {
  const prop = PropertiesService.getScriptProperties();
  let id = prop.getProperty(AI_QUEUE_SHEET_PROP);
  let ss;
  if (id) {
    ss = _lhOpenOwnSheet_(id, AI_QUEUE_SHEET_PROP); // null only when it is gone: made again below
  }
  if (!ss) {
    ss = SpreadsheetApp.create('LeaderHub AI Queue');
    prop.setProperty(AI_QUEUE_SHEET_PROP, ss.getId());
  }
  let sheet = ss.getSheetByName(AI_QUEUE_SHEET_NAME);
  if (!sheet) {
    sheet = ss.getSheets()[0];
    sheet.setName(AI_QUEUE_SHEET_NAME);
    sheet.appendRow(AI_QUEUE_HEADERS);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function queueAiJob_(body) {
  const type    = body.type    || '';
  const payload = body.payload || {};
  if (!type) return { ok: false, error: 'Missing job type' };

  const jobId = Utilities.getUuid();
  const sheet = _getAiQueueSheet_();
  sheet.appendRow([new Date(), jobId, type, JSON.stringify(payload), 'PENDING', '', '']);
  _bumpFlowStat_(type, 'submitted');
  return { ok: true, jobId };
}

function checkAiJob_(body) {
  const jobId = body.jobId || '';
  if (!jobId) return { ok: false, error: 'Missing jobId' };

  const sheet = _getAiQueueSheet_();
  const data  = sheet.getDataRange().getValues();
  const now   = Date.now();
  // Sweep stale rows (any status — a never-claimed PENDING row is just as
  // much a leak as an orphaned COMPLETE one) from the bottom up so deleting
  // a row doesn't shift the index of rows still to be checked. Deliberately
  // skips the target jobId's own row here — deleting it (if applicable)
  // happens below, against a fresh read, to avoid computing its row number
  // from indices this loop may have already invalidated by deleting rows
  // that sat between it and the rows already swept.
  //
  // Say/Do Ledger cross-portfolio Flow Health extension: this sweep is the
  // ONLY place a swept-but-never-claimed job is ever seen again — the row
  // is gone immediately after. Count it here (sweptUnclaimed), against
  // whatever status it happened to still be in, or that job type's whole
  // history is invisible to the AI Flow Health panel: a job stuck PENDING
  // forever because no Flow is built for its type would otherwise vanish
  // with zero trace, indistinguishable from a type nobody's ever used.
  for (let i = data.length - 1; i >= 1; i--) {
    const row = data[i];
    if (row[AIQ_COL.JOB_ID] === jobId) continue;
    // A row whose time can't be read can never age out, so it is swept, and said (CAS 5.12).
    const at = new Date(row[AIQ_COL.TIMESTAMP]).getTime();
    if (isNaN(at)) Logger.log('[AIQ] Sweeping a row with an unreadable timestamp (row ' + (i + 1) + ').');
    const age = isNaN(at) ? Infinity : now - at;
    if (age > AI_QUEUE_MAX_AGE_MS) {
      if (String(row[AIQ_COL.STATUS] || 'PENDING') === 'PENDING') {
        _bumpFlowStat_(row[AIQ_COL.TYPE], 'sweptUnclaimed');
      }
      sheet.deleteRow(i + 1);
    }
  }

  // Fresh read — the sweep above may have shifted every row's real sheet
  // position, so a jobId's index has to be looked up again, not reused
  // from the pre-sweep `data` array.
  const data2     = sheet.getDataRange().getValues();
  const rowIndex2 = data2.findIndex(r => r[AIQ_COL.JOB_ID] === jobId); // 0-based within data2, -1 if absent
  if (rowIndex2 < 1) return { ok: true, status: 'NOT_FOUND' };
  const found = data2[rowIndex2];

  const status = found[AIQ_COL.STATUS] || 'PENDING';
  if (status === 'PENDING') return { ok: true, status: 'PENDING' };

  // COMPLETE or ERROR — hand it back once, then remove the row. The client
  // is the only reader; there's nothing left to keep this row around for.
  sheet.deleteRow(rowIndex2 + 1);

  if (status === 'ERROR') {
    _bumpFlowStat_(found[AIQ_COL.TYPE], 'errored');
    return { ok: true, status: 'ERROR', error: found[AIQ_COL.ERROR] || 'Unknown error' };
  }

  // Plausibility gate — same defense as cas-ccps's _fiCheckPlausibility_
  // (37_FlowInputBuilder.js) and kos-personal's _srCheckGroundedness_
  // (12_StudioReturnHarvest.gs): a Flow can return well-formed text
  // without ever engaging with what it was actually asked to write about.
  // Checked here, not in a separate harvest pass, because this file
  // deletes the row the moment its outcome is read — there is no later
  // pass to check it in. A failure is handed back as ERROR rather than
  // COMPLETE: the client's own documented fallback (pollAiJob_ returns
  // null on ERROR, every call site already falls through to its local
  // deterministic draft) is exactly the "touch nothing you can't trust"
  // behavior this needs, with no new client-side handling required.
  const resultText = found[AIQ_COL.RESULT] || '';
  const plausibility = _checkAiResultPlausible_(found[AIQ_COL.TYPE], found[AIQ_COL.PAYLOAD], resultText);
  if (!plausibility.ok) {
    _bumpFlowStat_(found[AIQ_COL.TYPE], 'suspectFabrication');
    console.warn('[EmailBridge] job ' + jobId + ' (' + found[AIQ_COL.TYPE] + ') SUSPECT_FABRICATION: ' +
      plausibility.reason);
    return { ok: true, status: 'ERROR',
      error: 'AI_SUSPECT_FABRICATION: the draft didn\'t look grounded in what was asked' };
  }

  _bumpFlowStat_(found[AIQ_COL.TYPE], 'completed');
  return { ok: true, status: 'COMPLETE', result: resultText };
}

// ── AI result plausibility gate ─────────────────────────────────────────────
// Same shape as cas-ccps's/kos-personal's own gates, adapted for a system
// with no live document read to close and no FERPA boundary blocking this
// file from seeing its own Payload column — it already wrote that column
// itself, so checking Result against the FULL payload (not a narrowed
// subset) crosses no new boundary the way it would have for cas-ccps's
// Flow 2. Not a fact-checker: catches a model that says it lacked context,
// or one that produced generic text sharing none of the job's own
// distinguishing content — not one that engaged with the payload but got
// the substance wrong.
// GENERATED from shared/flow-harness/plausibility-phrases.json — do not
// hand-edit; run `node tools/flow-harness-sync/sync-plausibility-phrases.js`.
// Canonical across all three systems' plausibility/groundedness gates
// (redundancy review B1 / flow-harness proposal Phase 0) — this file's own
// runtime code stays separate from cas-ccps/kos-personal's (GAS has no
// cross-project function calls), only this DATA is unified so the three
// gates can't silently disagree on what counts as "the model said it
// couldn't access something."
const AI_NON_ACCESS_PATTERNS = [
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
  /((?:can['’]t\s+access|cannot\s+access|could\s+not\s+open|couldn['’]t\s+open|do\s+not\s+have|don['’]t\s+have|insufficient\s+(?:context|information)|no\s+access\s+to|not\s+enough\s+(?:context|information)|unable\s+to\s+(?:access|generate|open|view)|was\s+not\s+(?:given|provided)|without\s+reading))[^\n]{0,200}?\b(?:what\s+(?:i|we)\s+(?:received|got|was\s+given|were\s+given)|(?:came|come)\s+through|(?:did\s+not|didn['’]t|failed\s+to|would\s+not|wouldn['’]t)\s+(?:load|come\s+through|render|attach)|missing\s+from\s+(?:the|this|your)\s+(?:prompt|request|message|input)|passed\s+in\b|on\s+my\s+end|in\s+front\s+of\s+me|broken\s+(?:icon|link|file)|(?:log-?in|sign-?in|permissions?)\s+(?:page|screen|prompt|error)|(?:file|document|attachment|submission|response|field|text|prompt|upload|pdf|transcript|log|link)\s+(?:was|is|appears|appeared|looks|came\s+back)(?:\s+to\s+be)?\s+(?:empty|blank|truncated|unreadable|cut\s+off)|(?:an?\s+)?(?:empty|blank|unreadable)\s+(?:file|document|attachment|page|submission)|appears?\s+to\s+be\s+(?:empty|blank|truncated|cut\s+off)|(?:is|was|as)\s+an?\s+(?:estimate|default|placeholder)|provisional|(?:general|generic)\s+(?:advice|feedback|terms|comments|guidance)|(?:only|just)\s+(?:speak|comment)\s+(?:broadly|generally|in\s+general))/im,
  /\b(?:what\s+(?:i|we)\s+(?:received|got|was\s+given|were\s+given)|(?:came|come)\s+through|(?:did\s+not|didn['’]t|failed\s+to|would\s+not|wouldn['’]t)\s+(?:load|come\s+through|render|attach)|missing\s+from\s+(?:the|this|your)\s+(?:prompt|request|message|input)|passed\s+in\b|on\s+my\s+end|in\s+front\s+of\s+me|broken\s+(?:icon|link|file)|(?:log-?in|sign-?in|permissions?)\s+(?:page|screen|prompt|error)|(?:file|document|attachment|submission|response|field|text|prompt|upload|pdf|transcript|log|link)\s+(?:was|is|appears|appeared|looks|came\s+back)(?:\s+to\s+be)?\s+(?:empty|blank|truncated|unreadable|cut\s+off)|(?:an?\s+)?(?:empty|blank|unreadable)\s+(?:file|document|attachment|page|submission)|appears?\s+to\s+be\s+(?:empty|blank|truncated|cut\s+off)|(?:is|was|as)\s+an?\s+(?:estimate|default|placeholder)|provisional|(?:general|generic)\s+(?:advice|feedback|terms|comments|guidance)|(?:only|just)\s+(?:speak|comment)\s+(?:broadly|generally|in\s+general))[^\n]{0,200}?\b((?:can['’]t\s+access|cannot\s+access|could\s+not\s+open|couldn['’]t\s+open|do\s+not\s+have|don['’]t\s+have|insufficient\s+(?:context|information)|no\s+access\s+to|not\s+enough\s+(?:context|information)|unable\s+to\s+(?:access|generate|open|view)|was\s+not\s+(?:given|provided)|without\s+reading))/im,
];

// Long-but-common words that would pass the length filter below but say
// nothing about whether the model engaged with THIS job's own content.
//
// GENERATED from shared/flow-harness/plausibility-phrases.json — see
// AI_NON_ACCESS_PATTERNS above.
const AI_PLAUSIBILITY_STOPWORDS = {
  actually: 1, additional: 1, although: 1, another: 1, basically: 1, because: 1,
  between: 1, content: 1, context: 1, covered: 1, covering: 1, definition: 1,
  different: 1, discuss: 1, discussed: 1, discussion: 1, document: 1, eventually: 1,
  everything: 1, follow: 1, following: 1, follows: 1, general: 1, generally: 1,
  however: 1, important: 1, involved: 1, milestone: 1, operator: 1, overall: 1,
  process: 1, produce: 1, produced: 1, project: 1, regarding: 1, session: 1,
  should: 1, something: 1, specific: 1, student: 1, summary: 1, system: 1,
  teacher: 1, therefore: 1, through: 1, various: 1, without: 1, working: 1,
};

// GENERATED from shared/flow-harness/plausibility-phrases.json.
const AI_PLAUSIBILITY_MAX_CANDIDATES = 40;

function _aiDistinguishingWords_(text) {
  const seen = {};
  const words = [];
  const matches = String(text).toLowerCase().match(/[a-z0-9]{6,}/g) || [];
  matches.forEach(function (w) {
    if (seen[w] || AI_PLAUSIBILITY_STOPWORDS[w]) return;
    seen[w] = true;
    words.push(w);
  });
  words.sort(function (a, b) { return b.length - a.length; });
  return words.slice(0, AI_PLAUSIBILITY_MAX_CANDIDATES);
}

// Recursively collects every string value out of a parsed payload —
// several payload shapes nest (BRAG_EMAIL's trip/wbl detail objects), and
// a shallow Object.values scan would miss nested content entirely.
function _aiCollectPayloadText_(value, into) {
  if (value === null || value === undefined) return;
  if (typeof value === 'string') { into.push(value); return; }
  if (Array.isArray(value)) { value.forEach(function (v) { _aiCollectPayloadText_(v, into); }); return; }
  if (typeof value === 'object') {
    Object.keys(value).forEach(function (k) { _aiCollectPayloadText_(value[k], into); });
  }
}

/**
 * @returns {{ok: true}} or {{ok: false, reason: string}}
 */
function _checkAiResultPlausible_(type, payloadJson, resultText) {
  const lower = String(resultText || '').toLowerCase();

  const nonAccessHit = AI_NON_ACCESS_PATTERNS.map(function (re) { return (re.exec(lower) || [])[1]; }).filter(Boolean)[0];
  if (nonAccessHit) {
    return { ok: false, reason: 'the model\'s own output says it lacked access or context ("' +
      nonAccessHit + '")' };
  }

  let payload;
  try { payload = JSON.parse(payloadJson || '{}'); } catch (e) { payload = {}; }
  const strings = [];
  _aiCollectPayloadText_(payload, strings);
  const candidates = _aiDistinguishingWords_(strings.join(' '));
  // No candidates means the payload had nothing distinctive to check
  // against — e.g. FIN_ANALYSIS is pure numbers with no free text at all,
  // and its own prompt explicitly instructs NOT restating them verbatim,
  // so a numeric-overlap check would flag correct output as suspect. Treat
  // as grounded rather than invent a check with no real signal behind it.
  if (!candidates.length) return { ok: true };

  const engaged = candidates.some(function (w) { return lower.indexOf(w) !== -1; });
  if (!engaged) {
    return { ok: false, reason: 'the output shares none of this job\'s distinguishing payload ' +
      'content (e.g. ' + candidates.slice(0, 6).join(', ') + ')' };
  }
  return { ok: true };
}

// ── AI Flow Health (Say/Do Ledger cross-portfolio Flow Health & Inventory
// extension) ──────────────────────────────────────────────────────────────
// AI_Queue rows are always eventually deleted (see the sweep/hand-back logic
// above) — there is no durable row history to compute health stats from at
// read time, unlike cas-ccps's STAGING_PIPELINE (which keeps terminal rows
// indefinitely) or kos-personal's Turnstile/Registrar retry counters (which
// live on the row itself). So this is a genuinely new, small persistent
// counter, incremented at write-time (queueAiJob_) and at the two points a
// row's outcome is learned before it disappears (checkAiJob_'s sweep and
// hand-back) — the only two moments this file ever knows a job's fate.
//
// AI_FLOW_TYPES: the real literal type strings created by student-leader-
// hub.html's own callGAS('aiDraft', {type:...}) call sites. FIN_ANALYSIS
// (finAnalysis()) is real, shipping traffic today but was never added to
// LEADERHUB_AI_FLOW_SETUP.md alongside its 5 documented siblings — listed
// here so it isn't invisible to this health panel the way it's invisible
// to that doc; the doc gap itself is a separate, smaller fix.
const AI_FLOW_TYPES = ['EMAIL_COMPOSE', 'ARCHIVE_INSIGHTS', 'WBL_INSIGHTS', 'LP_ASSIST', 'FIN_ANALYSIS', 'BRAG_EMAIL'];
const AI_FLOW_STATS_PROP = 'AI_FLOW_STATS';

function _getFlowStats_() {
  const raw = PropertiesService.getScriptProperties().getProperty(AI_FLOW_STATS_PROP);
  let stats = {};
  if (raw) { try { stats = JSON.parse(raw) || {}; } catch (e) { stats = {}; } }
  return stats;
}

function _saveFlowStats_(stats) {
  PropertiesService.getScriptProperties().setProperty(AI_FLOW_STATS_PROP, JSON.stringify(stats));
}

// field: 'submitted' | 'completed' | 'errored' | 'sweptUnclaimed' | 'suspectFabrication'
function _bumpFlowStat_(type, field) {
  if (!type) return; // defensive — a malformed row should never throw here
  const stats = _getFlowStats_();
  if (!stats[type]) stats[type] = { submitted: 0, completed: 0, errored: 0, sweptUnclaimed: 0, suspectFabrication: 0 };
  stats[type][field] = (stats[type][field] || 0) + 1;
  _saveFlowStats_(stats);
}

/**
 * Returns lifetime per-type AI job stats for the Settings → AI Flow Health
 * panel. Every entry in AI_FLOW_TYPES is always present in the response
 * (zeroed if never used) so the client can render one row per known type
 * without needing to know which types happen to have accumulated stats.
 */
function getFlowHealth_() {
  const stats = _getFlowStats_();
  const out = {};
  AI_FLOW_TYPES.forEach(type => {
    out[type] = stats[type] || { submitted: 0, completed: 0, errored: 0, sweptUnclaimed: 0, suspectFabrication: 0 };
  });
  return { ok: true, stats: out, types: AI_FLOW_TYPES };
}

// ── Organization Sync (co-advisor sharing) ────────────────────────────────────
// A second, independent Spreadsheet (never the AI Queue one above) acts as the
// shared datastore for organizations a teacher chooses to share with a
// co-advisor. Because this Web App runs "Execute as Me," whichever teacher
// deploys it owns this Spreadsheet — a co-advisor never needs Drive sharing
// permissions of their own; they just point their own LeaderHub Settings →
// Organizations at this same /exec URL.
//
// Layout:
//   "_org_meta" tab — one row per shared org: [OrgId, OrgName, ConfigJSON,
//     UpdatedAt, UpdatedBy]. Used for discovery (listOrgSyncs_) and as the
//     compare-and-swap conflict-detection source (UpdatedAt).
//   "roster_<orgId>" / "results_<orgId>" tabs — real spreadsheet rows, not a
//     JSON blob in one cell. Two reasons: (1) a 60-100+ member roster as one
//     JSON cell risks Sheets' ~50,000-character cell limit; (2) a co-advisor
//     can open the Sheet directly and read/edit rows by hand as a bonus.
//     The client sends its own header row alongside the data rows on every
//     push, so this file never needs to know student/result field shapes —
//     schema changes on the client side never require touching this file.
//
// Conflict model: optimistic concurrency (compare-and-swap) on UpdatedAt.
// pushOrgSync_ takes an `expectedUpdatedAt` — the pusher's last-known remote
// UpdatedAt for this org. If that doesn't match the meta row's actual current
// UpdatedAt (someone else pushed in between), the push is rejected with
// {conflict:true} and nothing is written; the client then offers the user a
// choice to pull first or push anyway (re-push with expectedUpdatedAt
// dropped/updated). This is last-full-snapshot-wins-with-a-warning, not
// field-level merging — sufficient for the low-concurrency 2-advisor case
// this is built for, not a substitute for real-time collaboration.
//
// FIXED (Say/Do Ledger leader-hub #1): a missing expectedUpdatedAt against an
// org that already has a remote meta row is now ALSO treated as a conflict,
// not skipped. A browser that has never synced this org at all — a built-in
// org (DECA) that was never explicitly "enabled" for sync locally, or a
// brand-new device — sends no expectedUpdatedAt; this used to sail straight
// past the compare-and-swap and silently overwrite whatever a co-advisor had
// already published. This browser genuinely doesn't know what's already
// there, so it can't be allowed to blindly overwrite it either.

const ORG_SYNC_SHEET_PROP = 'ORG_SYNC_SHEET_ID';
const ORG_META_SHEET_NAME = '_org_meta';
const ORG_META_HEADERS    = ['OrgId', 'OrgName', 'ConfigJSON', 'UpdatedAt', 'UpdatedBy'];
const OM_COL = { ORG_ID: 0, ORG_NAME: 1, CONFIG: 2, UPDATED_AT: 3, UPDATED_BY: 4 };

function _getOrgSyncSpreadsheet_() {
  const prop = PropertiesService.getScriptProperties();
  let id = prop.getProperty(ORG_SYNC_SHEET_PROP);
  let ss;
  if (id) {
    ss = _lhOpenOwnSheet_(id, ORG_SYNC_SHEET_PROP); // null only when it is gone: made again below
  }
  if (!ss) {
    ss = SpreadsheetApp.create('LeaderHub Org Sync');
    prop.setProperty(ORG_SYNC_SHEET_PROP, ss.getId());
  }
  return ss;
}

function _getOrgMetaSheet_() {
  const ss = _getOrgSyncSpreadsheet_();
  let sheet = ss.getSheetByName(ORG_META_SHEET_NAME);
  if (!sheet) {
    // First tab ever created in a brand-new Spreadsheet is the default
    // "Sheet1" — repurpose it rather than leaving a stray empty tab around.
    const existing = ss.getSheets();
    sheet = (existing.length === 1 && existing[0].getLastRow() === 0) ? existing[0] : ss.insertSheet(ORG_META_SHEET_NAME);
    sheet.setName(ORG_META_SHEET_NAME);
    sheet.appendRow(ORG_META_HEADERS);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function _findOrgMetaRow_(sheet, orgId) {
  const data = sheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (data[i][OM_COL.ORG_ID] === orgId) return { rowIndex1: i + 1, row: data[i] };
  }
  return null;
}

// Per-org roster/results tabs are read and written by _writeDataTab_/
// _readDataTab_ in Data.gs (same project), which the Data sync shares.

function pushOrgSync_(body) {
  const orgId = body.orgId || '';
  if (!orgId) return { ok: false, error: 'Missing orgId' };

  const ss        = _getOrgSyncSpreadsheet_();
  const metaSheet = _getOrgMetaSheet_();
  const existing  = _findOrgMetaRow_(metaSheet, orgId);

  // Compare-and-swap: if the pusher's last-known remote UpdatedAt doesn't
  // match what's actually there right now, someone else pushed in between —
  // reject without writing anything so nothing is silently overwritten.
  if (existing) {
    const remoteUpdatedAt = existing.row[OM_COL.UPDATED_AT];
    if (!body.expectedUpdatedAt) {
      // See the "FIXED" note above this function — no expectedUpdatedAt at
      // all against an org that already has remote data is treated the same
      // as a real mismatch, not skipped.
      return {
        ok: false,
        conflict: true,
        remoteUpdatedAt: remoteUpdatedAt instanceof Date ? remoteUpdatedAt.toISOString() : remoteUpdatedAt,
        remoteUpdatedBy: existing.row[OM_COL.UPDATED_BY] || '',
      };
    }
    const remoteMs   = new Date(remoteUpdatedAt).getTime();
    const expectedMs = new Date(body.expectedUpdatedAt).getTime();
    if (remoteMs !== expectedMs) {
      return {
        ok: false,
        conflict: true,
        remoteUpdatedAt: remoteUpdatedAt instanceof Date ? remoteUpdatedAt.toISOString() : remoteUpdatedAt,
        remoteUpdatedBy: existing.row[OM_COL.UPDATED_BY] || '',
      };
    }
  }

  const now = new Date();
  _writeDataTab_(ss, 'roster_' + orgId, body.rosterHeaders || [], body.rosterRows || []);
  _writeDataTab_(ss, 'results_' + orgId, body.resultHeaders || [], body.resultRows || []);

  const configJson = JSON.stringify(body.config || {});
  const updatedBy  = body.updatedBy || Session.getActiveUser().getEmail() || '';
  const newRow     = [orgId, body.orgName || orgId, configJson, now, updatedBy];
  if (existing) {
    metaSheet.getRange(existing.rowIndex1, 1, 1, ORG_META_HEADERS.length).setValues([newRow]);
  } else {
    metaSheet.appendRow(newRow);
  }

  return { ok: true, updatedAt: now.toISOString() };
}

function pullOrgSync_(body) {
  const orgId = body.orgId || '';
  if (!orgId) return { ok: false, error: 'Missing orgId' };

  const ss        = _getOrgSyncSpreadsheet_();
  const metaSheet = _getOrgMetaSheet_();
  const existing  = _findOrgMetaRow_(metaSheet, orgId);
  if (!existing) return { ok: true, found: false };

  const roster  = _readDataTab_(ss, 'roster_' + orgId);
  const results = _readDataTab_(ss, 'results_' + orgId);
  const updatedAtRaw = existing.row[OM_COL.UPDATED_AT];

  let config = {};
  try { config = JSON.parse(existing.row[OM_COL.CONFIG] || '{}'); } catch (e) { config = {}; }

  return {
    ok: true,
    found: true,
    orgId,
    orgName:        existing.row[OM_COL.ORG_NAME] || orgId,
    config,
    updatedAt:      updatedAtRaw instanceof Date ? updatedAtRaw.toISOString() : updatedAtRaw,
    updatedBy:      existing.row[OM_COL.UPDATED_BY] || '',
    rosterHeaders:  roster.headers,
    rosterRows:     roster.rows,
    resultHeaders:  results.headers,
    resultRows:     results.rows,
  };
}

function listOrgSyncs_(body) {
  const metaSheet = _getOrgMetaSheet_();
  const data = metaSheet.getDataRange().getValues();
  const orgs = [];
  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    if (!row[OM_COL.ORG_ID]) continue;
    const updatedAtRaw = row[OM_COL.UPDATED_AT];
    orgs.push({
      orgId:     row[OM_COL.ORG_ID],
      orgName:   row[OM_COL.ORG_NAME] || row[OM_COL.ORG_ID],
      updatedAt: updatedAtRaw instanceof Date ? updatedAtRaw.toISOString() : updatedAtRaw,
      updatedBy: row[OM_COL.UPDATED_BY] || '',
    });
  }
  return { ok: true, orgs };
}

// ── Organization Sync across deployments ─────────────────────────────────────
// A shared org lives in ONE advisor's bridge spreadsheet (the owner's).
// Each advisor runs their own LeaderHub deployment, and the page's
// google.script.run calls only ever reach the deployment serving it, so a
// co-advisor's push/pull used to land in their own, empty spreadsheet and
// "Join a Shared Organization" could never work. A browser can't call
// another domain-restricted deployment itself (it would need the user's
// Google login across origins), so this server does it: it POSTs to the
// owner's /exec URL with the signed-in co-advisor's own OAuth token. The
// owner's doPost() then sees a same-domain user, which is exactly what
// push/pull already allow (_isSameDomainAsOwner_). With no bridge URL, or
// this deployment's own URL, the action runs here, as before.
const LH_ORG_SYNC_RELAY_ACTIONS = ['pushOrgSync', 'pullOrgSync'];
// Only real Apps Script web-app URLs, so this can't be pointed at any
// other host (a Workspace-domain URL or a plain one).
// Two real shapes: /macros/s/<id>/exec and /a/macros/<domain>/s/<id>/exec.
const LH_BRIDGE_URL_RE = /^https:\/\/script\.google\.com\/(?:macros|a\/macros\/[A-Za-z0-9.-]+)\/s\/[A-Za-z0-9_-]+\/exec$/;

function _lhIsOwnBridgeUrl_(url) {
  try { return !!url && url === ScriptApp.getService().getUrl(); } catch (_) { return false; }
}

function lhOrgSyncCall_(bridgeUrl, action, payload) {
  if (LH_ORG_SYNC_RELAY_ACTIONS.indexOf(action) === -1) {
    return { ok: false, error: 'Not an organization sync action: ' + action };
  }
  const url = String(bridgeUrl || '').trim();
  if (!url || _lhIsOwnBridgeUrl_(url)) {
    const res = _lhDispatchAction_(action, payload || {});
    // The owner hands this URL to co-advisors inside the share code.
    if (res && res.ok) { try { res.bridgeUrl = ScriptApp.getService().getUrl(); } catch (_) {} }
    return res;
  }
  if (!LH_BRIDGE_URL_RE.test(url)) {
    return { ok: false, error: 'That share code\'s bridge address is not an Apps Script web app URL.' };
  }
  let resp;
  try {
    resp = UrlFetchApp.fetch(url, {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify(Object.assign({}, payload || {}, { action: action })),
      headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
      followRedirects: true,
      muteHttpExceptions: true,
    });
  } catch (err) {
    return { ok: false, error: 'Could not reach the shared organization\'s bridge: ' + err.message };
  }
  const code = resp.getResponseCode();
  if (code !== 200) {
    return { ok: false, error: 'The shared organization\'s bridge answered HTTP ' + code +
      (code === 401 || code === 403 ? ' (are you signed in with your school account?)' : '') + '.' };
  }
  try { return JSON.parse(resp.getContentText()); }
  catch (_) { return { ok: false, error: 'The shared organization\'s bridge did not answer with JSON.' }; }
}

// ── Utility ───────────────────────────────────────────────────────────────────

function jsonResponse_(data) {
  return ContentService.createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}
