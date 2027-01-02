#!/usr/bin/env node
'use strict';
// The dashboards' accessibility check (WCAG 2.1 AA; sprint item 8.1,
// meta/AUDIT_ACCESSIBILITY_2026-12.md). Draws the Teacher Dashboard (07,
// render-teacher-dashboard.js's fixture class) and the Student Dashboard (13,
// its demo student) in the pre-installed Playwright Chromium, without Google
// and with made-up data only, and counts per page:
//
//   axe          axe-core's WCAG 2.0/2.1 A and AA rules that fail (nodes);
//                skipped, and said, where axe-core isn't installed (`npm
//                ci`, or AXE_CORE_PATH=<axe.min.js>)
//   noFocus      keyboard stops (real Tab presses, start to end) that show
//                no focus indicator (2.4.7)
//   faintFocus   focus outlines under 3:1 against the surface behind them
//                (1.4.11)
//   overflowPx   sideways scrolling at 200% zoom (640 CSS px) and at 320
//                CSS px (1.4.10, 1.4.4); a scroller inside the page is
//                allowed
//
//   node tools/cas-ccps/a11y-audit.js           the counts, and what fails
//   node tools/cas-ccps/a11y-audit.js --json    the counts only, as JSON
//
// tests/cas-ccps/dashboard-a11y.test.js holds them to a11y-baseline.json, a
// ratchet: a count may fall, never rise. GitHub's browser-tests job runs it.

const fs = require('fs');
const path = require('path');
const { loadGasFiles } = require('../../tests/harness/gas-sandbox');
const td = require('./render-teacher-dashboard.js');

const ROOT = path.join(__dirname, '..', '..');
const STUDENT_TABS = ['assignments', 'competencies', 'warmups', 'context'];
const ZOOMS = { 'zoom200': { width: 640, height: 400 }, 'reflow320': { width: 320, height: 640 } };

function axeSource() {
  const p = process.env.AXE_CORE_PATH || (() => { try { return require.resolve('axe-core/axe.min.js'); } catch (e) { return ''; } })();
  return p && fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
}

// The Student Dashboard as 13 builds it for the demo student, its server
// calls answered from the demo data.
function studentHtml() {
  const files = require('../lib/repo.js').projectMap()['cas-ccps:student-dashboard'].files.map((f) => path.join(ROOT, f));
  const env = loadGasFiles(files, ['getDemoDashboardData', 'buildStudentDashboardHtml_']);
  const data = JSON.parse(JSON.stringify(env.exported.getDemoDashboardData()));
  if (data.dashboard) data.dashboard.tourSeen = true;
  const shim = '<script>window.google={script:{run:new Proxy({},{get:function(_,n){' +
    'if(n==="withSuccessHandler"||n==="withFailureHandler"||n==="withUserObject")return function(f){var r=Object.create(this);if(n!=="withUserObject")r["_"+n]=f;return r;};' +
    'return function(){var ok=this._withSuccessHandler;if(!ok)return;setTimeout(function(){ok(n==="getDemoDashboardData"?' + JSON.stringify(data) + ':{ok:true,success:true});},10);};}})}};</script>';
  return env.exported.buildStudentDashboardHtml_({ demo: true }).replace('<head>', '<head>' + shim);
}

async function axeRun(page, src) {
  if (!src) return null;
  await page.addScriptTag({ content: src });
  return page.evaluate(async () => {
    const r = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } });
    return r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length,
      first: v.nodes[0] ? v.nodes[0].target.join(' ') + ': ' + String(v.nodes[0].failureSummary || '').split('\n').slice(1, 2).join('').trim() : '' }));
  });
}

// Tabs through the page with real key presses, as a keyboard user does, and
// at each stop asks: is a focus indicator drawn (an outline, or a change to
// the control's look), and is a drawn outline 3:1 against what is behind it?
async function focusRun(page) {
  await page.evaluate(() => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); window.scrollTo(0, 0); });
  const none = [], faint = [], seen = new Set();
  let stops = 0;
  for (let i = 0; i < 400; i++) {
    await page.keyboard.press('Tab');
    const r = await page.evaluate(() => {
      const e = document.activeElement;
      if (!e || e === document.body) return { end: true };
      if (!e.dataset.a11yStop) e.dataset.a11yStop = String(Math.random());
      const rgb = (c) => { const m = /rgba?\(([^)]+)\)/.exec(c || ''); if (!m) return null; const p = m[1].split(',').map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
      const lum = (c) => [c.r, c.g, c.b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); })
        .reduce((s, v, k) => s + v * [0.2126, 0.7152, 0.0722][k], 0);
      const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
      const behind = () => { for (let a = e.parentElement; a; a = a.parentElement) { const c = rgb(getComputedStyle(a).backgroundColor); if (c && c.a > 0.5) return c; } return { r: 255, g: 255, b: 255, a: 1 }; };
      const look = (s) => [s.outlineStyle, s.outlineWidth, s.outlineColor, s.boxShadow, s.borderColor, s.backgroundColor, s.color, s.textDecorationLine].join('|');
      const s = getComputedStyle(e);
      const focused = look(s);
      e.blur();
      const plain = look(getComputedStyle(e));
      e.focus({ preventScroll: true });
      const outline = s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0;
      const name = (e.id ? '#' + e.id : e.tagName.toLowerCase() + (e.className && typeof e.className === 'string' ? '.' + e.className.split(' ')[0] : '')) +
        ' "' + String(e.textContent || e.value || e.getAttribute('aria-label') || '').trim().slice(0, 30) + '"';
      const oc = rgb(s.outlineColor);
      // "auto" is the browser's own ring, drawn to show on any surface.
      const faint = outline && s.outlineStyle !== 'auto' && oc ? ratio(oc, behind()) : 99;
      return { id: e.dataset.a11yStop, name, shown: outline || focused !== plain, faint: faint < 3 ? faint.toFixed(2) : '' };
    });
    if (r.end || seen.has(r.id)) break;
    seen.add(r.id);
    stops++;
    if (!r.shown) none.push(r.name);
    else if (r.faint) faint.push(r.name + ' ' + r.faint + ':1');
  }
  return { stops, none, faint };
}

async function overflowRun(page) {
  return page.evaluate(() => {
    const d = document.documentElement;
    const W = d.clientWidth;
    const inScroller = (e) => { for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) { if (/(auto|scroll|hidden)/.test(getComputedStyle(a).overflowX)) return true; } return false; };
    const wide = [...document.querySelectorAll('body *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.right > W + 1 && !inScroller(e) && getComputedStyle(e).position !== 'fixed'; })
      .slice(0, 4).map((e) => e.tagName.toLowerCase() + (e.className ? '.' + String(e.className).split(' ')[0] : ''));
    return { overflowPx: Math.max(0, d.scrollWidth - W), wide };
  });
}

async function audit() {
  const { chromium } = require('playwright');
  const axe = axeSource();
  const pages = [{ key: 'teacher', html: td.pageHtml(), ready: '.student-row' }];
  const sHtml = studentHtml();
  STUDENT_TABS.forEach((t) => pages.push({ key: 'student-' + t, html: sHtml, tab: t }));
  const browser = await chromium.launch();
  const out = { axe: axe ? 'on' : 'skipped: axe-core not installed', pages: {} };
  try {
    for (const p of pages) {
      const r = out.pages[p.key] = {};
      for (const [vpName, vp] of [['desktop', { width: 1280, height: 800 }]].concat(Object.entries(ZOOMS))) {
        const page = await browser.newPage({ viewport: vp });
        await page.setContent(p.html, { waitUntil: 'load' });
        if (p.ready) await page.waitForSelector(p.ready, { timeout: 10000 });
        await page.waitForTimeout(p.ready ? 400 : 1200);
        if (p.tab) { await page.evaluate((t) => showTab(t), p.tab); await page.waitForTimeout(500); }
        if (vpName === 'desktop') {
          const a = await axeRun(page, axe);
          r.axe = a ? a.reduce((n, v) => n + v.nodes, 0) : null;
          r.axeRules = a || [];
          const f = await focusRun(page);
          Object.assign(r, { stops: f.stops, noFocus: f.none.length, faintFocus: f.faint.length, focusExamples: f.none.concat(f.faint).slice(0, 6) });
        } else {
          const o = await overflowRun(page);
          r[vpName + 'Px'] = o.overflowPx;
          if (o.wide.length) r[vpName + 'Wide'] = o.wide;
        }
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
  return out;
}

// The numbers the baseline holds: per page, the counts only.
function counts(result) {
  const c = {};
  for (const [k, r] of Object.entries(result.pages)) {
    c[k] = { noFocus: r.noFocus, faintFocus: r.faintFocus, zoom200Px: r.zoom200Px, reflow320Px: r.reflow320Px };
    if (r.axe !== null) c[k].axe = r.axe;
  }
  return c;
}

// What fails on one page, a line each: the rule or the control, and where.
function failures(r) {
  return r.axeRules.map((v) => 'axe ' + v.id + ' (' + v.impact + ') x' + v.nodes + ': ' + v.first)
    .concat(r.focusExamples.map((x) => 'focus: ' + x))
    .concat(['zoom200Wide', 'reflow320Wide'].filter((w) => r[w]).map((w) => w + ': ' + r[w].join(', ')));
}

if (require.main === module) {
  audit().then((res) => {
    if (process.argv.includes('--json')) { process.stdout.write(JSON.stringify(counts(res)) + '\n'); return; }
    console.log('axe: ' + res.axe);
    for (const [k, r] of Object.entries(res.pages)) {
      console.log(k + ': axe ' + (r.axe === null ? '-' : r.axe) + ', no focus ' + r.noFocus + '/' + r.stops + ', faint focus ' + r.faintFocus +
        ', overflow 200% ' + r.zoom200Px + 'px, 320px ' + r.reflow320Px + 'px');
      failures(r).forEach((line) => console.log('   ' + line));
    }
  }).catch((e) => { console.error(e.message); process.exit(1); });
}
module.exports = { audit, counts, failures, studentHtml, STUDENT_TABS };
