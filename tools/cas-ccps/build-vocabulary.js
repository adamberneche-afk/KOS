#!/usr/bin/env node
'use strict';
/**
 * The CAS vocabulary: what CAS calls things, what it may claim, and what it
 * must not claim. cas-ccps/data/Vocabulary.json is the one source; this tool
 * writes cas-ccps/docs/compliance/VOCABULARY.md and checks the docs and
 * student-facing strings against the retired claims. The engine is shared with
 * the other products: tools/ecosystem/vocabulary-lib.js.
 *
 *   node tools/cas-ccps/build-vocabulary.js           write VOCABULARY.md
 *   node tools/cas-ccps/build-vocabulary.js --check   exit 1 if stale or a retired claim is in scope
 *   node tools/cas-ccps/build-vocabulary.js --scan    print every hit
 */
const lib = require('../ecosystem/vocabulary-lib.js');

const SOURCE = 'cas-ccps/data/Vocabulary.json';
const MD = 'VOCABULARY.md';

function load() { return lib.load(SOURCE); }
function build() { const b = lib.build(SOURCE); return { vocabulary: b.vocabulary, outputs: { [MD]: b.outputs[b.vocabulary.product.out] } }; }

if (require.main === module) lib.run(SOURCE, process.argv);
module.exports = { build, load, scan: lib.scan, scanText: lib.scanText, listFiles: lib.listFiles, renderMd: lib.renderMd, MD };
