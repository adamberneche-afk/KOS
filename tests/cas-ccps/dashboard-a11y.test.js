'use strict';
// The dashboards' accessibility (sprint 8.1, meta/AUDIT_ACCESSIBILITY_2026-12.md):
// tools/cas-ccps/a11y-audit.js draws the Teacher Dashboard and each tab of the
// Student Dashboard and counts keyboard stops with no focus indicator, faint
// focus rings, sideways scrolling at 200% zoom and at 320px, and (where
// axe-core is installed) axe's WCAG 2.1 A/AA failures. None may rise above
// tools/cas-ccps/a11y-baseline.json. Skipped where Playwright isn't installed (CI).

const test = require('node:test');
const assert = require('node:assert/strict');
const baseline = require('../../tools/cas-ccps/a11y-baseline.json');

let playwright = null;
try { playwright = require('playwright'); } catch (e) { playwright = null; }

test('no dashboard page is less accessible than its baseline', { skip: !playwright && 'no Playwright here', timeout: 300000 }, async () => {
  const { audit, counts } = require('../../tools/cas-ccps/a11y-audit.js');
  const got = counts(await audit());
  for (const [page, want] of Object.entries(baseline.pages)) {
    assert.ok(got[page], page + ' was audited');
    for (const [k, max] of Object.entries(want)) {
      if (got[page][k] === undefined) continue; // axe: not installed here
      assert.ok(got[page][k] <= max, page + ' ' + k + ': ' + got[page][k] + ', baseline ' + max);
    }
  }
});
