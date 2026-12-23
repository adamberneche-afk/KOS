'use strict';
// Regression tests for tools/flow-harness-sync/sync-plausibility-phrases.js
// — the generator that materializes shared/flow-harness/plausibility-phrases.json
// into cas-ccps/scripts/37_FlowInputBuilder.js, leader-hub/EmailBridge.gs, and
// kos-personal/12_StudioReturnHarvest.gs. gas-lint's Check L
// (checkPlausibilityGateDrift) is a thin wrapper around this file's
// computeUpdates() — see tests/tools/gas-lint-gcp.test.js's own header for
// why a repo-walking check is tested through its pure unit rather than
// directly: a test against the check itself would fail whenever any of the
// three systems legitimately changed.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const os = require('os');
const {
  computeUpdates, TARGETS, SPEC_PATH,
  wrapLines, expandPattern, renderPatternArray, renderStopwordObject, renderMaxCandidates, replaceConstant,
} = require('../../tools/flow-harness-sync/sync-plausibility-phrases.js');

// ── The drift guard — mirrors tests/cas-ccps/flow-prompts.test.js's role ────

test('all three real consumers currently match the canonical source (no drift)', () => {
  const updates = computeUpdates();
  const changed = updates.filter((u) => u.changed);
  assert.deepEqual(changed.map((u) => u.file), [],
    'run `node tools/flow-harness-sync/sync-plausibility-phrases.js` to fix');
});

test('computeUpdates() covers exactly the three known consumers', () => {
  const updates = computeUpdates();
  assert.equal(updates.length, 3);
  assert.deepEqual(
    updates.map((u) => path.basename(u.file)).sort(),
    ['12_StudioReturnHarvest.gs', '37_FlowInputBuilder.js', 'EmailBridge.gs'],
  );
});

test('the canonical source has no duplicate patterns or stopwords, and every pattern captures one phrase', () => {
  const spec = JSON.parse(fs.readFileSync(SPEC_PATH, 'utf8'));
  assert.equal(new Set(spec.nonAccessPatterns).size, spec.nonAccessPatterns.length);
  assert.equal(new Set(spec.stopwords).size, spec.stopwords.length);
  spec.nonAccessPatterns.forEach((p) => {
    // An empty alternative always matches, so the result's length counts the groups.
    const groups = new RegExp(expandPattern(p, spec.nonAccessFragments) + '|').exec('').length - 1;
    assert.equal(groups, 1, 'a reason shows the captured phrase and nothing else: ' + p);
  });
});

// ── Rendering primitives ─────────────────────────────────────────────────────

test('expandPattern: fragments filled in, a space matches any whitespace, an unknown name throws', () => {
  assert.equal(expandPattern('a {X} b', { X: '(?:c {Y})', Y: 'd *e' }), 'a\\s+(?:c\\s+d[^\\S\\n]*e)\\s+b');
  assert.throws(() => expandPattern('{NOPE}', {}), /no fragment called NOPE/);
});

test('renderPatternArray: the rendered literal is the same regex, slashes and brackets included', () => {
  const src = renderPatternArray('X', { nonAccessFragments: { D: '(?:doc/file|[.\\]])' }, nonAccessPatterns: ['(no {D}) here'] });
  const X = new Function(src + ' return X;')();
  assert.equal(X.length, 1);
  assert.equal(X[0].exec('There is NO doc/file\nhere')[1], 'NO doc/file');
});

test('wrapLines: wraps at the given items-per-line, trailing comma on every line', () => {
  const out = wrapLines(['a', 'b', 'c', 'd', 'e'], 2, '  ');
  assert.equal(out, '  a, b,\n  c, d,\n  e,');
});

test('renderStopwordObject: sorted alphabetically regardless of input order', () => {
  const out = renderStopwordObject('X_STOPWORDS', ['zebra', 'apple']);
  assert.match(out, /apple: 1, zebra: 1,/, 'apple must be rendered before zebra');
});

test('renderMaxCandidates: a bare number literal', () => {
  assert.equal(renderMaxCandidates('X_MAX', 40), 'const X_MAX = 40;');
});

// ── replaceConstant() — the actual drift-detection/regeneration mechanism ──

function withTempFile(content, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-harness-sync-test-'));
  const file = path.join(dir, 'scratch.js');
  fs.writeFileSync(file, content, 'utf8');
  try {
    return fn(file);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('replaceConstant: replaces an array literal in place, leaving the rest of the file untouched', () => {
  const src = 'const BEFORE = 1;\nconst TARGET = [\n  \'old\',\n];\nconst AFTER = 2;\n';
  const updated = replaceConstant(src, 'TARGET', renderPatternArray('TARGET', { nonAccessPatterns: ['new phrase'] }));
  assert.match(updated, /const BEFORE = 1;/);
  assert.match(updated, /const AFTER = 2;/);
  assert.match(updated, /\/new\\s\+phrase\/im/);
  assert.doesNotMatch(updated, /'old'/);
});

test('replaceConstant: replaces an object literal (stopword shape) in place', () => {
  const src = 'const STOP = {\n  old: 1,\n};\n';
  const updated = replaceConstant(src, 'STOP', renderStopwordObject('STOP', ['zebra']));
  assert.match(updated, /zebra: 1/);
  assert.doesNotMatch(updated, /old: 1/);
});

test('replaceConstant: replaces a bare number literal (max-candidates shape) in place', () => {
  const src = 'const MAX = 20;\n';
  const updated = replaceConstant(src, 'MAX', renderMaxCandidates('MAX', 40));
  assert.equal(updated, 'const MAX = 40;\n');
});

test('replaceConstant: throws a clear error when the named constant does not exist yet', () => {
  assert.throws(
    () => replaceConstant('const OTHER = 1;', 'MISSING', 'const MISSING = 2;'),
    /could not find "const MISSING = ..." to replace/,
  );
});

test('a synthetic drift is detected and correctly repaired, without touching an unrelated file', () => {
  const drifted = "const KEEP_ME = 'unrelated';\n" +
    "const FI_NON_ACCESS_PATTERNS = [\n  'deliberately-stale-entry',\n];\n" +
    "const FI_PLAUSIBILITY_STOPWORDS = {\n  stale: 1,\n};\n" +
    "const FI_PLAUSIBILITY_MAX_CANDIDATES = 999;\n";

  withTempFile(drifted, (file) => {
    const spec = JSON.parse(fs.readFileSync(SPEC_PATH, 'utf8'));
    let after = drifted;
    after = replaceConstant(after, 'FI_NON_ACCESS_PATTERNS',
      renderPatternArray('FI_NON_ACCESS_PATTERNS', spec));
    after = replaceConstant(after, 'FI_PLAUSIBILITY_STOPWORDS',
      renderStopwordObject('FI_PLAUSIBILITY_STOPWORDS', spec.stopwords));
    after = replaceConstant(after, 'FI_PLAUSIBILITY_MAX_CANDIDATES',
      renderMaxCandidates('FI_PLAUSIBILITY_MAX_CANDIDATES', spec.maxCandidates));

    assert.match(after, /const KEEP_ME = 'unrelated';/, 'unrelated content must survive untouched');
    assert.doesNotMatch(after, /deliberately-stale-entry/);
    assert.doesNotMatch(after, /stale: 1/);
    assert.doesNotMatch(after, /999/);
    assert.match(after, /workspace\\s\+sources/);
  });
});
