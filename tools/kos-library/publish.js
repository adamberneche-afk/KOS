#!/usr/bin/env node
'use strict';
// Writes the central library: one Google Sheet the operator owns and the
// school can only view, holding the newest release, every Studio prompt with
// the first version whose code can use its wording, and each flow's version. Each
// teacher's Central Ledger reads it overnight (cas-ccps/scripts/98_KosLibrary.js)
// and each teacher's laptop finds the newest package by it (find.js).
//
//   node run.js --library [--share]        (tools/clasp-sync/run.js runs this)
//   node tools/kos-library/publish.js --registry <dir> [--repo-root <dir>] [--share]
//
// The first run makes the sheet; from then on every full push keeps it
// current. Its cells are read each time: one that says what it should is left
// alone, one edited by hand is written again. What was written is read back
// before the sheet names a release, and it never goes back to an older one.
// --share lets the whole school view it and find it in search, once; nothing
// is ever shared without that word.
//
// It names a release only once its package is on GitHub (its package.json,
// from .github/workflows/installer.yml), so no teacher is told of an update
// that can't be downloaded.
//
// The sign-in is clasp's own, and its drive.file permission reaches only
// files made with it. No student data is read or written. The sheet's link is
// printed, on this laptop only; the repo gets its fingerprint.

const fs = require('fs');
const path = require('path');
const { claspCredentials, driveClient } = require('../notebook-publish/publish.js');
const { readRecord, current, plan, noteOf, normal, sha256, releaseFileUrl, releaseTag, SHA256 } = require('./release.js');

const TITLE = 'KOS central library';
const SHEET_MIME = 'application/vnd.google-apps.spreadsheet';
// How both sides find the sheet: its own mark, or its name should the mark not show.
const FIND = `mimeType='${SHEET_MIME}' and trashed=false and (properties has { key='kosRole' and value='library' } or name='${TITLE}')`;
const REGISTRY_FILE = 'library.json'; // in the registry: this machine keeps a library (the operator), or where it is (an install)
const HEADERS = ['part', 'name', 'number', 'from', 'fingerprint', 'text']; // the Ledger's copy has the same (00c's KL_HEADERS)
const ABOUT = 'Written by the push, which overwrites an edit made here. ' +
  'number: a release\'s own, or a prompt\'s or flow\'s version. from: the first version of a prompt whose code can use this wording.';
const CELL_CAP = 50000;
const PACKAGE_FILE = /^KOS-installer-[0-9a-f]{7}\.zip$/;

/** A prompt row's fingerprint, of all of it: a version changed by hand is refused as a changed text is (00c's klRowIsWhole_). */
const rowFingerprint = (key, version, from, text) => 'sha256:' + sha256([key, version, from, text].join('\n'));

/** The sheet, as rows. pkg: the newest package on GitHub, or null. */
function libraryRows(record, prompts, pkg) {
  const rows = [HEADERS.slice(), ['about', '', '', '', '', ABOUT],
    ['release', 'KOS', pkg ? pkg.release : 0, '', '', pkg ? pkg.note : 'No release yet.']];
  for (const [key, p] of Object.entries(prompts)) {
    const { version, from } = record.prompts[key];
    rows.push(['prompt', key, version, from, rowFingerprint(key, version, from, p.text), p.text]);
  }
  for (const [name, f] of Object.entries(record.flows)) rows.push(['flow', name, f.version, '', 'sha256:' + f.sha256, '']);
  for (const r of rows.slice(1)) {
    const text = r[r.length - 1];
    if (/^[=+\-@']/.test(text)) throw new Error(`${r[1]}'s text starts with ${text[0]}, which a sheet would not keep as text`);
    if (text.length > CELL_CAP) throw new Error(`${r[1]}'s text is ${text.length} characters; a cell holds ${CELL_CAP}`);
  }
  return rows;
}

const toCsv = (rows) => rows.map((r) => r.map((c) => '"' + String(c).replace(/"/g, '""') + '"').join(',')).join('\r\n') + '\r\n';

/** CSV text as rows of cells. */
function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', quoted = false;
  const s = String(text).replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (s[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; } else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; } else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

const sameRows = (a, b) => a.length === b.length && a.every((r, i) => r.length === b[i].length && r.every((c, j) => normal(c) === normal(b[i][j])));

/** The newest release, from n down, whose package is on GitHub: { release, note, file, sha256 }, or null. */
async function newestPackage(n, fetchFn) {
  for (let k = n; k > 0; k--) {
    const r = await fetchFn(releaseFileUrl(k, 'package.json'));
    if (r.status === 404) continue;
    if (!r.ok) throw new Error(`GitHub answered ${r.status} for release ${k}: try again`);
    const p = await r.json();
    if (p.release !== k || !PACKAGE_FILE.test(p.file) || !SHA256.test(p.sha256)) throw new Error(`release ${k}'s package.json on GitHub doesn't describe release ${k}`);
    return { release: k, note: noteOf(p.note), file: p.file, sha256: p.sha256 };
  }
  return null;
}

/** Who can open the sheet, as lines to print. share: let the school view it, if it can't yet. */
async function sharing(drive, id, share, log) {
  const all = await drive.permissions(id);
  const named = all.filter((p) => ['user', 'group'].includes(p.type) && p.role !== 'owner');
  if (named.some((p) => p.role !== 'reader')) log('  WARNING: someone you shared it with by name can change it, and so what every teacher\'s KOS tells the AI. In the sheet: Share, set them to Viewer.');
  if (all.some((p) => p.type === 'anyone')) log('  WARNING: anyone with the link can open it, not only your school. Change that in the sheet: Share, General access.');
  const school = all.filter((p) => p.type === 'domain');
  if (school.some((p) => p.role !== 'reader')) {
    log('  WARNING: your whole school can change it, and so what every teacher\'s KOS tells the AI. In the sheet: Share, General access, set your school to Viewer.');
    return;
  }
  if (school.some((p) => p.allowFileDiscovery)) { log('  Your school can view it and find it in search.'); return; }
  if (school.length) {
    log('  Your school can view it but not find it in search, so no new install can. In the sheet: Share, the gear, turn on search.');
    return;
  }
  if (!share) { log(`  Only you${named.length ? ' and the people you shared it with' : ''} can open it. To let your school view it (view only): node run.js --library --share`); return; }
  const domain = (await drive.myAddress()).split('@')[1] || '';
  if (!domain || /^(gmail|googlemail)\.com$/.test(domain)) throw new Error('this sign-in is a personal account, with no school to share with');
  await drive.share(id, { type: 'domain', role: 'reader', domain, allowFileDiscovery: true });
  log(`  Shared: anyone at ${domain} can now view it and find it in search.`);
}

async function publishLibrary({ registry, repoRoot, share = false, env = process.env, fetchFn = globalThis.fetch, log = console.log, now = new Date() }) {
  const record = readRecord(repoRoot);
  if (!record) throw new Error('this checkout has no release record (tools/kos-library/release.json)');
  const code = current(repoRoot);
  if (plan(record, code).changes.length) throw new Error('the release record is behind the code: run node tools/kos-library/release.js');
  const pkg = await newestPackage(record.release, fetchFn);
  const rows = libraryRows(record, code.prompts, pkg);
  const hash = sha256(JSON.stringify([rows, pkg]));

  const drive = await driveClient(claspCredentials(env), fetchFn);
  const mine = (await drive.list(FIND + " and 'me' in owners", 'user')).filter((f) => (f.appProperties || {}).kosRole === 'library');
  if (mine.length > 1) throw new Error(`${mine.length} library sheets in your Drive: keep the one whose fingerprint is recorded and put the others in the trash`);
  let id = mine[0] && mine[0].id;
  let link = mine[0] && mine[0].webViewLink;
  const says = pkg ? `release ${pkg.release}` : 'no release yet';
  const named = Number(((mine[0] || {}).properties || {}).kosRelease) || 0;
  if (named > record.release) throw new Error(`the library names release ${named} and this checkout is release ${record.release}: download a new KOS-main zip and add --latest`);
  if (named > (pkg ? pkg.release : 0)) throw new Error(`the library names release ${named}, and its package isn't on GitHub any more (or the repo is private): put it back, or put out a newer release`);
  const cells = async () => parseCsv(await drive.exportAs(id, 'text/csv'));
  const asWritten = async () => sameRows(await cells(), rows);
  if (id && (mine[0].appProperties || {}).kosHash === hash && await asWritten()) log(`Library: up to date (${says}).`);
  else {
    // What the sheet has now, a row changed by hand left out.
    const has = new Map((id ? await cells() : []).filter((r) => r[0] === 'prompt' && r[4] === rowFingerprint(r[1], r[2], r[3], normal(r[5]))).map((r) => [r[1], { version: Number(r[2]), print: r[4] }]));
    const reworded = rows.filter((r) => r[0] === 'prompt' && has.has(r[1]) && has.get(r[1]).version < r[2]);
    // Teachers' Ledgers go by the number: a lower one, or the same one on other words, would leave what they have in use.
    const back = rows.filter((r) => r[0] === 'prompt' && has.has(r[1]) && (has.get(r[1]).version > r[2] || (has.get(r[1]).version === r[2] && has.get(r[1]).print !== r[4])));
    if (back.length) {
      throw new Error(`the library has other wording than this checkout, under the same version or a newer one (${back.map((r) => `${r[1]}: ${has.get(r[1]).version}, here ${r[2]}`).join('; ')}). ` +
        'If this is an older copy of KOS, download a new KOS-main zip and add --latest. If a change was taken back in the repo, record that as a new version: ' +
        back.map((r) => `node tools/kos-library/release.js --above ${r[1]}:${has.get(r[1]).version}`).join(', then ') + ', with --wording <its key> too if only wording had changed.');
    }
    const meta = { name: TITLE, mimeType: SHEET_MIME, properties: { kosRole: 'library' }, appProperties: { kosRole: 'library', kosHash: '' } };
    const made = await drive.upload(id || '', id ? { appProperties: { kosHash: '' } } : meta, 'text/csv', toCsv(rows));
    id = made.id;
    link = made.webViewLink || link;
    if (!await asWritten()) throw new Error('the sheet did not read back as written: run this again');
    // Only now does it name a package: a laptop reads these, never the cells.
    await drive.patch(id, { properties: { kosRelease: pkg ? String(pkg.release) : null, kosFile: pkg ? pkg.file : null, kosSha256: pkg ? pkg.sha256 : null },
      appProperties: { kosHash: hash } });
    log(`Library: ${mine.length ? 'written' : 'made and written'} (${says}, ${Object.keys(code.prompts).length} prompts, ${Object.keys(record.flows).length} flows).`);
    if (!mine.length) log(`  ${link}`);
    for (const r of reworded) log(`  New wording of ${r[1]}: ${r[3] < r[2] ? 'teachers get it tonight' : 'teachers get it with the update that brings its code'}.`);
  }
  if (!pkg || pkg.release < record.release) log(`  ${releaseTag(record.release)} isn't on GitHub yet, so teachers aren't told of it. Publish it, then run this again.`);
  const fingerprint = sha256(id);
  if (record.library !== fingerprint) {
    log(`  Its fingerprint is ${record.library ? 'NOT the one recorded, so installs refuse it' : 'not recorded yet, so no install can find it'}. Record this (it is not a link):`);
    log(`    ${fingerprint}`);
  }
  fs.writeFileSync(path.join(registry, REGISTRY_FILE), JSON.stringify({ at: now.toISOString(), release: pkg ? pkg.release : 0, fingerprint }, null, 2) + '\n');
  // Last: a school that doesn't allow it still leaves a library, recorded and kept current.
  try { await sharing(drive, id, share, log); } catch (e) { log(`  Written, but ${share ? 'not shared' : 'who can open it isn\'t known'}: ${e.message}`); return 1; }
  return 0;
}

function parseArgs(argv) {
  const o = { registry: '', repoRoot: path.resolve(__dirname, '..', '..'), share: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--registry') o.registry = path.resolve(String(argv[++i] || ''));
    else if (argv[i] === '--repo-root') o.repoRoot = path.resolve(String(argv[++i] || ''));
    else if (argv[i] === '--share') o.share = true;
    else throw new Error(`unknown argument: ${argv[i]}`);
  }
  if (!o.registry) throw new Error('--registry <dir> is required');
  return o;
}

module.exports = { publishLibrary, libraryRows, toCsv, parseCsv, newestPackage, HEADERS, TITLE, FIND, REGISTRY_FILE, PACKAGE_FILE };

if (require.main === module) {
  Promise.resolve().then(() => publishLibrary(parseArgs(process.argv.slice(2))))
    .then((code) => { process.exitCode = code; }, (e) => { console.error('Library: not written: ' + e.message); process.exitCode = 1; });
}
