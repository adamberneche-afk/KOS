#!/usr/bin/env node
'use strict';
// An install's side of the central library: which sheet it is, and which
// package it names. Only its Drive entry is read, never its cells: clasp's
// sign-in can see the name and properties of a file the account may open.
//
//   node tools/kos-library/find.js        its last line is JSON: { "id": … }
//
// Anyone in a school can name a sheet "KOS central library", so a sheet
// counts only when its ID has the fingerprint in release.json. The ID goes in
// the install's own folder and the Ledger's build (run.js), never in the repo.

const { claspCredentials, driveClient } = require('../notebook-publish/publish.js');
const { readRecord, sha256, SHA256 } = require('./release.js');
const { FIND, PACKAGE_FILE } = require('./publish.js');

/** { id, release, file, sha256 } of the library with this fingerprint, or null. release 0: it names no package. */
async function findLibrary(drive, fingerprint) {
  if (!SHA256.test(fingerprint || '')) return null;
  let failed = null;
  for (const corpora of ['user', 'domain']) {
    let files;
    try { files = await drive.list(FIND, corpora); } catch (e) { failed = e; continue; }
    const f = files.find((x) => sha256(x.id) === fingerprint);
    if (!f) continue;
    const p = f.properties || {}, release = Number(p.kosRelease);
    const names = Number.isInteger(release) && release > 0 && PACKAGE_FILE.test(p.kosFile || '') && SHA256.test(p.kosSha256 || '');
    return { id: f.id, release: names ? release : 0, file: names ? p.kosFile : '', sha256: names ? p.kosSha256 : '' };
  }
  if (failed) throw failed;
  return null;
}

module.exports = { findLibrary };

if (require.main === module) {
  (async () => {
    const found = await findLibrary(await driveClient(claspCredentials()), (readRecord() || {}).library);
    console.log(JSON.stringify({ id: found ? found.id : '' }));
  })().catch((e) => { console.error(String((e && e.message) || e).replace(/\s+/g, ' ')); process.exitCode = 1; });
}
