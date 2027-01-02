'use strict';
// The tests that open a page in a real browser (npm run test:browser) need
// Playwright and its Chromium; the accessibility rules need axe-core. Both
// are package.json's devDependencies, installed only where these tests are
// meant to run: GitHub's browser-tests job. Elsewhere a test skips with the
// reason below, which npm run check counts. The job sets
// KOS_REQUIRE_BROWSER=1, so there a missing one is an error, never a skip.

const has = (name) => { try { return !!require.resolve(name); } catch (e) { return false; } };

function needs(name, why, env = process.env, found = has(name)) {
  if (found) return { skip: false };
  if (env.KOS_REQUIRE_BROWSER === '1') throw new Error(name + ' is not installed, and KOS_REQUIRE_BROWSER=1 makes that an error (npm ci).');
  return { skip: why };
}

const NEEDS_BROWSER = needs('playwright', 'needs a browser (npm ci, then npx playwright install chromium)');
const NEEDS_AXE = NEEDS_BROWSER.skip ? NEEDS_BROWSER
  : needs('axe-core/axe.min.js', 'needs axe-core (npm ci, or AXE_CORE_PATH)', process.env, !!process.env.AXE_CORE_PATH || has('axe-core/axe.min.js'));

module.exports = { NEEDS_BROWSER, NEEDS_AXE, needs };
