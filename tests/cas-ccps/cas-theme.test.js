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

// The dashboards' own files, My Context, the student doc header and the agenda
// deck, after the brand pass (2026-12-05): no Google
// blue, green, teal, orange or purple left; red stays for errors (the brand
// has none). Ochre is never text, nor behind white text.
const SURFACES = ['07_TeacherDashboardPage.html', '13_StudentDashboardPage.html', '13_StudentDashboard.js', '71b_TurnInStudent.js',
  '56b_LessonPacingControls.html', '81_FragileConceptsCard.html', '82_DoneForYouLine.html', '83b_FamilyContactPanel.html',
  '84b_ClassMapPanel.html', '85b_HomeLanguagePanel.html', '36c_LastWeekReportCard.html',
  '07_MyContextPage.html', '63_DocHeader.js', '67_AgendaDeck.js', '39j_HeldFeedbackPanel.html', '57c_StudentRecordsPanel.html',
  '07b_WaitStripPanel.html', '80c_WarmUpPointsPanel.html', '80e_WarmUpScoresPanel.html', '90b_FeedbackHistoryPanel.html', '91c_TalkRequestCard.html', '91e_TalkListPanel.html', '74b_CanvasCheckPanel.html'];
const OLD = /#(1a73e8|1557b0|1967d2|c6dafc|e8f0fe|7627bb|9334e6|f3e8fd|d7c1f5|137333|1e8e3e|0b5f2e|0d652d|188038|1b5e20|e6f4ea|b7e1c4|00695c|00796b|e0f2f1|9c5000|b45f06|e37400|b06000|fef3e2|fef7e0|fff8e1|f9dc8f|f2d27a)\b/i;

test('the dashboards use the brand palette: no old accent left, Ochre never text', () => {
  const fs = require('fs');
  for (const f of SURFACES) {
    const src = fs.readFileSync(path.join(ROOT, 'cas-ccps', 'scripts', f), 'utf8');
    const old = OLD.exec(src);
    assert.equal(old, null, f + ' still uses ' + (old && old[0]));
    assert.ok(!/(^|[;{"'\s])color\s*:\s*#E08E36/i.test(src), f + ': Ochre as text');
    assert.ok(!/style\.color\s*=\s*"#E08E36"/i.test(src), f + ': Ochre as message text');
    assert.ok(!/#E08E36;\s*color\s*:\s*(white|#fff\b)/i.test(src), f + ': white text on Ochre (2.6:1)');
  }
});

// The neutrals are 00i's --neutral-N variables on every page that carries the
// theme, so a change of shade is one place. A raw
// grey is left only where a variable can't go: an SVG attribute, a JS value,
// a comment, or the definition of another variable.
const THEMED = ['07_TeacherDashboardPage.html', '13_StudentDashboardPage.html', '07_MyContextPage.html', '39j_HeldFeedbackPanel.html', '57c_StudentRecordsPanel.html',
  '85b_HomeLanguagePanel.html', '90b_FeedbackHistoryPanel.html', '84b_ClassMapPanel.html', '80c_WarmUpPointsPanel.html', '80e_WarmUpScoresPanel.html',
  '71b_TurnInStudent.js', '13_StudentDashboard.js', '00_SharedConfig.js', '07b_WaitStripPanel.html', '91e_TalkListPanel.html', '74b_CanvasCheckPanel.html'];
const GREY_DECL = /(?<![-\w])(color|background(-color)?|border(-(top|right|bottom|left))?(-color)?|outline(-color)?|box-shadow|text-decoration(-color)?|caret-color|accent-color)\s*:[^;{}"'`\n<>=]*#(202124|3c4043|5f6368|80868b|9aa0a6|dadce0|e8eaed|f1f3f4|f8f9fa)\b/i;
test('the dashboards\' greys are the theme\'s --neutral-N variables, defined once in 00i', () => {
  const fs = require('fs');
  const read = (f) => fs.readFileSync(path.join(ROOT, 'cas-ccps', 'scripts', f), 'utf8');
  for (const f of THEMED) {
    read(f).split('\n').forEach((line, i) => {
      if (/^\s*(\/\/|\/\*|\*)/.test(line)) return;
      const m = GREY_DECL.exec(line);
      assert.equal(m, null, f + ':' + (i + 1) + ' sets ' + (m && m[0]) + '; use var(--neutral-N)');
    });
  }
  const theme = read('00i_CasTheme.js');
  const scale = {};
  for (const n of [900, 800, 700, 600, 500, 300, 200, 100, 50]) {
    const m = new RegExp('--neutral-' + n + ':(#[0-9a-f]{6});', 'i').exec(theme);
    assert.ok(m, '--neutral-' + n + ' is defined once in 00i');
    scale[n] = m[1];
  }
  // The text steps are body text on white, the canvas and the lightest wash
  // (4.5:1); 700 is also a control's border (3:1, met by 4.5).
  const lum = (h) => { const c = h.slice(1).match(/../g).map((x) => { const v = parseInt(x, 16) / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  for (const t of [900, 800, 700]) {
    for (const bg of ['#FFFFFF', '#F6F4EE', scale[100]]) assert.ok(ratio(scale[t], bg) >= 4.5, '--neutral-' + t + ' on ' + bg + ': ' + ratio(scale[t], bg).toFixed(2));
  }
  const used = new Set(THEMED.flatMap((f) => [...read(f).matchAll(/var\(--neutral-(\d+)\)/g)].map((m) => m[1])));
  for (const n of used) assert.ok(n in scale, '--neutral-' + n + ' is not defined');
});

test('the emblem PNG (00j) is a PNG of its stated size, made from 00i\'s SVG as it is today', () => {
  const { CAS_EMBLEM_SVG } = loadGasFiles([THEME], ['CAS_EMBLEM_SVG']).exported;
  const { CAS_EMBLEM_PNG } = loadGasFiles([path.join(ROOT, 'cas-ccps', 'scripts', '00j_CasEmblemData.js')], ['CAS_EMBLEM_PNG']).exported;
  const png = Buffer.from(CAS_EMBLEM_PNG.base64, 'base64');
  assert.equal(png.subarray(1, 4).toString(), 'PNG');
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [CAS_EMBLEM_PNG.width, CAS_EMBLEM_PNG.height]);
  const { svgHash } = require('../../tools/cas-ccps/build-emblem-png.js');
  assert.equal(CAS_EMBLEM_PNG.svgHash, svgHash(CAS_EMBLEM_SVG), 'the SVG changed: run node tools/cas-ccps/build-emblem-png.js');
});
