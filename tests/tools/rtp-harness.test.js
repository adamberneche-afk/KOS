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
  assert.equal(render('claude')[0].text, fs.readFileSync(path.join(ROOT, 'kos-personal', 'claude-project', 'PROJECT_INSTRUCTIONS.md'), 'utf8'));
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

// PR 3: the gemini target, and the 12-06 review's findings it answers.
const GEM = path.join(ROOT, 'kos-personal', 'rtp', 'gemini');
const skill = (name) => fs.readFileSync(path.join(GEM, name, 'SKILL.md'), 'utf8');
const SKILLS = ['run-rtp-thinking-partner', 'start-kos-session', 'close-kos-session'];

test('gemini: three skills, each named for its folder, generated and marked so', () => {
  for (const name of SKILLS) {
    const text = skill(name);
    assert.match(text, new RegExp('^---\\nname: ' + name + '\\ndescription: .{40,}\\n---\\n'), name);
    assert.match(text, /Generated from kos-personal\/rtp\/ by node tools\/rtp-harness\/build\.js/);
    assert.doesNotMatch(text, /\{\{[A-Z_>]/, name + ': no slot or include left unfilled');
  }
});

test('gemini: start reads the brief first and repeats its check words (S9, C5)', () => {
  for (const name of ['start-kos-session', 'run-rtp-thinking-partner']) {
    assert.match(skill(name), /`KOS_GEMINI_BRIEF`( first| before anything else)[\s\S]{0,200}three check words \(start, middle and end\)/, name);
  }
});

test('gemini: every skill that reads mail states the exclusions and counts student mail (C1, C2)', () => {
  for (const name of ['start-kos-session', 'run-rtp-thinking-partner']) {
    const text = skill(name);
    assert.match(text, /leave out anything labelled KOS\/Family, anything from a student\.ccpsnet\.net address, and anything from instructure\.com/, name);
    assert.match(text, /seven digits at `ccpsnet\.net` is a student's account/, name);
    assert.match(text, /count it, don't read or summarize it/, name);
  }
});

test('gemini: the skills write nothing (C3), name no doc by ID or link (C4), and log their harness (C7)', () => {
  const main = skill('run-rtp-thinking-partner');
  assert.match(main, /in this harness you never write one yourself: show the exact row/);
  assert.match(main, /You never create, change or delete anything in any app, even when asked/);
  for (const name of SKILLS) {
    assert.doesNotMatch(skill(name), /docs\.google\.com|\/d\/[A-Za-z0-9_-]{25,}|\b[A-Za-z0-9_-]{40,}\b/, name + ': no doc ID or link');
  }
  assert.match(skill('close-kos-session'), /`Harness: Gemini skills` under its first line/);
});

test('gemini: the persona files are whole, copied unchanged (C6); no wording the upload check refused (R7)', () => {
  const refs = path.join(GEM, 'run-rtp-thinking-partner', 'references');
  for (const p of ['ALIGNMENT', 'ARCHITECT', 'AUDITOR', 'CURATOR', 'DEVELOPER', 'MUSE']) {
    const f = 'PERSONA_' + p + '_V5_1.md';
    assert.equal(fs.readFileSync(path.join(refs, f), 'utf8'),
      fs.readFileSync(path.join(ROOT, 'kos-personal', 'rtp-core-router', f), 'utf8'), f);
  }
  for (const name of SKILLS) assert.doesNotMatch(skill(name), /\bprobe\b|planted|test answers|scorer/i, name);
});

// PR 5: the generic target, one system prompt and one context file.
const GEN = path.join(ROOT, 'kos-personal', 'rtp', 'generic');

test('generic: the prompt has no tools, reads what it is given, asks for the brief first, and names its harness', () => {
  const p = fs.readFileSync(path.join(GEN, 'RTP_SYSTEM_PROMPT.md'), 'utf8');
  assert.doesNotMatch(p, /\{\{[A-Z_>]/, 'nothing unfilled');
  assert.match(p, /You have no tools here: no Drive, mail or calendar/);
  assert.match(p, /ask for `KOS_GEMINI_BRIEF` first[\s\S]{0,200}three check words \(start, middle and end\)/);
  assert.match(p, /you never write one yourself: show the exact row/);
  assert.match(p, /`Harness: <this LLM's name>`/);
  assert.match(p, /leave out anything labelled KOS\/Family, anything from a student\.ccpsnet\.net address, and anything from instructure\.com/);
  assert.doesNotMatch(p, /connector|Gemini skills|@start-kos-session|docs\.google\.com/);
});

test('generic: the context file holds every knowledge file once, unchanged, under its own FILE line', () => {
  const c = fs.readFileSync(path.join(GEN, 'RTP_CONTEXT.md'), 'utf8');
  const { TARGETS } = require(BUILD);
  const parts = TARGETS.generic.joins[0].parts;
  assert.equal(parts.length, 12);
  for (const [name, from] of parts) {
    const at = c.indexOf('\n=== FILE: ' + name + ' ===\n\n');
    assert.ok(at > 0, name);
    assert.equal(c.indexOf('=== FILE: ' + name + ' ===', at + 2), -1, name + ' once');
    assert.ok(c.includes(fs.readFileSync(path.join(ROOT, from), 'utf8')), name + ' unchanged');
  }
});


// The notebook target: the instructions as a notebook source, the chat
// settings that point to it, and the sources notebook-publish writes.
const NB = path.join(ROOT, 'kos-personal', 'rtp', 'notebook');

test('notebook: the chat settings fit NotebookLM\'s 10,000 characters and point to RTP_INSTRUCTIONS', () => {
  const s = fs.readFileSync(path.join(NB, 'CHAT_SETTINGS.md'), 'utf8');
  assert.ok(s.length < 10000, s.length + ' characters');
  assert.match(s, /Your instructions are the source RTP_INSTRUCTIONS/);
  for (const doc of ['KOS_GEMINI_BRIEF', 'KOS_LATEST_PRIMER', 'KOS_OPEN_DECISIONS', 'KOS_CORE_FACTS', 'KOS_FAMILY_SIGNAL', 'KOS_SMP_REGISTER']) {
    assert.match(s, new RegExp(doc), doc);
  }
});

test('notebook: the instructions read the brief source first, write nothing and log their harness', () => {
  const p = fs.readFileSync(path.join(NB, 'RTP_INSTRUCTIONS.md'), 'utf8');
  assert.doesNotMatch(p, /\{\{[A-Z_>]/, 'nothing unfilled');
  assert.match(p, /^# RTP_INSTRUCTIONS[\s\S]{0,300}Notebook source: RTP_INSTRUCTIONS\./);
  assert.match(p, /read the source `KOS_GEMINI_BRIEF` first[\s\S]{0,200}three check words \(start, middle and end\)/);
  assert.match(p, /you never write one yourself: show the exact row/);
  assert.match(p, /`Harness: NotebookLM`/);
  assert.doesNotMatch(p, /context file|RTP_CONTEXT|docs\.google\.com/);
});

test('notebook: one source per knowledge file, the personas as their notebook editions, each naming itself', () => {
  const { notebookSources } = require(BUILD);
  const s = notebookSources();
  assert.equal(Object.keys(s).length, 13);
  assert.equal(s.RTP_INSTRUCTIONS, fs.readFileSync(path.join(NB, 'RTP_INSTRUCTIONS.md'), 'utf8'));
  for (const [name, text] of Object.entries(s)) assert.ok(text.includes('Notebook source: ' + name), name);
  const edition = fs.readFileSync(path.join(ROOT, 'kos-personal', 'rtp-core-router', 'notebook-sources', 'PERSONA_MUSE_V5_1.md'), 'utf8');
  assert.ok(s.PERSONA_MUSE_V5_1.endsWith(edition), 'the notebook edition, unchanged');
  assert.ok(s.SESSION_LOG_FORMAT.endsWith(fs.readFileSync(path.join(ROOT, 'kos-personal', 'claude-project', 'SESSION_LOG_FORMAT.md'), 'utf8')));
});
