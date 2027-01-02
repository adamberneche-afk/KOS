#!/usr/bin/env node
'use strict';
/**
 * tools/clasp-sync/run.js
 * ========================
 * Drives the clasp CLI side of a full push across the in-scope KOS Apps
 * Script projects. A Node port of the retired run.ps1 so it runs from plain cmd.exe
 * (or any shell) with nothing but Node and clasp installed: no PowerShell,
 * no execution-policy fights, no Expand-Archive. Node built-ins only.
 *
 * Out of scope: the archived custom Studio step projects (cas-ccps's,
 * archived 2026-11-17, and kos-personal's, 2026-09-29), which the org-wide
 * GCP restriction blocks.
 *
 * This script automates PROCESS, not JUDGMENT. Two decisions are made by a
 * human, once, and recorded in the registry directory; the script only ever
 * READS them and never falls back to `clasp create`:
 *
 *   1. Which real Apps Script project a name maps to
 *      -> <registry>\...\<name>\.clasp.json   (from `clasp clone <scriptId>`)
 *   2. For a web app, which deployments stay live
 *      -> <registry>\...\<name>\deployments.txt  (one deployment ID per
 *         line, # comments allowed)
 *
 * A project missing either file is skipped with a warning, not invented.
 *
 * Web apps are PROMOTED, never redeployed: push, cut one version, then
 * `clasp update-deployment` each registered deployment to it. Deployment
 * IDs -- and so every /exec URL, bookmark, Script Property and leader-hub
 * setting that holds one -- never change, and no deployments accumulate.
 * Rolling back is `--rollback-to <previous version>`.
 *
 * USAGE (cmd.exe)
 *   node run.js --zip %USERPROFILE%\Downloads\KOS-main.zip
 *   node run.js --latest --head-only --only leader-hub
 *   node run.js --rollback-to 6 --only leader-hub
 *   node run.js --latest --instructions
 *   node run.js --verify
 *   node run.js --latest --hub latest
 *   node run.js --help
 *
 * Flags (run.ps1's spellings -Zip, -Latest, -HeadOnly, -RollbackTo,
 * -RepoRoot, -Registry, -SkipScriptCheck, -Only also work, in any case):
 *   --zip <path>          Replace the checkout from a GitHub "Download ZIP"
 *                         before anything else runs.
 *   --latest              Use the newest KOS-main*.zip in this folder or
 *                         ~\Downloads as --zip.
 *   --head-only           Push without cutting a version or moving any
 *                         deployment; test at the printed /dev link.
 *   --rollback-to <n>     Point every deployment in deployments.txt back to
 *                         version n. Pushes nothing. Needs exactly one
 *                         project in --only.
 *   --repo-root <dir>     The extracted checkout (default: KOS-main).
 *   --registry <dir>      Folder holding each project's real .clasp.json and
 *                         deployments.txt (default: clasp-registry). Must
 *                         live OUTSIDE the repo root.
 *   --only <a,b>          Run only the named project(s); the only way to run
 *                         a project marked onHold in the manifest.
 *   --skip-script-check   Run this copy even though it differs from the one
 *                         in the checkout.
 *   --verify              Read only: is each web app's live deployment on the
 *                         commit last pushed (the registry's last-build.json)?
 *   --instructions        Fill the KOS Claude Project instructions
 *                         (kos-personal/claude-project/PROJECT_INSTRUCTIONS.md)
 *                         with the doc links in <registry>\kos-project-links.txt,
 *                         copy the result to the clipboard and save it as
 *                         <registry>\PROJECT_INSTRUCTIONS.filled.md. Pushes
 *                         nothing. Combine with --latest to refresh first.
 *   --hub <zip|dir|latest> Also deploy the Mothership hub (Mothership's gas/
 *                         folder) as one more web app, then have it install its
 *                         own triggers. A zip is extracted to Mothership-main
 *                         beside the KOS checkout; "latest" is the newest
 *                         Mothership-main*.zip here or in ~\Downloads. Needs
 *                         <registry>\mothership-hub\ (see HUB below).
 *
 * Exit code: 0 when nothing failed, 1 otherwise.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const cp = require('child_process');

const IS_WIN = process.platform === 'win32';

// ---------------------------------------------------------------------------
// Manifest: structure only. No scriptIds or deployment IDs here -- those live
// only in the registry. Push-only projects run first.
//
//   push     no web app: HEAD is what runs (triggers, bound menus)
//   promote  web app: /exec serves a pinned version, so it must be moved
//
// A project with onHold: true runs only when named in --only (none are,
// today; central-ledger's hold was lifted once its intake fix went live).
// ---------------------------------------------------------------------------
const MANIFEST = [
  { name: 'central-ledger', type: 'cas-ccps', mode: 'push' },
  { name: 'unified-manual', type: 'cas-ccps', mode: 'push' },
  // makeCopy templates: new copies get this code, existing copies don't.
  { name: 'master-student-template', type: 'cas-ccps', mode: 'push' },
  { name: 'rubric-response-sheet', type: 'cas-ccps', mode: 'push' },
  // Container-bound to the private Family Mail Sentinel sheet; no web app.
  { name: 'family-sentinel', type: 'cas-ccps', mode: 'push' },

  { name: 'kos-personal', type: 'flat', mode: 'promote' },
  { name: 'leader-hub', type: 'flat', mode: 'promote' },
  { name: 'teacher-dashboard', type: 'cas-ccps', mode: 'promote' },
  { name: 'student-dashboard', type: 'cas-ccps', mode: 'promote' },
];
// No studio-steps project: cas-ccps's was archived 2026-11-17 (clean-up C1)
// and kos-personal's 2026-09-29, while the org-wide GCP block on custom
// Studio steps holds.

const SYNC_REL = path.join('tools', 'clasp-sync', 'sync.js');
const INSTALL_FILES_REL = path.join('tools', 'clasp-sync', 'install-files.js');

// --instructions: the Project instructions template, and the two files it
// uses in the registry. The links are private doc URLs, so they live in the
// registry beside the .clasp.json files, never in the (public) repo.
const INSTRUCTIONS_REL = path.join('kos-personal', 'claude-project', 'PROJECT_INSTRUCTIONS.md');
const LINKS_FILE = 'kos-project-links.txt';
const FILLED_FILE = 'PROJECT_INSTRUCTIONS.filled.md';

/** A fatal, user-facing problem: printed as "ERROR: message", exit 1. */
class Fatal extends Error {}

// ---------------------------------------------------------------------------
// One registry per install (packaging step 3). A registry folder is one
// teacher's install: its <registry>\install.json names the install, the
// Google account that owns it and the projects it has. Every run checks clasp
// is signed in as that account before pushing anything, so a machine holding
// two installs can't push into the wrong one. A registry without the file
// (the operator's, made before 2026-11-30) runs as before, with a note.
// ---------------------------------------------------------------------------
const INSTALL_FILE = 'install.json';
// A pilot teacher's install: CAS only (kos-personal and leader-hub are the
// operator's own systems). family-sentinel is optional, so --init adds it
// to the folders but not to the list; add it to install.json to use it.
const CAS_INSTALL_PROJECTS = ['central-ledger', 'unified-manual', 'master-student-template', 'rubric-response-sheet',
  'teacher-dashboard', 'student-dashboard'];
// Projects retired from the manifest: an install.json made before still
// names them, so they are dropped with a note rather than refused.
const RETIRED_PROJECTS = { 'teacher-matrix-sheet': '2026-12-21: its only code, the confirm form (08), was retired' };
// What goes in each new install's registry folder (setup guide steps 2, 3 and 5).
// run.js --bind fills most of them (setup guide steps 2 and 3).
const INIT_NOTES = {
  'unified-manual': 'Step 2: run.js --bind makes the Unified Manual Doc and its project.',
  'central-ledger': 'Step 3: run.js --bind, run again after the wizard, finds the Ledger it made.',
  'rubric-response-sheet': 'Step 3: run.js --bind, run again after the wizard, finds the MASTER Rubric Response sheet it made.',
  'master-student-template': "Step 2: run.js --bind makes a new Doc for it; the Ledger's build carries its ID.",
  'teacher-dashboard': 'Step 2: run.js --bind makes it. Its first push makes its deployment and writes deployments.txt.',
  'student-dashboard': 'Step 2: run.js --bind makes it. Its first push makes its deployment and writes deployments.txt.',
  'family-sentinel': 'Optional: a private sheet the teacher owns (cas-ccps/docs/FAMILY_MAIL_SENTINEL.md);\n' +
    'add "family-sentinel" to install.json\'s projects to push it.',
};
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;

/** <registry>\install.json as { name, account, projects }, or null when the registry has none. */
function readInstall(registry) {
  const file = path.join(registry, INSTALL_FILE);
  if (!fs.existsSync(file)) return null;
  let j;
  try { j = readJson(file); } catch (e) { throw new Fatal(`${file} is not valid JSON: ${e.message}`); }
  const name = String(j.name || '').trim();
  const account = String(j.account || '').trim().toLowerCase();
  if (!name) throw new Fatal(`${file} needs a "name".`);
  if (!EMAIL_RE.test(account) || account.match(EMAIL_RE)[0] !== account) throw new Fatal(`${file} needs the "account" that owns the install (an email address).`);
  const known = MANIFEST.map((p) => p.name);
  const listed = Array.isArray(j.projects) ? j.projects.map(String) : known;
  listed.filter((p) => RETIRED_PROJECTS[p]).forEach((p) =>
    out(`Note: ${file} names ${p}, which is retired (${RETIRED_PROJECTS[p]}); it is skipped. Remove it from "projects".`));
  const projects = listed.filter((p) => !RETIRED_PROJECTS[p]);
  const unknown = projects.filter((p) => !known.includes(p));
  if (unknown.length) throw new Fatal(`${file} names projects not in the manifest: ${unknown.join(', ')}`);
  return { name, account, projects };
}

/** The account clasp is signed in as, from `clasp show-authorized-user`, lower case; '' when none. */
function claspAccount() {
  const r = runClasp(['show-authorized-user'], process.cwd());
  const m = [...r.stdout, ...r.stderr].join('\n').match(EMAIL_RE);
  return m ? m[0].toLowerCase() : '';
}

/** Refuses (Fatal) unless clasp is signed in as the install's account. */
function checkInstallAccount(install) {
  const who = claspAccount();
  if (!who) throw new Fatal(`clasp is not signed in. Run: clasp login  (as ${install.account}, the account of install "${install.name}")`);
  if (who !== install.account) {
    throw new Fatal(`clasp is signed in as ${who}, but install "${install.name}" belongs to ${install.account}. ` +
      `Nothing was pushed. Run clasp logout, then clasp login as ${install.account}.`);
  }
}

/** --init: a new install's registry folder. Writes nothing into an existing, non-empty folder. */
function initInstall(opts) {
  const dir = resolveFull(opts.init);
  const name = String(opts.name || '').trim();
  const account = String(opts.account || '').trim().toLowerCase();
  if (!name) throw new Fatal('--init needs --name <install name>, e.g. --name "Pilot 8110".');
  if (!EMAIL_RE.test(account) || account.match(EMAIL_RE)[0] !== account) {
    throw new Fatal('--init needs --account <email>: the Google account that will own the install.');
  }
  if (sameOrInside(dir, resolveFull(opts.repoRoot))) throw new Fatal(`${dir} is inside the repo root: a registry lives outside it.`);
  if (fs.existsSync(dir) && fs.readdirSync(dir).length) throw new Fatal(`${dir} already exists and isn't empty. Nothing was written.`);
  fs.mkdirSync(dir, { recursive: true });
  writeUtf8NoBom(path.join(dir, INSTALL_FILE), JSON.stringify({ name, account, projects: CAS_INSTALL_PROJECTS }, null, 2) + '\n');
  for (const p of CAS_INSTALL_PROJECTS.concat(['family-sentinel'])) {
    const d = path.join(dir, 'cas-ccps', p);
    fs.mkdirSync(d, { recursive: true });
    writeUtf8NoBom(path.join(d, 'README.txt'), [
      `${p}: this project's .clasp.json goes here (run.js --bind writes it; or as from: clasp clone <scriptId>)`,
      INIT_NOTES[p],
      'Script IDs and deployment IDs stay in this folder, never in the repo.',
      '',
    ].join('\n'));
  }
  out(`Started install "${name}" for ${account} in ${dir}`);
  const notebooks = notebookKeys(path.join(resolveFull(opts.repoRoot), NOTEBOOK_PUBLISH_REL), true);
  writeUtf8NoBom(path.join(dir, NOTEBOOKS_FILE), notebooksText(notebooks, notebooks));
  out(`  ${INSTALL_FILE}: ${CAS_INSTALL_PROJECTS.length} CAS projects (family-sentinel optional; add it there to use it)`);
  out(`  ${NOTEBOOKS_FILE}: ${notebooks.join(', ')}; every full push writes them into Google Docs`);
  out('  Each project folder has a README.txt saying what goes in it.');
  next('Next: follow cas-ccps/docs/SETUP_GUIDE.md from step 1, signed in to clasp as ' + account + ',',
    `  and run run.js with --registry "${dir}". It refuses to push while clasp is signed in as anyone else.`);
  return 0;
}

// ---------------------------------------------------------------------------
// --bind: each install project's Apps Script project, made with clasp create
// and recorded in the registry, in place of setup guide step 2.1's and step
// 3's copying of script IDs. NEW projects are made with a new file (the
// Manual's Doc, the master student template's Doc) or none (the dashboards);
// a WIZARD project is bound to the file the setup wizard made, found from the
// Manual's Doc (install-files.js, from the checkout) or given by its link. A
// project already in the registry is left alone.
// ---------------------------------------------------------------------------
const BIND = {
  'unified-manual': { title: 'CAS - Unified Manual', type: 'docs' },
  'teacher-dashboard': { title: 'CAS - Teacher Dashboard', type: 'standalone' },
  'student-dashboard': { title: 'CAS - Student Dashboard', type: 'standalone' },
  'master-student-template': { title: 'CAS - Master Student Template', type: 'docs' },
  'central-ledger': { title: 'CAS - Central Ledger', wizard: 'the Central Ledger', found: true },
  'rubric-response-sheet': { title: 'CAS - Rubric Response Sheet', wizard: 'the MASTER Rubric Response sheet', found: true },
  'family-sentinel': { title: 'CAS - Family Mail Sentinel', wizard: 'your Family Mail Sentinel sheet (FAMILY_MAIL_SENTINEL.md)' },
};

/** A Drive file ID from a link (…/d/<id>/…, ?id=<id>) or a bare ID; '' when it is neither. */
function fileIdOf(text) {
  const t = String(text || '').trim();
  const m = /\/d\/([A-Za-z0-9_-]{20,})/.exec(t) || /[?&]id=([A-Za-z0-9_-]{20,})/.exec(t);
  if (m) return m[1];
  return /^[A-Za-z0-9_-]{20,}$/.test(t) ? t : '';
}

/** A real scriptId already recorded for a project, or ''. */
function boundScriptId(regDir) {
  const f = path.join(regDir, '.clasp.json');
  if (!fs.existsSync(f)) return '';
  const id = String(readJson(f).scriptId || '');
  return id && id !== 'REPLACE_WITH_REAL_SCRIPT_ID' ? id : '';
}

/** The Drive file a project is bound to, as its .clasp.json records it, or ''. */
function boundFileId(registry, project) {
  try { return String([].concat(readJson(path.join(registry, 'cas-ccps', project, '.clasp.json')).parentId || [])[0] || '').trim(); } catch { return ''; }
}

/**
 * The files the setup wizard made: install-files.js reads the Manual's Doc
 * (it is async, so in its own node), or looks by name when the registry has
 * no Doc for the Manual. { found, waiting, problems }, or { failed } with why
 * it couldn't look.
 */
function lookForWizardFiles(repoRoot, manualId) {
  const script = [path.join(repoRoot, INSTALL_FILES_REL), path.join(__dirname, 'install-files.js')].find((f) => fs.existsSync(f));
  if (!script) return { failed: `no ${INSTALL_FILES_REL} in ${repoRoot}` };
  out('Looking for the files the setup wizard made (the Unified Manual names them)...');
  const r = cp.spawnSync(process.execPath, [script, '--manual', manualId], { encoding: 'utf8' });
  try {
    if (r.status === 0) return JSON.parse(splitLines(r.stdout).filter(Boolean).pop());
  } catch { /* said below */ }
  return { failed: (splitLines(r.stderr).filter(Boolean).pop() || `exit ${r.status}`).trim() };
}

// clasp's words, from Google, when the account's own switch is off.
const API_OFF = /has not enabled the Apps Script API/i;
const API_SETTINGS_URL = 'https://script.google.com/home/usersettings';
// --bind's exit code when that is why it stopped (kos setup turns to the switch).
const API_OFF_EXIT = 3;

/** clasp create in a scratch folder; { scriptId, parentId } or { error, apiOff }. */
function claspCreate(args) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kos-bind-'));
  try {
    const r = runClasp(['create', ...args, '--rootDir', '.'], dir);
    echo(r.stdout);
    echo(r.stderr);
    const cfgFile = path.join(dir, '.clasp.json');
    const said = [...r.stdout, ...r.stderr].join('\n');
    if (API_OFF.test(said)) return { error: 'the Apps Script API is off for this account', apiOff: true };
    if (r.status !== 0 || !fs.existsSync(cfgFile)) return { error: `clasp create failed (exit ${r.status})` };
    const cfg = readJson(cfgFile);
    const parent = [].concat(cfg.parentId || [])[0] || (/drive\.google\.com\/open\?id=([A-Za-z0-9_-]{20,})/.exec(said) || [])[1] || '';
    return cfg.scriptId ? { scriptId: String(cfg.scriptId), parentId: String(parent) } : { error: 'clasp create wrote no scriptId' };
  } finally {
    removeTree(dir);
  }
}

function bindProjects(install, registry, given, repoRoot) {
  const unknown = Object.keys(given).filter((p) => !install.projects.includes(p) || !BIND[p]);
  if (unknown.length) throw new Fatal(`--bind: not a project of install "${install.name}": ${unknown.join(', ')}`);
  const files = { ...given };
  const results = {};
  // Looked for only when the Manual was there before this run: one made now has no wizard page yet.
  const manualThere = !!boundScriptId(path.join(registry, 'cas-ccps', 'unified-manual'));
  const needed = install.projects.filter((p) => BIND[p] && BIND[p].found && !files[p] && !boundScriptId(path.join(registry, 'cas-ccps', p)));
  const look = manualThere && needed.length ? lookForWizardFiles(repoRoot, boundFileId(registry, 'unified-manual')) : { waiting: true };
  const names = {};
  needed.forEach((p) => { const f = (look.found || {})[p]; if (f) { files[p] = f.id; names[p] = f.name; } });
  // The standalone ones first: with the Apps Script API off, one fails cleanly,
  // where one with a new Doc would leave the Doc behind.
  const alone = (p) => (BIND[p].type === 'standalone' ? 0 : 1);
  let apiOff = false;
  for (const p of install.projects.filter((x) => BIND[x]).sort((a, b) => alone(a) - alone(b))) {
    const b = BIND[p];
    const regDir = path.join(registry, 'cas-ccps', p);
    out('');
    out(`== ${p} ==`);
    if (boundScriptId(regDir)) {
      // Bound by hand (clasp clone): the file's ID isn't there, and the builds need it.
      const id = given[p] ? fileIdOf(given[p]) : '';
      const has = boundFileId(registry, p);
      if (id && !has) {
        const file = path.join(regDir, '.clasp.json');
        writeUtf8NoBom(file, JSON.stringify({ ...readJson(file), parentId: id }, null, 2) + '\n');
        results[p] = 'already bound; its file is recorded now';
      } else if (given[p] && !id) {
        results[p] = `FAILED: not a file link or ID: ${given[p]}`;
      } else {
        results[p] = id && id !== has
          ? 'FAILED: already bound to another file. To keep that one, run this again without its link; to change it, correct parentId in its .clasp.json'
          : 'already bound';
      }
      continue;
    }
    let args;
    if (files[p]) {
      const id = fileIdOf(files[p]);
      if (!id) { results[p] = `FAILED: not a file link or ID: ${files[p]}`; continue; }
      args = ['--parentId', id, '--title', b.title];
    } else if (b.wizard) {
      const why = look.failed || (look.problems || {})[p];
      if (b.found && why) results[p] = `FAILED: ${why}. Give its link instead: ${p}=<the link of ${b.wizard}>`;
      else results[p] = b.found ? 'SKIPPED: the setup wizard makes its file. Run the wizard, then this again' : `SKIPPED: give ${b.wizard}: ${p}=<its link>`;
      continue;
    } else {
      args = ['--type', b.type, '--title', b.title];
    }
    const made = claspCreate(args);
    if (made.error) {
      results[p] = `FAILED: ${made.error}`;
      if (made.apiOff) { apiOff = true; break; }
      continue;
    }
    fs.mkdirSync(regDir, { recursive: true });
    const cfg = { scriptId: made.scriptId };
    if (made.parentId) cfg.parentId = made.parentId;
    writeUtf8NoBom(path.join(regDir, '.clasp.json'), JSON.stringify(cfg, null, 2) + '\n');
    results[p] = names[p] ? `bound to "${names[p]}"` : files[p] ? 'bound to the file given' : (b.type === 'standalone' ? 'made (standalone)' : 'made, with a new Doc');
  }
  out('');
  out('================ Bind ===================');
  for (const p of Object.keys(results)) out(`  ${p.padEnd(24)} ${results[p]}`);
  out('');
  out('Script IDs are in the registry, never in the repo.');
  const doc = boundFileId(registry, 'unified-manual');
  const failed = Object.values(results).some((r) => r.startsWith('FAILED'));
  if (apiOff) {
    next(`Next: open ${API_SETTINGS_URL}, turn the Google Apps Script API on, wait a few minutes, and run this again.`,
      '  Nothing after that line was tried.');
    return API_OFF_EXIT;
  }
  if (failed) {
    out('Next: fix each FAILED line above and run this again, before any push.');
  } else if (Object.values(results).some((r) => r.startsWith('SKIPPED: the setup wizard'))) {
    next('Next: push the Unified Manual (kos push --only unified-manual, or run.js with this --registry and --only unified-manual),',
      '  run the setup wizard from its menu' + (doc ? `: https://docs.google.com/document/d/${doc}/edit` : '') + ',',
      '  then run this again: it finds the files the wizard made.');
  } else {
    next(`Next: kos push (or node run.js --registry "${registry}") pushes them.`);
  }
  return failed ? 1 : 0;
}

// ---------------------------------------------------------------------------
// Arguments
// ---------------------------------------------------------------------------
const VALUE_FLAGS = new Set(['zip', 'rollbackto', 'reporoot', 'registry', 'only', 'hub', 'init', 'name', 'account']);
const SWITCH_FLAGS = new Set(['latest', 'headonly', 'skipscriptcheck', 'instructions', 'verify', 'help', 'bind', 'notebooks', 'library', 'share']);

/**
 * Accepts --zip x, --zip=x, -Zip x, --head-only, -HeadOnly, any case.
 * `--only a,b`, `--only a --only b` and `--only a b` are all the same.
 */
function parseArgs(argv) {
  const opts = {
    zip: '', latest: false, headOnly: false, rollbackTo: 0,
    repoRoot: 'KOS-main', registry: 'clasp-registry',
    skipScriptCheck: false, only: [], instructions: false, verify: false, help: false,
    hub: '', init: '', name: '', account: '', bind: false, bindFiles: {}, notebooks: false, library: false, share: false,
  };
  let lastFlag = '';
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-h' || arg === '-?' || arg === '/?') { opts.help = true; continue; }
    const m = /^--?([A-Za-z][A-Za-z_-]*)(?:=(.*))?$/.exec(arg);
    if (!m) {
      // A bare word after --only continues the list (cmd users type `-Only a b`).
      if (lastFlag === 'only') { opts.only.push(...splitList(arg)); continue; }
      // After --bind: project=<file link or ID>, one per file the setup wizard made.
      if (lastFlag === 'bind') {
        const b = /^([a-z][a-z-]*)=(\S+)$/.exec(arg);
        if (!b) throw new Fatal(`--bind takes project=<file link or ID>, got: ${arg}`);
        opts.bindFiles[b[1]] = b[2];
        continue;
      }
      throw new Fatal(`Unexpected argument: ${arg}  (try --help)`);
    }
    const name = m[1].toLowerCase().replace(/[-_]/g, '');
    lastFlag = name;
    if (SWITCH_FLAGS.has(name)) {
      if (m[2] !== undefined) throw new Fatal(`--${m[1]} takes no value.`);
      if (name === 'latest') opts.latest = true;
      else if (name === 'headonly') opts.headOnly = true;
      else if (name === 'skipscriptcheck') opts.skipScriptCheck = true;
      else if (name === 'instructions') opts.instructions = true;
      else if (name === 'verify') opts.verify = true;
      else if (name === 'bind') opts.bind = true;
      else if (name === 'notebooks') opts.notebooks = true;
      else if (name === 'library') opts.library = true;
      else if (name === 'share') opts.share = true;
      else opts.help = true;
    } else if (VALUE_FLAGS.has(name)) {
      let value = m[2];
      if (value === undefined) {
        if (i + 1 >= argv.length) throw new Fatal(`--${m[1]} needs a value.`);
        value = argv[++i];
      }
      if (name === 'zip') opts.zip = value;
      else if (name === 'reporoot') opts.repoRoot = value;
      else if (name === 'registry') opts.registry = value;
      else if (name === 'only') opts.only.push(...splitList(value));
      else if (name === 'hub') opts.hub = value;
      else if (name === 'init') opts.init = value;
      else if (name === 'name') opts.name = value;
      else if (name === 'account') opts.account = value;
      else {
        const n = Number(value);
        // Versions start at 1. A 0 used to read as "no rollback", so
        // `--rollback-to 0 --only x` pushed and promoted x instead.
        if (!Number.isInteger(n) || n < 1) throw new Fatal(`--${m[1]} needs a version number of 1 or more, got: ${value}`);
        opts.rollbackTo = n;
      }
    } else {
      throw new Fatal(`Unknown option: ${arg}  (try --help)`);
    }
  }
  return opts;
}

function splitList(s) {
  return String(s).split(',').map((x) => x.trim()).filter(Boolean);
}

function usage() {
  return [
    'Usage: node run.js [options]',
    '',
    '  --zip <path>          replace the checkout from a GitHub "Download ZIP" first',
    '  --latest              use the newest KOS-main*.zip here or in ~\\Downloads',
    '  --head-only           push only; do not version or move any deployment',
    '  --rollback-to <n>     point every registered deployment back to version n',
    '  --repo-root <dir>     the extracted checkout (default: KOS-main)',
    '  --registry <dir>      folder of real .clasp.json files (default: clasp-registry)',
    '  --only <a,b>          run only the named project(s)',
    '  --skip-script-check   run this copy even if it differs from the checkout\'s',
    '  --instructions        fill the KOS Project instructions with the links in',
    `                        <registry>\\${LINKS_FILE} and copy them; pushes nothing`,
    '  --verify              read only: is each web app\'s live deployment on the',
    '                        commit last pushed? Pushes and moves nothing',
    '  --hub <zip|dir|latest> also deploy the Mothership hub and install its triggers',
    '  --init <dir> --name <install> --account <email>',
    '                        start a new install\'s registry folder (CAS projects,',
    `                        ${INSTALL_FILE}, a note in each folder); pushes nothing`,
    '  --bind [project=<file link or ID> ...]',
    '                        an install only: make each project\'s Apps Script',
    '                        project and record it in the registry; pushes nothing.',
    '                        The Manual and the dashboards are made new. Run again',
    '                        after the setup wizard, it finds the files the wizard',
    '                        made; a link given for one is used instead',
    `  --notebooks           write the notebooks named in <registry>\\${NOTEBOOKS_FILE}`,
    '                        (started with all of them if missing) into their',
    '                        Google Docs; pushes nothing. A full push',
    '                        (no --only or --head-only) does this after it succeeds',
    '  --library [--share]   write the central library sheet teachers\' installs check',
    '                        for updates (made the first time; the operator\'s registry',
    '                        only); pushes nothing. A full push then keeps it current.',
    '                        --share lets your whole school view it',
    '',
    'Projects: ' + MANIFEST.map((p) => p.name).join(', '),
    '',
    'run.ps1\'s spellings (-Zip, -Latest, -HeadOnly, -RollbackTo, -RepoRoot,',
    '-Registry, -SkipScriptCheck, -Only) are accepted too.',
  ].join('\n');
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------
function resolveFull(p) {
  return path.resolve(process.cwd(), p);
}

function sameOrInside(child, parent) {
  const norm = (p) => {
    const withSep = path.resolve(p).replace(/[\\/]+$/, '') + path.sep;
    return IS_WIN ? withSep.toLowerCase() : withSep;
  };
  return norm(child).startsWith(norm(parent));
}

function stripBom(text) {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

function readText(file) {
  return stripBom(fs.readFileSync(file, 'utf8'));
}

function readJson(file) {
  return JSON.parse(readText(file));
}

/** Node's utf8 write adds no BOM, which is what sync.js's JSON.parse needs. */
function writeUtf8NoBom(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, 'utf8');
}

const ANSI_RE = /\u001b\[[0-9;]*[A-Za-z]/g;
function stripAnsi(s) {
  return String(s).replace(ANSI_RE, '');
}

function splitLines(text) {
  const lines = String(text || '').split(/\r?\n/);
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

/**
 * cmd.exe's default code page can't draw the box-drawing characters clasp
 * uses for its push file list, so they come out as mojibake. Show ASCII
 * instead on Windows (set KOS_RUN_UNICODE=1 after `chcp 65001` to keep them).
 */
function toConsole(line) {
  if (!IS_WIN || process.env.KOS_RUN_UNICODE === '1') return line;
  return line
    .replace(/[\u2514\u2570]/g, '\\')
    .replace(/[\u251c\u2502\u2503\u2523]/g, '|')
    .replace(/[\u2500\u2501]/g, '-');
}

function out(line = '') {
  console.log(toConsole(line));
}

/** What to run next: kept quiet in kos setup's window (KOS_SETUP), which runs it itself. */
function next(...lines) {
  if (!process.env.KOS_SETUP) lines.forEach(out);
}

function warn(line) {
  console.error('WARNING: ' + toConsole(line.replace(/^\s+/, '')));
}

/** 2026-10-13T06:07:08, local time (PowerShell's Get-Date -Format s). */
function isoLocal(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

// ---------------------------------------------------------------------------
// Running clasp. On Windows, clasp is a clasp.cmd shim; Node refuses to spawn
// .cmd files without a shell (EINVAL since the 2024 security fix), so go via
// the shell there and quote each argument for cmd.exe.
// ---------------------------------------------------------------------------
function quoteForCmd(arg) {
  const a = String(arg);
  if (/^[A-Za-z0-9_@.:/\\+-]+$/.test(a)) return a;
  return '"' + a.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1') + '"';
}

function claspCommand() {
  return process.env.KOS_RUN_CLASP || 'clasp';
}

/** Returns { status, stdout, stderr } (lines, ANSI stripped). Never throws on a non-zero exit. */
function runClasp(args, cwd) {
  const env = { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' };
  const opts = { cwd, encoding: 'utf8', env, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 };
  let r;
  if (IS_WIN) {
    r = cp.spawnSync([claspCommand(), ...args].map(quoteForCmd).join(' '), { ...opts, shell: true });
  } else {
    r = cp.spawnSync(claspCommand(), args, opts);
  }
  if (r.error) {
    if (r.error.code === 'ENOENT') {
      throw new Fatal('clasp was not found on PATH. Install it with: npm install -g @google/clasp');
    }
    throw r.error;
  }
  return {
    status: r.status === null ? 1 : r.status,
    stdout: splitLines(stripAnsi(r.stdout)),
    stderr: splitLines(stripAnsi(r.stderr)),
  };
}

// ---------------------------------------------------------------------------
// Parsing clasp's output and the registry files
// ---------------------------------------------------------------------------

/**
 * Lines of `clasp list-deployments` look like:
 *   - AKfycb...xyz @9 - description
 *   - AKfycb...abc @HEAD
 * Returns [{ id, version, description }], version "HEAD" for the test
 * deployment. Split on whitespace rather than a strict whole-line regex: a
 * strict one found no @HEAD line on a real Windows run.
 */
function parseDeploymentLines(lines) {
  const found = [];
  for (const raw of lines) {
    const line = stripAnsi(raw).trim();
    if (!line.startsWith('-')) continue;
    const m = /^(\S+)\s+(\S+)(?:\s+([\s\S]*))?$/.exec(line.slice(1).trim());
    if (!m || !m[2].startsWith('@')) continue;
    const description = (m[3] || '').replace(/^-\s*/, '').trim();
    found.push({ id: m[1], version: m[2].slice(1), description });
  }
  return found;
}

/** Deployment IDs to keep live, from a registry deployments.txt; null if the file is missing. */
function getKeepList(file) {
  if (!fs.existsSync(file)) return null;
  return splitLines(readText(file))
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));
}

/**
 * The SHA this build will report from reportDeployVersion (7 characters).
 * stampBuild() writes it first when the checkout came from a GitHub zip.
 */
function getMarker(dir) {
  const files = fs.readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && /deployversionmarker/i.test(e.name))
    .map((e) => e.name)
    .sort();
  for (const name of files) {
    const m = /DEPLOY_VERSION_SHA = '([0-9a-f]{7})/.exec(readText(path.join(dir, name)));
    if (m) return m[1];
  }
  return '(none)';
}

// ---------------------------------------------------------------------------
// The deploy marker tracks the push (2026-10-28; BACKLOG, "A deploy marker
// that tracks the push"). A GitHub zip carries the commit it was cut from as
// its archive comment; --zip saves it beside the checkout (BUILD_COMMIT_FILE)
// and each build's marker file is stamped with it before the push, so
// reportDeployVersion says which commit is live. tools/deploy-drift/check.js
// accepts any commit that contains the project's latest change.
//
// A build whose code is the same as the last one pushed keeps that push's
// commit (the registry's last-build.json, per project), so its marker file
// doesn't change: the push stays "already up to date" and a web app cuts no
// new version. Apps Script caps versions per project.
// ---------------------------------------------------------------------------
const BUILD_COMMIT_FILE = '.kos-build-commit';
const LAST_BUILD_FILE = 'last-build.json';
const APPROVALS_FILE = 'approvals.json'; // an install's: { project: the permissions its owner has still to approve }
const SHA40 = /^[0-9a-f]{40}$/;
const MARKER_CONST = /((?:const|var|let)\s+[A-Z_]*DEPLOY_VERSION_SHA\s*=\s*)'[0-9a-f]{40}'/;

/** The 40-hex commit in a zip's archive comment, or '' (not a GitHub zip). */
function zipCommit(zipPath) {
  const buf = fs.readFileSync(zipPath);
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (buf.readUInt32LE(i) !== 0x06054b50) continue;
    const text = buf.toString('utf8', i + 22, i + 22 + buf.readUInt16LE(i + 20)).trim();
    return SHA40.test(text) ? text : '';
  }
  return '';
}

/** The commit the checkout was extracted from, or ''. */
function readBuildCommit(repoRoot) {
  try {
    const sha = readText(path.join(repoRoot, BUILD_COMMIT_FILE)).trim();
    return SHA40.test(sha) ? sha : '';
  } catch { return ''; }
}

function markerFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && /deployversionmarker/i.test(e.name))
    .map((e) => e.name);
}

/** sha256 of the build's files, without its marker file(s) and .clasp.json. */
function buildHash(dir) {
  const skip = new Set([...markerFiles(dir), '.clasp.json']);
  const hash = crypto.createHash('sha256');
  const walk = (rel) => {
    const entries = fs.readdirSync(path.join(dir, rel), { withFileTypes: true })
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const e of entries) {
      const r = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) walk(r);
      else if (e.isFile() && !(rel === '' && skip.has(e.name))) {
        hash.update(r + '\0');
        hash.update(fs.readFileSync(path.join(dir, r)));
        hash.update('\0');
      }
    }
  };
  walk('');
  return hash.digest('hex');
}

/** The permissions this build asks for (its appsscript.json), or []. */
function buildScopes(dir) {
  try { return readJson(path.join(dir, 'appsscript.json')).oauthScopes || []; } catch { return []; }
}

/**
 * Stamps the build's marker file(s) for this push. Returns { sha, hash,
 * reused, scopes, newScopes } or null when the checkout has no recorded commit
 * (the marker stays as committed). newScopes: asked for now, not by the last
 * push; none when that isn't known.
 */
function stampBuild(workingDir, repoRoot, regDir) {
  const commit = readBuildCommit(repoRoot);
  if (!commit) return null;
  const hash = buildHash(workingDir);
  let last = null;
  try { last = readJson(path.join(regDir, LAST_BUILD_FILE)); } catch { /* none yet */ }
  const reused = !!(last && last.hash === hash && SHA40.test(String(last.commit)));
  const sha = reused ? last.commit : commit;
  for (const name of markerFiles(workingDir)) {
    const file = path.join(workingDir, name);
    const src = readText(file);
    if (MARKER_CONST.test(src)) writeUtf8NoBom(file, src.replace(MARKER_CONST, `$1'${sha}'`));
  }
  const scopes = buildScopes(workingDir);
  const newScopes = last && last.scopes ? scopes.filter((s) => !last.scopes.includes(s)) : [];
  return { sha, hash, reused, scopes, newScopes, released: last ? last.released : undefined };
}

/**
 * After a push lands: what was pushed, so an unchanged build keeps its commit,
 * and the build a web app last released. Two builds of one commit can differ
 * (an install's settings), so a deployment's marker alone can't tell.
 */
function recordBuild(regDir, stamp, released) {
  writeUtf8NoBom(path.join(regDir, LAST_BUILD_FILE),
    JSON.stringify({ hash: stamp.hash, commit: stamp.sha, at: new Date().toISOString(), released: released ? stamp.hash : stamp.released, scopes: stamp.scopes }, null, 2) + '\n');
}

// ---------------------------------------------------------------------------
// Zip extraction (replaces Expand-Archive). Standard zips only (no zip64, no
// encryption), which is everything GitHub's "Download ZIP" produces. Each
// entry's CRC-32 is checked, and an entry that would land outside the
// destination (zip-slip) is refused.
// ---------------------------------------------------------------------------
let CRC_TABLE = null;
function crc32(buf) {
  if (!CRC_TABLE) {
    CRC_TABLE = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      CRC_TABLE[n] = c;
    }
  }
  let crc = -1;
  for (let i = 0; i < buf.length; i++) crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ -1) >>> 0;
}

/** Extracts into destDir (created if needed). Returns the entry names written. */
function extractZip(zipPath, destDir) {
  const buf = fs.readFileSync(zipPath);

  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Fatal(`${zipPath} is not a zip file (no end-of-archive record).`);
  const total = buf.readUInt16LE(eocd + 10);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (total === 0xffff || cdOffset === 0xffffffff) throw new Fatal(`${zipPath} is a zip64 archive, which this script doesn't read.`);

  const root = path.resolve(destDir);
  fs.mkdirSync(root, { recursive: true });
  const written = [];
  let p = cdOffset;
  for (let n = 0; n < total; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Fatal(`${zipPath} has a damaged directory.`);
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const crc = buf.readUInt32LE(p + 16);
    const compSize = buf.readUInt32LE(p + 20);
    const size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen).replace(/\\/g, '/');
    p += 46 + nameLen + extraLen + commentLen;

    if (flags & 1) throw new Fatal(`${zipPath} is encrypted.`);
    const target = path.resolve(root, name);
    if (target !== root && !target.startsWith(root + path.sep)) {
      throw new Fatal(`${zipPath} has an entry that escapes the destination: ${name}`);
    }
    if (name.endsWith('/')) { fs.mkdirSync(target, { recursive: true }); continue; }

    if (buf.readUInt32LE(localOffset) !== 0x04034b50) throw new Fatal(`${zipPath} has a damaged entry: ${name}`);
    const dataStart = localOffset + 30 + buf.readUInt16LE(localOffset + 26) + buf.readUInt16LE(localOffset + 28);
    const raw = buf.subarray(dataStart, dataStart + compSize);
    let data;
    if (method === 0) data = raw;
    else if (method === 8) data = zlib.inflateRawSync(raw);
    else throw new Fatal(`${zipPath}: unsupported compression method ${method} for ${name}`);
    if (data.length !== size || crc32(data) !== crc) throw new Fatal(`${zipPath}: ${name} is corrupt (size or CRC mismatch). Download the zip again.`);

    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, data);
    written.push(name);
  }
  return written;
}

function removeTree(dir) {
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

/** rename, falling back to copy+delete when staging and target are on different drives. */
function moveTree(from, to) {
  try {
    fs.renameSync(from, to);
  } catch (e) {
    if (e.code !== 'EXDEV' && e.code !== 'EPERM' && e.code !== 'EBUSY') throw e;
    fs.cpSync(from, to, { recursive: true });
    removeTree(from);
  }
}

// ---------------------------------------------------------------------------
// The runner
// ---------------------------------------------------------------------------
function run(argv) {
  const opts = parseArgs(argv);
  if (opts.help) { console.log(usage()); return 0; }
  if (opts.init) {
    if (opts.zip || opts.latest || opts.rollbackTo || opts.headOnly || opts.only.length || opts.instructions || opts.verify || opts.hub) {
      throw new Fatal('--init only starts a registry folder; it combines with --name, --account and --repo-root.');
    }
    return initInstall(opts);
  }
  if (opts.name || opts.account) throw new Fatal('--name and --account go with --init.');
  if (opts.bind && (opts.zip || opts.latest || opts.rollbackTo || opts.headOnly || opts.only.length || opts.instructions ||
      opts.verify || opts.hub)) {
    throw new Fatal('--bind only makes and records projects; it combines with --registry and nothing else.');
  }

  if (opts.latest && opts.zip) throw new Fatal('Pass --zip or --latest, not both.');
  if (opts.rollbackTo && (opts.headOnly || opts.zip || opts.latest)) {
    throw new Fatal("--rollback-to pushes nothing, so it can't be combined with --head-only, --zip or --latest.");
  }
  if (opts.instructions && (opts.rollbackTo || opts.headOnly || opts.only.length)) {
    throw new Fatal('--instructions pushes nothing, so it only combines with --latest or --zip.');
  }
  if (opts.verify && (opts.rollbackTo || opts.headOnly || opts.zip || opts.latest || opts.instructions)) {
    throw new Fatal('--verify only reads, so it combines with --only and nothing else.');
  }
  if (opts.hub && (opts.rollbackTo || opts.headOnly || opts.instructions || opts.verify)) {
    // --head-only above all: the hub's triggers run whatever is pushed, so
    // a "test" push would be a production push.
    throw new Fatal('--hub only combines with a normal run (--zip, --latest, --only): the hub has no safe --head-only, --rollback-to, --instructions or --verify.');
  }
  if (opts.notebooks && (opts.rollbackTo || opts.headOnly || opts.only.length || opts.instructions || opts.verify || opts.hub)) {
    throw new Fatal('--notebooks pushes nothing, so it only combines with --latest or --zip.');
  }
  if (opts.share && !opts.library) throw new Fatal('--share goes with --library.');
  if (opts.library && (opts.headOnly || opts.rollbackTo || opts.instructions || opts.verify || opts.notebooks || opts.bind || opts.hub || opts.only.length)) {
    throw new Fatal('--library pushes nothing, so it only combines with --share, --latest or --zip.');
  }
  if (opts.rollbackTo && opts.only.length !== 1) {
    throw new Fatal('--rollback-to needs exactly one project in --only: version numbers are per project.');
  }

  let zip = opts.zip;
  if (opts.latest) {
    const dirs = [process.cwd(), path.join(os.homedir(), 'Downloads')].filter((d) => fs.existsSync(d));
    const found = [];
    for (const d of dirs) {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        if (e.isFile() && /^KOS-main.*\.zip$/i.test(e.name)) {
          const full = path.join(d, e.name);
          found.push({ name: e.name, full, mtime: fs.statSync(full).mtime });
        }
      }
    }
    if (found.length === 0) throw new Fatal('--latest found no KOS-main*.zip here or in ~\\Downloads.');
    found.sort((a, b) => b.mtime - a.mtime);
    zip = found[0].full;
    out(`Using newest zip: ${found[0].name} (saved ${found[0].mtime.toLocaleString()})`);
  }

  // Resolve once, up front: a relative path would silently start meaning
  // something different if anything ever changed directory.
  const repoRoot = resolveFull(opts.repoRoot);
  const registry = resolveFull(opts.registry);

  if (!fs.existsSync(registry)) throw new Fatal(`Registry folder not found: ${registry}`);
  if (sameOrInside(registry, repoRoot)) {
    throw new Fatal(`Registry (${registry}) is inside the repo root (${repoRoot}) -- --zip would delete it. Move it out.`);
  }

  const names = MANIFEST.map((p) => p.name);
  if (opts.hub) names.push(HUB_NAME);
  const unknown = opts.only.filter((n) => !names.includes(n));
  if (unknown.length) throw new Fatal(`Not in the manifest: ${unknown.join(', ')}`);

  const install = readInstall(registry);
  if (install) {
    out(`Install: ${install.name} (${install.account})`);
    const outside = opts.only.filter((n) => n !== HUB_NAME && !install.projects.includes(n));
    if (outside.length) throw new Fatal(`Not part of install "${install.name}" (${INSTALL_FILE}): ${outside.join(', ')}`);
  } else if (!opts.instructions) {
    out(`No ${INSTALL_FILE} in the registry: the clasp account isn't checked against an install (run.js --init starts one).`);
  }
  const inInstall = (p) => !install || install.projects.includes(p.name);

  if (opts.bind) {
    if (!install) throw new Fatal(`--bind is for an install's registry (${INSTALL_FILE}; run.js --init starts one).`);
    if (runClasp(['--version'], process.cwd()).status !== 0) {
      throw new Fatal('clasp did not run. Install it with: npm install -g @google/clasp   (then: clasp login)');
    }
    checkInstallAccount(install);
    return bindProjects(install, registry, opts.bindFiles, repoRoot);
  }
  if (Object.keys(opts.bindFiles).length) throw new Fatal('project=<link> goes after --bind.');

  let targets;
  if (opts.only.length) {
    targets = MANIFEST.filter((p) => opts.only.includes(p.name));
  } else {
    const held = MANIFEST.filter((p) => p.onHold);
    if (held.length) out(`On hold, not run (name them in --only to run): ${held.map((p) => p.name).join(', ')}`);
    targets = MANIFEST.filter((p) => !p.onHold && inInstall(p));
  }

  if (zip) updateCheckout(zip, repoRoot, registry);
  if (!fs.existsSync(path.join(repoRoot, SYNC_REL))) {
    throw new Fatal(`${repoRoot} doesn't look like a KOS checkout. Pass --zip or --repo-root.`);
  }

  // The copy of this script you run lives outside the checkout (--zip
  // replaces the checkout wholesale), so a new zip never updates it. An old
  // copy silently lacks whatever the new one fixes. So stop, before anything
  // is pushed, when this copy differs from the checkout's.
  const checkoutScript = path.join(repoRoot, 'tools', 'clasp-sync', 'run.js');
  if (!opts.skipScriptCheck && fs.existsSync(checkoutScript) && !isSameFile(__filename, checkoutScript)) {
    const norm = (f) => readText(f).replace(/\r\n/g, '\n');
    if (norm(__filename) !== norm(checkoutScript)) {
      console.error('');
      console.error('This run.js differs from the one in the checkout. Nothing was pushed.');
      console.error(`  running:  ${__filename}`);
      console.error(`  checkout: ${checkoutScript}`);
      console.error('Update it, then run the same command again:');
      console.error('');
      console.error(IS_WIN
        ? `  copy /Y "${checkoutScript}" "${__filename}"`
        : `  cp "${checkoutScript}" "${__filename}"`);
      console.error('');
      console.error('(--skip-script-check runs this copy anyway.)');
      return 1;
    }
  }

  if (opts.instructions) return writeInstructions(repoRoot, registry);

  const runHub = !!opts.hub && (!opts.only.length || opts.only.includes(HUB_NAME));
  const hubRoot = runHub ? prepareHub(opts.hub, repoRoot) : null;

  // Fail early and plainly if clasp isn't installed, instead of once per project.
  const version = runClasp(['--version'], process.cwd());
  if (version.status !== 0) {
    throw new Fatal('clasp did not run. Install it with: npm install -g @google/clasp   (then: clasp login)');
  }
  // Before anything is read or pushed: the right Google account for this install.
  if (install) checkInstallAccount(install);

  if (opts.notebooks) return writeNotebooks(repoRoot, registry, true);
  if (opts.library) {
    if (install) throw new Fatal(`This is install "${install.name}": the library belongs to the person who releases KOS. Use their registry.`);
    return writeLibrary(repoRoot, registry, opts.share);
  }

  const ctx = { opts, repoRoot, registry, install, markers: {}, links: {}, lastDeploymentLines: [], firstDeployed: {}, newPermissions: {}, results: {} };
  if (opts.verify) {
    const code = verifyDeployments(ctx, targets);
    const line = notebooksLine(repoRoot, registry);
    if (line) { out(''); out(line); }
    return code;
  }
  const results = ctx.results;
  if (install && !opts.rollbackTo && !opts.headOnly) targets = pushOrder(targets, registry);
  for (const project of targets) {
    // One project failing doesn't stop the rest; the summary says which.
    try {
      results[project.name] = invokeProject(ctx, project);
    } catch (e) {
      warn(`  ${project.name}: ${e.message}`);
      results[project.name] = `FAILED: ${e.message}`;
    }
  }
  if (install && !opts.only.length) pushDashboardsAgain(ctx, targets, results);
  if (hubRoot) {
    try {
      results[HUB_NAME] = invokeHub(ctx, hubRoot);
    } catch (e) {
      warn(`  ${HUB_NAME}: ${e.message}`);
      results[HUB_NAME] = `FAILED: ${e.message}`;
    }
  }

  out('');
  out('================ Summary ================');
  for (const name of Object.keys(results)) {
    const marker = ctx.markers[name] || '-';
    out(`  ${name.padEnd(24)} ${marker.padEnd(9)} ${results[name]}`);
  }
  if (Object.keys(ctx.links).length) {
    out('');
    out('================ Links ==================');
    for (const name of Object.keys(ctx.links)) {
      out(`  ${name}`);
      ctx.links[name].forEach((l) => out(`    ${l}`));
    }
  }
  out('');
  if (opts.rollbackTo) {
    out('Rolled back only -- nothing was pushed. Deployment IDs are unchanged.');
  } else {
    for (const name of Object.keys(ctx.newPermissions)) {
      out(`New permission in ${name} (${ctx.newPermissions[name].map((s) => s.split('/').pop()).join(', ')}): open its editor (link above), run`);
      out('  reportDeployVersion and approve what Google asks. Until then, whatever needs it fails.');
    }
    if (!install) { // comparing the commit takes the operator's GitHub token
      out("Next, by hand: reload each pushed project's editor tab and run reportDeployVersion.");
      out("It should report the marker above. (clasp run can't do this -- it needs a GCP project.)");
    }
    if (opts.headOnly) {
      out("--head-only: web apps' live deployments were not moved. Test at the /dev links; run again without --head-only to release.");
    } else if (Object.keys(ctx.firstDeployed).length) {
      const without = ['teacher-dashboard', 'student-dashboard'].filter((p) => inInstall({ name: p }) &&
        getKeepList(path.join(registry, 'cas-ccps', p, 'deployments.txt')) === null);
      out(without.length && !opts.only.length
        ? `No address yet for ${without.join(' and ')}. Fix what its line above says, then run this again: the other projects carry the addresses. So far:`
        : 'New dashboard addresses. Later runs keep them, and the other projects carry them, so there is nothing to type:');
      const td = ctx.firstDeployed['teacher-dashboard'];
      const sd = ctx.firstDeployed['student-dashboard'];
      if (td) out(`  Teacher Dashboard: ${td}`);
      if (sd) out(`  Student Dashboard: ${sd}`);
      if (opts.only.length) out('  Run this once more without --only, so the other projects get them.');
    } else {
      out('Deployment IDs are unchanged, so no URLs need re-pasting anywhere.');
    }
  }

  if (!opts.rollbackTo && fs.existsSync(path.join(registry, NOTEBOOKS_FILE))) {
    out('');
    const failed = Object.values(results).some((r) => r.startsWith('FAILED'));
    if (opts.only.length || opts.headOnly || failed) {
      next(`Notebooks: not written (${failed ? 'a push failed' : opts.headOnly ? '--head-only' : '--only'}): they follow a full push. Run: node run.js --notebooks`);
    } else {
      writeNotebooks(repoRoot, registry, false);
    }
  }

  if (!install && !opts.rollbackTo && !opts.only.length && !opts.headOnly && fs.existsSync(path.join(registry, LIBRARY_FILE)) &&
      !Object.values(results).some((r) => r.startsWith('FAILED'))) {
    out('');
    writeLibrary(repoRoot, registry, false);
  }

  const stale = instructionsChanged(repoRoot, registry);
  if (stale) {
    out('');
    out(`The KOS Project instructions changed since ${stale}. Run: node run.js --instructions`);
    out("then paste the result into the Project's Instructions.");
  }

  return Object.values(results).some((r) => r.startsWith('FAILED')) ? 1 : 0;
}

// ---------------------------------------------------------------------------
// The notebooks: tools/notebook-publish/publish.js, from the checkout, writes
// the sources named in <registry>\notebooks.txt into their Google Docs. It
// runs in its own node (it is async), after a full push; a failure is
// reported and never changes the push's exit code. --notebooks runs it alone.
// ---------------------------------------------------------------------------

const NOTEBOOKS_FILE = 'notebooks.txt';
const NOTEBOOK_PUBLISH_REL = path.join('tools', 'notebook-publish', 'publish.js');
const NOTEBOOKS_HEADER = '# The notebooks run.js writes into Google Docs after a full push\n# (tools/notebook-publish/README.md). Delete a line to drop one.\n';
// The notebooks a registry has been offered, so a new one is added once and
// a deleted line stays deleted. A file from before this line counts the
// notebooks that existed then as offered.
const OFFERED_PREFIX = '# Offered (run.js adds a new notebook once): ';
const FIRST_NOTEBOOKS = ['guides', 'context', 'code'];

/**
 * The notebooks the checkout's publisher has for this registry: a teacher's
 * install (install.json) or the operator's (forRegistry, by each notebook's
 * audience). An older publisher: every notebook it knows, or the first
 * three; an install, the user guides.
 */
function notebookKeys(script, install) {
  try {
    const pub = require(script);
    if (typeof pub.forRegistry === 'function') return pub.forRegistry(install);
    const keys = Object.keys(pub.NOTEBOOKS || {});
    if (keys.length) return install ? keys.filter((k) => k === 'guides') : keys;
  } catch { /* an older publisher */ }
  return install ? ['guides'] : FIRST_NOTEBOOKS;
}

function notebooksText(keys, offered) {
  return NOTEBOOKS_HEADER + OFFERED_PREFIX + offered.join(', ') + '\n' + keys.join('\n') + '\n';
}

/**
 * An existing notebooks.txt with each notebook it was never offered added
 * once; the names added ([] when none). The file is rewritten only then.
 */
function extendNotebooks(selection, available) {
  const text = fs.readFileSync(selection, 'utf8').replace(/^\uFEFF/, '');
  const lines = text.split(/\r?\n/);
  const listed = lines.map((l) => l.replace(/#.*/, '').trim()).filter(Boolean);
  const at = lines.findIndex((l) => l.startsWith(OFFERED_PREFIX));
  const offered = at >= 0 ? lines[at].slice(OFFERED_PREFIX.length).split(',').map((k) => k.trim()).filter(Boolean)
    : listed.concat(available.filter((k) => FIRST_NOTEBOOKS.includes(k) || /^course-/.test(k)));
  const added = available.filter((k) => !offered.includes(k) && !listed.includes(k));
  if (!added.length) return [];
  const allOffered = [...new Set(offered.concat(listed, added))];
  const kept = lines.filter((l) => !l.startsWith(OFFERED_PREFIX));
  while (kept.length && kept[kept.length - 1].trim() === '') kept.pop();
  const head = kept.findIndex((l) => !l.startsWith('#'));
  kept.splice(head < 0 ? kept.length : head, 0, OFFERED_PREFIX + allOffered.join(', '));
  writeUtf8NoBom(selection, kept.concat(added).join('\n') + '\n');
  return added;
}

function writeNotebooks(repoRoot, registry, alone) {
  const script = path.join(repoRoot, NOTEBOOK_PUBLISH_REL);
  if (!fs.existsSync(script)) {
    warn(`Notebooks: not written: this checkout has no ${NOTEBOOK_PUBLISH_REL}.`);
    return alone ? 1 : 0;
  }
  // --init starts an install's notebooks.txt. Otherwise --notebooks is the
  // opt-in: with no notebooks.txt yet, it starts one naming this registry's
  // notebooks (notebookKeys). A push never makes the file. An existing file
  // gains, once, each of this registry's notebooks it was never offered.
  const selection = path.join(registry, NOTEBOOKS_FILE);
  const keys = notebookKeys(script, fs.existsSync(path.join(registry, INSTALL_FILE)));
  if (alone && !fs.existsSync(selection)) {
    writeUtf8NoBom(selection, notebooksText(keys, keys));
    out(`Notebooks: started ${selection} with ${keys.join(', ')}; every full push now keeps them current. Delete a line to drop that notebook.`);
  } else if (fs.existsSync(selection)) {
    const added = extendNotebooks(selection, keys);
    if (added.length) out(`Notebooks: added ${added.join(', ')} to ${selection} (new since it was started; delete a line to drop it, and it stays dropped).`);
  }
  const r = cp.spawnSync(process.execPath, [script, '--registry', registry, '--repo-root', repoRoot], { stdio: 'inherit' });
  if (r.status !== 0 && !alone) warn('Notebooks: not all written (above). The push itself is unaffected; the next push or run.js --notebooks tries again.');
  return r.status === 0 ? 0 : 1;
}

// ---------------------------------------------------------------------------
// The central library (tools/kos-library): the sheet every teacher's install
// checks for updates. The operator's run writes it (--library, then after
// each full push); an install's run finds it, and builds its ID into the Ledger.
// ---------------------------------------------------------------------------
const LIBRARY_DIR_REL = path.join('tools', 'kos-library');
const LIBRARY_FILE = 'library.json';

/** Writes the library sheet, in its own node (it is async). A failure never changes a push's exit code. */
function writeLibrary(repoRoot, registry, share) {
  const script = path.join(repoRoot, LIBRARY_DIR_REL, 'publish.js');
  if (!fs.existsSync(script)) { warn(`Library: not written: this checkout has no ${LIBRARY_DIR_REL}.`); return 1; }
  return cp.spawnSync(process.execPath, [script, '--registry', registry, '--repo-root', repoRoot, ...(share ? ['--share'] : [])], { stdio: 'inherit' }).status === 0 ? 0 : 1;
}

/** The checkout's release record (tools/kos-library/release.json), or {}. */
function releaseRecord(repoRoot) {
  try { return readJson(path.join(repoRoot, LIBRARY_DIR_REL, 'release.json')); } catch { return {}; }
}

/**
 * The library sheet's file ID, or ''. Looked up in Drive once, and kept in
 * the install's library.json for as long as it has the recorded fingerprint.
 */
function libraryId(repoRoot, registry) {
  const fingerprint = releaseRecord(repoRoot).library;
  if (!fingerprint) return '';
  const kept = path.join(registry, LIBRARY_FILE);
  const isIt = (id) => !!id && crypto.createHash('sha256').update(String(id), 'utf8').digest('hex') === fingerprint;
  try { const { id } = readJson(kept); if (isIt(id)) return id; } catch { /* not looked up yet */ }
  const r = cp.spawnSync(process.execPath, [path.join(repoRoot, LIBRARY_DIR_REL, 'find.js')], { encoding: 'utf8' });
  let id = '';
  try { id = r.status === 0 ? JSON.parse(splitLines(r.stdout).filter(Boolean).pop()).id : ''; } catch { /* said below */ }
  if (isIt(id)) { writeUtf8NoBom(kept, JSON.stringify({ id }, null, 2) + '\n'); return id; }
  warn(`  the central library: ${r.status === 0 ? 'this account can\'t see it yet' : 'not looked up (' + (splitLines(r.stderr).filter(Boolean).pop() || 'exit ' + r.status) + ')'}. ` +
    'Everything else works; KOS won\'t say when an update is ready. The next push looks again.');
  return '';
}

/** run.js --verify's line on the notebooks, or '' when there are none. */
function notebooksLine(repoRoot, registry) {
  const script = path.join(repoRoot, NOTEBOOK_PUBLISH_REL);
  if (!fs.existsSync(script)) return '';
  try {
    return require(script).lastLine(registry, readBuildCommit(repoRoot));
  } catch (e) {
    return `Notebooks: couldn't read their last run: ${e.message}`;
  }
}

// ---------------------------------------------------------------------------
// --instructions: the KOS Claude Project's instructions, links filled in.
// ---------------------------------------------------------------------------

/** KEY=https://... lines; # comments and blank lines skipped. */
function parseLinks(text) {
  const links = {};
  splitLines(text).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    const m = /^([A-Z][A-Z0-9_]*)\s*=\s*(\S+)$/.exec(line);
    if (!m) throw new Fatal(`${LINKS_FILE} line ${i + 1} isn't NAME=https://...: ${line}`);
    if (!/^https:\/\//.test(m[2])) throw new Fatal(`${LINKS_FILE}: ${m[1]} isn't an https:// link.`);
    links[m[1]] = m[2];
  });
  return links;
}

/**
 * The part of PROJECT_INSTRUCTIONS.md meant for pasting (below its first
 * "---" line), with each `<link to NAME>` replaced from links. Throws, naming
 * them, if any placeholder has no link: a half-filled paste is worse than none.
 */
function fillInstructions(template, links) {
  const lines = splitLines(template.replace(/\r\n/g, '\n'));
  const cut = lines.findIndex((l) => l.trim() === '---');
  if (cut < 0) throw new Fatal(`${INSTRUCTIONS_REL} has no "---" line to paste below.`);
  const body = lines.slice(cut + 1).join('\n').replace(/^\n+/, '') + '\n';
  const missing = [];
  const filled = body.replace(/<link to ([A-Z][A-Z0-9_]*)>/g, (whole, name) => {
    if (links[name]) return links[name];
    if (!missing.includes(name)) missing.push(name);
    return whole;
  });
  if (missing.length) {
    throw new Fatal(`No link for ${missing.join(', ')}: add ${missing.map((n) => n + '=https://...').join(', ')} to ${LINKS_FILE}.`);
  }
  return filled;
}

function writeInstructions(repoRoot, registry) {
  const template = path.join(repoRoot, INSTRUCTIONS_REL);
  const linksFile = path.join(registry, LINKS_FILE);
  if (!fs.existsSync(template)) throw new Fatal(`Not found: ${template}`);
  if (!fs.existsSync(linksFile)) {
    throw new Fatal(`Not found: ${linksFile}. Create it with one NAME=https://... line per doc link ` +
      '(KOS_LATEST_PRIMER, KOS_OPEN_DECISIONS, KOS_CORE_FACTS, KOS_FAMILY_SIGNAL, KOS_SMP_REGISTER, KOS_CAS_SIGNAL).');
  }
  const links = parseLinks(readText(linksFile));
  const text = fillInstructions(readText(template), links);
  const used = new Set((readText(template).match(/<link to ([A-Z][A-Z0-9_]*)>/g) || [])
    .map((t) => t.slice(9, -1)));
  const unused = Object.keys(links).filter((k) => !used.has(k));
  if (unused.length) warn(`${LINKS_FILE} has links the instructions no longer use: ${unused.join(', ')}`);

  const filledFile = path.join(registry, FILLED_FILE);
  writeUtf8NoBom(filledFile, text);
  out(`Filled ${used.size} link(s); saved ${filledFile}`);
  if (copyToClipboard(text)) {
    out("Copied to the clipboard. In the KOS Project: Instructions, select all, paste, save.");
  } else {
    out(`Couldn't use the clipboard: open ${filledFile}, select all, copy, and paste it into the Project's Instructions.`);
  }
  return 0;
}

/**
 * Windows' clip.exe reads UTF-16LE with a BOM correctly (plain UTF-8 turns
 * the instructions' dashes and arrows into mojibake). KOS_RUN_NO_CLIPBOARD=1
 * skips it (tests).
 */
function copyToClipboard(text) {
  if (process.env.KOS_RUN_NO_CLIPBOARD === '1') return false;
  let cmd = null;
  let input = text;
  if (IS_WIN) {
    cmd = 'clip';
    input = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]);
  } else if (process.platform === 'darwin') {
    cmd = 'pbcopy';
  }
  if (!cmd) return false;
  const r = cp.spawnSync(cmd, [], { input: input });
  return !r.error && r.status === 0;
}

/**
 * After a push: "your last filled copy" when the instructions in the checkout
 * fill differently from it, else "". Silent until kos-project-links.txt
 * exists, and on any read problem (this is only a reminder).
 */
function instructionsChanged(repoRoot, registry) {
  try {
    const linksFile = path.join(registry, LINKS_FILE);
    const template = path.join(repoRoot, INSTRUCTIONS_REL);
    if (!fs.existsSync(linksFile) || !fs.existsSync(template)) return '';
    const filledFile = path.join(registry, FILLED_FILE);
    if (!fs.existsSync(filledFile)) return 'you set up ' + LINKS_FILE;
    const now = fillInstructions(readText(template), parseLinks(readText(linksFile)));
    return now === readText(filledFile) ? '' : 'your last filled copy';
  } catch (e) {
    return '';
  }
}

function isSameFile(a, b) {
  try {
    return fs.realpathSync(a) === fs.realpathSync(b);
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// --verify (2026-10-29): read only. For each web app, is every deployment in
// deployments.txt on the commit last pushed (the registry's
// last-build.json)? It reads the marker from each deployment's description,
// which a promote writes as "<marker> v<n>". A push-only project has no
// deployment: HEAD runs, so it shows the last push only. On 10-28 the list
// printed after a promote still showed the Teacher Dashboard's old version;
// this answers that without pushing or opening the editor.
// ---------------------------------------------------------------------------
function verifyDeployments(ctx, targets) {
  const rows = [];
  let bad = 0;
  for (const p of targets) {
    const regDir = p.type === 'flat' ? path.join(ctx.registry, p.name) : path.join(ctx.registry, 'cas-ccps', p.name);
    let build = {};
    try { build = readJson(path.join(regDir, LAST_BUILD_FILE)); } catch { /* not pushed by run.js yet */ }
    const last = String(build.commit || '');
    const unreleased = !!build.released && build.released !== build.hash; // same commit, other settings
    const lastShort = SHA40.test(last) ? last.slice(0, 7) : '';
    const lastText = lastShort ? 'last push ' + lastShort : 'no push recorded by run.js yet';
    if (p.mode === 'push') { rows.push([p.name, 'push-only: HEAD runs; ' + lastText]); continue; }
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kos-verify-'));
    try {
      if (!getBoundConfig(path.join(regDir, '.clasp.json'), path.join(tmpDir, '.clasp.json'))) {
        rows.push([p.name, 'SKIPPED: not in registry']);
        continue;
      }
      const keep = getKeepList(path.join(regDir, 'deployments.txt'));
      if (!keep || !keep.length) { rows.push([p.name, 'SKIPPED: no deployments.txt']); continue; }
      const live = getDeployments(ctx, tmpDir);
      for (const id of keep) {
        const d = live.find((x) => x.id === id);
        const shortId = id.slice(0, 10) + '…';
        if (!d) { bad++; rows.push([p.name, `${shortId} NOT LIVE (in deployments.txt, missing from clasp)`]); continue; }
        const m = /^([0-9a-f]{7})\b/i.exec(d.description);
        const on = m ? m[1].toLowerCase() : '';
        const ok = !!lastShort && on === lastShort && !unreleased;
        if (!ok) bad++;
        rows.push([p.name, `${shortId} v${d.version} ${on || '(no marker)'}: ` +
          (ok ? 'OK' : lastShort ? 'BEHIND (' + lastText + ')' : 'unknown (' + lastText + ')')]);
      }
    } catch (e) {
      bad++;
      rows.push([p.name, 'FAILED: ' + e.message]);
    } finally {
      removeTree(tmpDir);
    }
  }
  out('');
  out('================ Verify (read only) ================');
  rows.forEach((r) => out(`  ${r[0].padEnd(24)} ${r[1]}`));
  out('');
  out(bad ? `${bad} deployment(s) not on the last push. Run node run.js --latest --only <project> to release it.`
    : 'Every web app deployment is on the commit last pushed.');
  return bad ? 1 : 0;
}

// ---------------------------------------------------------------------------
// --zip: replace the checkout wholesale.
// ---------------------------------------------------------------------------
function updateCheckout(zipArg, repoRoot, registry) {
  const zipPath = resolveFull(zipArg);
  if (!fs.existsSync(zipPath)) throw new Fatal(`Zip not found: ${zipPath}`);

  if (fs.existsSync(repoRoot)) {
    // Windows won't delete a folder a shell is standing in, and a copy of
    // this script inside the checkout would be deleted with it.
    if (sameOrInside(process.cwd(), repoRoot)) {
      throw new Fatal(`Run this from outside ${repoRoot} (e.g. its parent folder) when using --zip.`);
    }
    // Refuse to delete anything that doesn't look like a KOS checkout.
    if (!fs.existsSync(path.join(repoRoot, SYNC_REL))) {
      throw new Fatal(`${repoRoot} exists but doesn't look like a KOS checkout (no ${SYNC_REL}). Not deleting it.`);
    }
    // Real configs are gitignored, so the zip never brings them back. Any
    // with no registry copy would be lost for good.
    const orphans = [];
    const localDir = path.join(repoRoot, 'cas-ccps', 'clasp', 'local');
    if (fs.existsSync(localDir)) {
      for (const f of fs.readdirSync(localDir)) {
        if (!f.endsWith('.clasp.json')) continue;
        const name = f.replace(/\.clasp\.json$/, '');
        const inReg = path.join(registry, 'cas-ccps', name, '.clasp.json');
        if (!fs.existsSync(inReg)) orphans.push(`${path.join(localDir, f)} -> ${inReg}`);
      }
    }
    for (const flat of MANIFEST.filter((p) => p.type === 'flat')) {
      const inRepo = path.join(repoRoot, flat.name, '.clasp.json');
      const inReg = path.join(registry, flat.name, '.clasp.json');
      if (fs.existsSync(inRepo) && !fs.existsSync(inReg)) orphans.push(`${inRepo} -> ${inReg}`);
    }
    if (orphans.length) {
      throw new Fatal('These real configs exist only inside the repo root and would be deleted. Copy each first:\n  ' + orphans.join('\n  '));
    }
  }

  const staging = path.join(os.tmpdir(), 'kos-zip-' + crypto.randomBytes(8).toString('hex'));
  try {
    extractZip(zipPath, staging);
    // A GitHub zip holds exactly one top-level folder (KOS-main).
    const top = fs.readdirSync(staging, { withFileTypes: true });
    if (top.length !== 1 || !top[0].isDirectory()) {
      throw new Fatal(`Expected one top-level folder in ${zipPath}, found: ${top.map((e) => e.name).join(', ')}`);
    }
    const topDir = path.join(staging, top[0].name);
    if (!fs.existsSync(path.join(topDir, SYNC_REL))) {
      throw new Fatal(`${zipPath} doesn't look like a KOS zip (no ${SYNC_REL}).`);
    }
    if (fs.existsSync(repoRoot)) removeTree(repoRoot);
    moveTree(topDir, repoRoot);
  } finally {
    if (fs.existsSync(staging)) removeTree(staging);
  }
  out(`Checkout replaced from ${zipPath}`);
  const commit = zipCommit(zipPath);
  if (commit) {
    writeUtf8NoBom(path.join(repoRoot, BUILD_COMMIT_FILE), commit + '\n');
    out(`  commit ${commit.slice(0, 7)} (from the zip): each build's deploy marker is stamped with it`);
  } else {
    warn('  this zip records no commit (not a GitHub "Download ZIP"?): deploy markers stay as committed');
  }
}

// ---------------------------------------------------------------------------
// Copy a project's real .clasp.json from the registry, or refuse. rootDir is
// forced to "." -- `clasp clone` can record an absolute rootDir pointing at
// the registry folder, and a push from the build folder would then upload the
// registry's stale cloned files instead of the build.
// ---------------------------------------------------------------------------
function getBoundConfig(registryConfigPath, targetConfigPath) {
  if (!fs.existsSync(registryConfigPath)) {
    warn(`  no established scriptId at ${registryConfigPath} -- skipping. Bind it by hand first: clasp clone <realScriptId> into that folder.`);
    return false;
  }
  const config = readJson(registryConfigPath);
  if (!config.scriptId || config.scriptId === 'REPLACE_WITH_REAL_SCRIPT_ID') {
    warn(`  ${registryConfigPath} has no real scriptId -- skipping.`);
    return false;
  }
  config.rootDir = '.';
  writeUtf8NoBom(targetConfigPath, JSON.stringify(config, null, 2) + '\n');
  return true;
}

function getDeployments(ctx, cwd) {
  const r = runClasp(['list-deployments'], cwd);
  ctx.lastDeploymentLines = r.stdout.map((l) => l.trim());
  return parseDeploymentLines(r.stdout);
}

function showDeploymentLines(ctx) {
  warn("  couldn't read the deployments -- clasp list-deployments printed:");
  ctx.lastDeploymentLines.forEach((l) => out(`      [${l}]`));
}

function addLink(ctx, project, label, url) {
  (ctx.links[project] = ctx.links[project] || []).push(`${label.padEnd(8)} ${url}`);
}

function echo(lines) {
  lines.forEach((l) => out(`    ${l}`));
}

function listDeploymentsEcho(ctx, cwd) {
  echo(runClasp(['list-deployments'], cwd).stdout);
}

/**
 * `clasp push`, echoing its output. Returns "failed", "unchanged" or
 * "pushed". --force answers clasp's "overwrite the remote manifest?" prompt:
 * with output captured that prompt would be invisible and the run would
 * hang. The repo's appsscript.json is the source of truth, so yes is the
 * answer.
 */
function claspPush(cwd) {
  const r = runClasp(['push', '--force'], cwd);
  echo(r.stdout);
  echo(r.stderr);
  if (r.status !== 0) return { state: 'failed', status: r.status };
  if ([...r.stdout, ...r.stderr].some((l) => /already up to date/i.test(l))) return { state: 'unchanged', status: 0 };
  return { state: 'pushed', status: 0 };
}

// ---------------------------------------------------------------------------
// Push-only projects: no deployment concept, HEAD is the whole job.
// ---------------------------------------------------------------------------
function invokePushOnly(ctx, workingDir) {
  const push = claspPush(workingDir);
  if (push.state === 'failed') {
    warn(`  clasp push failed (exit ${push.status})`);
    return 'FAILED: push';
  }
  return push.state === 'unchanged' ? 'unchanged (already up to date)' : 'pushed';
}

// ---------------------------------------------------------------------------
// Web apps: push, cut one version, point every registered deployment at it.
// ---------------------------------------------------------------------------
function invokePushAndPromote(ctx, workingDir, deploymentsFile, marker, projectName, stamp) {
  const keep = getKeepList(deploymentsFile);
  if (keep === null && ctx.install) return firstDeployment(ctx, workingDir, deploymentsFile, marker, projectName);
  if (keep === null) {
    warn(`  no ${deploymentsFile} -- skipping. Put the deployment IDs to keep live in it, one per line. Currently live on this project:`);
    listDeploymentsEcho(ctx, workingDir);
    return 'SKIPPED: no deployments.txt';
  }
  if (keep.length === 0) {
    warn(`  ${deploymentsFile} lists no deployment IDs -- skipping.`);
    return 'SKIPPED: empty deployments.txt';
  }

  const push = claspPush(workingDir);
  if (push.state === 'failed') {
    warn(`  clasp push failed (exit ${push.status}) -- stopping before versioning.`);
    return 'FAILED: push';
  }
  // clasp says "already up to date" for the cas-ccps builds, but pushes a
  // flat project's files every time (leader-hub went v71 -> v72 on
  // 2026-11-02 with no change). The build's own record is the better
  // signal: the same code as the last push keeps its marker (stampBuild).
  if (push.state === 'unchanged' || (stamp && stamp.reused)) {
    // HEAD already has this code. That alone doesn't mean it's released: a
    // --head-only test push, or a push whose promote step never ran, leaves
    // HEAD ahead of the deployments. This script describes each deployment
    // it promotes as "<marker> v<n>", so a deployment already carrying this
    // build's marker is current, unless last-build.json says this build was
    // never released. Apps Script caps versions per project, so only cut one
    // when something isn't.
    const current = getDeployments(ctx, workingDir).filter((d) => keep.includes(d.id));
    const behind = current.filter((d) => !d.description.toLowerCase().startsWith((marker + ' ').toLowerCase()));
    const unreleased = !!(stamp && stamp.released && stamp.released !== stamp.hash);
    if (current.length === keep.length && behind.length === 0 && !unreleased) {
      warn(push.state === 'unchanged'
        ? `  nothing new pushed and every deployment is already on ${marker} -- nothing to do.`
        : `  code unchanged since the last push and every deployment is already on ${marker} -- no new version.`);
      return 'unchanged (already up to date)';
    }
    out(`    code already on HEAD, but not every deployment is on ${unreleased ? 'this build' : marker} yet -- cutting a version from HEAD`);
  }

  const ver = runClasp(['version', `${marker} ${isoLocal()}`], workingDir);
  const verOut = [...ver.stdout, ...ver.stderr].join('\n');
  const m = /Created version (\d+)/.exec(verOut);
  if (!m) {
    warn(`  couldn't read a version number from: ${verOut} -- deployments left where they are.`);
    return 'FAILED: version (code IS pushed to HEAD)';
  }
  const n = m[1];
  out(`    created version ${n}`);

  const all = getDeployments(ctx, workingDir).filter((d) => d.version !== 'HEAD');
  if (all.length === 0) showDeploymentLines(ctx);
  const live = all.map((d) => d.id);
  const was = [...new Set(all.filter((d) => keep.includes(d.id)).map((d) => d.version))]
    .sort((a, b) => Number(a) - Number(b));
  let promoted = 0;
  const problems = [];
  for (const id of keep) {
    if (!live.includes(id)) {
      warn(`  ${id} is in deployments.txt but not live on this project -- skipped`);
      problems.push(`not live: ${id}`);
      continue;
    }
    const r = runClasp(['update-deployment', id, '--versionNumber', n, '--description', `${marker} v${n}`], workingDir);
    echo(r.stdout);
    echo(r.stderr);
    if (r.status !== 0) {
      warn(`  update-deployment failed for ${id}`);
      problems.push(`update failed: ${id}`);
    } else {
      promoted++;
      addLink(ctx, projectName, '/exec', webAppUrl(ctx.install, id));
    }
  }
  const unlisted = live.filter((id) => !keep.includes(id));
  if (unlisted.length) warn(`  live but not in deployments.txt, left as-is: ${unlisted.join(', ')}`);
  listDeploymentsEcho(ctx, workingDir);

  let result = `v${n} -> ${promoted}/${keep.length} deployment(s)`;
  if (was.length === 1) {
    result += ` (was v${was[0]}; undo: --rollback-to ${was[0]})`;
  } else if (was.length > 1) {
    // One --rollback-to can't restore deployments that started on different versions.
    result += ` (were on v${was.join('/v')}; to undo, update-deployment each back by hand)`;
  }
  return problems.length ? `FAILED: ${result}; ${problems.join('; ')}` : result;
}

// ---------------------------------------------------------------------------
// --head-only for a web app: push, then print the /dev link that serves HEAD.
// Nothing is versioned and no deployment moves, so users see no change.
// ---------------------------------------------------------------------------
function invokeHeadOnly(ctx, workingDir, projectName) {
  const push = claspPush(workingDir);
  if (push.state === 'failed') {
    warn(`  clasp push failed (exit ${push.status})`);
    return 'FAILED: push';
  }
  const head = getDeployments(ctx, workingDir).find((d) => d.version === 'HEAD');
  if (head) addLink(ctx, projectName, '/dev', `https://script.google.com/macros/s/${head.id}/dev`);
  else showDeploymentLines(ctx);
  const what = push.state === 'unchanged' ? 'unchanged (already up to date)' : 'pushed to HEAD';
  return `${what}; live deployments untouched, test at /dev`;
}

// ---------------------------------------------------------------------------
// --rollback-to: point every registered deployment at an existing version.
// Pushes nothing.
// ---------------------------------------------------------------------------
function invokeRollback(ctx, workingDir, deploymentsFile, version, projectName) {
  const keep = getKeepList(deploymentsFile);
  if (!keep || keep.length === 0) {
    warn(`  no deployment IDs in ${deploymentsFile} -- nothing to roll back.`);
    return 'SKIPPED: no deployments.txt';
  }
  const live = getDeployments(ctx, workingDir).filter((d) => d.version !== 'HEAD').map((d) => d.id);
  let moved = 0;
  const problems = [];
  for (const id of keep) {
    if (!live.includes(id)) {
      warn(`  ${id} is in deployments.txt but not live on this project -- skipped`);
      problems.push(`not live: ${id}`);
      continue;
    }
    const r = runClasp(['update-deployment', id, '--versionNumber', String(version), '--description', `rollback to v${version}`], workingDir);
    echo(r.stdout);
    echo(r.stderr);
    if (r.status !== 0) {
      problems.push(`update failed: ${id}`);
    } else {
      moved++;
      addLink(ctx, projectName, '/exec', webAppUrl(ctx.install, id));
    }
  }
  listDeploymentsEcho(ctx, workingDir);
  const result = `rolled back to v${version} -> ${moved}/${keep.length} deployment(s)`;
  return problems.length ? `FAILED: ${result}; ${problems.join('; ')}` : result;
}

// An install's web app with no deployments.txt yet: its first deployment
// (setup guide step 5), made from the manifest's webapp settings and
// recorded, so every later run promotes it and its /exec URL never changes.
function firstDeployment(ctx, workingDir, deploymentsFile, marker, projectName) {
  const push = claspPush(workingDir);
  if (push.state === 'failed') {
    warn(`  clasp push failed (exit ${push.status}) -- no deployment made.`);
    return 'FAILED: push';
  }
  const ver = runClasp(['version', `${marker} ${isoLocal()}`], workingDir);
  const m = /Created version (\d+)/.exec([...ver.stdout, ...ver.stderr].join('\n'));
  if (!m) return 'FAILED: version (code IS pushed to HEAD; no deployment made)';
  const n = m[1];
  const dep = runClasp(['deploy', '--versionNumber', n, '--description', `${marker} v${n}`], workingDir);
  echo(dep.stdout);
  echo(dep.stderr);
  const id = (/(AKfy[A-Za-z0-9_-]{20,})/.exec([...dep.stdout, ...dep.stderr].join('\n')) || [])[1];
  if (dep.status !== 0 || !id) return `FAILED: deploy (v${n} is cut; make the deployment in the editor and put its ID in deployments.txt)`;
  writeUtf8NoBom(deploymentsFile, id + '\n');
  const url = webAppUrl(ctx.install, id);
  addLink(ctx, projectName, '/exec', url);
  ctx.firstDeployed[projectName] = url;
  return `v${n} -> its first deployment, recorded in deployments.txt`;
}

// The settings an install's registry already knows, so nobody types them:
// --bind recorded the Ledger's and the student template's file IDs, the first
// deployments their addresses, install.json the account. Each project's build
// gets the ones it reads, as INSTALL_VALUES (00's getConfig_(): a Script
// Property wins, and so does a _CONFIG row for a shared setting). The build is
// never committed. The student template and the rubric sheet get none: students
// can open the template's code, and neither reads one of these.
const DASHBOARD_NAMES = ['student-dashboard', 'teacher-dashboard'];
const DASHBOARD_VALUES = ['CENTRAL_LEDGER_SS_ID', 'ADMIN_SS_ID', 'TEACHER_EMAIL', 'STUDENT_DASHBOARD_URL', 'TEACHER_DASHBOARD_URL'];
const INSTALL_VALUES_FOR = {
  // Its release too: the update notice compares it with the library's (98b).
  'teacher-dashboard': DASHBOARD_VALUES.concat('KOS_RELEASE'),
  'student-dashboard': DASHBOARD_VALUES,
  // Its own ID too: a Ledger whose _CONFIG tab is missing or lost its SYSTEM_ROLE row still knows itself.
  // Its release: when it changes, the steps after an update run by themselves (35d).
  // Its prompts' versions: a newer wording in the library, that this code can use, is used instead (40).
  'central-ledger': ['CENTRAL_LEDGER_SS_ID', 'MASTER_STUDENT_TEMPLATE_ID', 'STUDENT_DASHBOARD_URL', 'TEACHER_DASHBOARD_URL', 'KOS_LIBRARY_ID', 'KOS_RELEASE', 'KOS_PROMPT_VERSIONS'],
  'unified-manual': ['TEACHER_DASHBOARD_URL'],
};
const INSTALL_VALUES_FILE = 'zz_InstallValues.js';

/**
 * A web app's address, in an install in the school-account form: a student's
 * doc uses no other (01's isSchoolServiceUrl_), and it opens in the school
 * account for someone also signed in to a personal one.
 */
function webAppUrl(install, deploymentId) {
  const school = install ? `a/macros/${install.account.split('@')[1]}` : 'macros';
  return `https://script.google.com/${school}/s/${deploymentId}/exec`;
}

function installValues(install, registry, repoRoot, wanted) {
  const record = releaseRecord(repoRoot);
  const ledger = boundFileId(registry, 'central-ledger');
  const url = (p) => {
    const live = getKeepList(path.join(registry, 'cas-ccps', p, 'deployments.txt')) || [];
    return live.length ? webAppUrl(install, live[0]) : '';
  };
  return {
    CENTRAL_LEDGER_SS_ID: ledger, ADMIN_SS_ID: ledger, TEACHER_EMAIL: install.account,
    MASTER_STUDENT_TEMPLATE_ID: boundFileId(registry, 'master-student-template'),
    STUDENT_DASHBOARD_URL: url('student-dashboard'), TEACHER_DASHBOARD_URL: url('teacher-dashboard'),
    KOS_RELEASE: record.release,
    KOS_PROMPT_VERSIONS: record.prompts ? JSON.stringify(Object.fromEntries(Object.entries(record.prompts).map(([key, p]) => [key, p.version]))) : '',
    KOS_LIBRARY_ID: wanted.includes('KOS_LIBRARY_ID') ? libraryId(repoRoot, registry) : '',
  };
}

/** Writes a project's INSTALL_VALUES into its build; returns what it did, as names, never values. */
function writeInstallValues({ install, registry, repoRoot, results }, workingDir, project) {
  const wanted = INSTALL_VALUES_FOR[project];
  const all = installValues(install, registry, repoRoot, wanted);
  // With a project that failed, the release isn't in: the update notice stays until a whole push.
  if (project === 'teacher-dashboard' && Object.values(results).some((r) => r.startsWith('FAILED'))) all.KOS_RELEASE = Math.max(0, all.KOS_RELEASE - 1) || '';
  if (DASHBOARD_NAMES.includes(project) && !all.CENTRAL_LEDGER_SS_ID) {
    return 'install values: none yet. ' + (boundScriptId(path.join(registry, 'cas-ccps', 'central-ledger'))
      ? 'The registry has the Central Ledger\'s script but not its file (run.js --bind central-ledger=<its link>)'
      : 'The Central Ledger is not bound (run the setup wizard, then run.js --bind)');
  }
  const values = {};
  wanted.filter((k) => all[k]).forEach((k) => { values[k] = String(all[k]); });
  const later = wanted.filter((k) => !all[k]);
  if (Object.keys(values).length) {
    writeUtf8NoBom(path.join(workingDir, INSTALL_VALUES_FILE),
      `// Written by tools/clasp-sync/run.js for install "${install.name}". Never committed.\n` +
      `const INSTALL_VALUES = ${JSON.stringify(values, null, 2)};\n`);
  }
  return 'install values: ' + (Object.keys(values).join(', ') || 'none') + ' built in' +
    (later.length ? `; not known yet: ${later.join(', ')}` : '');
}

/**
 * An install's first push makes the dashboards' addresses, which the other
 * builds carry: until both exist the dashboards go first, the Student one
 * ahead of the Teacher one, which links to it. After that the Teacher one goes
 * last: its update notice (98b) goes with it, once the rest is in.
 */
function pushOrder(targets, registry) {
  const first = DASHBOARD_NAMES;
  const bound = (p) => boundScriptId(path.join(registry, 'cas-ccps', p));
  if (!first.some((p) => bound(p) && getKeepList(path.join(registry, 'cas-ccps', p, 'deployments.txt')) === null)) {
    const last = (t) => t.name === 'teacher-dashboard';
    return targets.filter((t) => !last(t)).concat(targets.filter(last));
  }
  const rank = (t) => { const i = first.indexOf(t.name); return i === -1 ? first.length : i; };
  return targets.slice().sort((a, b) => rank(a) - rank(b));
}

/**
 * A dashboard's first push builds it before its own address exists, and the
 * Student one before the Teacher one's. Once both exist, in that same run, both
 * are pushed again: each carries the two addresses, and nobody runs it twice.
 */
function pushDashboardsAgain(ctx, targets, results) {
  const again = targets.filter((t) => DASHBOARD_NAMES.includes(t.name));
  const live = (p) => (getKeepList(path.join(ctx.registry, 'cas-ccps', p.name, 'deployments.txt')) || []).length;
  if (!Object.keys(ctx.firstDeployed).length || !again.every(live)) return;
  out('');
  out('The dashboards once more, now that both have an address:');
  for (const p of again) {
    if (results[p.name].startsWith('FAILED')) continue;
    let r;
    try { r = invokeProject(ctx, p); } catch (e) { warn(`  ${p.name}: ${e.message}`); r = `FAILED: ${e.message}`; }
    results[p.name] = r.startsWith('FAILED') ? `${r} (its second push, with both addresses)` : `${results[p.name]}; then with both addresses`;
  }
}

/** Notes a permission an install's owner has still to approve: kos update asks for each, and empties the file. */
function keepApproval(registry, project, scopes) {
  const file = path.join(registry, APPROVALS_FILE);
  let waiting = {};
  try { waiting = readJson(file); } catch { /* none waiting */ }
  writeUtf8NoBom(file, JSON.stringify({ ...waiting, [project]: scopes }, null, 2) + '\n');
}

// ---------------------------------------------------------------------------
// Project types. "flat" = one folder, .clasp.json at its root. "cas-ccps" =
// shared-source project that tools/clasp-sync/sync.js builds into
// cas-ccps\.clasp-build\<name>\ (it wipes and rebuilds that folder each run,
// and copies cas-ccps\clasp\local\<name>.clasp.json into it).
// ---------------------------------------------------------------------------
function invokeProject(ctx, p) {
  const { opts, repoRoot, registry } = ctx;
  out('');
  out(`== ${p.name} (${p.type}, ${p.mode}) ==`);

  let regDir;
  let workingDir;
  if (p.type === 'flat') {
    regDir = path.join(registry, p.name);
    workingDir = path.join(repoRoot, p.name);
    if (!getBoundConfig(path.join(regDir, '.clasp.json'), path.join(workingDir, '.clasp.json'))) {
      return 'SKIPPED: not in registry';
    }
  } else {
    regDir = path.join(registry, 'cas-ccps', p.name);
    if (!getBoundConfig(path.join(regDir, '.clasp.json'), path.join(repoRoot, 'cas-ccps', 'clasp', 'local', `${p.name}.clasp.json`))) {
      return 'SKIPPED: not in registry';
    }
    const sync = cp.spawnSync(process.execPath, [SYNC_REL, p.name], { cwd: repoRoot, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    echo(splitLines(sync.stdout));
    echo(splitLines(sync.stderr));
    if (sync.status !== 0) {
      warn(`  sync.js failed (exit ${sync.status})`);
      return 'FAILED: sync.js';
    }
    workingDir = path.join(repoRoot, 'cas-ccps', '.clasp-build', p.name);
    if (ctx.install && INSTALL_VALUES_FOR[p.name]) out('  ' + writeInstallValues(ctx, workingDir, p.name));
  }

  try {
    const scriptId = readJson(path.join(regDir, '.clasp.json')).scriptId;
    addLink(ctx, p.name, 'editor', `https://script.google.com/d/${scriptId}/edit`);
  } catch { /* the link is only a convenience */ }

  const deploymentsFile = path.join(regDir, 'deployments.txt');
  if (opts.rollbackTo) {
    if (p.mode === 'push') {
      return 'SKIPPED: not a web app -- HEAD is what runs, so roll back by pushing the older code';
    }
    return invokeRollback(ctx, workingDir, deploymentsFile, opts.rollbackTo, p.name);
  }

  const stamp = stampBuild(workingDir, repoRoot, regDir);
  if (!stamp) warn('  no commit recorded for this checkout (use --zip or --latest): the marker is the committed one, which may be stale');
  else if (stamp.reused) out('  code unchanged since the last push: the marker keeps that push\'s commit');
  const marker = getMarker(workingDir);
  out(`  marker in this build: ${marker}` + (ctx.install ? '' : '  (reportDeployVersion should say the same after the push)'));
  ctx.markers[p.name] = marker;

  let result;
  if (p.mode === 'push') {
    if (opts.headOnly) out('  (--head-only: this project has no /dev buffer; its triggers run the pushed code)');
    result = invokePushOnly(ctx, workingDir);
  } else if (opts.headOnly) {
    result = invokeHeadOnly(ctx, workingDir, p.name);
  } else {
    result = invokePushAndPromote(ctx, workingDir, deploymentsFile, marker, p.name, stamp);
  }
  // Recorded once the code is on HEAD, whatever happened to the versions.
  if (stamp && !/^(FAILED: push|SKIPPED)/.test(result)) {
    if (stamp.newScopes.length) {
      ctx.newPermissions[p.name] = stamp.newScopes;
      if (ctx.install) keepApproval(registry, p.name, stamp.newScopes); // before recordBuild, which makes them old
    }
    recordBuild(regDir, stamp, p.mode !== 'push' && !opts.headOnly && !/^FAILED/.test(result));
  }
  return result;
}

// ---------------------------------------------------------------------------
// HUB: the Mothership hub (github.com/adamberneche-afk/Mothership, its gas/
// folder) deployed as one more web app, so one run on this machine - where
// clasp is already signed in - releases KOS and the hub together, and no
// Google credential has to live in GitHub. Mothership's code stays in
// Mothership; this only pushes it.
//
// Registry, once: <registry>\mothership-hub\ holding
//   .clasp.json      from `clasp clone <the hub's scriptId>`
//   deployments.txt  the hub's live deployment ID (its /exec URL never changes)
//   admin-token.txt  the hub's ADMIN_SETTINGS_TOKEN Script Property, so the
//                    run can ask the hub to install its own triggers
//                    (clasp run can't - it needs a GCP project)
//
// Differences from a KOS web app: the marker is read, never stamped
// (Mothership stamps gas/deploy_version_marker.js in its own commits, and its
// deploy-drift check expects exactly that commit), and there is no
// --head-only, because the hub's triggers run whatever is pushed.
// ---------------------------------------------------------------------------
const HUB_NAME = 'mothership-hub';
const HUB_FOLDER = 'Mothership-main';
const HUB_TOKEN_FILE = 'admin-token.txt';
const HUB_INSTALL_REL = path.join('scripts', 'install-hub-triggers.mjs');

function looksLikeHub(dir) {
  return fs.existsSync(path.join(dir, 'gas', 'Code.js')) && fs.existsSync(path.join(dir, HUB_INSTALL_REL));
}

/** A hub checkout to deploy from: an existing folder as is, or a zip extracted beside the KOS checkout. */
function prepareHub(hubArg, repoRoot) {
  let src = hubArg;
  if (/^latest$/i.test(hubArg)) {
    const found = [];
    for (const d of [process.cwd(), path.join(os.homedir(), 'Downloads')].filter((x) => fs.existsSync(x))) {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        if (e.isFile() && /^Mothership-main.*\.zip$/i.test(e.name)) {
          const full = path.join(d, e.name);
          found.push({ name: e.name, full, mtime: fs.statSync(full).mtime });
        }
      }
    }
    if (found.length === 0) throw new Fatal('--hub latest found no Mothership-main*.zip here or in ~\\Downloads.');
    found.sort((a, b) => b.mtime - a.mtime);
    src = found[0].full;
    out(`Using newest hub zip: ${found[0].name} (saved ${found[0].mtime.toLocaleString()})`);
  }
  const full = resolveFull(src);
  if (!fs.existsSync(full)) throw new Fatal(`--hub: not found: ${full}`);
  if (fs.statSync(full).isDirectory()) {
    if (!looksLikeHub(full)) throw new Fatal(`--hub: ${full} doesn't look like a Mothership checkout (no gas/Code.js or ${HUB_INSTALL_REL}).`);
    return full;
  }

  const target = path.join(path.dirname(repoRoot), HUB_FOLDER);
  if (fs.existsSync(target)) {
    if (sameOrInside(process.cwd(), target)) throw new Fatal(`Run this from outside ${target} when using --hub with a zip.`);
    if (!looksLikeHub(target)) throw new Fatal(`${target} exists but doesn't look like a Mothership checkout. Not deleting it.`);
  }
  const staging = path.join(os.tmpdir(), 'hub-zip-' + crypto.randomBytes(8).toString('hex'));
  try {
    extractZip(full, staging);
    const top = fs.readdirSync(staging, { withFileTypes: true });
    if (top.length !== 1 || !top[0].isDirectory()) {
      throw new Fatal(`Expected one top-level folder in ${full}, found: ${top.map((e) => e.name).join(', ')}`);
    }
    const topDir = path.join(staging, top[0].name);
    if (!looksLikeHub(topDir)) throw new Fatal(`${full} doesn't look like a Mothership zip (no gas/Code.js or ${HUB_INSTALL_REL}).`);
    if (fs.existsSync(target)) removeTree(target);
    moveTree(topDir, target);
  } finally {
    if (fs.existsSync(staging)) removeTree(staging);
  }
  out(`Hub checkout replaced from ${full}`);
  return target;
}

/** The 7-character SHA in gas/deploy_version_marker.js, or (none). */
function hubMarker(workingDir) {
  try {
    const m = /DEPLOY_VERSION_SHA\s*=\s*'([0-9a-f]{7})/.exec(readText(path.join(workingDir, 'deploy_version_marker.js')));
    if (m) return m[1];
  } catch { /* no marker file */ }
  return '(none)';
}

function invokeHub(ctx, hubRoot) {
  out('');
  out(`== ${HUB_NAME} (Mothership gas/, promote) ==`);
  const regDir = path.join(ctx.registry, HUB_NAME);
  const workingDir = path.join(hubRoot, 'gas');
  if (!getBoundConfig(path.join(regDir, '.clasp.json'), path.join(workingDir, '.clasp.json'))) {
    return 'SKIPPED: not in registry';
  }
  try {
    addLink(ctx, HUB_NAME, 'editor', `https://script.google.com/d/${readJson(path.join(regDir, '.clasp.json')).scriptId}/edit`);
  } catch { /* the link is only a convenience */ }

  const marker = hubMarker(workingDir);
  out(`  marker in this build: ${marker}  (as committed in Mothership)`);
  ctx.markers[HUB_NAME] = marker;

  const deploymentsFile = path.join(regDir, 'deployments.txt');
  const result = invokePushAndPromote(ctx, workingDir, deploymentsFile, marker, HUB_NAME);
  if (/^(FAILED|SKIPPED)/.test(result)) return result;

  // Triggers: the hub installs its own, through its install-triggers endpoint.
  const tokenFile = path.join(regDir, HUB_TOKEN_FILE);
  if (!fs.existsSync(tokenFile)) {
    warn(`  no ${tokenFile} -- triggers not installed. Put the hub's ADMIN_SETTINGS_TOKEN in it, or run installSpokePollerTriggers() etc. from the editor.`);
    return `${result}; triggers: SKIPPED (no ${HUB_TOKEN_FILE})`;
  }
  const token = readText(tokenFile).trim();
  const url = `https://script.google.com/macros/s/${getKeepList(deploymentsFile)[0]}/exec`;
  out(`  installing the hub's triggers via ${url}`);
  const r = cp.spawnSync(process.execPath, [path.join(hubRoot, HUB_INSTALL_REL), url], {
    cwd: hubRoot, encoding: 'utf8', env: { ...process.env, ADMIN_SETTINGS_TOKEN: token },
  });
  echo(splitLines(r.stdout));
  echo(splitLines(r.stderr));
  if (r.status !== 0) {
    warn('  trigger install failed (the deploy itself succeeded)');
    return `FAILED: ${result}; trigger install failed`;
  }
  // A clean exit is not proof. On 2026-11-02 the script's own "am I the main
  // module?" check never matched on Windows, so it exited 0 having called
  // nothing, and the spoke poller's triggers were never installed. The
  // script prints the hub's trigger list when it really ran; require it.
  const present = /Triggers now present: ([^\r\n]*)/.exec(r.stdout || '');
  if (!present || present[1].indexOf('pollSpokesDebug') === -1) {
    warn(present
      ? `  the hub answered, but its triggers don't include pollSpokesDebug: ${present[1]}`
      : '  the trigger script exited without reporting the hub\'s triggers: it may not have run at all. ' +
        'In the hub\'s editor, run installSpokePollerTriggers(), then check the Triggers page.');
    return `FAILED: ${result}; triggers not confirmed`;
  }
  return `${result}; triggers ok`;
}

// ---------------------------------------------------------------------------
module.exports = {
  MANIFEST, Fatal, parseArgs, parseDeploymentLines, getKeepList, getMarker,
  quoteForCmd, crc32, extractZip, isoLocal, run, parseLinks, fillInstructions,
  zipCommit, readBuildCommit, buildHash, stampBuild, BUILD_COMMIT_FILE, LAST_BUILD_FILE, verifyDeployments,
  readInstall, INSTALL_FILE, CAS_INSTALL_PROJECTS, APPROVALS_FILE,
  boundScriptId, boundFileId, webAppUrl, API_OFF, API_SETTINGS_URL, API_OFF_EXIT,
};

if (require.main === module) {
  let code;
  try {
    code = run(process.argv.slice(2));
  } catch (e) {
    if (e instanceof Fatal) {
      console.error('ERROR: ' + e.message);
      code = 1;
    } else {
      console.error(e && e.stack ? e.stack : String(e));
      code = 1;
    }
  }
  process.exitCode = code;
}
