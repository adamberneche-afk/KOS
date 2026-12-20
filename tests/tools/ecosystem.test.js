'use strict';
// tools/ecosystem/build-ecosystem.js writes the ecosystem map
// (meta/ecosystem/ECOSYSTEM.md) from meta/ecosystem/Ecosystem.json. These checks
// keep the map honest: the products and their folders exist, every interface's
// proof still matches the code, every coupling names real files, each product's
// licence header says its name (or the mismatch is on the known list), and the
// written map is current.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { build, load } = require('../../tools/ecosystem/build-ecosystem.js');

const ROOT = path.join(__dirname, '..', '..');
const e = load();
const ids = e.products.map((p) => p.id);

test('there are three products, each with a folder, a README and a licence', () => {
  assert.deepEqual(ids.slice().sort(), ['cas', 'leaderhub', 'rtp']);
  for (const p of e.products) {
    assert.ok(fs.existsSync(path.join(ROOT, p.folder, 'README.md')), p.folder + '/README.md');
    assert.ok(fs.existsSync(path.join(ROOT, p.folder, 'LICENSE')), p.folder + '/LICENSE');
    if (p.vocabulary) assert.ok(fs.existsSync(path.join(ROOT, p.vocabulary)), p.vocabulary);
  }
});

test('each product\'s name is in its own README, and its licence header matches or is a known mismatch', () => {
  const known = new Map(e.known_inconsistencies.map((k) => [k.file, k]));
  for (const p of e.products) {
    assert.match(fs.readFileSync(path.join(ROOT, p.folder, 'README.md'), 'utf8'), new RegExp(p.expansion, 'i'), p.name + ' README says ' + p.expansion);
    const first = fs.readFileSync(path.join(ROOT, p.folder, 'LICENSE'), 'utf8').split('\n')[0].toUpperCase();
    const file = p.folder + '/LICENSE';
    if (first.includes(p.expansion.toUpperCase())) {
      assert.ok(!known.has(file), file + ' is fixed: remove it from known_inconsistencies');
    } else {
      const k = known.get(file);
      assert.ok(k, file + ' says "' + first + '" and is not on the known list');
      assert.ok(first.includes(k.found), file + ' no longer says "' + k.found + '": update the entry');
    }
  }
});

test('every interface joins two products, names real files, and its proof still matches', () => {
  for (const i of e.interfaces) {
    assert.ok(ids.includes(i.from) && ids.includes(i.to) && i.from !== i.to, i.id);
    for (const f of ['carries', 'never', 'change_rule']) assert.ok(String(i[f] || '').trim(), i.id + ' ' + f);
    for (const f of i.files) assert.ok(fs.existsSync(path.join(ROOT, f)), f);
    assert.ok(i.proof.length > 0, i.id);
    for (const p of i.proof) {
      assert.ok(i.files.includes(p.file), p.file);
      assert.match(fs.readFileSync(path.join(ROOT, p.file), 'utf8'), new RegExp(p.pattern, 'i'), i.id + ': re-check "' + p.pattern + '" in ' + p.file);
    }
  }
});

// CAS reaches RTP by two docs: the counts-only attention signal and the
// Family Mail Sentinel's redacted signal. Neither carries a name, and a
// third path is a decision, not a drift.
test('CAS reaches RTP only through its two named, name-free signals', () => {
  const casToKos = e.interfaces.filter((i) => i.from === 'cas' && i.to === 'rtp');
  assert.deepEqual(casToKos.map((i) => i.id).sort(), ['cas-attention-signal', 'cas-family-signal']);
  for (const i of casToKos) assert.match(i.never, /names/i, i.id);
  assert.match(casToKos.find((i) => i.id === 'cas-attention-signal').carries, /counts/i);
  assert.equal(e.interfaces.filter((i) => i.from === 'rtp').length, 0, 'RTP has no outgoing interface');
});

test('every coupling and shared item names things that exist', () => {
  for (const c of e.couplings) for (const f of c.files) assert.ok(fs.existsSync(path.join(ROOT, f)), f);
  for (const s of e.shared) assert.ok(fs.existsSync(path.join(ROOT, s.where)), s.where);
});

test('the name of the whole is decided, and no product is called by it', () => {
  assert.equal(e.umbrella.status, 'decided');
  assert.ok(e.umbrella.name && e.umbrella.expansion && e.umbrella.decision);
  for (const p of e.products) assert.notEqual(p.name, e.umbrella.name, p.id + ' must not share the name of the whole');
});

test('the repo\'s own title and intro call the whole KOS and the kos-personal system RTP', () => {
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  assert.match(readme.split('\n')[0], /^# KOS$/);
  assert.match(readme, /`kos-personal\/` is RTP/);
  assert.doesNotMatch(readme, /kos-personal\/`[^\n]*Knowledge Operating System v8/);
});

test('the written map matches what the generator produces now', () => {
  const rel = e.product.out;
  const file = path.join(ROOT, rel);
  assert.ok(fs.existsSync(file), rel + ' exists: run node tools/ecosystem/build-ecosystem.js');
  assert.equal(fs.readFileSync(file, 'utf8'), build().outputs[rel], rel + ' is out of date');
});
