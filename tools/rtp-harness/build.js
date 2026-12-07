#!/usr/bin/env node
'use strict';
/**
 * The RTP's harnesses from one core (meta/design/RTP_ANY_HARNESS_DESIGN.md,
 * PR 2). The core, kos-personal/rtp/core/, says what every harness must say;
 * an adapter, kos-personal/rtp/adapters/<target>/, fills the core's slots
 * and adds its own header. Targets so far: claude, which writes
 * kos-personal/claude-project/PROJECT_INSTRUCTIONS.md and must reproduce it
 * byte for byte.
 *
 *   {{> FILE.md}}   another core file, verbatim, in its place
 *   {{SLOT}}        the adapter's slots.json value for SLOT
 *
 * Every slot the core names must be in the adapter, and every slot the
 * adapter defines must be used, so neither drifts quietly.
 *
 *   node tools/rtp-harness/build.js            write every target
 *   node tools/rtp-harness/build.js --check    fail if a written file differs
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const CORE = path.join(ROOT, 'kos-personal', 'rtp', 'core');
const ADAPTERS = path.join(ROOT, 'kos-personal', 'rtp', 'adapters');

const TARGETS = {
  claude: { entry: 'RTP.md', out: path.join('kos-personal', 'claude-project', 'PROJECT_INSTRUCTIONS.md') },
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

/** One target's text: the adapter's header, then the core with its slots filled. */
function render(target) {
  const t = TARGETS[target];
  if (!t) throw new Error('unknown target: ' + target);
  const dir = path.join(ADAPTERS, target);
  const slots = JSON.parse(fs.readFileSync(path.join(dir, 'slots.json'), 'utf8'));
  const core = expandCore(t.entry);
  const used = new Set();
  const missing = new Set();
  const body = core.replace(SLOT_RE, (m, name) => {
    if (!(name in slots)) { missing.add(name); return m; }
    used.add(name);
    return slots[name];
  });
  if (missing.size) throw new Error(target + ': the core names slots the adapter lacks: ' + [...missing].join(', '));
  const unused = Object.keys(slots).filter((k) => !used.has(k));
  if (unused.length) throw new Error(target + ': the adapter defines slots the core never uses: ' + unused.join(', '));
  return fs.readFileSync(path.join(dir, 'HEADER.md'), 'utf8') + body;
}

function main(argv) {
  const check = argv.includes('--check');
  let stale = 0;
  for (const target of Object.keys(TARGETS)) {
    const out = path.join(ROOT, TARGETS[target].out);
    const text = render(target);
    const current = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : null;
    if (current === text) continue;
    if (check) {
      console.error('rtp-harness: ' + TARGETS[target].out + ' differs from the core and the ' + target +
        ' adapter. Edit kos-personal/rtp/, then run node tools/rtp-harness/build.js.');
      stale++;
    } else {
      fs.writeFileSync(out, text);
      console.log('wrote ' + TARGETS[target].out);
    }
  }
  return stale ? 1 : 0;
}

if (require.main === module) process.exit(main(process.argv.slice(2)));

module.exports = { render, expandCore, TARGETS };
