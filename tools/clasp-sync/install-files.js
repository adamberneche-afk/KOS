#!/usr/bin/env node
'use strict';
// Finds the files the setup wizard made, for run.js --bind, so nobody copies
// a link. The wizard (cas-ccps/scripts/16_UnifiedManualSetup.js) writes each
// file's ID into the Unified Manual's Doc, under "Technical Reference"; this
// reads that Doc and checks each file.
//
//   node tools/clasp-sync/install-files.js --manual <the Manual's Doc ID>
//
// Its last line is JSON: { "found": { <project>: { id, name } }, "waiting":
// true when the wizard hasn't written its page yet, "problems": { <project>:
// why } }. It only reads. The sign-in is clasp's own: its drive.file scope
// can read the Doc because `clasp create` made it, and drive.metadata.readonly
// shows a file's name, owner and trash state, never what is in it.
//
// A Doc that can't be read (one made by hand, or by another sign-in), or an
// empty ID, falls back to the files' names in this account's Drive: exactly
// one match counts, anything else is a problem, never a guess.

const { claspCredentials, driveClient } = require('../notebook-publish/publish.js');

const SHEET_MIME = 'application/vnd.google-apps.spreadsheet';
// label: the line on the wizard's page. title: what the file's name ends
// with. words: what Drive is searched for.
const WIZARD_FILES = {
  'central-ledger': { label: 'Central Ledger SS ID', title: '— Assignment System Ledger', words: 'Assignment System Ledger', what: 'the Central Ledger' },
  'rubric-response-sheet': { label: 'Master Rubric Response SS ID', title: 'MASTER — Rubric Response Sheet', words: 'Rubric Response Sheet', what: 'the MASTER Rubric Response sheet' },
};

// A line of the wizard's last page only (writeTeacherSummaryPage_, 16).
const LAST_PAGE_LABEL = 'Teacher Folder ID:';

/** The IDs on the wizard's page, { project: id }. A wizard run twice wrote two pages: the last one counts. */
function idsInManual(text) {
  const out = {};
  for (const line of String(text).split(/\r?\n/)) {
    for (const p of Object.keys(WIZARD_FILES)) {
      const label = WIZARD_FILES[p].label + ':';
      const at = line.trim();
      if (!at.startsWith(label)) continue;
      const id = at.slice(label.length).trim();
      if (/^[A-Za-z0-9_-]{20,}$/.test(id)) out[p] = id;
    }
  }
  return out;
}

/**
 * Has the wizard written its last page? The IDs above are on the page before
 * it, written while the wizard still asks questions. null: the Doc can't be read.
 */
async function wizardFinished(drive, manualId) {
  try { return String(await drive.exportText(manualId)).split(/\r?\n/).some((l) => l.trim().startsWith(LAST_PAGE_LABEL)); } catch { return null; }
}

const oneLine = (e) => String((e && e.message) || e).replace(/\s+/g, ' ').trim();

/** Drive's status alone: its message names the file's ID. */
const driveSaid = (e) => { const m = /failed \((\d+)\)/.exec(oneLine(e)); return m ? ` (Drive answered ${m[1]}${m[1] === '404' ? ': deleted, or not this account\'s' : ''})` : ''; };

/** Why a file can't be used, or ''. */
function wrongWith(file) {
  if (file.trashed) return 'it is in the trash';
  if (file.mimeType !== SHEET_MIME) return 'it is not a spreadsheet';
  if (!file.ownedByMe) return 'this account does not own it';
  return '';
}

async function findWizardFiles(drive, manualId) {
  const out = { found: {}, waiting: false, problems: {} };
  let ids = null;
  try { if (manualId) ids = idsInManual(await drive.exportText(manualId)); } catch { ids = null; }
  if (ids && !Object.keys(ids).length) { out.waiting = true; return out; }
  for (const p of Object.keys(WIZARD_FILES)) {
    const w = WIZARD_FILES[p];
    if (ids) {
      if (!ids[p]) { out.problems[p] = `the Manual's page does not name ${w.what}`; continue; }
      let file;
      try { file = await drive.about(ids[p]); } catch (e) { out.problems[p] = `${w.what} the Manual names can't be read${driveSaid(e)}`; continue; }
      const bad = wrongWith(file);
      if (bad) out.problems[p] = `${w.what} the Manual names can't be used: ${bad}`;
      else out.found[p] = { id: ids[p], name: file.name };
      continue;
    }
    const named = (await drive.list(drive.mineQuery(w.words, SHEET_MIME))).filter((f) => f.name.endsWith(w.title));
    if (named.length === 1) out.found[p] = { id: named[0].id, name: named[0].name };
    else out.problems[p] = `the Manual can't be read, and ${named.length ? named.length + ' files are' : 'no file is'} named like ${w.what}`;
  }
  return out;
}

module.exports = { WIZARD_FILES, idsInManual, findWizardFiles, wizardFinished };

if (require.main === module) {
  const at = process.argv.indexOf('--manual');
  (async () => {
    if (at === -1) throw new Error("--manual <the Manual's Doc ID> is required");
    const drive = await driveClient(claspCredentials());
    console.log(JSON.stringify(await findWizardFiles(drive, String(process.argv[at + 1] || ''))));
  })().catch((e) => { console.error(oneLine(e)); process.exitCode = 1; });
}
