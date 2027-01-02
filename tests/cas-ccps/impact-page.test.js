'use strict';
// The one page an administrator is shown (cas-ccps/docs/IMPACT_DASHBOARD.html):
// its numbers match the files they come from, what isn't settled is said, and
// in a real browser it fits a phone, passes the accessibility rules, and
// shows what is typed into its form as text, never as HTML. The retired
// claims are vocabulary's check, which reads this page too.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { NEEDS_BROWSER, NEEDS_AXE } = require('../harness/browser');

const ROOT = path.join(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const PAGE = 'cas-ccps/docs/IMPACT_DASHBOARD.html';
const html = read(PAGE);
const words = html.split('<script>')[0].split(/<[^>]+>/).join(' ').replace(/\s+/g, ' ');
const says = (s) => assert.ok(words.includes(s), 'the page says: ' + s);

test('the numbers match the files they come from', () => {
  const plan = read('meta/PILOT_EVALUATION_PLAN.md');
  assert.match(plan, /averages of 1\.71 and 1\.69, 40% and 39% revised/);
  assert.match(plan, /median 5 for Flow 2/);
  says('5 minutes'); says('1.7 drafts'); says('4 in 10');

  const hold = read('cas-ccps/scripts/39e_ConsistencyProbe.js').match(/CP_DEFAULT_MIN_AGREEMENT = ([\d.]+)/)[1];
  says('fewer than ' + Number(hold) * 100 + '% agree');
  assert.match(read('cas-ccps/scripts/91_TalkRequests.js'), /TALK_MIN_REVISES = 2;/);
  says('came back Revise two or more times');

  const row = (course) => read('cas-ccps/docs/compliance/SOL_ALIGNMENT.md').split('\n')
    .find((l) => l.startsWith('| ' + course + ' |')).split('|').map((c) => c.trim());
  const [, , all75, have75, design75] = row('8175'), [, , all77, have77, design77] = row('8177');
  says('In 8175, ' + have75 + ' of ' + all75 + ' competencies'); says('in 8177, ' + have77 + ' of ' + all77);
  assert.equal(design75, design77); says('The other ' + design75 + ' in each');
  const [, , all10, have10, , blank10] = row('8110');
  says('In 8110, a third course that isn’t in classes, it’s ' + have10 + ' of ' + all10);
  says('lists none for the other ' + blank10);

  const kept = read('cas-ccps/docs/FERPA_DATA_MAP.md');
  assert.match(kept, /\| Record: [^|]*\| 5 years \|/); assert.match(kept, /\| Working data: [^|]*\| 1 year \|/);
  says('Five years for records'); says('one year for working data');
});

test('it says who decides, what isn’t settled, and what isn’t known', () => {
  ['Summative grades', 'Competency ratings', 'Passed or Revise', 'Warm-up points', 'Turn-in check', 'What families hear'].forEach(says);
  ['This page is as of', 'Not settled with the district yet', 'Do students learn more?', 'Does it save time?',
    'Is the AI right?', 'Is it fair to every writer?', 'Would it notice a student in danger?'].forEach(says);
  assert.ok(!/home value|property value|Flow \d/i.test(words), 'no home values and no flow numbers');
});

test('every paper it links to is there', () => {
  const links = [...html.matchAll(/href="([^"#]+\.md)"/g)].map((m) => m[1]);
  assert.ok(links.length >= 5);
  links.forEach((l) => assert.ok(fs.existsSync(path.join(ROOT, path.dirname(PAGE), l)), l));
});

// The page in Chromium at a width, without waiting on the web fonts.
async function open(width, use) {
  const browser = await require('playwright').chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width, height: 844 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route(/^https?:/, (r) => r.abort());
    await page.goto('file://' + path.join(ROOT, PAGE), { waitUntil: 'domcontentloaded' });
    await use(page);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
}

test('in a browser: it fits a phone, and the form shows what is typed as text', { ...NEEDS_BROWSER, timeout: 60000 }, async () => {
  await open(320, async (page) => {
    await page.click('summary');
    const over = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(await over() <= 0, 'no sideways scrolling at 320px');
    assert.equal(await page.isVisible('#recorded'), false, 'nothing recorded, so no empty counts');

    await page.click('#add button');
    assert.match(await page.textContent('#said'), /Enter the teacher/);
    await page.fill('#f-teacher_name', '<img src=x>');
    await page.fill('#f-hours_saved_weekly', '2');
    await page.click('#add button');
    await page.fill('#f-json', '[{"teacher_name":"Example <b>Two</b>","quote":"<i>made up</i>"}]');
    await page.click('#import button');
    assert.equal(await page.locator('.entry').count(), 2);
    assert.equal(await page.locator('#recorded img, #recorded b, #recorded i').count(), 0);
    assert.match(await page.textContent('#averages'), /2\.0 \(1 of 2 answered\)/);
    assert.ok(await over() <= 0, 'still none with records shown');

    await page.fill('#f-json', '{"teacher_name":"not a list"}');
    await page.click('#import button');
    assert.match(await page.textContent('#said'), /isn’t a list/);
    await page.locator('.entry button').first().click();
    await page.locator('.entry button').first().click();
    assert.equal(await page.isVisible('#recorded'), false);
  });
});

test('WCAG 2.1 A and AA rules (axe): none broken, on a phone or a laptop', { ...NEEDS_AXE, timeout: 60000 }, async () => {
  const axe = fs.readFileSync(process.env.AXE_CORE_PATH || require.resolve('axe-core/axe.min.js'), 'utf8');
  for (const width of [390, 1280]) {
    await open(width, async (page) => {
      await page.click('summary');
      await page.fill('#f-teacher_name', 'Example teacher');
      await page.click('#add button');
      await page.addScriptTag({ content: axe });
      const broken = await page.evaluate(async () => (await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } }))
        .violations.map((v) => v.id + ': ' + v.nodes[0].target.join(' ')));
      assert.deepEqual(broken, [], 'at ' + width + 'px');
    });
  }
});
