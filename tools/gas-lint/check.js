#!/usr/bin/env node
// =============================================================================
// gas-lint — static checks for the GAS-based systems in this repo.
//
// Apps Script concatenates every file bound to one project into a single
// global scope. Nothing in the normal edit/commit workflow here (no clasp,
// no CI, no live GAS session) ever verifies that two files sharing a
// project don't redeclare the same name, that a CFG key read somewhere is
// actually defined somewhere, that every google.script.run call from the
// web app has a real server function behind it, or that every GAS service
// actually used is covered by the project's declared OAuth scopes. Every
// one of those has been a real, shipped bug in this repo. This script
// exists to catch that whole class going forward instead of relying on
// another full manual read-through.
//
// Usage:
//   node tools/gas-lint/check.js            human-readable report
//   node tools/gas-lint/check.js --json     machine-readable report
// Exit code is 1 if any ERROR-level finding exists, 0 otherwise (warnings
// don't fail the run).
//
// WHAT THIS IS NOT: a JS parser. It strips comments/strings with a small
// state machine and finds top-level declarations via brace-depth tracking
// on the stripped source — good enough for this codebase's consistent,
// unminified, un-transpiled style, not a substitute for actually loading
// the code. Treat findings as "worth a look," not as certified truth —
// especially the config-key checks, which are regex-heuristic by nature
// because the addendum-file pattern doesn't parse as normal JS at all
// (see the cas-ccps section below).
// =============================================================================

const fs = require('fs');
const path = require('path');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const PROJECT_MAP = require('./project-map.json');
const SCOPE_MAP = require('./scope-map.json');
const AS_JSON = process.argv.includes('--json');

const findings = { errors: [], warnings: [] };
function err(check, message, where) { findings.errors.push({ check, message, where }); }
function warn(check, message, where) { findings.warnings.push({ check, message, where }); }

function readFile(relPath) {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
}
function exists(relPath) {
  return fs.existsSync(path.join(REPO_ROOT, relPath));
}

// Comment/string stripping and lineAt: tools/lib/js-source.js (moved there
// 2026-11-21, structure audit 3.9, so doc-currency, coverage-gaps and the
// setup guide use them without loading this whole checker).
const { stripCommentsAndStrings, lineAt, ALLOWLIST } = require('../lib/js-source.js');

// -----------------------------------------------------------------------
// Check A — duplicate top-level declarations within a shared GAS project
// -----------------------------------------------------------------------
const DECL_RE = /^[ \t]*(?:function\s+([A-Za-z_$][\w$]*)\s*\(|(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=)/;

// Cached per file (2026-11-20, audit 1.3): the sandbox-scope check asked
// for the same 129 files' declarations once per sandbox, ~20-30k parses.
// Keyed by path, size and modification time, so a test that rewrites a
// fixture file gets a fresh parse.
const TOP_DECL_CACHE = new Map();
function findTopLevelDecls(relPath) {
  let key = null;
  try {
    const st = fs.statSync(path.join(REPO_ROOT, relPath));
    key = REPO_ROOT + '\u0000' + relPath + '\u0000' + st.size + '\u0000' + st.mtimeMs;
  } catch (e) { key = null; }
  if (key && TOP_DECL_CACHE.has(key)) return TOP_DECL_CACHE.get(key);
  const decls = findTopLevelDeclsUncached(relPath);
  if (key) TOP_DECL_CACHE.set(key, decls);
  return decls;
}

function findTopLevelDeclsUncached(relPath) {
  const raw = readFile(relPath);
  const stripped = stripCommentsAndStrings(raw);
  const lines = stripped.split('\n');
  const decls = [];
  let depth = 0;
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    const atTopBeforeThisLine = depth === 0;
    if (atTopBeforeThisLine) {
      const m = line.match(DECL_RE);
      if (m) decls.push({ name: m[1] || m[2], line: li + 1 });
    }
    for (const ch of line) {
      if (ch === '{') depth++;
      else if (ch === '}') depth = Math.max(0, depth - 1);
    }
  }
  return decls;
}

// Same DECL_RE, but at ANY brace depth — used by Check F below to avoid
// flagging a local closure (e.g. `const emit = msg => {...}` inside a
// function) as an undefined cross-project call. Check A intentionally
// stays top-level-only (that's the real collision surface for GAS's
// shared-scope crash); Check F cares about "is this name callable from
// where it's used," which a same-file local declaration always answers
// yes to regardless of depth.
function findAnyDepthDeclNames(relPath) {
  const raw = readFile(relPath);
  const stripped = stripCommentsAndStrings(raw);
  const names = new Set();
  for (const line of stripped.split('\n')) {
    const m = line.match(DECL_RE);
    if (m) names.add(m[1] || m[2]);
  }
  return names;
}

function checkDuplicateDeclarations() {
  for (const [projectName, def] of Object.entries(PROJECT_MAP)) {
    if (projectName.startsWith('_')) continue;
    const files = (def.files || []).concat(def.html || []);
    const seen = new Map(); // name -> [{file, line}]
    for (const relPath of files) {
      if (!exists(relPath)) {
        // An error, not a warning: tools/clasp-sync would push the project
        // without this file, and every call into it would fail at runtime.
        err('missing-file', `${relPath} is listed in project "${projectName}" but does not exist — project-map.json is stale.`, relPath);
        continue;
      }
      if (relPath.endsWith('.html')) continue; // HTML client code isn't in GAS's server global scope
      for (const d of findTopLevelDecls(relPath)) {
        if (!seen.has(d.name)) seen.set(d.name, []);
        seen.get(d.name).push({ file: relPath, line: d.line });
      }
    }
    for (const [name, locs] of seen.entries()) {
      const distinctFiles = new Set(locs.map(l => l.file));
      if (distinctFiles.size > 1) {
        err(
          'duplicate-declaration',
          `"${name}" is declared at top level in ${locs.length} places across files sharing project "${projectName}" (${def._bound_to || 'see project-map.json'}). ` +
          `GAS merges these into one global scope — this is a parse-time crash (or a silent last-definition-wins shadow) the moment all these files are loaded together: ` +
          locs.map(l => `${l.file}:${l.line}`).join(', '),
          projectName
        );
      }
    }
  }
}

// -----------------------------------------------------------------------
// Check B — kos-personal CFG key usage vs. definition
// -----------------------------------------------------------------------
// -----------------------------------------------------------------------
// Check — every deployable source file belongs to a project
// -----------------------------------------------------------------------
// project-map.json is what tools/clasp-sync copies into each Apps Script
// project and what every other check here scans. A new file nobody added
// to it is never pushed and never linted, and the first sign is a
// ReferenceError in production. Every script (and web-app HTML) file in a
// deployable folder must be in some project's files/html, or listed in
// _excluded_not_deployed_scripts on purpose.
const DEPLOYABLE_SOURCE_DIRS = [
  { dir: 'cas-ccps/scripts',           exts: ['.js', '.gs'] },
  { dir: 'kos-personal',               exts: ['.gs', '.html'] },
  { dir: 'leader-hub',                 exts: ['.gs'] },
  { dir: 'leader-hub/drive-tools',     exts: ['.gs'] },
];

function findUnmappedFiles(candidates, projectMap) {
  const accounted = new Set(projectMap._excluded_not_deployed_scripts || []);
  for (const [name, def] of Object.entries(projectMap)) {
    if (name.startsWith('_') || !def || typeof def !== 'object') continue;
    (def.files || []).concat(def.html || []).forEach(f => accounted.add(f));
  }
  return candidates.filter(f => !accounted.has(f)).sort();
}

function listDeployableSourceFiles() {
  const out = [];
  for (const { dir, exts } of DEPLOYABLE_SOURCE_DIRS) {
    const abs = path.join(REPO_ROOT, dir);
    if (!fs.existsSync(abs)) continue;
    for (const ent of fs.readdirSync(abs, { withFileTypes: true })) {
      if (ent.isFile() && exts.includes(path.extname(ent.name))) out.push(dir + '/' + ent.name);
    }
  }
  return out;
}

function checkProjectMapCoverage() {
  for (const relPath of findUnmappedFiles(listDeployableSourceFiles(), PROJECT_MAP)) {
    err('unmapped-file',
      `${relPath} is in no project in tools/gas-lint/project-map.json, so tools/clasp-sync never pushes it ` +
      `and no check here scans it. Add it to the project its header names (BOUND TO: / INCLUDE IN:), ` +
      `or to _excluded_not_deployed_scripts if it is not deployed.`,
      relPath);
  }
}

function checkKosPersonalCfgKeys() {
  const cfgFile = 'kos-personal/1_Config_And_Deploy.gs';
  if (!exists(cfgFile)) return;
  const src = readFile(cfgFile);

  // Top-level CFG.* keys: lines indented by exactly 2 spaces inside the
  // `const CFG = { ... };` block, of the shape `  KEY_NAME:`.
  const topKeys = new Set();
  const propKeys = new Set();
  let inCfg = false, inProp = false, propDepth = 0;
  for (const line of src.split('\n')) {
    if (/^const CFG = \{/.test(line)) { inCfg = true; continue; }
    if (!inCfg) continue;
    if (/^  PROP: \{/.test(line)) { inProp = true; propDepth = 1; continue; }
    if (inProp) {
      if (/\{/.test(line)) propDepth += (line.match(/\{/g) || []).length;
      if (/\}/.test(line)) propDepth -= (line.match(/\}/g) || []).length;
      const pm = line.match(/^    ([A-Za-z_][A-Za-z0-9_]*):/);
      if (pm) propKeys.add(pm[1]);
      if (propDepth <= 0) inProp = false;
      continue;
    }
    const m = line.match(/^  ([A-Za-z_][A-Za-z0-9_]*):/);
    if (m) topKeys.add(m[1]);
    if (/^\};/.test(line)) break;
  }

  if (topKeys.size === 0) {
    warn('cfg-parse', `Could not find "const CFG = {" in ${cfgFile} — CFG key check skipped. The parser here expects that exact literal opening; if the file's style changed, update tools/gas-lint/check.js.`, cfgFile);
    return;
  }

  const filesToScan = fs.readdirSync(path.join(REPO_ROOT, 'kos-personal'), { withFileTypes: true })
    .filter(d => d.isFile() && (d.name.endsWith('.gs') || d.name.endsWith('.html')))
    .map(d => `kos-personal/${d.name}`);

  const usedTop = new Map();  // key -> [{file, line}]
  const usedProp = new Map();

  for (const relPath of filesToScan) {
    const raw = readFile(relPath);
    const lines = raw.split('\n');
    lines.forEach((line, i) => {
      let m;
      const propRe = /CFG\.PROP\.([A-Za-z_][A-Za-z0-9_]*)/g;
      while ((m = propRe.exec(line))) {
        if (!usedProp.has(m[1])) usedProp.set(m[1], []);
        usedProp.get(m[1]).push({ file: relPath, line: i + 1 });
      }
      const topRe = /CFG\.(?!PROP\.)([A-Za-z_][A-Za-z0-9_]*)/g;
      while ((m = topRe.exec(line))) {
        if (!usedTop.has(m[1])) usedTop.set(m[1], []);
        usedTop.get(m[1]).push({ file: relPath, line: i + 1 });
      }
    });
  }

  for (const [key, locs] of usedTop.entries()) {
    if (key === 'PROP') continue; // CFG.PROP itself, not a leaf key
    if (!topKeys.has(key)) {
      err('undefined-cfg-key', `CFG.${key} is used at ${locs[0].file}:${locs[0].line} (and ${locs.length - 1} more place(s)) but is not a top-level key in ${cfgFile}'s CFG object.`, locs[0].file);
    }
  }
  for (const [key, locs] of usedProp.entries()) {
    if (!propKeys.has(key)) {
      err('undefined-cfg-prop-key', `CFG.PROP.${key} is used at ${locs[0].file}:${locs[0].line} (and ${locs.length - 1} more place(s)) but is not defined in ${cfgFile}'s CFG.PROP object.`, locs[0].file);
    }
  }
}

// -----------------------------------------------------------------------
// Check C — cas-ccps getConfig_()/getSheetConfig_() key usage, three-tier:
// defined live / documented-only-in-an-unmerged-addendum / genuinely missing.
//
// The addendum files are, by this repo's own documented convention,
// patch notes (often literal "paste this over that function" instructions
// inside /* */ blocks) rather than mergeable source — so this check reads
// their RAW text (not comment-stripped) for `key:` patterns, since for
// these files the useful content IS inside the comments.
// -----------------------------------------------------------------------
function extractObjectKeys(src, startMarkerRe) {
  const keys = new Set();
  const startMatch = src.match(startMarkerRe);
  if (!startMatch) return keys;
  const from = startMatch.index + startMatch[0].length;
  // naive brace-matched slice from the opening `{` already consumed by the marker
  let depth = 1, i = from;
  while (i < src.length && depth > 0) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') depth--;
    i++;
  }
  const block = src.slice(from, i);
  const keyRe = /(?:^|[\s,{])([A-Za-z_][A-Za-z0-9_]*)\s*:/g;
  let m;
  while ((m = keyRe.exec(block))) keys.add(m[1]);
  return keys;
}

function checkCasCcpsConfigKeys() {
  const baseFile = 'cas-ccps/scripts/00_SharedConfig.js';
  const clonedFile = 'cas-ccps/scripts/19_ClonedSheetConfig.js';
  if (!exists(baseFile) || !exists(clonedFile)) return;

  const liveGetConfig = extractObjectKeys(readFile(baseFile), /function getConfig_\s*\([^)]*\)\s*\{[\s\S]*?return\s*\{/);
  const liveGetSheetConfig = extractObjectKeys(readFile(clonedFile), /function getSheetConfig_\s*\([^)]*\)\s*\{[\s\S]*?return\s*\{/);
  const liveKeys = new Set([...liveGetConfig, ...liveGetSheetConfig]);

  // FIXED: this used to be a hardcoded list of 4 specific addendum paths.
  // All 4 got merged and archived by a later commit, so the list quietly
  // went stale (`.filter(exists)` just silently dropped all 4 — no error,
  // no warning, the middle "cfg-key-pending-merge" tier simply stopped
  // being able to fire for anything). Discovered dynamically now instead,
  // so a *future* unmerged addendum is picked up automatically rather than
  // requiring this file to be hand-edited every time one appears or gets
  // merged.
  const scriptsDirForAddenda = path.join(REPO_ROOT, 'cas-ccps/scripts');
  const addendaFiles = fs.readdirSync(scriptsDirForAddenda)
    .filter(f => f.endsWith('.js') && f.includes('_ADDENDUM') &&
      (f.startsWith('00_SharedConfig') || f.startsWith('19_ClonedSheetConfig')))
    .map(f => `cas-ccps/scripts/${f}`);

  const addendumKeys = new Map(); // key -> addendum file that documents it
  for (const f of addendaFiles) {
    const raw = readFile(f);
    const keyRe = /(?:^|[\s,{*])([A-Za-z_][A-Za-z0-9_]*)\s*:/gm;
    let m;
    while ((m = keyRe.exec(raw))) {
      if (!addendumKeys.has(m[1])) addendumKeys.set(m[1], f);
    }
  }

  // Collect cfg.* / cfg.tabs.* usages across every live (non-addendum,
  // non-archived) cas-ccps script.
  const scriptsDir = path.join(REPO_ROOT, 'cas-ccps/scripts');
  const allScripts = fs.readdirSync(scriptsDir)
    .filter(f => f.endsWith('.js') && !f.includes('_ADDENDUM'))
    .map(f => `cas-ccps/scripts/${f}`);

  const used = new Map(); // key -> [{file, line}]
  for (const relPath of allScripts) {
    const lines = readFile(relPath).split('\n');
    lines.forEach((line, i) => {
      const re = /\bcfg\.([A-Za-z_][A-Za-z0-9_]*)\b/g;
      let m;
      while ((m = re.exec(line))) {
        if (m[1] === 'tabs') continue;
        if (!used.has(m[1])) used.set(m[1], []);
        used.get(m[1]).push({ file: relPath, line: i + 1 });
      }
    });
  }

  for (const [key, locs] of used.entries()) {
    if (liveKeys.has(key)) continue;
    if (addendumKeys.has(key)) {
      warn(
        'cfg-key-pending-merge',
        `cfg.${key} is read at ${locs[0].file}:${locs[0].line} (+${locs.length - 1} more) but is only documented in ${addendumKeys.get(key)}, not yet merged into ${baseFile}/${clonedFile}'s live return object. Deploying today without hand-merging that addendum first means this reads undefined.`,
        locs[0].file
      );
    } else {
      err(
        'undefined-cfg-key',
        `cfg.${key} is read at ${locs[0].file}:${locs[0].line} (+${locs.length - 1} more) but is not defined anywhere — not in the live getConfig_/getSheetConfig_ object, not documented in any addendum. Likely a typo or a removed key.`,
        locs[0].file
      );
    }
  }
}

// -----------------------------------------------------------------------
// Check D — google.script.run <-> server function cross-reference
//
// FIXED: this used to hardcode kos-personal/8_WebApp_UI.html as the only
// file ever scanned for google.script.run calls. cas-ccps's own web apps
// (07_TeacherDashboard.js, 13_StudentDashboard.js) embed google.script.run
// calls inline in plain .js files instead of a separate .html — a
// different structural pattern this check simply never looked at. Now
// iterates every PROJECT_MAP entry so any project's calls get checked
// against that same project's declared server functions, regardless of
// whether the client-side code lives in an .html file or inline in .js.
// -----------------------------------------------------------------------
// A chain like
//
//   google.script.run
//     .withSuccessHandler(resolve)
//     .withFailureHandler(err => reject(new Error((err && err.message))))
//     .lhPullData_({ domain });
//
// cannot be matched by a per-line regex, and it is how leader-hub and both
// cas-ccps dashboards write every one of their calls. So this walks the
// chain instead: from each `google.script.run`, step through `.name(...)`
// links, skipping balanced parens, until the chain ends.
//
// WHY THE STRIPPING MODE MATTERS, both halves of it:
//   - Comments MUST be blanked. Eight .gs files in kos-personal carry
//     `*   google.script.run.withSuccessHandler(fn).executeBootstrap()` in
//     a doc comment. Scanning raw text made those the ONLY thing this check
//     ever found — it was cross-referencing its own documentation and
//     reporting success.
//   - Strings MUST be kept (keepStrings). cas-ccps's dashboards serve their
//     client code from template literals inside .js files, so blanking
//     string contents deletes every real call site in the repo's largest
//     client surface.
// Getting either half wrong makes this check silently vacuous, which is
// what it was.
//
// Returns { calls: [{name, line}], unresolved: [line, ...] }. `unresolved`
// is a `google.script.run` whose chain has no resolvable link — dynamic
// dispatch, e.g. kos-personal's `const gsr = ... google.script.run` plus
// `runner[fn].apply(runner, args)`, where the function name arrives as a
// string at runtime. Those cannot be cross-referenced by any static pass,
// and saying so is better than counting the file as covered.
const RUN_CHAIN_SKIP = new Set([
  'withSuccessHandler', 'withFailureHandler', 'withUserObject', 'withLogger',
]);

// `scriptRun()` is the Student Dashboard's own wrapper (13, demo mode,
// 2026-11-07): google.script.run on the real page, the page's stubs on the
// demo. Its chains are walked the same way, so those calls stay checked.
function findGoogleScriptRunCalls(relPath, src) {
  const s = stripCommentsAndStrings(src, { keepStrings: true });
  const calls = [];
  const unresolved = [];
  const anchor = /google\.script\.run|\bscriptRun\(\)/g;
  let a;
  while ((a = anchor.exec(s))) {
    let i = a.index + a[0].length;
    let resolvedHere = 0;
    for (;;) {
      while (i < s.length && /\s/.test(s[i])) i++;
      if (s[i] !== '.') break;
      i++;
      const m = /^([A-Za-z_$][\w$]*)/.exec(s.slice(i, i + 120));
      if (!m) break;
      const name = m[1];
      i += name.length;
      while (i < s.length && /\s/.test(s[i])) i++;
      if (s[i] !== '(') {
        // A bare `.name` with no call — a property read, not an invocation.
        break;
      }
      let depth = 0;
      for (; i < s.length; i++) {
        if (s[i] === '(') depth++;
        else if (s[i] === ')') { depth--; if (depth === 0) { i++; break; } }
      }
      if (!RUN_CHAIN_SKIP.has(name)) {
        calls.push({ name, line: lineAt(s, a.index) });
        resolvedHere++;
      }
    }
    if (resolvedHere === 0) unresolved.push(lineAt(s, a.index));
  }
  return { calls, unresolved };
}

function checkGoogleScriptRunCalls() {
  for (const [projectName, def] of Object.entries(PROJECT_MAP)) {
    if (projectName.startsWith('_')) continue;
    const files = (def.files || []).concat(def.html || []);

    const called = new Map(); // fnName -> [{file, line}]
    const declared = new Set();
    const dynamic = []; // [{file, line}]

    for (const relPath of files) {
      if (!exists(relPath)) continue;
      const { calls, unresolved } = findGoogleScriptRunCalls(relPath, readFile(relPath));
      for (const c of calls) {
        if (!called.has(c.name)) called.set(c.name, []);
        called.get(c.name).push({ file: relPath, line: c.line });
      }
      // Only worth reporting when NOTHING in the file resolved. A bare
      // `google.script.run` is usually a truthiness guard
      // (`if (google.script.run)`, `const sameOrigin = ... && google.script.run`)
      // rather than a dispatch, and leader-hub's HTML is full of those
      // alongside 8 chains this check does resolve. Flagging a file that
      // reached the bridge and yielded no names is the honest signal;
      // flagging every guard in a covered file is noise. Known limitation:
      // a file with resolvable chains AND a genuine dynamic dispatch stays
      // silent about the latter.
      if (calls.length === 0 && unresolved.length > 0) {
        dynamic.push({ file: relPath, line: unresolved[0], count: unresolved.length });
      }
      if (!relPath.endsWith('.html')) {
        for (const d of findTopLevelDecls(relPath)) declared.add(d.name);
      }
    }

    for (const [name, locs] of called.entries()) {
      // Apps Script never exposes a function whose name ends in "_" to
      // google.script.run, so this call throws in the browser (the method
      // doesn't exist) and never reaches the server, however the server
      // side is written. leader-hub shipped eight of these, and none of its
      // sync ever ran. Call a public, owner-checked entry point instead.
      if (name.endsWith('_')) {
        err(
          'private-server-function',
          `google.script.run.${name}(...) is called from ${locs[0].file}:${locs[0].line} (+${locs.length - 1} more), but Apps Script does not expose functions ending in "_" to the browser, so this call fails before reaching the server. Call a public function (no trailing underscore) that checks who is calling, and have it delegate to "${name}".`,
          locs[0].file
        );
      }
      if (!declared.has(name)) {
        err(
          'missing-server-function',
          `google.script.run.${name}(...) is called from ${locs[0].file}:${locs[0].line} (+${locs.length - 1} more) but no top-level function "${name}" exists anywhere in project "${projectName}"'s file set.`,
          locs[0].file
        );
      }
    }

    for (const d of dynamic) {
      warn(
        'dynamic-server-dispatch',
        `${d.file} reaches google.script.run ${d.count} time(s) (first at line ${d.line}) and never names a server function in the expression — the name arrives at runtime (e.g. \`runner[fn].apply(runner, args)\` fed by \`callServer('someFunction', ...)\`). No static check can cross-reference those, so project "${projectName}"'s client calls through this path are NOT covered by this check. Reported so the gap is visible rather than looking like coverage; a rename on either side of a dynamic dispatch is caught by nothing here.`,
        d.file
      );
    }
  }
}

// -----------------------------------------------------------------------
// Check E — OAuth scope coverage (only for projects with a checked-in
// manifest that declares an explicit oauthScopes list)
// -----------------------------------------------------------------------

// Pure unit: `files` is [{path, stripped}] (source already run through
// stripCommentsAndStrings() — see below for why that matters), `serviceMap`
// is scope-map.json's `services` object. Returns [{service, missing, file}]
// findings, one per service whose scope requirement isn't fully covered.
//
// FIXED: this used to regex each file's RAW, un-stripped source, so a
// comment merely mentioning e.g. "GmailApp.createDraft()" while narrating
// history (leader-hub/EmailBridge.gs does exactly this) false-positived as
// real usage — the same "naive scanner mistakes prose for code" bug class
// tools/html-lint/check.js's own header already warns about. Every other
// check in this file already runs source through stripCommentsAndStrings()
// first; this one just hadn't — now callers pass already-stripped source
// in, matching evaluateWebAppAuthForProject()'s convention.
function findMissingOAuthScopes(files, declaredScopes, serviceMap) {
  const findings = [];
  for (const { path, stripped } of files) {
    for (const [service, scopes] of Object.entries(serviceMap)) {
      const re = new RegExp(`\\b${service}\\.`);
      if (!re.test(stripped)) continue;
      const missing = scopes.filter(s => !declaredScopes.has(s));
      if (missing.length > 0) findings.push({ service, missing, file: path });
    }
  }
  return findings;
}

// The OPPOSITE direction from findMissingOAuthScopes above: a scope a
// project's manifest declares that no service requiring it is ever called
// anywhere in that project's own file set - dead-weight access nobody
// asked the user to consent to. Pure unit, same {path, stripped} input
// shape (source pre-run through stripCommentsAndStrings(), same reasoning
// as the missing-scope check above - a comment merely narrating past
// DriveApp usage must not count as real usage here either).
//
// Deliberately conservative in one specific way, matching this file's
// existing philosophy for Session (see scope-map.json._notes.Session): a
// declared scope that maps to NO service in serviceMap at all (the map
// documents itself as "NOT exhaustive") is never flagged as unused - this
// function can only judge what it has a mapping for, and staying silent on
// the unknown is safer than a false "unused" claim. Two or more services
// can require the same scope (DriveApp and Drive both need drive) - the
// scope only counts as unused if NONE of the services that need it are
// used anywhere.
//
// Named finding: catches scope bloat (a feature removed but its scope
// left behind, a manifest copy-pasted from a broader project). It does
// NOT catch a scope that's broader than the code strictly needs but still
// genuinely in use - e.g. drive.* usage that only ever touches files the
// script itself created, where the narrower drive.file would suffice but
// drive is still "used" by this check's own definition. That narrower
// question needs real per-method knowledge of what each call actually
// touches, which this one-scope-per-service map has no granularity for -
// a real, still-open, and different problem from the one this function
// solves.
function findUnusedOAuthScopes(files, declaredScopes, serviceMap) {
  const combinedStripped = files.map(f => f.stripped).join('\n');
  const scopeToServices = new Map();
  for (const [service, scopes] of Object.entries(serviceMap)) {
    for (const scope of scopes) {
      if (!scopeToServices.has(scope)) scopeToServices.set(scope, []);
      scopeToServices.get(scope).push(service);
    }
  }

  const findings = [];
  for (const scope of declaredScopes) {
    const services = scopeToServices.get(scope);
    if (!services) continue; // not in serviceMap at all - unknown, stay silent
    const anyUsed = services.some(service => new RegExp(`\\b${service}\\.`).test(combinedStripped));
    if (!anyUsed) findings.push({ scope, services });
  }
  return findings;
}

function checkOAuthScopes() {
  for (const [projectName, def] of Object.entries(PROJECT_MAP)) {
    if (projectName.startsWith('_')) continue;
    if (!def.manifest || !exists(def.manifest)) continue;
    let manifest;
    try { manifest = JSON.parse(readFile(def.manifest)); }
    catch (e) { warn('manifest-parse', `Could not parse ${def.manifest}: ${e.message}`, def.manifest); continue; }
    if (!Array.isArray(manifest.oauthScopes)) continue; // no explicit list => GAS auto-detects, nothing to check

    const declaredScopes = new Set(manifest.oauthScopes);
    const relPaths = (def.files || []).concat(def.html || []).filter(exists);
    const files = relPaths.map(relPath => ({ path: relPath, stripped: stripCommentsAndStrings(readFile(relPath)) }));

    for (const { service, missing, file } of findMissingOAuthScopes(files, declaredScopes, SCOPE_MAP.services)) {
      err(
        'missing-oauth-scope',
        `${file} calls ${service}.* but project "${projectName}"'s manifest (${def.manifest}) does not declare: ${missing.join(', ')}. ` +
        `Once a manifest lists oauthScopes explicitly, GAS stops auto-detecting — this call will fail authorization at runtime, typically silently if it's wrapped in a try/catch.` +
        (service === 'Session' ? ' (Session note: this tool flags any Session.* call conservatively — see scope-map.json._notes.Session.)' : ''),
        file
      );
    }

    for (const { scope, services } of findUnusedOAuthScopes(files, declaredScopes, SCOPE_MAP.services)) {
      warn(
        'unused-oauth-scope',
        `Project "${projectName}"'s manifest (${def.manifest}) declares ${scope}, but no ${services.join('/')} call appears anywhere in this project's file set — dead-weight access nobody asked the user to consent to. ` +
        `Warning, not an error: this only means the scope is completely unused, not that a narrower variant (e.g. drive.file instead of drive) would cover what IS actually used — that needs a human check, this tool has no per-method granularity for it.`,
        def.manifest
      );
    }
  }
}

// -----------------------------------------------------------------------
// Check F — cross-project undefined function calls.
//
// The exact bug class that shipped three times in cas-ccps before this
// check existed: a file bound to project A calls a bare function that's
// only defined in a file bound to project B. GAS's per-project global
// scope means that's a ReferenceError at runtime, and nothing before this
// caught it — Check A only flags the OPPOSITE problem (the same name
// declared twice in one project's scope), not a name called-but-undefined.
//
// This is inherently heuristic (dynamic dispatch, computed property
// access, and any built-in global not yet in the allowlist below can all
// look like a "possibly undefined" call that isn't really a bug), so
// findings are WARNINGS, not errors — this check should never fail a
// build on a false positive. Grow ALLOWLIST from real findings as they
// come up, the same way scope-map.json documents its own gaps, rather
// than trying to enumerate every legitimate global up front.
//
// A callback passed as a function PARAMETER (e.g. `const tryInstall =
// (name, fn) => { fn(); ... }`) isn't a declaration, so fileParamNames
// collects every parameter name in the file and a call to one is skipped.
// File-wide, not scoped: a parameter named like a missing function would
// hide that call, a trade made for a warning-only check. A call to a name
// the same file guards with `typeof NAME === "function"` is skipped too:
// that guard is the documented way to call a file one project holds and
// another doesn't (31's calls into 55, absent from the Teacher Dashboard).
// Rule 12 forbids the guard when every project holding the file declares
// the function; Check O holds the code to that.
// -----------------------------------------------------------------------
// ALLOWLIST (the platform globals and keywords) is in tools/lib/js-source.js.

const IDENT = /^[A-Za-z_$][\w$]*$/;

// Every parameter name in a file: `function f(a, b)`, `(a, b) =>`, `a =>`.
// Defaults and destructuring are split on `,`/`=`/braces; anything that
// isn't a plain identifier afterwards is dropped.
function fileParamNames(stripped) {
  const names = new Set();
  const addList = (list) => {
    for (const part of list.split(',')) {
      const name = part.replace(/[{}\[\]]/g, ' ').split('=')[0].replace(/^\s*\.\.\./, '').trim();
      if (IDENT.test(name)) names.add(name);
    }
  };
  let m;
  const fnRe = /\bfunction\b\s*[\w$]*\s*\(([^)]*)\)/g;
  while ((m = fnRe.exec(stripped))) addList(m[1]);
  const arrowRe = /\(([^()]*)\)\s*=>/g;
  while ((m = arrowRe.exec(stripped))) addList(m[1]);
  const bareArrowRe = /(?<![\w$.])([A-Za-z_$][\w$]*)\s*=>/g;
  while ((m = bareArrowRe.exec(stripped))) names.add(m[1]);
  return names;
}

// Names a file guards with `typeof NAME === "function"` (read from the raw
// source: stripping blanks the string).
function typeofGuardedNames(raw) {
  const names = new Set();
  const re = /typeof\s+([A-Za-z_$][\w$]*)\s*===?\s*["']function["']/g;
  let m;
  while ((m = re.exec(raw))) names.add(m[1]);
  return names;
}

function checkUndefinedFunctionCalls() {
  for (const [projectName, def] of Object.entries(PROJECT_MAP)) {
    if (projectName.startsWith('_')) continue;
    const files = (def.files || []).filter(f => !f.endsWith('.html'));

    const declared = new Set();
    for (const relPath of files) {
      if (!exists(relPath)) continue;
      // Top-level names (visible cross-file, within this project) plus
      // any-depth names (visible within their own file, e.g. a local
      // closure) — see findAnyDepthDeclNames's comment for why both.
      for (const d of findTopLevelDecls(relPath)) declared.add(d.name);
      for (const name of findAnyDepthDeclNames(relPath)) declared.add(name);
    }

    for (const relPath of files) {
      if (!exists(relPath)) continue;
      const raw = readFile(relPath);
      const stripped = stripCommentsAndStrings(raw);
      const local = fileParamNames(stripped);
      for (const name of typeofGuardedNames(raw)) local.add(name);
      const lines = stripped.split('\n');
      // Requires the identifier NOT be preceded by `.` (excludes method
      // calls like `sheet.getRange(...)`) — this check only cares about
      // bare, top-level-scope function calls, which is exactly the shape
      // of bug it exists to catch.
      const callRe = /(?<!\.)\b([A-Za-z_$][\w$]*)\s*\(/g;
      lines.forEach((line, i) => {
        let m;
        while ((m = callRe.exec(line))) {
          const name = m[1];
          if (declared.has(name) || ALLOWLIST.has(name) || local.has(name)) continue;
          warn(
            'possibly-undefined-in-project',
            `"${name}(...)" is called at ${relPath}:${i + 1} but is not declared in any file of project "${projectName}" and is not in check.js's built-in allowlist. May be a cross-project call bug (the class of bug this check exists for), or a legitimate global/allowlist gap.`,
            relPath
          );
        }
      });
    }
  }
}

// -----------------------------------------------------------------------
// Check G — undeclared GCP dependencies.
//
// Nothing in this repo's default architecture needs a Cloud project: every
// system reaches Gemini through a hand-built Workspace Flow using the
// account's own built-in access (the Walled Garden / Bifurcation Boundary).
// That is not a stylistic preference — GCP access is a Workspace-admin
// decision nobody here controls, and on the ccpsnet.net account it is
// switched off, which is what made all 2,113 lines of cas-ccps/studio-steps/
// permanently unreachable AFTER they were written, unit-tested, and pushed.
// The failure mode is what makes this worth a linter: a custom step that
// needs a project doesn't error, it just never appears in Studio's picker.
//
// So this check finds the technical surfaces that actually require a
// project and demands each one have an entry in gcp-map.json. A declaration
// is not approval — it records that the dependency exists, whether it
// currently works, and what happens if it doesn't. An undeclared LIVE
// surface is an ERROR because it's a capability requirement nobody wrote
// down; an undeclared LATENT one (present but commented out) is a WARNING.
//
// LIVE vs LATENT is decided positionally, not by guessing: the surface is
// live if it survives comment-stripping at the same offset in the source.
// That's the whole reason stripCommentsAndStrings grew a keepStrings option
// — an endpoint in live code sits inside a string literal, and one left in
// a commented-out reference implementation does not, so the default
// (blank both) can't tell them apart. 25_WarmUpWriter.js is the real case:
// its callFlow4_ deliberately keeps a commented-out direct-Gemini block so
// Check E stays able to see the script.external_request requirement.
//
// Known edge: an endpoint written inside a REGEX literal is blanked by the
// stripper in both modes, so it classifies as latent (a warning) rather
// than live. Nothing in the repo does that today; if something starts
// matching endpoints by regex, it earns a declaration either way.
// -----------------------------------------------------------------------
const GCP_STATUSES = ['live-blocked', 'live-unverified', 'live-ok', 'latent'];

const GCP_PATTERNS = [
  // A Workspace Add-on exposing custom Studio steps. Scoped to .json
  // manifests on purpose: several .gs headers discuss workflowElements in
  // prose, and prose about a wall is not a dependency on it.
  { name: 'studio-custom-step', source: '"workflowElements"', jsonOnly: true },
  { name: 'gemini-api-endpoint', source: 'generativelanguage\\.googleapis\\.com' },
  { name: 'vertex-endpoint', source: 'aiplatform\\.googleapis\\.com' },
  // Google sign-in with this repo's own OAuth client ID: the GIS library on
  // the browser side, the ID-token check against that client on the server
  // side. The endpoints are keyless, but the client ID they are checked
  // against can only be registered inside a standard Cloud project.
  { name: 'google-oauth-client', source: 'oauth2\\.googleapis\\.com/tokeninfo|accounts\\.google\\.com/gsi/client' },
];

// Pure and path-only-by-extension, so tests can drive it with literal
// source strings instead of the whole repo — see tests/tools/gas-lint-gcp.test.js.
// Returns at most one finding per (file, pattern), live winning over latent.
function findGcpSurfaces(relPath, src) {
  const isJson = /\.json$/i.test(relPath);
  // Same length as src, so a match offset means the same thing in both.
  const executable = stripCommentsAndStrings(src, { keepStrings: true });
  const byPattern = new Map();

  for (const p of GCP_PATTERNS) {
    if (p.jsonOnly && !isJson) continue;
    const re = new RegExp(p.source, 'g');
    let m;
    while ((m = re.exec(src))) {
      // JSON has no comment syntax, so a hit in a manifest is always real.
      const live = isJson || executable.substr(m.index, m[0].length) === m[0];
      const status = live ? 'live' : 'latent';
      const prev = byPattern.get(p.name);
      if (prev && (prev.status === 'live' || status !== 'live')) continue;
      byPattern.set(p.name, {
        pattern: p.name, status, line: lineAt(src, m.index), evidence: m[0],
      });
    }
  }
  return [...byPattern.values()].sort((a, b) => a.line - b.line);
}

function checkGcpSurfaces() {
  let map;
  try { map = JSON.parse(readFile('tools/gas-lint/gcp-map.json')); }
  catch (e) {
    err('gcp-map-unreadable',
      `Could not read tools/gas-lint/gcp-map.json: ${e.message}. Without it this check ` +
      `cannot tell a declared GCP dependency from an undeclared one, so it is failing loudly ` +
      `rather than passing silently.`,
      'tools/gas-lint/gcp-map.json');
    return;
  }
  const declared = map.surfaces || {};

  for (const [relPath, def] of Object.entries(declared)) {
    if (GCP_STATUSES.indexOf(def.status) === -1) {
      err('gcp-bad-status',
        `gcp-map.json declares ${relPath} with status "${def.status}", which is not one of ` +
        `${GCP_STATUSES.join(', ')}. The status is what tells a reader whether this dependency ` +
        `works today; an unrecognized one weakens the map without looking broken.`,
        'tools/gas-lint/gcp-map.json');
    }
  }

  // Every file gas-lint already knows about, deduped — a manifest is shared
  // between a project's entry and its own listing.
  const scanned = new Set();
  for (const [projectName, def] of Object.entries(PROJECT_MAP)) {
    if (projectName.startsWith('_')) continue;
    for (const relPath of (def.files || []).concat(def.html || [])) scanned.add(relPath);
    if (def.manifest) scanned.add(def.manifest);
  }

  const seen = new Set();
  for (const relPath of [...scanned].sort()) {
    if (!exists(relPath)) continue;
    for (const hit of findGcpSurfaces(relPath, readFile(relPath))) {
      const def = declared[relPath];
      if (!def) {
        const where = `${relPath}:${hit.line}`;
        if (hit.status === 'live') {
          err('undeclared-gcp-dependency',
            `${where} depends on GCP (${hit.pattern}: ${hit.evidence}) with no entry in ` +
            `tools/gas-lint/gcp-map.json. A standard Cloud project is not available on every ` +
            `account this repo deploys to — it is confirmed disabled on ccpsnet.net — and the ` +
            `failure mode is silent (a custom step never appears in the picker; an API call ` +
            `401s inside a try/catch). Add a surfaces entry recording the status, what breaks ` +
            `without it, and the fallback, or use a native Flow step instead ` +
            `(cas-ccps/scripts/37_FlowInputBuilder.js is the worked example).`,
            relPath);
        } else {
          warn('undeclared-latent-gcp-dependency',
            `${where} carries a commented-out GCP dependency (${hit.pattern}: ${hit.evidence}) ` +
            `with no entry in tools/gas-lint/gcp-map.json. Nothing executes it, so this is a ` +
            `warning — but uncommenting it would need a Cloud project, and that is a decision ` +
            `worth being written down before someone makes it by accident.`,
            relPath);
        }
        continue;
      }

      seen.add(relPath);
      if (def.pattern !== hit.pattern) {
        warn('gcp-pattern-mismatch',
          `gcp-map.json declares ${relPath} as "${def.pattern}" but the surface found at ` +
          `${relPath}:${hit.line} is "${hit.pattern}" (${hit.evidence}). Either the file grew a ` +
          `second kind of GCP dependency or the declaration is describing the wrong one.`,
          relPath);
      } else if (hit.status === 'live' && def.status === 'latent') {
        err('gcp-latent-now-live',
          `gcp-map.json declares ${relPath} as "latent" — present but not executed — but the ` +
          `surface at ${relPath}:${hit.line} is now in live code. Uncommenting a GCP dependency ` +
          `is a real decision: confirm a Cloud project is actually available on the target ` +
          `account, then change the status to live-ok/live-unverified/live-blocked to match.`,
          relPath);
      } else if (hit.status === 'latent' && def.status !== 'latent') {
        warn('gcp-live-now-latent',
          `gcp-map.json declares ${relPath} as "${def.status}" but the surface at ` +
          `${relPath}:${hit.line} is commented out. If it was retired, "latent" is the honest ` +
          `status; if it was commented out to work around the wall, say so in why/if_unavailable.`,
          relPath);
      }
    }
  }

  for (const [relPath, def] of Object.entries(declared)) {
    if (def.scanned === false) continue; // declared for completeness, not a GAS surface
    if (seen.has(relPath)) continue;
    if (!exists(relPath)) {
      warn('gcp-stale-declaration',
        `gcp-map.json declares ${relPath}, which no longer exists. If the dependency is gone, ` +
        `remove the entry; if the file moved, update the path so the check keeps watching it.`,
        'tools/gas-lint/gcp-map.json');
    } else if (!scanned.has(relPath)) {
      warn('gcp-unscanned-declaration',
        `gcp-map.json declares ${relPath}, but no project in project-map.json lists that file, ` +
        `so Check G never scans it and the declaration is unenforced. Add it to the owning ` +
        `project's file set, or mark the entry "scanned": false the way ` +
        `a standalone (non-GAS) service would be.`,
        'tools/gas-lint/gcp-map.json');
    } else {
      warn('gcp-stale-declaration',
        `gcp-map.json declares ${relPath} as a ${def.pattern} surface, but scanning it found no ` +
        `such dependency. The dependency was probably removed — good news, but the entry now ` +
        `overstates what this repo needs, so delete it (git history keeps the record).`,
        'tools/gas-lint/gcp-map.json');
    }
  }
}

// -----------------------------------------------------------------------
// Checks H and I — the two machine-checkable rules from
// meta/FLOW_DOCTRINE.md, declared in flow-map.json.
//
// Most of that doctrine is not checkable: "a canary must say what it did
// not test" is a judgement. These two are, and the difference matters more
// than the rules do — a practice that is only prose gets rediscovered, a
// practice that is a check gets enforced. Rule 7 lived in exactly one
// comment before Check H existed.
// -----------------------------------------------------------------------
const FLOW_MAP_PATH = 'tools/gas-lint/flow-map.json';

/**
 * Reads a column map out of source. Two shapes, because this repo uses both:
 *
 *   object  — `const TM08 = { CONFIG_ID: 0, UNIT_NAME: 1, ... };`
 *   prefix  — `const WQ25_QUEUE_ID = 0;` repeated, keyed by the suffix
 *
 * Returns { KEY: index } or null when the declaration isn't found. Comments
 * are stripped first so a commented-out index can't be read as live — the
 * same reason Check D strips them.
 *
 * Pure and path-free, so tests can drive it with literal source.
 */
function parseColumnMap(src, spec) {
  const stripped = stripCommentsAndStrings(src);
  const exclude = (spec && spec.exclude) || [];
  const out = {};

  if (spec && spec.object) {
    // Find `NAME = {` then take to the matching brace. Brace-depth rather
    // than a regex, because these literals span lines and carry comments.
    const at = stripped.search(new RegExp('\\b' + spec.object + '\\s*=\\s*\\{'));
    if (at === -1) return null;
    const open = stripped.indexOf('{', at);
    let depth = 0, close = -1;
    for (let i = open; i < stripped.length; i++) {
      if (stripped[i] === '{') depth++;
      else if (stripped[i] === '}') { depth--; if (depth === 0) { close = i; break; } }
    }
    if (close === -1) return null;
    const body = stripped.substring(open + 1, close);
    const re = /([A-Za-z_$][\w$]*)\s*:\s*(\d+)/g;
    let m;
    while ((m = re.exec(body))) {
      if (exclude.indexOf(m[1]) !== -1) continue;
      out[m[1]] = Number(m[2]);
    }
    return Object.keys(out).length ? out : null;
  }

  if (spec && spec.prefix) {
    const re = new RegExp('^[ \\t]*(?:const|var|let)\\s+' + spec.prefix +
      '([A-Za-z_$][\\w$]*)\\s*=\\s*(\\d+)\\s*;', 'gm');
    let m;
    while ((m = re.exec(stripped))) {
      if (exclude.indexOf(m[1]) !== -1) continue;
      out[m[1]] = Number(m[2]);
    }
    return Object.keys(out).length ? out : null;
  }

  return null;
}

/** How a declared map is referred to in a finding. */
function columnMapLabel(spec) {
  return spec.object ? spec.object : spec.prefix + '*';
}

// -----------------------------------------------------------------------
// Check H — column-map agreement.
//
// Compares every declared duplicate map of the same sheet on the keys they
// share. Disagreement is an ERROR: it is the drift class that made
// LEDGER.TEACHER_EMAIL return a person's name and cost a live session, and
// it never announces itself at runtime.
//
// Keys present in only one map are NOT a finding. A reader can legitimately
// name fewer columns than the writer — 37_FlowInputBuilder.js's
// FI_TM_COLUMNS_ names 13 of TeacherMatrix's 20 because it reads 13.
// Requiring parity there would report a false conflict on every run, which
// is how a check gets muted.
// -----------------------------------------------------------------------
function checkColumnMapAgreement() {
  let flowMap;
  try { flowMap = JSON.parse(readFile(FLOW_MAP_PATH)); }
  catch (e) {
    err('flow-map-unreadable',
      `Could not read ${FLOW_MAP_PATH}: ${e.message}. Checks H and I cannot run, so they are ` +
      `failing loudly rather than passing silently.`, FLOW_MAP_PATH);
    return;
  }

  for (const [group, def] of Object.entries(flowMap.columnMaps || {})) {
    const parsed = [];
    for (const spec of def.maps || []) {
      if (!exists(spec.file)) {
        warn('flow-map-stale', `${group}: declares a map in ${spec.file}, which no longer ` +
          `exists. Update ${FLOW_MAP_PATH}.`, FLOW_MAP_PATH);
        continue;
      }
      const map = parseColumnMap(readFile(spec.file), spec);
      if (!map) {
        // A rename is the likely cause, and it silently un-checks the group.
        warn('column-map-not-found',
          `${group}: could not find ${columnMapLabel(spec)} in ${spec.file}. If it was renamed, ` +
          `update ${FLOW_MAP_PATH} — until then this group is not being compared.`, spec.file);
        continue;
      }
      parsed.push({ spec, map });
    }

    for (let i = 0; i < parsed.length; i++) {
      for (let j = i + 1; j < parsed.length; j++) {
        const a = parsed[i], b = parsed[j];
        const shared = Object.keys(a.map).filter(k => Object.prototype.hasOwnProperty.call(b.map, k));
        const conflicts = shared.filter(k => a.map[k] !== b.map[k]);
        if (!conflicts.length) continue;
        err('column-map-disagreement',
          `${group}: ${columnMapLabel(a.spec)} (${a.spec.file}) and ${columnMapLabel(b.spec)} ` +
          `(${b.spec.file}) disagree on ${conflicts.length} column(s): ` +
          conflicts.map(k => `${k} is ${a.map[k]} vs ${b.map[k]}`).join('; ') +
          `. One of them is reading the wrong field, silently — this is the drift class that ` +
          `made LEDGER.TEACHER_EMAIL return a person's name. The authoritative order is ` +
          `${def.authoritative || 'the code that writes the rows'}; derive from the writer and ` +
          `fix whichever map disagrees with it.`,
          a.spec.file);
      }
    }
  }
}

// -----------------------------------------------------------------------
// Check I — flow surface completeness.
//
// FLOW_DOCTRINE.md rule 9: "nothing came back" is one answer covering four
// causes — never built, trigger matches nothing, wrong columns, model call
// errored — and the third looks exactly like the first. Each cause needs its
// own check, so a declared flow surface missing one of those roles is a
// WARNING naming which question can no longer be answered.
//
// Warning rather than error on purpose: a flow mid-construction legitimately
// lacks some of these, and an error would make the linter something to work
// around while building. The declaration is the commitment; this is the
// reminder.
// -----------------------------------------------------------------------
const FLOW_ROLE_QUESTIONS = {
  materialize: 'what hands the flow its input',
  harvest: 'what applies the result',
  canary: 'does the Apps Script half work (with the Flow stubbed)',
  binding: 'are the Flow output columns bound to the right cells',
  liveness: 'has this flow EVER answered',
  fixture: 'does the flow have something to match, so a green run means something',
};

// One naming scheme for the per-flow checks (structure audit 3.7): the role's
// name matches flowCheckNames[role], unless flowCheckNames.exceptions lists it
// (named before the rule). Returns a problem string, or null. Pure; tested.
function flowCheckNameProblem(role, fn, names) {
  const pattern = names && names[role];
  if (!pattern || !fn) return null;
  if ((names.exceptions || {})[fn]) return null;
  if (new RegExp(pattern).test(fn)) return null;
  return `${role} = ${fn}() does not match ${pattern}. Name it to the pattern, or, for a ` +
    `name that predates the rule, list it in flowCheckNames.exceptions with why.`;
}

// The functions declared at top level in a project, as a Set.
function projectDecls(project) {
  const declared = new Set();
  for (const relPath of (project.files || [])) {
    if (!exists(relPath) || relPath.endsWith('.html')) continue;
    for (const d of findTopLevelDecls(relPath)) declared.add(d.name);
  }
  return declared;
}

function checkFlowSurfaces() {
  let flowMap;
  try { flowMap = JSON.parse(readFile(FLOW_MAP_PATH)); }
  catch (e) { return; } // Check H already reported it.
  const names = flowMap.flowCheckNames || {};
  const preflights = flowMap.preflights || {};

  // Every project with a flow declares its preflight, and it exists there.
  const flowProjects = new Set(Object.values(flowMap.flowSurfaces || {}).map((d) => d.project));
  for (const projectName of flowProjects) {
    if (!preflights[projectName] && PROJECT_MAP[projectName]) {
      warn('flow-preflight-undeclared',
        `${projectName} has a flow surface but no preflight in ${FLOW_MAP_PATH}'s "preflights": ` +
        `nothing says which check to run before trusting its flows.`, FLOW_MAP_PATH);
    }
  }
  for (const [projectName, fn] of Object.entries(preflights)) {
    if (projectName.startsWith('_')) continue;
    const project = PROJECT_MAP[projectName];
    if (!project) {
      err('flow-preflight-bad-project', `preflights: "${projectName}" is not in project-map.json.`, FLOW_MAP_PATH);
      continue;
    }
    if (!projectDecls(project).has(fn)) {
      err('flow-preflight-missing-function',
        `preflights: ${projectName} declares ${fn}(), but no top-level function of that name exists in it.`,
        FLOW_MAP_PATH);
    }
    const problem = flowCheckNameProblem('preflight', fn, names);
    if (problem) err('flow-check-name', `preflights: ${projectName}: ${problem}`, FLOW_MAP_PATH);
  }
  for (const fn of Object.keys(names.exceptions || {})) {
    const used = Object.values(flowMap.flowSurfaces || {}).some((d) => Object.values(d).includes(fn)) ||
      Object.values(preflights).includes(fn);
    if (!used) {
      err('flow-check-name-stale-exception',
        `flowCheckNames.exceptions lists ${fn}(), which no flow surface or preflight declares: remove it.`,
        FLOW_MAP_PATH);
    }
  }

  for (const [surface, def] of Object.entries(flowMap.flowSurfaces || {})) {
    const projectName = def.project;
    const project = PROJECT_MAP[projectName];
    if (!project) {
      err('flow-surface-bad-project',
        `${surface}: declares project "${projectName}", which is not in project-map.json.`,
        FLOW_MAP_PATH);
      continue;
    }

    const declared = projectDecls(project);

    const missingRoles = [];
    // A role a flow genuinely does not have is declared away in "_note" —
    // leader-hub and kos-personal both legitimately lack a materialize step.
    // The warning below tells the reader to do exactly that, so the check has
    // to honour it; otherwise it is instructing them to do something that
    // does not work, which is how a check earns being ignored.
    const note = String(def._note || '');
    for (const role of Object.keys(FLOW_ROLE_QUESTIONS)) {
      const fn = def[role];
      if (!fn) {
        if (!note.includes(role)) missingRoles.push(role);
        continue;
      }
      const nameProblem = flowCheckNameProblem(role, fn, names);
      if (nameProblem) err('flow-check-name', `${surface}: ${nameProblem}`, FLOW_MAP_PATH);
      if (!declared.has(fn)) {
        // A named-but-absent function is worse than an unnamed role: the
        // declaration claims the question is answered when it is not.
        err('flow-surface-missing-function',
          `${surface}: declares ${role} = ${fn}(), but no top-level function of that name ` +
          `exists in project "${projectName}". Either it was renamed — in which case ` +
          `${FLOW_MAP_PATH} is now claiming a check exists that does not — or it was never ` +
          `written.`, FLOW_MAP_PATH);
      }
    }
    if (missingRoles.length) {
      warn('flow-surface-incomplete',
        `${surface}: no ${missingRoles.join(', ')} declared. Unanswerable question(s): ` +
        missingRoles.map(r => `"${FLOW_ROLE_QUESTIONS[r]}"`).join('; ') +
        `. See meta/FLOW_DOCTRINE.md rule 9 — if a role genuinely does not apply to this ` +
        `flow, say so in a "_note" on its entry the way leader-hub and kos-personal do for ` +
        `materialize.`, FLOW_MAP_PATH);
    }
  }
}

// -----------------------------------------------------------------------
// Test-sandbox analysis, shared by Checks J and K.
//
// Both checks read the test tree rather than the GAS source, because both
// doctrine rules they enforce are about tests: rule 4 (a fixture must be
// exercised through its consumer) and rule 12 (a sandbox that loads fewer
// files than the GAS project is testing a different program).
// -----------------------------------------------------------------------

const TEST_ROOT = 'tests';

// tests/tools/ tests THIS tool, and both checks below have to skip it for the
// same underlying reason: its content is sample data about GAS code, not GAS
// code being exercised. It quotes flow-map.json's own function names as
// strings, which would let every surface pass Check J on the strength of the
// linter's own fixtures; and it contains literal loadGasFiles(...) snippets as
// test input, which Check K would otherwise analyse as if they were real
// sandboxes (they name one or two invented files and produced seven findings
// against a project they never load). No file in tests/tools/ loads a real GAS
// sandbox — if one ever does, it needs its own handling rather than this
// blanket skip.
const TOOL_TEST_DIRS = ['tests/tools'];

function isToolTest(relPath) {
  return TOOL_TEST_DIRS.some(d => relPath.indexOf(d + '/') === 0);
}

function listTestFiles() {
  const out = [];
  (function walk(rel) {
    const abs = path.join(REPO_ROOT, rel);
    if (!fs.existsSync(abs)) return;
    for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
      const next = rel + '/' + entry.name;
      if (entry.isDirectory()) walk(next);
      else if (entry.name.endsWith('.test.js')) out.push(next);
    }
  })(TEST_ROOT);
  return out.sort();
}

/**
 * Finds every loadGasFiles(files, expose) invocation in a test file and
 * returns what each one puts in scope: { files: [basename], expose: [name] }.
 *
 * Both arguments are usually named constants (`FILES`, `EXPOSE`) rather than
 * inline literals, so an identifier in either position is expanded from its
 * `const NAME = [ ... ]` declaration in the same file. `FILES.concat([...])`
 * works for free: the concatenated literal is inside the argument text.
 *
 * Paths are reduced to basenames on purpose. Tests build them half a dozen
 * ways (`S('00_SharedConfig.js')`, `path.join(LH, 'EmailBridge.gs')`,
 * a `KP` prefix), and resolving those expressions statically would mean
 * evaluating them. Basenames are unique across this repo's GAS files.
 *
 * Pure and path-free, so tests can drive it with literal source.
 */
function findSandboxLoads(src) {
  const s = stripCommentsAndStrings(src, { keepStrings: true });
  const out = [];

  // Array literals assigned to a top-level const, for expanding identifiers.
  const arrays = {};
  const arrayRe = /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*\[/g;
  let m;
  while ((m = arrayRe.exec(s))) {
    const open = s.indexOf('[', m.index);
    let depth = 0, close = -1;
    for (let i = open; i < s.length; i++) {
      if (s[i] === '[') depth++;
      else if (s[i] === ']') { depth--; if (depth === 0) { close = i; break; } }
    }
    if (close !== -1) arrays[m[1]] = s.substring(open, close + 1);
  }

  const expand = (text) => {
    let acc = text;
    for (const id of (text.match(/\b[A-Za-z_$][\w$]*\b/g) || [])) {
      if (arrays[id]) acc += ' ' + arrays[id];
    }
    return acc;
  };

  const callRe = /loadGasFiles\s*\(/g;
  while ((m = callRe.exec(s))) {
    const open = s.indexOf('(', m.index);
    let depth = 0, close = -1;
    for (let i = open; i < s.length; i++) {
      if (s[i] === '(') depth++;
      else if (s[i] === ')') { depth--; if (depth === 0) { close = i; break; } }
    }
    if (close === -1) continue;

    // Split the argument list on top-level commas only.
    const args = [];
    let cur = '', d = 0;
    for (const ch of s.substring(open + 1, close)) {
      if ('([{'.indexOf(ch) !== -1) d++;
      else if (')]}'.indexOf(ch) !== -1) d--;
      if (ch === ',' && d === 0) { args.push(cur); cur = ''; }
      else cur += ch;
    }
    args.push(cur);

    const fileText = expand(args[0] || '');
    const exposeText = expand(args[1] || '');
    // The basename may be the whole literal (`S('00_SharedConfig.js')`) or the
    // tail of a path written out in one (`'/scripts/00_SharedConfig.js'`).
    const files = [];
    const fileRe = /['"][^'"]*?([\w.\-]+\.(?:js|gs))['"]/g;
    let fm;
    while ((fm = fileRe.exec(fileText))) files.push(fm[1]);
    const expose = (exposeText.match(/['"]([A-Za-z_$][\w$]*)['"]/g) || [])
      .map(q => q.slice(1, -1));
    out.push({
      files: Array.from(new Set(files)),
      expose: Array.from(new Set(expose)),
    });
  }
  return out;
}

/**
 * Every identifier referenced inside each top-level declaration of a file,
 * keyed by declaration name — a coarse reference graph.
 *
 * Identifiers, not just call sites, because half of the incident behind rule
 * 12 was a missing *constant*: 37_FlowInputBuilder.js's _fiBuildPromptText_
 * needs both substituteFlowPrompt_() from 40 and FLOW_2_SYSTEM_PROMPT from
 * 15b, and a call-shaped pattern would only have found the first while the
 * fixture still seeded an empty prompt.
 */
function findDeclRefs(relPath) {
  const stripped = stripCommentsAndStrings(readFile(relPath));
  const out = {};
  let depth = 0, cur = null;
  for (const line of stripped.split('\n')) {
    if (depth === 0) {
      const m = line.match(DECL_RE);
      if (m) { cur = m[1] || m[2]; out[cur] = out[cur] || new Set(); }
    }
    if (cur) {
      // Not preceded by `.`, so `sheet.getRange` doesn't register getRange.
      const idRe = /(?<!\.)\b([A-Za-z_$][\w$]*)\b/g;
      let m2;
      while ((m2 = idRe.exec(line))) out[cur].add(m2[1]);
    }
    for (const ch of line) {
      if (ch === '{') depth++;
      else if (ch === '}') depth = Math.max(0, depth - 1);
    }
    if (depth === 0) cur = null;
  }
  return out;
}

const DECL_REF_CACHE = {};
function declRefs(relPath) {
  if (!DECL_REF_CACHE[relPath]) DECL_REF_CACHE[relPath] = findDeclRefs(relPath);
  return DECL_REF_CACHE[relPath];
}

/** The project whose file set best matches a sandbox's basenames. */
function projectForBasenames(basenames) {
  let best = null, bestCount = 0;
  for (const [name, def] of Object.entries(PROJECT_MAP)) {
    if (name.startsWith('_')) continue;
    const files = (def.files || []).filter(f => !f.endsWith('.html'));
    const count = files.filter(f => basenames.indexOf(path.basename(f)) !== -1).length;
    if (count > bestCount) { bestCount = count; best = name; }
  }
  return best;
}

// -----------------------------------------------------------------------
// Check J — a fixture must be exercised through its consumer.
//
// FLOW_DOCTRINE.md rule 4 for the first half (every flow gets a fixture at
// its trigger condition, and the read-back is the test — so a fixture no test
// reads back is half a fixture), rule 5 for the second (a fixture is only as
// good as the consumer that reads it). A fixture asserted only against itself is
// self-consistent by construction: the test re-derives the shape from the
// same code that wrote it, so a fixture whose shape its consumer cannot read
// passes. Five of this repo's six fixtures had exactly that defect, and none
// of them produced an error anywhere — a kos-personal fixture planted a
// prefixed Payload_UID no staging row could ever match, which exercised the
// not-found path while reading as a pass.
//
// So for each declared fixture, some test outside tests/tools/ must install
// it AND drive one of that flow's own consumers (materialize, harvest,
// binding, liveness). The canary is deliberately not a consumer: it stubs the
// Flow and seeds its own row, so naming it would satisfy this check without
// reading the fixture at all.
// -----------------------------------------------------------------------
const FIXTURE_CONSUMER_ROLES = ['materialize', 'harvest', 'binding', 'liveness'];

function checkFixtureConsumers() {
  let flowMap;
  try { flowMap = JSON.parse(readFile(FLOW_MAP_PATH)); }
  catch (e) { return; } // Check H already reported it.

  const testFiles = listTestFiles().filter(f => !isToolTest(f));
  const testSrc = {};
  for (const f of testFiles) testSrc[f] = stripCommentsAndStrings(readFile(f), { keepStrings: true });

  for (const [surface, def] of Object.entries(flowMap.flowSurfaces || {})) {
    const fixture = def.fixture;
    if (!fixture) continue; // Check I already warns about a missing role.

    const nameRe = new RegExp('\\b' + fixture + '\\b');
    const installing = testFiles.filter(f => nameRe.test(testSrc[f]));
    if (!installing.length) {
      err('fixture-untested',
        `${surface}: ${fixture}() is declared as this flow's fixture, but no test outside ` +
        `tests/tools/ references it. The read-back IS the test — a Flow's own "Run Completed" ` +
        `over zero rows looks exactly like success. See meta/FLOW_DOCTRINE.md rule 4.`,
        FLOW_MAP_PATH);
      continue;
    }

    const consumers = FIXTURE_CONSUMER_ROLES.map(r => def[r]).filter(Boolean);
    if (!consumers.length) continue; // Nothing declared to drive it through.

    const driven = installing.filter(f =>
      consumers.some(fn => new RegExp('\\b' + fn + '\\b').test(testSrc[f])));
    if (!driven.length) {
      err('fixture-not-driven-through-consumer',
        `${surface}: ${fixture}() is exercised in ${installing.join(', ')}, but none of those ` +
        `files also drives one of its consumers (${consumers.join(', ')}). A fixture checked ` +
        `only against itself is self-consistent by construction — the test re-derives the ` +
        `shape from the code that wrote it, so a shape the consumer cannot read still passes. ` +
        `Five of this repo's six fixtures had exactly that defect. See ` +
        `meta/FLOW_DOCTRINE.md rule 5.`, FLOW_MAP_PATH);
    }
  }
}

// -----------------------------------------------------------------------
// Check K — a test sandbox must load the scope its code runs in.
//
// FLOW_DOCTRINE.md rule 12. GAS concatenates every file bound to a project
// into one global scope, so a function's collaborators are in scope in
// production whether or not a test loaded them. A sandbox that loads fewer
// files is running a different program, and the failure is silent whenever
// the code degrades instead of throwing: installFlow2Fixture() seeded an
// empty PromptText for exactly this reason, because _fiBuildPromptText_
// returns "" rather than throwing when 15b and 40 are out of scope, and the
// tests were green throughout.
//
// A test loading a subset is normal and fine — most here load two or three
// files on purpose. What is not fine is a subset with a hole in it: a name
// that code reachable from the sandbox's OWN exposed entry points needs, that
// is declared in this project but was not loaded. That is the reachable part
// of the scope, and it is what this check requires to be closed.
//
// Reachability is what keeps this quiet: without it, the same analysis
// reports every collaborator of every loaded file (nine findings on one
// fixture test, none of them exercised) and gets muted within a week.
// -----------------------------------------------------------------------
/**
 * The reachable scope gaps of one sandbox: names that code reachable from
 * `expose` needs, that this project declares in a file the sandbox did not
 * load. Returns [{ name, declaredIn, via }].
 *
 * Separated from the check so a test can drive it with a file list directly —
 * including the historical one that produced the empty PromptText, which is
 * the only way to prove this analysis would have caught it.
 */
function findScopeGaps(projectName, basenames, expose, allowed) {
  const def = PROJECT_MAP[projectName];
  if (!def) return [];
  const allowSet = allowed instanceof Set ? allowed : new Set(allowed || []);
  const files = (def.files || []).filter(f => !f.endsWith('.html'));
  const loaded = files.filter(f => basenames.indexOf(path.basename(f)) !== -1);
  const unloaded = files.filter(f => loaded.indexOf(f) === -1);

  // Names the sandbox has, and names the rest of the project has.
  const inScope = {};
  for (const relPath of loaded) {
    if (!exists(relPath)) continue;
    Object.assign(inScope, declRefs(relPath));
  }
  const outOfScope = new Map();
  for (const relPath of unloaded) {
    if (!exists(relPath)) continue;
    for (const d of findTopLevelDecls(relPath)) {
      if (!outOfScope.has(d.name)) outOfScope.set(d.name, relPath);
    }
  }

  // Walk out from the names this sandbox exposes — those are what the test
  // can actually call. Everything else in a loaded file is along for the
  // ride, and reporting its collaborators is what would make this noisy.
  const seen = new Set();
  const stack = (expose || []).filter(name => inScope[name]);
  const gaps = new Map();
  while (stack.length) {
    const name = stack.pop();
    if (seen.has(name)) continue;
    seen.add(name);
    for (const ref of inScope[name] || []) {
      if (inScope[ref]) { stack.push(ref); continue; }
      if (ALLOWLIST.has(ref) || allowSet.has(ref)) continue;
      if (outOfScope.has(ref) && !gaps.has(ref)) {
        gaps.set(ref, { name: ref, declaredIn: outOfScope.get(ref), via: name });
      }
    }
  }
  return Array.from(gaps.values());
}

function checkSandboxScope() {
  let allow = {};
  try {
    const flowMap = JSON.parse(readFile(FLOW_MAP_PATH));
    allow = (flowMap.sandboxScope && flowMap.sandboxScope.allow) || {};
  } catch (e) { /* Check H already reported it. */ }

  for (const testFile of listTestFiles()) {
    if (isToolTest(testFile)) continue;
    const allowed = new Set(((allow[testFile] || {}).names) || []);
    for (const load of findSandboxLoads(readFile(testFile))) {
      if (!load.files.length) continue;
      const projectName = projectForBasenames(load.files);
      if (!projectName) continue;
      const files = (PROJECT_MAP[projectName].files || []).filter(f => !f.endsWith('.html'));
      const loadedCount = files.filter(f => load.files.indexOf(path.basename(f)) !== -1).length;

      for (const gap of findScopeGaps(projectName, load.files, load.expose, allowed)) {
        err('sandbox-scope-gap',
          `${testFile}: the sandbox loads ${loadedCount} of project "${projectName}"'s ` +
          `${files.length} files, and ${gap.via}() — reachable from the names this test ` +
          `exposes — needs "${gap.name}", which is declared in ${gap.declaredIn} and was not ` +
          `loaded. In production GAS puts it in scope; here it is missing, so this test is ` +
          `exercising a different program than Studio runs. Add ` +
          `${path.basename(gap.declaredIn)} to the file list. If the omission is deliberate, ` +
          `declare it under sandboxScope.allow in ${FLOW_MAP_PATH} with a reason. See ` +
          `meta/FLOW_DOCTRINE.md rule 12.`,
          testFile);
      }
    }
  }
}

// -----------------------------------------------------------------------
// Check L — plausibility-gate phrase-list drift.
//
// The AI-groundedness/plausibility gate exists three times — cas-ccps's
// _fiCheckPlausibility_, leader-hub's _checkAiResultPlausible_,
// kos-personal's _srCheckGroundedness_ — one in each system, because GAS
// gives each its own execution scope with no cross-project calls. Before
// shared/flow-harness/plausibility-phrases.json existed, each
// implementation's phrase list and stopword set had already drifted from
// the other two independently: cas-ccps caught "could not open" and
// leader-hub didn't; leader-hub caught "insufficient context" and cas-ccps
// didn't; kos-personal had no phrase list at all. Nothing caught that
// silently — this does.
//
// tools/flow-harness-sync/sync-plausibility-phrases.js owns the actual
// regeneration logic; this just calls its --check equivalent
// (computeUpdates()) and reports drift the same way Check A-K report
// everything else, so `node tools/gas-lint/check.js` is still the one
// command that catches this class of problem alongside every other one.
function checkPlausibilityGateDrift() {
  let updates;
  try {
    updates = require('../flow-harness-sync/sync-plausibility-phrases').computeUpdates();
  } catch (e) {
    err('harness-drift',
      `Could not evaluate the plausibility-gate canonical source: ${e.message}. See ` +
      `shared/flow-harness/plausibility-phrases.json and ` +
      `tools/flow-harness-sync/sync-plausibility-phrases.js.`,
      'shared/flow-harness/plausibility-phrases.json');
    return;
  }
  updates.filter(u => u.changed).forEach(u => {
    err('harness-drift',
      `${path.relative(REPO_ROOT, u.file)}'s plausibility-gate patterns, stopword set, or ` +
      `match-count threshold no longer matches shared/flow-harness/plausibility-phrases.json ` +
      `— the canonical source the other two systems' gates also read from. Run ` +
      `\`node tools/flow-harness-sync/sync-plausibility-phrases.js\` to bring it back in step, ` +
      `or port the improvement into the canonical source first if this file's version is the ` +
      `one that should win (same directionality rule as flow-prompt drift — meta/FLOW_DOCTRINE.md ` +
      `rule 16).`,
      u.file);
  });
}

// -----------------------------------------------------------------------
// Check M — every doGet()/doPost() needs a visible caller-identity check
// somewhere reachable from it.
//
// The bug class this catches already shipped once: kos-personal's doPost()
// originally accepted a webhook POST from anyone who found the deployment
// URL, with zero caller check anywhere in the project — see 7_WebApp.gs's
// own FIX comment above _isAuthorizedWebhookCall_(). Nothing before this
// caught that mechanically; it took an external product review to find it.
//
// Real deployments use several *different*, all-legitimate shapes for "who's
// allowed to call this", found by reading all five doGet/doPost files in
// this repo before writing this check:
//   - kos-personal/7_WebApp.gs: doGet() and doPost() each call their own
//     dedicated checker (_isAuthorizedOwner_, _isAuthorizedWebhookCall_)
//     directly, in their own body.
//   - cas-ccps/07_TeacherDashboard.js: same shape, one checker per handler
//     (_isAuthorizedTeacher_, _verifyLeaderHubToken_).
//   - cas-ccps/13_StudentDashboard.js: doGet() serves a static shell with NO
//     check of its own — the real gate is on the data call
//     (getStudentDashboardData()'s Session.getActiveUser() check), which
//     only runs later via google.script.run. This is a legitimate,
//     intentional pattern, documented in the file's own header comment.
//     Flagging it would be a false positive that would make this check
//     noise to be silenced rather than signal to act on.
//   - leader-hub/EmailBridge.gs: doPost() has no check of its own, and the
//     project's only checker (_isAuthorizedOwner_, in Code.gs) is not
//     called from it. This is the genuinely ambiguous middle case — the
//     manifest's own access:"DOMAIN" restriction may be the intended gate
//     here, or this may be a real gap nobody has looked at. Not confidently
//     either, so: warn, don't error, and don't silently decide it either way.
//
// So the rule below is asymmetric by design, not sloppy:
//   doGet()  — silent if a recognized check exists ANYWHERE in the project
//              (own body or not): serving a page shell un-gated is normal
//              when the real data is gated downstream. ERROR only if
//              nothing recognizable exists anywhere in the project.
//   doPost() — silent only if the check is in doPost()'s OWN body (a POST
//              typically performs the action or returns the data directly,
//              so "gated downstream" doesn't apply the same way as it does
//              to a page shell). WARN if a check exists elsewhere in the
//              project but not in doPost() itself. ERROR if nothing exists
//              anywhere in the project.
//
// Like Check A-L, this is a heuristic over the stripped source, not a real
// call-graph analysis — it cannot tell whether a same-project checker is
// actually reachable from the handler, only whether one exists at all. See
// the module header's "WHAT THIS IS NOT" note.
const AUTH_CALL_RE = /\bSession\s*\.\s*getActiveUser\s*\(|\b[A-Za-z_$][\w$]*(?:Auth|Verify|Token|Secret)[\w$]*\s*\(|\.\s*parameter\s*\.\s*secret\b/i;

// Brace-matches the body of the first `function <name>(...) { ... }` found
// in already-stripped source. Returns null if the function isn't declared
// here at all, or its body has no balancing close brace (malformed source —
// some other check will have already flagged that).
function findFunctionBody(stripped, name) {
  const m = new RegExp(`function\\s+${name}\\s*\\(`).exec(stripped);
  if (!m) return null;
  const braceStart = stripped.indexOf('{', m.index);
  if (braceStart === -1) return null;
  let depth = 0, end = -1;
  for (let k = braceStart; k < stripped.length; k++) {
    if (stripped[k] === '{') depth++;
    else if (stripped[k] === '}') { depth--; if (depth === 0) { end = k; break; } }
  }
  if (end === -1) return null;
  return stripped.slice(braceStart, end + 1);
}

// Pure decision logic, kept separate from file I/O so it's directly
// testable with synthetic fixtures instead of real repo files (see
// tests/tools/gas-lint-webapp-auth.test.js).
//
// `files` is [{ path, stripped }, ...] — every file bound to one GAS
// project, already comment/string-stripped. Returns a list of
// { handler, file, severity: 'error'|'warn', reason }.
function evaluateWebAppAuthForProject(files) {
  const findings = [];
  const projectHasAuthPattern = files.some(f => AUTH_CALL_RE.test(f.stripped));

  for (const handlerName of ['doGet', 'doPost']) {
    const owner = files.find(f => new RegExp(`function\\s+${handlerName}\\s*\\(`).test(f.stripped));
    if (!owner) continue; // this project doesn't define this handler at all

    const body = findFunctionBody(owner.stripped, handlerName);
    const directCheck = !!(body && AUTH_CALL_RE.test(body));
    if (directCheck) continue;

    if (!projectHasAuthPattern) {
      findings.push({
        handler: handlerName, file: owner.path, severity: 'error',
        reason: 'no visible caller-identity check anywhere in the project',
      });
      continue;
    }

    if (handlerName === 'doPost') {
      findings.push({
        handler: handlerName, file: owner.path, severity: 'warn',
        reason: 'a caller-identity check exists elsewhere in the project but not in doPost() itself',
      });
    }
    // doGet with no direct check but a pattern elsewhere in the project:
    // no finding — the accepted "gate the data, not the shell" shape.
  }
  return findings;
}

function checkWebAppAuthChecks() {
  for (const [projectName, def] of Object.entries(PROJECT_MAP)) {
    if (projectName.startsWith('_')) continue;
    const files = (def.files || [])
      .filter(f => !f.endsWith('.html') && exists(f))
      .map(f => ({ path: f, stripped: stripCommentsAndStrings(readFile(f)) }));
    if (!files.length) continue;

    for (const finding of evaluateWebAppAuthForProject(files)) {
      const report = finding.severity === 'error' ? err : warn;
      if (finding.severity === 'error') {
        report('web-app-auth-check',
          `${finding.file}'s ${finding.handler}() has no visible caller-identity check anywhere ` +
          `in project "${projectName}" (no Session.getActiveUser(), *Auth*/*Verify*/*Token*/` +
          `*Secret* helper call, or e.parameter.secret comparison found in any file of this ` +
          `project). This is the exact bug class kos-personal/7_WebApp.gs's doPost() shipped ` +
          `with once (see its own FIX comment) — anyone who finds the deployment URL can call ` +
          `this handler. Add a check, or if the manifest's own access restriction ` +
          `(webapp.access in the project's appsscript.json) is the intended gate, say so in a ` +
          `comment so this doesn't look unintentional.`,
          finding.file);
      } else {
        report('web-app-auth-check',
          `${finding.file}'s doPost() has no caller-identity check in its own body, and the ` +
          `check(s) found elsewhere in project "${projectName}" aren't called from it. A POST ` +
          `handler usually performs the action or returns the data directly — unlike a doGet() ` +
          `page shell, where gating the data call instead of the shell is a normal, intentional ` +
          `pattern (see cas-ccps/13_StudentDashboard.js). Worth a look: confirm the project's ` +
          `manifest access level (webapp.access) is the intended gate here, or add a direct check.`,
          finding.file);
      }
    }
  }
}

// -----------------------------------------------------------------------
// Check M2 — every public function of a shared web app checks its caller.
//
// In Apps Script, google.script.run can call ANY top-level function whose
// name doesn't end in "_", from any page the project serves. A web app that
// runs as its owner (executeAs USER_DEPLOYING) with access wider than
// MYSELF therefore runs, as the owner, whatever public function a visitor
// names: in the Teacher Dashboard, a student could overwrite a classmate's
// parent-report record through 36's recordParentReportCopied, a function
// shared in from another file (KOS Audit Docket IV, High, 2026-10-31).
// Check M only looks at doGet/doPost; this one looks at every public
// function in every file of such a project.
//
// A function passes when its body, or a private helper it calls (up to
// three hops), calls a named owner/teacher check (OWNER_GATE_RE), or it is
// listed in webapp-public-allow.json with the reason anyone may call it.
// Session.getActiveUser() alone doesn't count: reading the caller's
// address (to stamp a row, say) is not a check.
// -----------------------------------------------------------------------
const OWNER_GATE_RE = /\b(?:_isAuthorizedTeacher_|requireScriptOwner_|requireScriptOwnerInteractive_|_lhRequireOwner_|_isAuthorizedOwner_)\s*\(/;
const PRIVATE_CALL_RE = /\b([A-Za-z_$][\w$]*_)\s*\(/g;
// A run-record wrapper (00r) hands its body, <name>Recorded_, to runRecorded_()
// uncalled, so the gate is read through that reference too.
const RECORDED_REF_RE = /\b([A-Za-z_$][\w$]*Recorded_)\b(?!\s*\()/g;
const calledNames = (b) => [...b.matchAll(PRIVATE_CALL_RE), ...b.matchAll(RECORDED_REF_RE)].map((m) => m[1]);
const WEBAPP_PUBLIC_ALLOW = require('./webapp-public-allow.json');

// Pure decision logic over stripped sources, for tests. `files` is
// [{ path, stripped, decls: [{ name, line }] }]; `allowed` maps function
// name -> reason. Returns { ungated: [{ name, file, line }], staleAllow: [name] }.
function evaluatePublicFunctionGates(files, allowed) {
  const bodies = new Map();
  for (const f of files) {
    for (const d of f.decls) {
      const body = findFunctionBody(f.stripped, d.name);
      if (body !== null && !bodies.has(d.name)) bodies.set(d.name, { file: f.path, line: d.line, body });
    }
  }
  const gated = (name) => {
    const seen = new Set();
    const walk = (names, depth) => names.some((n) => {
      if (seen.has(n) || !bodies.has(n)) return false;
      seen.add(n);
      const b = bodies.get(n).body;
      if (OWNER_GATE_RE.test(b)) return true;
      return depth < 3 && walk(calledNames(b), depth + 1);
    });
    const own = bodies.get(name).body;
    return OWNER_GATE_RE.test(own) || walk(calledNames(own), 1);
  };
  const ungated = [];
  for (const [name, x] of bodies) {
    if (name.endsWith('_') || name === 'doGet' || name === 'doPost') continue;
    if (Object.prototype.hasOwnProperty.call(allowed, name)) continue;
    if (!gated(name)) ungated.push({ name, file: x.file, line: x.line });
  }
  const staleAllow = Object.keys(allowed).filter((n) => !bodies.has(n));
  return { ungated, staleAllow };
}

function checkWebAppPublicFunctions() {
  for (const [projectName, def] of Object.entries(PROJECT_MAP)) {
    if (projectName.startsWith('_') || !def.manifest || !exists(def.manifest)) continue;
    let webapp;
    try { webapp = JSON.parse(readFile(def.manifest)).webapp; } catch (e) { continue; }
    if (!webapp || webapp.access === 'MYSELF') continue;
    const files = (def.files || [])
      .filter((f) => /\.(js|gs)$/.test(f) && exists(f))
      .map((f) => ({ path: f, stripped: stripCommentsAndStrings(readFile(f)), decls: findTopLevelDecls(f) }));
    const allowed = WEBAPP_PUBLIC_ALLOW[projectName] || {};
    const { ungated, staleAllow } = evaluatePublicFunctionGates(files, allowed);
    for (const u of ungated) {
      err('web-app-public-function',
        `${u.file}:${u.line} — ${u.name}() is public in project "${projectName}", a web app that runs as ` +
        `its owner with access "${webapp.access}", so any visitor can call it from the page through ` +
        `google.script.run, and it runs as the owner. It calls no owner or teacher check ` +
        `(requireScriptOwner_(), _isAuthorizedTeacher_(), _lhRequireOwner_()). Add one as its first line, ` +
        `rename it with a trailing "_" if nothing outside the code calls it, or, if any signed-in visitor ` +
        `may call it, list it with the reason in tools/gas-lint/webapp-public-allow.json.`,
        u.file);
    }
    for (const n of staleAllow) {
      warn('web-app-public-function',
        `tools/gas-lint/webapp-public-allow.json lists ${n}() for project "${projectName}", which no file ` +
        `of that project declares any more. Remove the entry.`,
        'tools/gas-lint/webapp-public-allow.json');
    }
  }
}

// -----------------------------------------------------------------------
// Which owner guard (an error; Resilience S3, SPRINTS_2027-01 B.4).
//
// requireScriptOwner_() lets a blank caller through, which a trigger needs
// (some run with no signed-in user) and a web-app visitor must not get.
// requireScriptOwnerInteractive_() refuses a blank caller too. A function a
// trigger could run is one named in a string in any project's .js/.gs (a
// newTrigger name, a cycle's job table, a menu item) or a simple trigger
// (onOpen and the like), or one such a function calls; it must keep the
// trigger-safe guard. Any other public function of a web app served beyond
// MYSELF that calls requireScriptOwner_() directly uses the interactive one.
// -----------------------------------------------------------------------
const SIMPLE_TRIGGERS = ['onOpen', 'onEdit', 'onInstall', 'onFormSubmit', 'onChange', 'onSelectionChange'];
const TRIGGER_SAFE_GUARD_RE = /\brequireScriptOwner_\s*\(/;
const INTERACTIVE_GUARD_RE = /\brequireScriptOwnerInteractive_\s*\(/;

// projects: [{ name, webapp: bool, files: [{ path, raw, stripped, decls }] }].
// Returns { useInteractive: [{ name, file, line }], useTriggerSafe: [...] }.
function evaluateOwnerGuardKinds(projects) {
  const triggerable = new Set();
  const byProject = projects.map((p) => {
    const bodies = new Map();
    const strings = new Set();
    for (const f of p.files) {
      for (const m of f.raw.matchAll(/["'`]([A-Za-z_$][\w$]*)["'`]/g)) strings.add(m[1]);
      for (const d of f.decls) {
        const body = findFunctionBody(f.stripped, d.name);
        if (body !== null && !bodies.has(d.name)) bodies.set(d.name, { file: f.path, line: d.line, body });
      }
    }
    const queue = [...bodies.keys()].filter((n) => strings.has(n) || SIMPLE_TRIGGERS.includes(n));
    const seen = new Set();
    while (queue.length) {
      const n = queue.pop();
      if (seen.has(n)) continue;
      seen.add(n);
      triggerable.add(n);
      for (const m of bodies.get(n).body.matchAll(/\b([A-Za-z_$][\w$]*)\s*\(/g)) if (bodies.has(m[1])) queue.push(m[1]);
    }
    return { p, bodies };
  });
  const useInteractive = [], useTriggerSafe = [], seenFn = new Set();
  for (const { p, bodies } of byProject) {
    for (const [name, x] of bodies) {
      const key = name + '|' + x.file;
      if (seenFn.has(key)) continue;
      if (triggerable.has(name) && INTERACTIVE_GUARD_RE.test(x.body)) { seenFn.add(key); useTriggerSafe.push({ name, file: x.file, line: x.line }); continue; }
      if (p.webapp && !name.endsWith('_') && !triggerable.has(name) && TRIGGER_SAFE_GUARD_RE.test(x.body)) {
        seenFn.add(key);
        useInteractive.push({ name, file: x.file, line: x.line });
      }
    }
  }
  return { useInteractive, useTriggerSafe };
}

function checkOwnerGuardKinds() {
  const projects = [];
  for (const [name, def] of Object.entries(PROJECT_MAP)) {
    if (name.startsWith('_') || !Array.isArray(def.files)) continue;
    let webapp = null;
    try { webapp = def.manifest && exists(def.manifest) ? JSON.parse(readFile(def.manifest)).webapp : null; } catch (e) { webapp = null; }
    const files = def.files.filter((f) => /\.(js|gs)$/.test(f) && exists(f)).map((f) => {
      const raw = readFile(f);
      return { path: f, raw, stripped: stripCommentsAndStrings(raw), decls: findTopLevelDecls(f) };
    });
    projects.push({ name, webapp: !!(webapp && webapp.access !== 'MYSELF'), files });
  }
  const { useInteractive, useTriggerSafe } = evaluateOwnerGuardKinds(projects);
  for (const u of useInteractive) {
    err('owner-guard-kind', `${u.file}:${u.line} — ${u.name}() is public in a web app served beyond its owner and no ` +
      `trigger runs it, but it guards with requireScriptOwner_(), which lets a blank caller through. Use ` +
      `requireScriptOwnerInteractive_(). If a trigger does run it, name it where the trigger is installed.`, u.file);
  }
  for (const u of useTriggerSafe) {
    err('owner-guard-kind', `${u.file}:${u.line} — ${u.name}() can be run by a trigger (it is named in a string, is a ` +
      `simple trigger, or one calls it), but requireScriptOwnerInteractive_() refuses the blank caller a trigger ` +
      `can have. Use requireScriptOwner_().`, u.file);
  }
}

// -----------------------------------------------------------------------
// raw-sheet-date (an error; SPRINTS_2027-01 B.10, Loud Checks A1).
//
// new Date(<cell>) reads a sheet cell as a date. Right when the cell holds a
// Date (a script, a Google Form or the sheet wrote it); wrong, silently,
// when a Studio flow or a person wrote text such as "October 20, 2026 at
// 3:29 AM EDT": NaN, read as a zero-minute wait or no date at all. Those
// are read with sheetTimestampMs_ (shared/sheet-timestamp). Every
// remaining single-argument new Date(x[...]) in a deployed file is listed
// in raw-sheet-date-allow.json with who writes the cell; a new one, or one
// more of a listed one, fails, and so does an entry that no longer matches.
// -----------------------------------------------------------------------
const RAW_SHEET_DATE_ALLOW = require('./raw-sheet-date-allow.json');

// [{ expr, line }]: each single-argument new Date(<identifier>[...]...) in
// stripped source; the argument with its spaces removed.
function findRawSheetDates(stripped) {
  const out = [];
  const re = /new Date\(/g;
  let m;
  while ((m = re.exec(stripped))) {
    let i = m.index + m[0].length, depth = 1, topComma = false;
    const start = i;
    for (; i < stripped.length && depth; i++) {
      const c = stripped[i];
      if (c === '(' || c === '[' || c === '{') depth++;
      else if (c === ')' || c === ']' || c === '}') depth--;
      else if (c === ',' && depth === 1) topComma = true;
    }
    const arg = stripped.slice(start, i - 1).replace(/\s+/g, '');
    if (topComma || !/^[A-Za-z_$][\w$]*(\[[^[\]]+\])+$/.test(arg)) continue;
    out.push({ expr: arg, line: stripped.slice(0, m.index).split('\n').length });
  }
  return out;
}

// { unlisted: [{ file, expr, line, found, allowed }], stale: [{ file, expr, found, allowed }] }.
function evaluateRawSheetDates(files, allow) {
  const unlisted = [], stale = [];
  const seenFiles = new Set();
  for (const f of files) {
    seenFiles.add(f.path);
    const listed = allow[f.path] || {};
    const byExpr = {};
    findRawSheetDates(f.stripped).forEach((h) => { (byExpr[h.expr] = byExpr[h.expr] || []).push(h.line); });
    for (const [expr, lines] of Object.entries(byExpr)) {
      const allowed = listed[expr] ? listed[expr].count : 0;
      if (lines.length > allowed) unlisted.push({ file: f.path, expr, line: lines[0], found: lines.length, allowed });
    }
    for (const [expr, e] of Object.entries(listed)) {
      const found = (byExpr[expr] || []).length;
      if (found < e.count) stale.push({ file: f.path, expr, found, allowed: e.count });
    }
  }
  for (const [file, listed] of Object.entries(allow)) {
    if (file.startsWith('_') || seenFiles.has(file)) continue;
    for (const [expr, e] of Object.entries(listed)) stale.push({ file, expr, found: 0, allowed: e.count });
  }
  return { unlisted, stale };
}

function checkRawSheetDates() {
  const paths = new Set();
  for (const [name, def] of Object.entries(PROJECT_MAP)) {
    if (name.startsWith('_')) continue;
    (def.files || []).filter((f) => /\.(js|gs)$/.test(f) && exists(f)).forEach((f) => paths.add(f));
  }
  const files = [...paths].sort().map((f) => ({ path: f, stripped: stripCommentsAndStrings(readFile(f)) }));
  const { unlisted, stale } = evaluateRawSheetDates(files, RAW_SHEET_DATE_ALLOW);
  for (const u of unlisted) {
    err('raw-sheet-date', `${u.file}:${u.line} — new Date(${u.expr}) reads a sheet cell as a date (${u.found} here, ` +
      `${u.allowed} listed). If a Studio flow or a person writes that cell, read it with sheetTimestampMs_(); if a ` +
      `script or a form writes it (a Date), list it in tools/gas-lint/raw-sheet-date-allow.json with who writes it.`, u.file);
  }
  for (const s of stale) {
    err('raw-sheet-date', `tools/gas-lint/raw-sheet-date-allow.json lists new Date(${s.expr}) ${s.allowed} time(s) in ` +
      `${s.file}, which has ${s.found}: lower or remove the entry.`, 'tools/gas-lint/raw-sheet-date-allow.json');
  }
}

// -----------------------------------------------------------------------
// outbound-host (an error; SPRINTS_2027-02 9.1).
//
// Every UrlFetchApp.fetch in a deployed file goes to a host listed in
// outbound-hosts-allow.json for that file, with why it carries no student
// text to a model outside the district's Workspace. A literal URL is listed
// by its host; a URL built at run time can't be read here, so it is listed
// by the argument as written, with the host it reaches. An unlisted call
// fails with its line, and so does an entry with no reason or no call left.
// -----------------------------------------------------------------------
const OUTBOUND_HOSTS_ALLOW_PATH = 'tools/gas-lint/outbound-hosts-allow.json';
const OUTBOUND_HOSTS_ALLOW = require('./outbound-hosts-allow.json');

// [{ line, expr, host }]: each UrlFetchApp.fetch/fetchAll call in `src`, its
// first argument as written (spaces collapsed), and its host when the
// argument starts with a literal URL (null when it is computed).
function findOutboundFetches(src) {
  const stripped = stripCommentsAndStrings(src);
  const out = [];
  const re = /\bUrlFetchApp\.fetch(All)?\s*\(/g;
  let m;
  while ((m = re.exec(stripped))) {
    let i = m.index + m[0].length, depth = 1;
    const start = i;
    for (; i < stripped.length; i++) {
      const c = stripped[i];
      if (c === '(' || c === '[' || c === '{') depth++;
      else if (c === ')' || c === ']' || c === '}') { depth--; if (!depth) break; }
      else if (c === ',' && depth === 1) break;
    }
    const expr = src.slice(start, i).trim().replace(/\s+/g, ' ');
    const lit = m[1] ? null : /^(['"`])https?:\/\/([A-Za-z0-9.-]+)(?=[\/'"`?#:]|$)/.exec(expr);
    out.push({ line: stripped.slice(0, m.index).split('\n').length, expr, host: lit ? lit[2].toLowerCase() : null });
  }
  return out;
}

// { unlisted: [{ file, line, expr, host }], stale: [{ file, key }], noReason: [{ file, key }] }.
// allow: { file: { <host, or the computed argument>: { why, host? } } }.
function evaluateOutboundFetches(files, allow) {
  const unlisted = [], stale = [], noReason = [];
  const used = new Set();
  for (const f of files) {
    const listed = allow[f.path] || {};
    for (const call of findOutboundFetches(f.src)) {
      const key = call.host || call.expr;
      if (listed[key]) used.add(f.path + '\u0000' + key);
      else unlisted.push(Object.assign({ file: f.path }, call));
    }
  }
  for (const [file, listed] of Object.entries(allow)) {
    if (file.startsWith('_')) continue;
    for (const [key, e] of Object.entries(listed)) {
      if (!e || !String(e.why || '').trim()) noReason.push({ file, key });
      if (!used.has(file + '\u0000' + key)) stale.push({ file, key });
    }
  }
  return { unlisted, stale, noReason };
}

function checkOutboundHosts() {
  const paths = new Set();
  for (const [name, def] of Object.entries(PROJECT_MAP)) {
    if (name.startsWith('_')) continue;
    (def.files || []).filter((f) => /\.(js|gs)$/.test(f) && exists(f)).forEach((f) => paths.add(f));
  }
  const files = [...paths].sort().map((f) => ({ path: f, src: readFile(f) }));
  const { unlisted, stale, noReason } = evaluateOutboundFetches(files, OUTBOUND_HOSTS_ALLOW);
  for (const u of unlisted) {
    err('outbound-host', `${u.file}:${u.line} — UrlFetchApp reaches ` + (u.host ? `${u.host}, which is not listed for this file`
      : `a URL built at run time (${u.expr}), which can't be checked here`) + `. List it in ${OUTBOUND_HOSTS_ALLOW_PATH} ` +
      `with the host and why it carries no student text, or don't call out.`, u.file);
  }
  for (const n of noReason) err('outbound-host', `${OUTBOUND_HOSTS_ALLOW_PATH}: ${n.file} "${n.key}" has no reason.`, OUTBOUND_HOSTS_ALLOW_PATH);
  for (const s of stale) err('outbound-host', `${OUTBOUND_HOSTS_ALLOW_PATH} lists "${s.key}" for ${s.file}, which no longer calls it: remove the entry.`, OUTBOUND_HOSTS_ALLOW_PATH);
}

// -----------------------------------------------------------------------
// run-record — every check/report/preview is recorded (an error).
//
// In a project tools/run-record/run-record.json records, each top-level
// public check*, report* or preview* function is the one-line wrapper
// tools/run-record/wrap.js writes, so its log lands in the month's run
// results Doc (shared/run-record). `except` names the functions left out, and
// `not_recorded` every project left out, each with why.
// The fix for a finding is `node tools/run-record/wrap.js`.
// -----------------------------------------------------------------------
const RUN_RECORD_PATH = 'tools/run-record/run-record.json';

// files: [{ path, src }]. Returns { unrecorded: [{ file, line, name }], staleExcept: [name] }.
function evaluateRunRecord(files, except) {
  const { HEADER, WRAPPED } = require('../run-record/wrap.js');
  const unrecorded = [];
  const seen = new Set();
  for (const f of files) {
    f.src.split('\n').forEach((text, i) => {
      const w = WRAPPED.exec(text);
      if (w) { seen.add(w[1]); return; }
      const m = HEADER.exec(text);
      if (!m) return;
      seen.add(m[1]);
      if (!Object.prototype.hasOwnProperty.call(except, m[1])) unrecorded.push({ file: f.path, line: i + 1, name: m[1] });
    });
  }
  const staleExcept = Object.keys(except).filter((n) => !n.startsWith('_') && !seen.has(n));
  return { unrecorded, staleExcept };
}

function checkRunRecord() {
  let config;
  try { config = JSON.parse(readFile(RUN_RECORD_PATH)); } catch (e) {
    err('run-record', `${RUN_RECORD_PATH} can't be read: ${e.message}`, RUN_RECORD_PATH);
    return;
  }
  const except = config.except || {};
  for (const [name, why] of Object.entries(except)) {
    if (!String(why || '').trim()) err('run-record', `${RUN_RECORD_PATH}: "${name}" is excepted with no reason.`, RUN_RECORD_PATH);
  }
  const paths = new Set();
  const notRecorded = config.not_recorded || {};
  for (const [p, recorder] of Object.entries(config.projects || {})) {
    const def = PROJECT_MAP[p];
    if (!def) { err('run-record', `${RUN_RECORD_PATH} lists project "${p}", which project-map.json doesn't have.`, RUN_RECORD_PATH); continue; }
    if ((def.files || []).indexOf(recorder) === -1) {
      err('run-record', `Project "${p}" is recorded but doesn't include ${recorder}: add it to its files in project-map.json.`, RUN_RECORD_PATH);
    }
    (def.files || []).filter((f) => /\.(js|gs)$/.test(f) && exists(f)).forEach((f) => paths.add(f));
  }
  for (const p of Object.keys(PROJECT_MAP)) {
    if (p.startsWith('_') || config.projects[p]) continue;
    if (!String(notRecorded[p] || '').trim()) {
      err('run-record', `Project "${p}" neither records its runs nor is named, with why, under "not_recorded" in ${RUN_RECORD_PATH}.`, RUN_RECORD_PATH);
    }
  }
  for (const p of Object.keys(notRecorded)) {
    if (!PROJECT_MAP[p] || config.projects[p]) err('run-record', `${RUN_RECORD_PATH}: "${p}" under "not_recorded" is ${PROJECT_MAP[p] ? 'recorded' : 'no project'}: remove it.`, RUN_RECORD_PATH);
  }
  const files = [...paths].sort().map((f) => ({ path: f, src: readFile(f) }));
  const { unrecorded, staleExcept } = evaluateRunRecord(files, except);
  for (const u of unrecorded) {
    err('run-record', `${u.file}:${u.line} — ${u.name}() is a check, report or preview in a recorded project, ` +
      `but its log doesn't reach the run results Doc. Run \`node tools/run-record/wrap.js\`, or list it under ` +
      `"except" in ${RUN_RECORD_PATH} with why.`, u.file);
  }
  for (const n of staleExcept) {
    err('run-record', `${RUN_RECORD_PATH} excepts ${n}(), which no recorded project declares: remove the entry.`, RUN_RECORD_PATH);
  }
}

// -----------------------------------------------------------------------
// Check N — bounded-loop convention (an error).
//
// A `while (x.hasNext())` loop over a Drive/Docs/Sheets iterator
// (DriveApp.getFiles(), .getFilesByName(), .searchFiles(), a folder's
// .getFiles(), etc.) has no built-in size limit — it runs until the
// resource is exhausted, however large that turns out to be. Apps Script
// has a hard 6-minute execution ceiling, so a big-enough folder times out
// mid-loop with no partial-progress signal, and there is no checkpoint to
// point at, just "it didn't finish." Every such loop needs a cap and a
// pacing (elapsed-time) check: cas-ccps uses per-function MAX_* settings,
// kos-personal CFG.DRIVE_LOOP_MAX_ITEMS and CFG.DRIVE_LOOP_MAX_MS.
//
// "References a cap" is read loosely on purpose (a `break`, or any
// identifier whose name contains MAX/LIMIT/CAP) — this can't prove the cap
// is actually wired to loop termination, only that something cap-shaped is
// present in the loop body. Same looseness for "references pacing"
// (Utilities.sleep(...), a *pacing*/*throttle*/*sleep*-named call, or an
// elapsed-time comparison against Date.now()/new Date()). False negatives
// (a real cap this regex doesn't recognize) are the safer failure mode for
// a warning-level check than false positives on code that already does the
// right thing under a naming style this didn't anticipate.
const HASNEXT_WHILE_RE = /while\s*\(\s*([A-Za-z_$][\w$]*)\s*\.\s*hasNext\s*\(\s*\)\s*\)/g;
// `\b[\w$]*(?:MAX|...)[\w$]*\b`, NOT `[A-Za-z_$][\w$]*(?:MAX|...)...` — the
// latter looks stricter but silently can never match an identifier where
// MAX/LIMIT/CAP is the very first thing in the name (e.g. `MAX_FILES`):
// the mandatory single leading character consumes the identifier's own
// first letter, so "MAX" is no longer there to find in what's left.
const LOOP_CAP_RE = /\bbreak\b|\b[\w$]*(?:MAX|LIMIT|CAP)[\w$]*\b/i;
const LOOP_PACING_RE = /Utilities\s*\.\s*sleep\s*\(|\b[\w$]*(?:pacing|throttle|sleep)[\w$]*\s*\(|(?:Date\s*\.\s*now\s*\(\s*\)|new\s+Date\s*\(\s*\)(?:\s*\.\s*getTime\s*\(\s*\))?)\s*-\s*[A-Za-z_$]/i;

// Brace-matches a `while (...) { ... }` body, or — for the braceless
// `while (x.hasNext()) doThing();` shape used a few places in this repo —
// the single statement up to its terminating top-level `;`. `afterCond` is
// the index right after the while condition's closing `)`.
function extractWhileLoopBody(stripped, afterCond) {
  let i = afterCond;
  while (i < stripped.length && /\s/.test(stripped[i])) i++;
  if (stripped[i] === '{') {
    let depth = 0, end = -1;
    for (let k = i; k < stripped.length; k++) {
      if (stripped[k] === '{') depth++;
      else if (stripped[k] === '}') { depth--; if (depth === 0) { end = k; break; } }
    }
    return end === -1 ? null : stripped.slice(i, end + 1);
  }
  let depth = 0, end = -1;
  for (let k = i; k < stripped.length; k++) {
    const c = stripped[k];
    if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (c === ';' && depth <= 0) { end = k; break; }
  }
  return end === -1 ? null : stripped.slice(i, end + 1);
}

function checkBoundedLoopConvention() {
  const seenFiles = new Set();
  for (const [projectName, def] of Object.entries(PROJECT_MAP)) {
    if (projectName.startsWith('_')) continue;
    for (const relPath of def.files || []) {
      if (relPath.endsWith('.html') || seenFiles.has(relPath) || !exists(relPath)) continue;
      seenFiles.add(relPath);

      const stripped = stripCommentsAndStrings(readFile(relPath));
      HASNEXT_WHILE_RE.lastIndex = 0;
      let m;
      while ((m = HASNEXT_WHILE_RE.exec(stripped))) {
        const body = extractWhileLoopBody(stripped, HASNEXT_WHILE_RE.lastIndex);
        if (!body) continue;
        const hasCap = LOOP_CAP_RE.test(body);
        const hasPacing = LOOP_PACING_RE.test(body);
        if (hasCap && hasPacing) continue;

        const missing = [];
        if (!hasCap) missing.push('a cap constant (a break, or a MAX_*/LIMIT_*/CAP_*-named reference)');
        if (!hasPacing) missing.push('a pacing call (Utilities.sleep(...), or an elapsed-time budget check)');
        err('bounded-loop-convention',
          `${relPath}:${lineAt(stripped, m.index)} — a \`while (${m[1]}.hasNext())\` loop over ` +
          `what looks like a Drive/Docs/Sheets iterator doesn't reference ${missing.join(' or ')}` +
          `. Apps Script has a hard 6-minute execution ceiling, and an unbounded loop over a ` +
          `growing external resource times out mid-loop with no partial-progress signal. Stop ` +
          `the loop at a count and an elapsed time (kos-personal: CFG.DRIVE_LOOP_MAX_ITEMS / ` +
          `CFG.DRIVE_LOOP_MAX_MS) and log where it stopped.`,
          relPath);
      }
    }
  }
}

// -----------------------------------------------------------------------
// Check O — no `typeof fn === "function"` guard for a function the file's
// own projects already declare (rule 12, meta/FLOW_DOCTRINE.md).
//
// The guard hides a missing file: a test sandbox that forgot to load it, or
// a project-map change that dropped it, makes the call silently skip
// instead of failing. It belongs only where some project that holds the
// file lacks the function (31's calls into 55, which the Teacher Dashboard
// doesn't load). Error-level: every such guard was removed on 2026-10-23.
// -----------------------------------------------------------------------
function findSameProjectTypeofGuards(projectMap) {
  const holders = new Map(); // relPath -> [project names]
  const declsByProject = new Map();
  for (const [projectName, def] of Object.entries(projectMap)) {
    if (projectName.startsWith('_') || !def || !Array.isArray(def.files)) continue;
    const declared = new Set();
    for (const relPath of def.files) {
      if (relPath.endsWith('.html') || !exists(relPath)) continue;
      for (const d of findTopLevelDecls(relPath)) declared.add(d.name);
      if (!holders.has(relPath)) holders.set(relPath, []);
      holders.get(relPath).push(projectName);
    }
    declsByProject.set(projectName, declared);
  }
  const out = [];
  for (const [relPath, projects] of holders) {
    const raw = readFile(relPath);
    const re = /typeof\s+([A-Za-z_$][\w$]*)\s*===?\s*["']function["']/g;
    let m;
    while ((m = re.exec(raw))) {
      const name = m[1];
      // A guard inside a string literal (21's generated installer code) is
      // not code in this file.
      const lineStart = raw.lastIndexOf('\n', m.index) + 1;
      const before = raw.slice(lineStart, m.index);
      if (/^\s*(["'`]|\/\/|\*)/.test(before)) continue;
      if (projects.every(p => declsByProject.get(p).has(name))) {
        out.push({ relPath, line: lineAt(raw, m.index), name, projects });
      }
    }
  }
  return out;
}

function checkSameProjectTypeofGuards() {
  for (const g of findSameProjectTypeofGuards(PROJECT_MAP)) {
    err('typeof-guard-same-project',
      `${g.relPath}:${g.line} guards ${g.name}() with typeof, but every project that holds this file (${g.projects.join(', ')}) declares it. Call it directly: the guard turns a missing file into a silent skip (rule 12). If a test fails without it, load the declaring file in that test's sandbox.`,
      g.relPath);
  }
}

// -----------------------------------------------------------------------
// Reusable primitives
//
// stripCommentsAndStrings() is the piece other tools most need and most
// easily get wrong: a naive version that handles quotes but not regex
// literals desyncs on the first `/IDENTITY_KEY\s*[:=]\s*['"].+['"]/` it
// meets and silently mis-parses the entire rest of the file. Exporting it
// keeps one implementation rather than several that drift.
//
// Guarded on require.main so that `require()`ing this file gives you the
// helpers without running the checks or calling process.exit().
// -----------------------------------------------------------------------
// -----------------------------------------------------------------------
// Check: comments that name a file no longer in the repo (2026-11-21,
// structure audit 4.8). A header that says "see 16_..._ADDENDUM.js" or
// "the plan in STUDENT_WORK_PLAN_2026-10.md" sends a reader to a file that
// was folded in, archived or never committed. Many such lines are history
// on purpose ("folded in from X"), so this is ONE summary warning with the
// count, not a warning per line; `--stale-refs` lists every one, each
// marked archived (still in archive/) or gone.
// -----------------------------------------------------------------------
const STALE_REF_FILES_RE = /^(cas-ccps\/scripts\/[^/]+\.js|kos-personal\/[^/]+\.gs|leader-hub\/[^/]+\.gs|leader-hub\/src\/[^/]+\.js)$/;
const STALE_REF_NAME_RE = /\b([A-Za-z0-9][\w.-]*\.(?:js|gs|html|md|json))\b/g;
// Product names and the like that look like files.
const STALE_REF_NOT_FILES = new Set(['Node.js', 'smart_drop_zone.gs' /* an example file name in data, not a repo file */,
  'Vector_Router.gs' /* quoted inside a status string the code writes */]);
// A line that says the file is history (merged from it, replaced it, it was
// deleted) is a record, not a pointer: it doesn't send a reader there for
// anything current (structure audit 4.8).
const STALE_REF_HISTORY_RE = /\b(?:from [\w.-]+\.(?:gs|js)\b|ported from|merged from|folded (?:in|into)|replaces|replaced|deleted|removed|archived|superseded|is gone|are gone|gone with|retired|formerly|used to|was the|were the)\b/i;

// [{ file, line, name, archived }] for every file name a comment line names
// that no live file has. liveNames/archivedNames: Sets of base names.
// trackedPaths (optional): a comment that writes the file's path, such as
// archive/2026-27-Q1/meta/X.md, and that path is tracked, points at the
// right place and is not stale (structure audit 4.8).
function findStaleFileRefs(sources, liveNames, archivedNames, trackedPaths) {
  const out = [];
  sources.forEach(({ file, text }) => {
    const lines = text.split('\n');
    lines.forEach((l, i) => {
      const c = l.indexOf('//');
      const comment = c >= 0 ? l.slice(c) : (/^\s*\*/.test(l) ? l : '');
      if (!comment) return;
      let m;
      STALE_REF_NAME_RE.lastIndex = 0;
      while ((m = STALE_REF_NAME_RE.exec(comment)) !== null) {
        const name = m[1];
        if (liveNames.has(name) || STALE_REF_NOT_FILES.has(name)) continue;
        // ...or one of the two lines above it opens that sentence ("Replaces: PART 12
        // from\n//   KOS_MASTER_v3_1.gs").
        if (STALE_REF_HISTORY_RE.test(comment) || STALE_REF_HISTORY_RE.test(lines.slice(Math.max(0, i - 2), i).join(' '))) continue;
        // The tail of a name wrapped across lines or elided ("11-...html",
        // "student-leader-\n// hub.html"): a hyphen right before it.
        if (comment[m.index - 1] === '-' || name.includes('...')) continue;
        if (comment.slice(0, m.index).replace(/^\s*(?:\/\/|\*)\s*/, '') === '' && i > 0 && /-\s*$/.test(lines[i - 1])) continue;
        const written = (comment.slice(0, m.index).match(/[\w.\/-]*$/) || [''])[0] + name;
        if (trackedPaths && written.includes('/') && trackedPaths.has(written.replace(/^\.?\//, ''))) continue;
        out.push({ file, line: i + 1, name, archived: archivedNames.has(name) });
      }
    });
  });
  return out;
}

// -----------------------------------------------------------------------
// Second copy (2026-11-21, CLAUDE.md "Keeping debt down"): a function body of
// SECOND_COPY_MIN_LINES or more, identical (comments and whitespace aside) in
// two files of one system, is an error. The second copy moves to one place:
// 00 (cas-ccps), tools/lib/, or shared/ with a sync. A pair that must stay is
// named in second-copy-allow.json with why; an entry nothing matches is an
// error too. Across systems the sync recipe (tools/flow-harness-sync) and its
// own tests hold copies equal, so they aren't compared here.
// -----------------------------------------------------------------------
const SECOND_COPY_MIN_LINES = 5;
const SECOND_COPY_ALLOW_PATH = 'tools/gas-lint/second-copy-allow.json';

// sources: [{ file, code }] of one system. Returns [[{file, name, lines}, ...]]
// for each body found in two or more files. Pure; tested.
function findSecondCopies(sources) {
  const decls = require('../lib/declarations.js');
  const seen = new Map();
  for (const { file, code } of sources) {
    let ds;
    try { ds = decls.listDeclarations(code); } catch (e) { continue; }
    for (const d of ds) {
      if (d.kind !== 'function') continue;
      const text = code.slice(d.start, d.end);
      const body = text.slice(text.indexOf('{'));
      const lines = body.split('\n').length;
      if (lines < SECOND_COPY_MIN_LINES) continue;
      const key = stripCommentsAndStrings(body, { keepStrings: true }).replace(/\s+/g, ' ').trim();
      if (!seen.has(key)) seen.set(key, []);
      seen.get(key).push({ file, name: d.name, lines });
    }
  }
  return [...seen.values()].filter((g) => new Set(g.map((x) => x.file)).size > 1);
}

function checkSecondCopy() {
  let allow = { allow: [] };
  try { allow = JSON.parse(readFile(SECOND_COPY_ALLOW_PATH)); } catch (e) { /* no exceptions */ }
  const allowed = (allow.allow || []).map((a) => ({ set: new Set(a.copies), used: false, copies: a.copies }));
  const decls = require('../lib/declarations.js');
  const bySystem = {};
  for (const [name, def] of Object.entries(PROJECT_MAP)) {
    if (name.startsWith('_')) continue;
    const sys = name.split(':')[0];
    if (!bySystem[sys]) bySystem[sys] = new Set();
    (def.files || []).concat(def.html || []).forEach((f) => bySystem[sys].add(f));
  }
  for (const [sys, files] of Object.entries(bySystem)) {
    const sources = [...files].filter(exists).map((f) => {
      const raw = readFile(f);
      return { file: f, code: f.endsWith('.html') ? decls.scriptText(raw, f) : raw };
    });
    for (const group of findSecondCopies(sources)) {
      const ids = group.map((x) => x.file.split('/').pop() + ':' + x.name);
      const ok = allowed.find((a) => ids.every((id) => a.set.has(id)));
      if (ok) { ok.used = true; continue; }
      err('second-copy',
        `${sys}: the same ${group[0].lines}-line function body is in ${ids.join(' and ')}. ` +
        `The second copy moves to one place (00, tools/lib/, or shared/ with a sync; CLAUDE.md, "Keeping debt down"), ` +
        `or, if it must stay, name the pair in ${SECOND_COPY_ALLOW_PATH} with why.`, group[1].file);
    }
  }
  allowed.filter((a) => !a.used).forEach((a) => err('second-copy-stale-allow',
    `${SECOND_COPY_ALLOW_PATH} allows ${a.copies.join(' and ')}, which are no longer identical copies: remove the entry.`,
    SECOND_COPY_ALLOW_PATH));
}

// -----------------------------------------------------------------------
// Size budgets (2026-11-21, CLAUDE.md "Keeping debt down"): files grow where
// adding is easiest (63% of the Teacher Dashboard was one string). A ratchet,
// not a wall: a hand-edited deployed source file over budget.file lines, a
// string or template literal over budget.literal lines, or a README over
// budget.readme lines is an error unless size-budgets.json lists it, with its
// size and why; a listed one may not grow past that size, and once it is back
// under budget its entry must go. Generated files ("GENERATED by tools/" in
// the header, the LeaderHub page built from leader-hub/src/) are skipped; the
// LeaderHub fragments are measured instead.
// -----------------------------------------------------------------------
const SIZE_BUDGETS_PATH = 'tools/gas-lint/size-budgets.json';

// The longest string or template literal in `code`, in lines. Pure; tested.
function longestLiteralLines(code) {
  const { tokenize } = require('../leaderhub-build/js-lexer.js');
  let max = 0;
  try {
    for (const t of tokenize(code)) {
      if (t.type === 'template' || t.type === 'string') max = Math.max(max, t.text.split('\n').length);
    }
  } catch (e) { return 0; }
  return max;
}

// [{ key, kind, lines, budget }] for everything over budget. `files`: [{ path,
// text }]. Pure; tested.
function sizeOverages(files, budgets) {
  const decls = require('../lib/declarations.js');
  const out = [];
  for (const { path: p, text } of files) {
    const lines = text.split('\n').length;
    if (/(^|\/)README\.md$/.test(p)) {
      if (lines > budgets.readme) out.push({ key: p, kind: 'readme', lines, budget: budgets.readme });
      continue;
    }
    if (lines > budgets.file) out.push({ key: p, kind: 'file', lines, budget: budgets.file });
    if (/leader-hub\/src\//.test(p)) continue; // fragments: a page split mid-script, not lexed alone
    const code = p.endsWith('.html') ? decls.scriptText(text, p) : text;
    const lit = longestLiteralLines(code);
    if (lit > budgets.literal) out.push({ key: p + '#literal', kind: 'literal', lines: lit, budget: budgets.literal });
  }
  return out;
}

// The files the size budgets measure: [{ path, text }]. Hand-edited deployed
// sources, the LeaderHub fragments and the READMEs outside archive/.
function sizeBudgetFiles() {
  const isGenerated = isGeneratedSource;
  let built = [];
  try { built = [JSON.parse(readFile('tools/leaderhub-build/manifest.json')).output]; } catch (e) { built = []; }
  const paths = new Set();
  for (const [name, def] of Object.entries(PROJECT_MAP)) {
    if (name.startsWith('_')) continue;
    (def.files || []).concat(def.html || []).forEach((f) => paths.add(f));
  }
  let tracked = [];
  // Without git the folder is walked (R5): the READMEs and LeaderHub sources
  // still count, so their budget entries never read as stale.
  try { tracked = require('../lib/repo.js').repoFiles(); } catch (e) { tracked = []; }
  tracked.filter((f) => /^leader-hub\/src\/.*\.html$/.test(f) || (/(^|\/)README\.md$/.test(f) && !f.startsWith('archive/'))).forEach((f) => paths.add(f));
  return [...paths].filter((f) => exists(f) && !built.includes(f)).map((f) => ({ path: f, text: readFile(f) }))
    .filter((f) => !isGenerated(f.text));
}

function checkSizeBudgets() {
  let cfg;
  try { cfg = JSON.parse(readFile(SIZE_BUDGETS_PATH)); } catch (e) { return; }
  const over = sizeOverages(sizeBudgetFiles(), cfg.budgets);
  const listed = cfg.over || {};
  const seen = new Set();
  for (const o of over) {
    seen.add(o.key);
    const entry = listed[o.key];
    const what = o.kind === 'literal' ? 'its longest string literal is ' + o.lines + ' lines' : o.lines + ' lines';
    if (!entry) {
      err('size-budget', `${o.key.replace('#literal', '')}: ${what}, over the ${o.kind} budget of ${o.budget}. ` +
        `Split it (CLAUDE.md, "Keeping debt down"), or, if it must be this size, list it in ${SIZE_BUDGETS_PATH} with why.`, o.key.replace('#literal', ''));
    } else if (o.lines > entry.lines) {
      err('size-budget-grew', `${o.key.replace('#literal', '')}: ${what}, past its recorded ${entry.lines} in ${SIZE_BUDGETS_PATH}. ` +
        `A file over budget may not grow: move what you added (or something else) out first.`, o.key.replace('#literal', ''));
    } else if (o.lines < entry.lines) {
      warn('size-budget-shrank', `${o.key.replace('#literal', '')}: ${what}, under its recorded ${entry.lines}: lower the entry in ${SIZE_BUDGETS_PATH} to ${o.lines}, so it can't grow back.`, SIZE_BUDGETS_PATH);
    }
  }
  Object.keys(listed).filter((k) => !k.startsWith('_') && !seen.has(k)).forEach((k) => err('size-budget-stale',
    `${SIZE_BUDGETS_PATH} lists ${k}, which is now within budget (or gone): remove the entry.`, SIZE_BUDGETS_PATH));
}

// -----------------------------------------------------------------------
// Unused file (2026-11-21, CLAUDE.md "Keeping debt down": retiring is
// deleting). A deployed .js/.gs file nothing uses is an error: no top-level
// declaration at all, or none that another file of its project (pages
// included, strings counted, so a trigger's handler name is a use) names, and
// no public function, which the operator can run from the editor. First run:
// 17_MasterStudentTemplate.js, comments only, removed. Matching header words
// ("retired", "superseded") was measured first and rejected: 18 files say
// them, nearly all about history.
// -----------------------------------------------------------------------

// [{ file, reason }] for the unused .js/.gs files among `sources` ([{ file,
// code }] of one project, .html pages' scripts included). Pure; tested.
function findUnusedFiles(sources) {
  const decls = require('../lib/declarations.js');
  const out = [];
  const stripped = sources.map((s) => stripCommentsAndStrings(s.code, { keepStrings: true }));
  sources.forEach(({ file, code }, i) => {
    if (file.endsWith('.html')) return;
    let ds;
    try { ds = decls.listDeclarations(code); } catch (e) { return; }
    const top = ds.filter((d) => !ds.some((o) => o !== d && o.start < d.start && o.end >= d.end));
    if (!top.length) { out.push({ file, reason: 'declares nothing' }); return; }
    const others = stripped.filter((_, j) => j !== i).join('\n');
    const used = top.some((d) => (d.kind === 'function' && !/_$/.test(d.name)) ||
      new RegExp('(?<![\\w$])' + d.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\w$])').test(others));
    if (!used) out.push({ file, reason: 'nothing in its project uses ' + top.map((d) => d.name).join(', ') });
  });
  return out;
}

function checkUnusedFiles() {
  const decls = require('../lib/declarations.js');
  for (const [name, def] of Object.entries(PROJECT_MAP)) {
    if (name.startsWith('_')) continue;
    const sources = (def.files || []).concat(def.html || []).filter(exists).map((f) => {
      const raw = readFile(f);
      return { file: f, code: f.endsWith('.html') ? decls.scriptText(raw, f) : raw };
    });
    for (const u of findUnusedFiles(sources)) {
      err('unused-file', `${name}: ${u.file} ${u.reason}, and has no public function to run from the editor. ` +
        `Retiring is deleting (CLAUDE.md, "Keeping debt down"): remove it from the project, keeping what is still true ` +
        `in a live file's header or HISTORY.md.`, u.file);
    }
  }
}

// Apps Script names a project's files without their extension, so a .js and
// a .html with one name can't both be pushed ("A file with this name already
// exists in the current project": 80b's page, 2026-11-30, which stopped the
// Teacher Dashboard's push). [{ name, files }] per clash.
function findSameNames(files) {
  const by = {};
  files.forEach((f) => {
    const name = path.basename(f).replace(/\.(js|gs|html|json|csv)$/, '');
    (by[name] = by[name] || []).push(f);
  });
  return Object.keys(by).filter((n) => by[n].length > 1).map((n) => ({ name: n, files: by[n] }));
}

function checkSameNames() {
  for (const [name, def] of Object.entries(PROJECT_MAP)) {
    if (name.startsWith('_')) continue;
    for (const c of findSameNames((def.files || []).concat(def.html || [], def.data || []))) {
      err('same-name', `${name}: ${c.files.join(' and ')} have the same name in Apps Script (${c.name}), which ` +
        `names a file without its extension, so the push fails. Rename one.`, c.files[1]);
    }
  }
}

// Every deployed .js/.gs file parses as a script, as Apps Script's V8 runtime
// will parse it: [{ file, line, message }] for each that doesn't. Pages
// (.html) are left to the tests that render them: their scripts hold
// <?!= ?> scriptlets until rendered.
function findSyntaxErrors(sources) {
  const vm = require('vm');
  const out = [];
  sources.forEach(({ file, code }) => {
    try {
      new vm.Script(code, { filename: file });
    } catch (e) {
      const m = new RegExp(file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ':(\\d+)').exec(String(e.stack));
      out.push({ file, line: m ? Number(m[1]) : 0, message: e.message });
    }
  });
  return out;
}

function checkSyntax() {
  const seen = new Set();
  const sources = [];
  for (const [name, def] of Object.entries(PROJECT_MAP)) {
    if (name.startsWith('_')) continue;
    (def.files || []).filter((f) => /\.(js|gs)$/.test(f) && exists(f) && !seen.has(f)).forEach((f) => {
      seen.add(f);
      sources.push({ file: f, code: readFile(f) });
    });
  }
  for (const s of findSyntaxErrors(sources)) {
    err('syntax', `${s.file}:${s.line}: ${s.message}. The file doesn't parse, so its whole project would fail to load ` +
      `in Apps Script.`, s.file);
  }
}

// True when a file's header says a tool writes it ("GENERATED by tools/…"
// or "GENERATED FILE"): its text is the generator's, so the size budget and
// the stale-reference scan judge the source instead. Pure.
function isGeneratedSource(text) {
  return /^\s*(?:\/\/|\*|<!--)\s*(?:GENERATED|Generated) (?:by tools\/|FILE\b)/m.test(text.split('\n').slice(0, 40).join('\n'));
}

function checkStaleFileRefs() {
  let tracked = [];
  const repo = require('../lib/repo.js');
  if (!repo.hasGit()) {
    // Archived names come from what git tracks; a walk would count untracked files.
    if (!repo.skipped('gas-lint stale file references')) err('stale-refs', 'a skip in CI is an error: ' + repo.NO_GIT_REASON);
    return;
  }
  tracked = repo.trackedFiles();
  const base = (f) => f.split('/').pop();
  const liveNames = new Set(tracked.filter((f) => !f.startsWith('archive/')).map(base));
  const archivedNames = new Set(tracked.filter((f) => f.startsWith('archive/')).map(base));
  const sources = tracked.filter((f) => STALE_REF_FILES_RE.test(f) && exists(f)).map((f) => ({ file: f, text: readFile(f) }))
    .filter((f) => !isGeneratedSource(f.text));
  const refs = findStaleFileRefs(sources, liveNames, archivedNames, new Set(tracked));
  if (process.argv.includes('--stale-refs')) {
    refs.forEach((r) => console.log(r.file + ':' + r.line + '  ' + r.name + (r.archived ? '  (archived)' : '  (gone)')));
    console.log(refs.length + ' comment reference(s) to ' + new Set(refs.map((r) => r.name)).size + ' file(s) no longer in the repo.');
    process.exit(0);
  }
  if (!refs.length) return;
  const names = new Set(refs.map((r) => r.name));
  warn('stale-file-ref', refs.length + ' comment line(s) name ' + names.size + ' file(s) no longer in the repo (' +
    refs.filter((r) => r.archived).length + ' archived, the rest gone), e.g. ' + refs[0].name + ' at ' + refs[0].file + ':' + refs[0].line +
    '. Where a header sends a reader there for something current, point it at the live file or drop it; history belongs in HISTORY.md. ' +
    '`node tools/gas-lint/check.js --stale-refs` lists every one.');
}

module.exports = {
  evaluateRunRecord,
  findSyntaxErrors,
  sizeBudgetFiles,
  SIZE_BUDGETS_PATH,
  findUnusedFiles,
  findSameNames,
  sizeOverages,
  longestLiteralLines,
  findSecondCopies,
  stripCommentsAndStrings,
  flowCheckNameProblem,
  parseColumnMap,
  columnMapLabel,
  FLOW_ROLE_QUESTIONS,
  FIXTURE_CONSUMER_ROLES,
  findSandboxLoads,
  findDeclRefs,
  findScopeGaps,
  projectForBasenames,
  listTestFiles,
  isToolTest,
  findGoogleScriptRunCalls,
  findGcpSurfaces,
  GCP_PATTERNS,
  GCP_STATUSES,
  findTopLevelDecls,
  findAnyDepthDeclNames,
  findUnmappedFiles,
  listDeployableSourceFiles,
  lineAt,
  ALLOWLIST,
  DECL_RE,
  AUTH_CALL_RE,
  findFunctionBody,
  evaluateWebAppAuthForProject,
  evaluatePublicFunctionGates,
  evaluateOwnerGuardKinds,
  findRawSheetDates,
  evaluateRawSheetDates,
  findOutboundFetches,
  evaluateOutboundFetches,
  OWNER_GATE_RE,
  findMissingOAuthScopes,
  findUnusedOAuthScopes,
  HASNEXT_WHILE_RE,
  LOOP_CAP_RE,
  LOOP_PACING_RE,
  extractWhileLoopBody,
  findSameProjectTypeofGuards,
  fileParamNames,
  typeofGuardedNames,
  findStaleFileRefs,
};

if (require.main !== module) return;

// -----------------------------------------------------------------------
// Run everything
// -----------------------------------------------------------------------
checkSyntax();
checkDuplicateDeclarations();
checkProjectMapCoverage();
checkKosPersonalCfgKeys();
checkCasCcpsConfigKeys();
checkGoogleScriptRunCalls();
checkOAuthScopes();
checkUndefinedFunctionCalls();
checkGcpSurfaces();
checkColumnMapAgreement();
checkFlowSurfaces();
checkSecondCopy();
checkSizeBudgets();
checkUnusedFiles();
checkSameNames();
checkFixtureConsumers();
checkSandboxScope();
checkPlausibilityGateDrift();
checkWebAppAuthChecks();
checkWebAppPublicFunctions();
checkOwnerGuardKinds();
checkRawSheetDates();
checkOutboundHosts();
checkRunRecord();
checkBoundedLoopConvention();
checkSameProjectTypeofGuards();
checkStaleFileRefs();

if (AS_JSON) {
  console.log(JSON.stringify(findings, null, 2));
} else {
  const line = '─'.repeat(78);
  console.log(line);
  console.log(`gas-lint — ${findings.errors.length} error(s), ${findings.warnings.length} warning(s)`);
  console.log(line);
  if (findings.errors.length) {
    console.log('\nERRORS\n');
    findings.errors.forEach((f, i) => console.log(`${i + 1}. [${f.check}] ${f.message}\n`));
  }
  if (findings.warnings.length) {
    console.log('\nWARNINGS\n');
    findings.warnings.forEach((f, i) => console.log(`${i + 1}. [${f.check}] ${f.message}\n`));
  }
  if (!findings.errors.length && !findings.warnings.length) {
    console.log('\nClean.\n');
  }
}

process.exit(findings.errors.length > 0 ? 1 : 0);
