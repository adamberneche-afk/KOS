#!/usr/bin/env node
'use strict';
/**
 * The RTP vocabulary: what RTP (the Recursive Thought Partner, kos-personal/)
 * calls things, what it may claim, and what it must not claim.
 * kos-personal/data/Vocabulary.json is the one source (clasp never pushes it:
 * kos-personal/.claspignore is an allowlist); this tool writes
 * kos-personal/docs/VOCABULARY.md and checks RTP's docs and web-app text
 * against the retired claims. Same engine as CAS:
 * tools/ecosystem/vocabulary-lib.js.
 *
 *   node tools/kos-personal/build-vocabulary.js           write VOCABULARY.md
 *   node tools/kos-personal/build-vocabulary.js --check   exit 1 if stale or a retired claim is in scope
 *   node tools/kos-personal/build-vocabulary.js --scan    print every hit
 */
const lib = require('../ecosystem/vocabulary-lib.js');

const SOURCE = 'kos-personal/data/Vocabulary.json';
const MD = 'VOCABULARY.md';

function load() { return lib.load(SOURCE); }
function build() { const b = lib.build(SOURCE); return { vocabulary: b.vocabulary, outputs: { [MD]: b.outputs[b.vocabulary.product.out] } }; }

if (require.main === module) lib.run(SOURCE, process.argv);
module.exports = { build, load, scan: lib.scan, scanText: lib.scanText, listFiles: lib.listFiles, renderMd: lib.renderMd, MD };
