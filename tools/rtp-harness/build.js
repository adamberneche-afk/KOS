#!/usr/bin/env node
'use strict';
/**
 * The RTP's harnesses from one core (meta/design/RTP_ANY_HARNESS_DESIGN.md,
 * PR 2). The core, kos-personal/rtp/core/, says what every harness must say;
 * an adapter, kos-personal/rtp/adapters/<target>/, fills the core's slots
 * and adds a header per file. Targets:
 *   claude  kos-personal/claude-project/PROJECT_INSTRUCTIONS.md, which it
 *           reproduced byte for byte when the core was cut from it
 *   gemini  kos-personal/rtp/gemini/: three skills (PR 3), each a SKILL.md
 *           from a core file, and the main skill's references, copied
 *           unchanged from the files the Claude Project carries
 *   generic kos-personal/rtp/generic/: one system prompt for any chat LLM
 *           and one context file joining the same knowledge files (PR 5)
 *   notebook kos-personal/rtp/notebook/: the instructions as a notebook
 *           source and the short chat settings that point to it;
 *           notebookSources() is the notebook's sources, which
 *           tools/notebook-publish writes into Google Docs after a push
 *
 *   {{> FILE.md}}   another core file, verbatim, in its place
 *   {{SLOT}}        the adapter's slots.json value for SLOT
 *
 * Every slot the core names must be in the adapter, and every slot the
 * adapter defines must be used by one of the target's files, so neither
 * drifts quietly.
 *
 *   node tools/rtp-harness/build.js            write every target
 *   node tools/rtp-harness/build.js --check    fail if a written file differs
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const CORE = path.join(ROOT, 'kos-personal', 'rtp', 'core');
const ADAPTERS = path.join(ROOT, 'kos-personal', 'rtp', 'adapters');

const KP = 'kos-personal';
const GEMINI = path.join(KP, 'rtp', 'gemini');
const ROUTER = path.join(KP, 'rtp-core-router');
const PERSONAS = ['ALIGNMENT', 'ARCHITECT', 'AUDITOR', 'CURATOR', 'DEVELOPER', 'MUSE'];
// The knowledge every harness carries beside its instructions: [name, source].
const KNOWLEDGE = [
  ...PERSONAS.map((p) => ['PERSONA_' + p + '_V5_1.md', path.join(ROUTER, 'PERSONA_' + p + '_V5_1.md')]),
  ['TURN_LOOP_REFERENCE.md', path.join(ROUTER, 'notebook-sources', 'TURN_LOOP_REFERENCE.md')],
  ...['COLD_BOOT_PROTOCOL.md', 'KILL_SWITCH_PROTOCOL.md', 'RULE_CONFLICT_RESOLUTION_PROTOCOL.md']
    .map((f) => [f, path.join(ROUTER, 'protocols', f)]),
  ['SESSION_LOG_FORMAT.md', path.join(KP, 'claude-project', 'SESSION_LOG_FORMAT.md')],
  ['FLOWS_BRIEFING.md', path.join(KP, 'claude-project', 'FLOWS_BRIEFING.md')],
];
const GENERIC = path.join(KP, 'rtp', 'generic');
const NOTEBOOK = path.join(KP, 'rtp', 'notebook');
// The notebook retrieves passages, not whole docs, so it takes the persona
// docs' notebook editions (each heading names its persona); the rest is the
// same knowledge every harness carries.
const NOTEBOOK_KNOWLEDGE = KNOWLEDGE.map(([name, from]) => (name.startsWith('PERSONA_')
  ? [name, path.join(ROUTER, 'notebook-sources', name)] : [name, from]));

// Each target: the files it writes from the core (header + entry) and the
// files it copies unchanged.
const TARGETS = {
  claude: {
    files: [{ out: path.join(KP, 'claude-project', 'PROJECT_INSTRUCTIONS.md'), header: 'HEADER.md', entry: 'RTP.md' }],
    copies: [],
  },
  gemini: {
    files: [
      { out: path.join(GEMINI, 'run-rtp-thinking-partner', 'SKILL.md'), header: 'run-rtp-thinking-partner.md', entry: 'RTP.md' },
      { out: path.join(GEMINI, 'start-kos-session', 'SKILL.md'), header: 'start-kos-session.md', entry: 'START.md' },
      { out: path.join(GEMINI, 'close-kos-session', 'SKILL.md'), header: 'close-kos-session.md', entry: 'CLOSE.md' },
    ],
    copies: KNOWLEDGE.map(([name, from]) => ({ out: path.join(GEMINI, 'run-rtp-thinking-partner', 'references', name), from }))
      .concat([{ out: path.join(GEMINI, 'close-kos-session', 'references', 'SESSION_LOG_FORMAT.md'),
        from: path.join(KP, 'claude-project', 'SESSION_LOG_FORMAT.md') }]),
  },
  generic: {
    files: [{ out: path.join(GENERIC, 'RTP_SYSTEM_PROMPT.md'), header: 'SYSTEM_HEADER.md', entry: 'RTP.md' }],
    copies: [],
    joins: [{ out: path.join(GENERIC, 'RTP_CONTEXT.md'), header: 'CONTEXT_HEADER.md', parts: KNOWLEDGE }],
  },
  notebook: {
    files: [{ out: path.join(NOTEBOOK, 'RTP_INSTRUCTIONS.md'), header: 'HEADER.md', entry: 'RTP.md' }],
    copies: [{ out: path.join(NOTEBOOK, 'CHAT_SETTINGS.md'), from: path.join(KP, 'rtp', 'adapters', 'notebook', 'CHAT_SETTINGS.md') }],
  },
};

const INCLUDE_RE = /\{\{> ([A-Z_]+\.md)\}\}/g;
const SLOT_RE = /\{\{([A-Z_]+)\}\}/g;

/** The core entry file with every include expanded (one level deep or more). */
function expandCore(file, seen) {
  const chain = seen || [];
  if (chain.includes(file)) throw new Error('core include loop: ' + chain.concat(file).join(' > '));
  const text = fs.readFileSync(path.join(CORE, file), 'utf8');
  return text.replace(INCLUDE_RE, (m, name) => expandCore(name, chain.concat(file)));
}

/** A target's outputs: [{ out, text }], every core file's slots filled and every copy read. */
function render(target) {
  const t = TARGETS[target];
  if (!t) throw new Error('unknown target: ' + target);
  const dir = path.join(ADAPTERS, target);
  const slots = JSON.parse(fs.readFileSync(path.join(dir, 'slots.json'), 'utf8'));
  const used = new Set();
  const missing = new Set();
  const fill = (text) => text.replace(SLOT_RE, (m, name) => {
    if (!(name in slots)) { missing.add(name); return m; }
    used.add(name);
    return slots[name];
  });
  // A header may place a core file too ({{> MAIL.md}}), so a skill used on
  // its own still carries the rules it needs.
  const outs = t.files.map((f) => {
    const header = fs.readFileSync(path.join(dir, f.header), 'utf8').replace(INCLUDE_RE, (m, name) => expandCore(name));
    return { out: f.out, text: fill(header) + fill(expandCore(f.entry)) };
  });
  if (missing.size) throw new Error(target + ': the core names slots the adapter lacks: ' + [...missing].join(', '));
  const unused = Object.keys(slots).filter((k) => !used.has(k));
  if (unused.length) throw new Error(target + ': the adapter defines slots the core never uses: ' + unused.join(', '));
  const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
  // A join: one file holding several, each under its own "=== FILE:" line, unchanged.
  const joins = (t.joins || []).map((j) => ({ out: j.out, text: fs.readFileSync(path.join(dir, j.header), 'utf8') +
    j.parts.map(([name, from]) => '\n=== FILE: ' + name + ' ===\n\n' + read(from)).join('') }));
  return outs.concat(t.copies.map((c) => ({ out: c.out, text: read(c.from) })), joins);
}

/**
 * The RTP notebook's sources, { name: text }: its instructions, then each
 * knowledge file under a header naming it, so a passage read back says
 * where it came from (and publish.js finds its "Notebook source:" line).
 */
function notebookSources() {
  const out = { RTP_INSTRUCTIONS: render('notebook').find((o) => o.out.endsWith('RTP_INSTRUCTIONS.md')).text };
  for (const [file, from] of NOTEBOOK_KNOWLEDGE) {
    const name = file.replace(/\.md$/, '');
    out[name] = `# ${name}\n\nNotebook source: ${name}. From the KOS repo, \`${from.split(path.sep).join('/')}\`, ` +
      `rewritten into this Doc after every full push.\n\n---\n\n` + fs.readFileSync(path.join(ROOT, from), 'utf8');
  }
  return out;
}

function main(argv) {
  const check = argv.includes('--check');
  let stale = 0;
  for (const target of Object.keys(TARGETS)) {
    for (const o of render(target)) {
      const out = path.join(ROOT, o.out);
      const current = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : null;
      if (current === o.text) continue;
      if (check) {
        console.error('rtp-harness: ' + o.out + ' differs from what kos-personal/rtp/ builds (' + target +
          '). Edit kos-personal/rtp/ (or the copied source), then run node tools/rtp-harness/build.js.');
        stale++;
      } else {
        fs.mkdirSync(path.dirname(out), { recursive: true });
        fs.writeFileSync(out, o.text);
        console.log('wrote ' + o.out);
      }
    }
  }
  return stale ? 1 : 0;
}

if (require.main === module) process.exit(main(process.argv.slice(2)));

module.exports = { render, expandCore, notebookSources, TARGETS };
