'use strict';
// tools/kos-personal/build-vocabulary.js writes the RTP vocabulary (RTP lives in kos-personal/) from
// kos-personal/data/Vocabulary.json and scans the KOS docs and web-app text for
// retired claims. These checks keep the source well formed, tie every claim to
// files that still say it, tie the plain-word terms to the app's own Terms
// panel, and keep the written file current.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { build, load, scan, scanText, MD } = require('../../tools/kos-personal/build-vocabulary.js');

const ROOT = path.join(__dirname, '..', '..');
const v = load();

test('there is a definition for each audience, and each says AI and RTP', () => {
  assert.deepEqual(Object.keys(v.definitions).sort(), ['adopter', 'district', 'user']);
  for (const [who, text] of Object.entries(v.definitions)) {
    assert.match(text, /\bAI\b/, who);
    assert.match(text, /\bRTP\b/, who);
  }
});

test('the user definition says the person decides, and the district one says KOS is separate from CAS', () => {
  assert.match(v.definitions.user, /you decide/i);
  assert.match(v.definitions.district, /separate from CAS/i);
  assert.match(v.definitions.district, /no student records/i);
  assert.match(v.definitions.district, /district account/i);
});

test('every plain-word term that claims to be in the app is in the app\'s Terms panel', () => {
  const html = fs.readFileSync(path.join(ROOT, 'kos-personal', '8_WebApp_UI.html'), 'utf8');
  const inApp = v.terms.filter((t) => t.in_app);
  assert.ok(inApp.length >= 10);
  for (const t of inApp) assert.match(html, new RegExp(t.app_pattern), t.term + ' is in 8_WebApp_UI.html');
  for (const t of v.terms) for (const k of ['term', 'means', 'say', 'avoid']) assert.ok(String(t[k] || '').trim(), t.term + ' ' + k);
});

test('every claim that can be said today names real files, and its proof still matches', () => {
  assert.ok(v.claims.today.length >= 8);
  for (const c of v.claims.today) {
    for (const f of c.files) assert.ok(fs.existsSync(path.join(ROOT, f)), f + ' exists');
    assert.ok(c.proof && c.proof.length > 0, c.claim);
    for (const p of c.proof) {
      assert.ok(c.files.includes(p.file), p.file + ' is one of the claim\'s files');
      assert.match(fs.readFileSync(path.join(ROOT, p.file), 'utf8'), new RegExp(p.pattern, 'i'), c.claim + ': re-check "' + p.pattern + '" in ' + p.file);
    }
  }
});

test('pending claims say what they wait on, and the district disclosure and SMP-004 are among them', () => {
  for (const c of v.claims.pending) assert.ok(c.needs && c.needs.length > 10, c.claim);
  assert.ok(v.claims.pending.some((c) => /district has been told/i.test(c.claim)));
  assert.ok(v.claims.pending.some((c) => /SMP-004/.test(c.claim)));
});

test('Seven Bridges is the name, and it is not counted as seven advisors', () => {
  const t = v.terms.find((x) => x.term === 'Seven Bridges');
  assert.ok(t && /not a count/i.test(t.means) && /six advisors/i.test(t.means));
  assert.ok(v.rules.some((r) => /not a count/i.test(r)));
});

test('retired claims compile, say why, and are not used by the claims or definitions', () => {
  for (const r of v.retired) {
    assert.ok(['fail', 'review'].includes(r.severity) && r.why && r.say_instead, r.id);
    const re = new RegExp(r.pattern, 'i');
    for (const text of [...Object.values(v.definitions), ...v.claims.today.map((c) => c.claim), ...v.labels.map((l) => l.wording)]) assert.ok(!re.test(text), '"' + text + '" uses ' + r.id);
  }
});

test('the scanner finds a planted retired claim and a planted review phrase', () => {
  assert.equal(scanText(v, 'RTP is a post-training architecture.', 'x.md')[0].severity, 'fail');
  assert.equal(scanText(v, '# Knowledge Operating System v8.0', 'x.md')[0].severity, 'fail');
  assert.equal(scanText(v, 'KOS is the system that remembers', 'x.md')[0].severity, 'review');
  assert.equal(scanText(v, 'a council of seven advisors', 'x.md')[0].severity, 'fail');
  assert.equal(scanText(v, 'it is air-gapped', 'x.md')[0].severity, 'review');
  assert.deepEqual(scanText(v, 'You decide what becomes a core fact.', 'x.md'), []);
});

test('no retired claim (severity fail) is in the RTP docs or web app', () => {
  assert.deepEqual(scan(v).filter((h) => h.severity === 'fail').map((h) => h.id + ' ' + h.file + ':' + h.line), []);
});

test('the written vocabulary matches what the generator produces now', () => {
  const file = path.join(ROOT, 'kos-personal', 'docs', MD);
  assert.ok(fs.existsSync(file), MD + ' exists: run node tools/kos-personal/build-vocabulary.js');
  assert.equal(fs.readFileSync(file, 'utf8'), build().outputs[MD], MD + ' is out of date');
});
