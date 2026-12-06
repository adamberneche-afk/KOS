'use strict';
// 00i_CasTheme.js: the CAS brand over both dashboards (the logo, fonts and
// colors approved 2026-12-05). Every pair the theme sets text or a line in
// meets WCAG 2.1 AA; Heliotrope Ochre (2.4:1 on the canvas) is never text or a
// line on a light surface; both dashboards carry the theme after their own CSS.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const ROOT = path.join(__dirname, '..', '..');
const THEME = path.join(ROOT, 'cas-ccps', 'scripts', '00i_CasTheme.js');
const lum = (hex) => [1, 3, 5].map((i) => parseInt(hex.substr(i, 2), 16) / 255)
  .map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)))
  .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

test('every pair the theme uses meets its WCAG minimum (4.5 text, 3 lines)', () => {
  const { CAS_BRAND, CAS_BRAND_PAIRS } = loadGasFiles([THEME], ['CAS_BRAND', 'CAS_BRAND_PAIRS']).exported;
  for (const [fg, bg, min] of CAS_BRAND_PAIRS) {
    const r = ratio(CAS_BRAND[fg], CAS_BRAND[bg]);
    assert.ok(r >= min, fg + ' on ' + bg + ': ' + r.toFixed(2) + ' < ' + min);
  }
  assert.ok(ratio(CAS_BRAND.heliotropeOchre, CAS_BRAND.warmAlabaster) < 3, 'the reason Ochre is a wash on light');
});

test('Heliotrope Ochre is a fill or a stripe, never text or a ring, in the theme', () => {
  const { CAS_THEME_HTML } = loadGasFiles([THEME], ['CAS_THEME_HTML']).exported;
  const css = CAS_THEME_HTML.replace(/url\("data:[^"]*"\)/g, '');
  assert.ok(!/(^|[;{])\s*color:\s*var\(--color-heliotrope-ochre\)/.test(css), 'no Ochre text');
  assert.ok(!/outline-color:\s*var\(--color-heliotrope-ochre\)/.test(css), 'no Ochre focus ring');
  assert.match(css, /:focus-visible\{outline-color:var\(--color-deep-canopy\)/);
  assert.match(css, /header :focus-visible[^{]*\{outline-color:var\(--color-warm-alabaster\)/);
});

test('both dashboards carry the theme after their own CSS, with the emblem in the masthead', () => {
  const map = require('../../tools/lib/repo.js').projectMap();
  for (const [key, fn, opts] of [['cas-ccps:teacher-dashboard', 'buildDashboardHtml_', undefined], ['cas-ccps:student-dashboard', 'buildStudentDashboardHtml_', { demo: true }]]) {
    const files = map[key].files.map((f) => path.join(ROOT, f));
    assert.ok(map[key].files.includes('cas-ccps/scripts/00i_CasTheme.js'), key + ' ships the theme');
    const html = loadGasFiles(files, [fn]).exported[fn](opts);
    const own = html.indexOf('</style>');
    const theme = html.indexOf('<style id="cas-theme">');
    assert.ok(own > 0 && theme > own, key + ': the theme comes after the page CSS');
    assert.match(html, /header h1::before\{[^}]*data:image\/svg\+xml/, key + ': the emblem');
    assert.match(html, /family=Fraunces/, key + ': the fonts');
  }
});
