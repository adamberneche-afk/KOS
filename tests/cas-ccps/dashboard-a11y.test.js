'use strict';
// The dashboards' accessibility (sprint 8.1, meta/AUDIT_ACCESSIBILITY_2026-12.md):
// tools/cas-ccps/a11y-audit.js draws the Teacher Dashboard and each tab of the
// Student Dashboard and counts keyboard stops with no focus indicator, faint
// focus rings, sideways scrolling at 200% zoom and at 320px, and axe's WCAG
// 2.1 A/AA failures. None may rise above tools/cas-ccps/a11y-baseline.json.
// Runs in GitHub's browser-tests job; skipped where the browser or axe-core
// isn't installed (tests/harness/browser.js).

const test = require('node:test');
const assert = require('node:assert/strict');
const baseline = require('../../tools/cas-ccps/a11y-baseline.json');
const { NEEDS_BROWSER, NEEDS_AXE } = require('../harness/browser');

// One audit for both tests: it opens every page three times.
let result = null;
const audited = () => (result = result || require('../../tools/cas-ccps/a11y-audit.js').audit());

function holdToBaseline(res, keep) {
  const { counts, failures } = require('../../tools/cas-ccps/a11y-audit.js');
  const got = counts(res), worse = [];
  for (const [page, want] of Object.entries(baseline.pages)) {
    assert.ok(got[page], page + ' was audited');
    for (const [k, max] of Object.entries(want).filter(([key]) => keep(key))) {
      assert.equal(typeof got[page][k], 'number', page + ' ' + k + ' was counted');
      if (got[page][k] > max) worse.push(page + ' ' + k + ': ' + got[page][k] + ', baseline ' + max + '\n  ' + failures(res.pages[page]).join('\n  '));
    }
  }
  assert.deepEqual(worse, [], worse.join('\n'));
}

test('keyboard focus, zoom and narrow screens: no dashboard page is worse than its baseline', { ...NEEDS_BROWSER, timeout: 300000 }, async () => {
  holdToBaseline(await audited(), (k) => k !== 'axe');
});

test('WCAG 2.1 A and AA rules (axe): no dashboard page is worse than its baseline', { ...NEEDS_AXE, timeout: 300000 }, async () => {
  holdToBaseline(await audited(), (k) => k === 'axe');
});
