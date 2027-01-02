'use strict';
// Data quality in kos-personal's web app (Sprint 4.1, UX-016 + UX-018): the
// daily primer's flags (6's _primerDataQuality_), computed once per page load
// by getDataQuality() (32), on a "Needs you" item and a banner over Topic
// focus (32b, placed by 7's doGet). Nothing shows when there are no flags.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { loadGasFiles } = require('../harness/gas-sandbox');

const KP = path.join(__dirname, '..', '..', 'kos-personal');
const UI = fs.readFileSync(path.join(KP, '8_WebApp_UI.html'), 'utf8');
const SCRIPT = UI.slice(UI.indexOf('<script>') + '<script>'.length, UI.lastIndexOf('</script>'));
const BANNER = fs.readFileSync(path.join(KP, '32b_DataQualityBanner.html'), 'utf8');
const FLAGS = ['2 duplicate session group(s) are counted more than once in Vector State',
  '3 processed session(s) have no Vector State row yet (explainUnclassifiedSessions() says why, and what to run)'];

function between(src, start, end) {
  const a = src.indexOf(start);
  const b = src.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b >= 0, 'missing: ' + start);
  return src.slice(a, b);
}

test("getDataQuality passes on the primer's flags, and says so plainly when the check fails", () => {
  const all = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'tools', 'gas-lint', 'project-map.json'), 'utf8'))['kos-personal']
    .files.map((f) => path.join(__dirname, '..', '..', f));
  const env = loadGasFiles(all, ['getDataQuality']);
  env.sandbox._primerDataQuality_ = () => ({ flagged: true, flags: FLAGS, lines: [{ kind: 'p', text: 'not sent' }] });
  const ok = JSON.parse(JSON.stringify(env.exported.getDataQuality()));
  assert.deepEqual(ok, { success: true, flagged: true, flags: FLAGS }, 'flags only, not the primer doc lines');
  env.sandbox._primerDataQuality_ = () => { throw new Error('INDEX_ID missing'); };
  assert.deepEqual(JSON.parse(JSON.stringify(env.exported.getDataQuality())), { success: false, message: 'Data quality could not be checked.' });
});

test('a flagged result is a Needs you item on the System tab; none, or a failed check, adds nothing', () => {
  const ctx = { Date };
  vm.runInNewContext(between(SCRIPT, 'const needsState', 'function renderNeedsYou()') +
    '\nthis.out = { needsState, _needsItems_ };', ctx);
  const { needsState, _needsItems_ } = ctx.out;
  const items = () => JSON.parse(JSON.stringify(_needsItems_()));
  assert.ok('dataQuality' in needsState);
  needsState.dataQuality = { success: true, flagged: true, flags: FLAGS };
  assert.deepEqual(items().map((i) => [i.tab, i.anchor, i.text]), [['diag', 'dq-banner', '2 data-quality flags on Topic focus']]);
  needsState.dataQuality = { success: true, flagged: true, flags: FLAGS.slice(0, 1) };
  assert.equal(items()[0].text, '1 data-quality flag on Topic focus');
  needsState.dataQuality = { success: true, flagged: false, flags: [] };
  assert.deepEqual(items(), []);
  needsState.dataQuality = null;
  assert.deepEqual(items(), []);
});

function runBanner(answer) {
  const nodes = [];
  const list = { id: 'vec-list', parentNode: null };
  const parent = {
    insertBefore(el, ref) { assert.equal(ref, list); el.parentNode = parent; nodes.push(el); },
    removeChild(el) { nodes.splice(nodes.indexOf(el), 1); },
  };
  list.parentNode = parent;
  const calls = { renders: 0 };
  const ctx = {
    needsState: { dataQuality: undefined },
    renderNeedsYou() { calls.renders++; },
    esc: (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
    document: {
      getElementById: (id) => (id === 'vec-list' ? list : nodes.find((n) => n.id === id) || null),
      createElement: () => ({ style: {}, setAttribute(k, v) { this[k] = v; } }),
    },
    callServer(fn, args, ok, fail) { calls.fn = fn; calls.ok = ok; calls.fail = fail; },
  };
  vm.runInNewContext(BANNER.slice(BANNER.indexOf('<script>') + 8, BANNER.lastIndexOf('</script>')), ctx);
  if (answer !== undefined) calls.ok(answer);
  return { ctx, calls, nodes };
}

test('the banner sits over Topic focus with each flag, escaped, and goes when the flags do', () => {
  const r = runBanner({ success: true, flagged: true, flags: FLAGS.concat(['a <b>tag</b>']) });
  assert.equal(r.calls.fn, 'getDataQuality', 'one server call on load');
  assert.equal(r.calls.renders, 1, 'the Needs you strip is redrawn');
  assert.equal(r.nodes.length, 1);
  const box = r.nodes[0];
  assert.equal(box.id, 'dq-banner');
  assert.equal(box.role, 'note');
  assert.match(box.innerHTML, /^<strong>Read these numbers with care\.<\/strong> 3 data-quality flags:/);
  assert.match(box.innerHTML, /<li>2 duplicate session group\(s\)/);
  assert.match(box.innerHTML, /<li>a &lt;b&gt;tag&lt;\/b&gt;<\/li>/);
  r.ctx.renderDataQuality({ success: true, flagged: false, flags: [] });
  assert.equal(r.nodes.length, 0, 'no flags: no banner');
  assert.equal(r.ctx.needsState.dataQuality.flagged, false);
});

test('a failed call shows no banner and no item', () => {
  const r = runBanner();
  r.calls.fail(new Error('timeout'));
  assert.equal(r.nodes.length, 0);
  assert.equal(r.ctx.needsState.dataQuality, null);
});

test("doGet places the banner, and the primer's check stays where it is", () => {
  assert.match(fs.readFileSync(path.join(KP, '7_WebApp.gs'), 'utf8'), /template\.dataQualityBanner = dataQualityBannerHtml_\(\);/);
  assert.ok(UI.includes('<?!= dataQualityBanner ?>'));
  assert.ok(UI.indexOf('<?!= dataQualityBanner ?>') > UI.lastIndexOf('</script>'), 'after the page script, which defines needsState and callServer');
  assert.doesNotMatch(between(fs.readFileSync(path.join(KP, '4_Vector_Router.gs'), 'utf8'), 'function getVectorState()', '\n}\n'),
    /_primerDataQuality_/, 'not inside getVectorState (the primer would compute it twice)');
});
