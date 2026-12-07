'use strict';
// tools/rtp-harness/build.js (the RTP on any LLM, PR 2): the claude target,
// built from kos-personal/rtp/core/ and its adapter, is today's
// PROJECT_INSTRUCTIONS.md byte for byte; the core names no connector or
// product; a slot the core names and the adapter lacks, or the reverse, fails.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const BUILD = path.join(ROOT, 'tools', 'rtp-harness', 'build.js');
const CORE = path.join(ROOT, 'kos-personal', 'rtp', 'core');

test('the claude target is the committed PROJECT_INSTRUCTIONS.md, byte for byte (--check)', () => {
  execFileSync(process.execPath, [BUILD, '--check'], { cwd: ROOT });
  const { render } = require(BUILD);
  assert.equal(render('claude'), fs.readFileSync(path.join(ROOT, 'kos-personal', 'claude-project', 'PROJECT_INSTRUCTIONS.md'), 'utf8'));
});

test('the core is harness-neutral: no connector, no product, no app chips', () => {
  for (const f of fs.readdirSync(CORE)) {
    const text = fs.readFileSync(path.join(CORE, f), 'utf8');
    for (const word of [/connector/i, /Gemini/, /Claude Project/, /Google (Sheets|Calendar)/, /@(Startup|Gmail|Closeout)/]) {
      assert.doesNotMatch(text, word, f + ' names ' + word);
    }
  }
});

test('a slot missing from the adapter, or one the core never uses, fails the build', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rtp-harness-'));
  const copy = (from, to) => fs.cpSync(from, to, { recursive: true });
  copy(path.join(ROOT, 'kos-personal', 'rtp'), path.join(tmp, 'kos-personal', 'rtp'));
  copy(path.join(ROOT, 'tools', 'rtp-harness'), path.join(tmp, 'tools', 'rtp-harness'));
  const slotsFile = path.join(tmp, 'kos-personal', 'rtp', 'adapters', 'claude', 'slots.json');
  const slots = JSON.parse(fs.readFileSync(slotsFile, 'utf8'));
  const { render } = require(path.join(tmp, 'tools', 'rtp-harness', 'build.js'));
  fs.writeFileSync(slotsFile, JSON.stringify(Object.assign({}, slots, { NEVER_USED: 'x' })));
  assert.throws(() => render('claude'), /defines slots the core never uses: NEVER_USED/);
  const less = Object.assign({}, slots);
  delete less.INVOKE_START;
  fs.writeFileSync(slotsFile, JSON.stringify(less));
  assert.throws(() => render('claude'), /names slots the adapter lacks: INVOKE_START/);
});
