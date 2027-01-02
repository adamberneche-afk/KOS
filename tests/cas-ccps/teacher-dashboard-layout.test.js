'use strict';
// The Teacher Dashboard's layout, measured in a real browser on a made-up
// class (tools/cas-ccps/render-teacher-dashboard.js): no sideways scrolling,
// how far down the first student row starts, and, on a phone, how many
// controls are under 44 px. A ratchet against teacher-dashboard-layout.json:
// a change may only make these better. And a name tapped far down a long
// list: the student's page comes on screen. And the Turn-in checks panel's
// tabs, each opening its own pane. Runs in GitHub's browser-tests
// job; skipped where no browser is installed (tests/harness/browser.js).

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { NEEDS_BROWSER } = require('../harness/browser');

const ROOT = path.join(__dirname, '..', '..');
const BASELINE = require(path.join(ROOT, 'tools/cas-ccps/teacher-dashboard-layout.json'));
const FONT_SLACK_PX = 40;


test('the Teacher Dashboard\'s layout is no worse than its baseline', NEEDS_BROWSER, async () => {
  const { render } = require(path.join(ROOT, 'tools/cas-ccps/render-teacher-dashboard.js'));
  const m = await render('');
  for (const name of Object.keys(BASELINE).filter((k) => !k.startsWith('_'))) {
    const b = BASELINE[name];
    assert.ok(m[name].overflowPx <= b.overflowPx, name + ': ' + m[name].overflowPx + 'px of sideways scrolling');
    assert.ok(m[name].firstRowTop !== null, name + ': no student row rendered');
    assert.ok(m[name].waitStrip, name + ': the waiting strip was not drawn (is the fixture\'s getWaitingStrip still 07\'s shape?)');
    assert.ok(m[name].firstRowTop <= b.firstRowTop + FONT_SLACK_PX,
      name + ': the first student row moved down to ' + m[name].firstRowTop + 'px (baseline ' + b.firstRowTop + ')');
    if ('smallTargets' in b) {
      assert.ok(m[name].smallTargets <= b.smallTargets, name + ': ' + m[name].smallTargets + ' small controls (baseline ' + b.smallTargets + ')');
    }
  }
});

test('a name tapped far down the list puts the student\'s page on screen, and the keyboard in it', NEEDS_BROWSER, async () => {
  const { pageHtml, FIXTURES, VIEWPORTS } = require(path.join(ROOT, 'tools/cas-ccps/render-teacher-dashboard.js'));
  // Nine lessons each, so the page stays long once one student is chosen.
  const data = FIXTURES.getDashboardData(), one = data.students;
  data.lessons = []; data.students = [];
  for (let n = 1; n <= 9; n++) {
    data.lessons.push({ id: 'L' + n, name: 'Lesson ' + n, course: '8175', start: '', current: n === 9 });
    one.forEach((s, i) => data.students.push({ ...s, assignmentId: 'L' + n, assignmentName: 'Lesson ' + n, isCurrentLesson: n === 9, configId: 'C' + n + '-' + i }));
  }
  const browser = await require('playwright').chromium.launch();
  try {
    await Promise.all(Object.entries(VIEWPORTS).map(async ([name, viewport]) => {
      const page = await browser.newPage({ viewport });
      await page.setContent(pageHtml(data), { waitUntil: 'load' });
      await page.waitForSelector('.student-row');
      const last = page.locator('.student-row .name-link').last();
      for (const how of ['click', 'Enter']) {
        await page.evaluate(() => { clearRosterFilters(); window.scrollTo(0, document.documentElement.scrollHeight); });
        if (how === 'click') await last.click(); else { await last.focus(); await page.keyboard.press('Enter'); }
        await page.waitForFunction(() => !/Loading this student/.test(document.getElementById('student-panel').textContent));
        const at = await page.evaluate(() => ({ top: document.getElementById('student-panel').getBoundingClientRect().top,
          clear: document.querySelector('.roster-filters button').getBoundingClientRect().top, focus: document.activeElement.id }));
        assert.ok(at.top > 0 && at.top < viewport.height / 3, name + ', ' + how + ': the student\'s page starts at ' + Math.round(at.top) + 'px');
        assert.ok(at.clear >= 0, name + ', ' + how + ': Clear filters is on screen');
        assert.equal(at.focus, 'student-panel', name + ', ' + how);
      }
      await page.close();
    }));
  } finally {
    await browser.close();
  }
});

test('the Turn-in checks panel: each tab opens its own pane, by click and by arrow key', NEEDS_BROWSER, async () => {
  const { pageHtml, FIXTURES } = require(path.join(ROOT, 'tools/cas-ccps/render-teacher-dashboard.js'));
  const browser = await require('playwright').chromium.launch();
  try {
    const page = await browser.newPage();
    const getTurnInPanelData = { success: true, studentsSeeCodes: true, switchOn: [], switchIgnored: [], queue: [], students: [], assignments: [], overrides: [] };
    await page.setContent(pageHtml(FIXTURES.getDashboardData(), { getTurnInPanelData }), { waitUntil: 'load' });
    await page.evaluate(() => openTurnInPanel());
    const tabs = page.locator('#turnin-modal-body [role="tab"]');
    await tabs.first().waitFor();
    const shown = () => page.evaluate(() => {
      const pane = document.getElementById('tic-pane'), named = document.getElementById(pane.getAttribute('aria-labelledby'));
      return [document.querySelector('#turnin-modal-body [aria-selected="true"]').getAttribute('data-tab'), named && named.getAttribute('data-tab'), pane.textContent];
    });
    const keys = await tabs.evaluateAll((els) => els.map((e) => e.getAttribute('data-tab')));
    assert.equal(keys.length, 4);
    const panes = new Set();
    for (const key of [...keys.slice(1), keys[0]]) {
      await page.locator('#turnin-modal-body [data-tab="' + key + '"]').click();
      const [selected, label, text] = await shown();
      assert.deepEqual([selected, label], [key, key]);
      panes.add(text);
    }
    assert.equal(panes.size, 4, 'four different panes');
    await page.keyboard.press('ArrowRight');
    assert.equal((await shown())[0], keys[1]);
  } finally {
    await browser.close();
  }
});
