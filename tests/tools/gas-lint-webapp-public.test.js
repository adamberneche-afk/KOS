'use strict';
// gas-lint's Check M2 (web-app-public-function): in a web app that runs as
// its owner with access wider than MYSELF, every public function needs an
// owner or teacher check, or an allowlist entry saying why anyone may call
// it (KOS Audit Docket IV, High, 2026-10-31). Synthetic sources only.

const test = require('node:test');
const assert = require('node:assert/strict');
const { evaluatePublicFunctionGates, evaluateOwnerGuardKinds, stripCommentsAndStrings, DECL_RE } = require('../../tools/gas-lint/check.js');

function file(path, src) {
  const stripped = stripCommentsAndStrings(src);
  const decls = [];
  stripped.split('\n').forEach((line, i) => {
    const m = line.match(DECL_RE);
    if (m && m[1]) decls.push({ name: m[1], line: i + 1 });
  });
  return { path, stripped, decls };
}
const names = (r) => r.ungated.map((u) => u.name).sort();

test('a public function with no check is flagged; private ones and doGet are not', () => {
  const r = evaluatePublicFunctionGates([file('a.js', `
function doGet() { return 1; }
function recordThing(x) { return write_(x); }
function write_(x) { return x; }
`)], {});
  assert.deepEqual(names(r), ['recordThing']);
});

test('a direct owner or teacher check passes', () => {
  const r = evaluatePublicFunctionGates([file('a.js', `
function a() { requireScriptOwner_(); return 1; }
function b() { if (!_isAuthorizedTeacher_(cfg)) return null; return 2; }
function c() { _lhRequireOwner_(); }
`)], {});
  assert.deepEqual(names(r), []);
});

test('a check reached through private helpers (up to three hops, across files) passes', () => {
  const r = evaluatePublicFunctionGates([
    file('a.js', 'function save(x) { return one_(x); }\nfunction deep(x) { return h1_(x); }'),
    file('b.js', 'function one_(x) { requireScriptOwner_(); return x; }\n' +
      'function h1_(x) { return h2_(x); }\nfunction h2_(x) { return h3_(x); }\nfunction h3_(x) { return h4_(x); }\n' +
      'function h4_(x) { requireScriptOwner_(); }'),
  ], {});
  assert.deepEqual(names(r), ['deep'], 'four hops is too deep to count');
});

test('reading the caller\'s address is not a check', () => {
  const r = evaluatePublicFunctionGates([file('a.js',
    'function stamp() { const who = Session.getActiveUser().getEmail(); return who; }')], {});
  assert.deepEqual(names(r), ['stamp']);
});

test('an allowlisted function passes; an entry for a function that no longer exists is reported stale', () => {
  const r = evaluatePublicFunctionGates([file('a.js', 'function getMine() { return 1; }')],
    { getMine: 'the caller\'s own row', gone: 'removed' });
  assert.deepEqual(names(r), []);
  assert.deepEqual(r.staleAllow, ['gone']);
});

test('a client function inside an HTML template string is not a server function', () => {
  const r = evaluatePublicFunctionGates([file('a.js',
    'function page_() { return `<script>\nfunction clientOnly() { go(); }\n</script>`; }')], {});
  assert.deepEqual(names(r), []);
});

// owner-guard-kind (SPRINTS_2027-01 B.4): which owner guard a function uses.
const proj = (name, webapp, files) => ({ name, webapp, files: files.map(([p, src]) => Object.assign(file(p, src), { raw: src })) });
const kinds = (r) => ({ interactive: r.useInteractive.map((u) => u.name).sort(), triggerSafe: r.useTriggerSafe.map((u) => u.name).sort() });

test('owner-guard-kind: a person-only function in a shared web app takes the interactive guard; a trigger\'s keeps the trigger-safe one', () => {
  const r = evaluateOwnerGuardKinds([proj('dash', true, [['a.js', `
function setupThing() { requireScriptOwner_(); return 1; }
function nightlyJob() { requireScriptOwner_(); return helperPublic(); }
function helperPublic() { requireScriptOwner_(); return 2; }
function installNightly() { requireScriptOwnerInteractive_(); ScriptApp.newTrigger("nightlyJob"); }
function onOpen() { requireScriptOwner_(); }
function private_() { requireScriptOwner_(); }
`]])]);
  assert.deepEqual(kinds(r), { interactive: ['setupThing'], triggerSafe: [] },
    'a newTrigger name, what it calls, a simple trigger and a private helper keep the trigger-safe guard');
});

test('owner-guard-kind: a trigger in another project that shares the file counts; MYSELF web apps are left alone', () => {
  const shared = ['00.js', 'function sharedSetup() { requireScriptOwner_(); }\nfunction editorOnly() { requireScriptOwner_(); }'];
  const r = evaluateOwnerGuardKinds([
    proj('dash', true, [shared]),
    proj('ledger', false, [shared, ['cycle.js', 'const JOBS = ["sharedSetup"];']]),
    proj('personal', false, [['p.js', 'function adminThing() { requireScriptOwner_(); }']]),
  ]);
  assert.deepEqual(kinds(r), { interactive: ['editorOnly'], triggerSafe: [] });
});

test('owner-guard-kind: the interactive guard in a function a trigger can run is an error', () => {
  const r = evaluateOwnerGuardKinds([proj('ledger', false, [['a.js', `
function runCycle() { requireScriptOwnerInteractive_(); }
function install() { requireScriptOwnerInteractive_(); ScriptApp.newTrigger('runCycle'); }
`]])]);
  assert.deepEqual(kinds(r), { interactive: [], triggerSafe: ['runCycle'] });
});
