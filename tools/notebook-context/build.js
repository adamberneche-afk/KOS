#!/usr/bin/env node
'use strict';
// notebook-context — writes the "KOS Context" Gemini notebook: why KOS
// exists, each system's North Star, the value proposition and how the
// systems measure up to it, how they are built, and where the work is
// going. A companion to tools/notebook-codebase/ (the code itself).
// Output: meta/notebook-context/KOS_CONTEXT_*.md.
//
//   node tools/notebook-context/build.js           write the sources
//   node tools/notebook-context/build.js --check   exit 1 if any differs from disk
//   ... --out <dir>                                write to (or check) another folder
//
// Unlike the codebase notebook, this one is chosen by hand: SOURCES below
// names every file, and a missing one stops the build. The dated files in
// meta/ are found by name instead (datedFiles): the newest HANDOFF_<date>.md,
// every PLAN_<month>.md newest first, and every SPRINTS_<month>.md oldest
// first, so a new handoff or sprint plan needs no edit here; the guide's
// `meta/HANDOFF_<date>.md` is written as the newest one's name. The first source
// is meta/notebook-context/GUIDE.md, written for the notebook (what KOS
// is, the North Stars, the value proposition by audience, which sources
// are dated); edit it there, never in the output. The rest are copies,
// one section per file headed by its path, the same shape as the codebase
// notebook (its htmlToText and demote), so an answer says which document
// it came from. The output is not committed (.gitignore), like the
// codebase notebook's.

const fs = require('fs');
const path = require('path');
const { demote, htmlToText, resolveOutDir, displayDir } = require('../notebook-codebase/build.js');

const ROOT = path.join(__dirname, '..', '..');
const OUT_DIR = path.join(ROOT, 'meta', 'notebook-context');
const GUIDE = 'meta/notebook-context/GUIDE.md';
const GUIDE_NAME = 'KOS_CONTEXT_00_GUIDE';
const WORD_TARGET = 200000;

const SOURCES = [
  { name: 'KOS_CONTEXT_NORTH_STAR', title: 'What each system is for, in its own words', files: [
    'kos-personal/KOS_WHITE_PAPER.md',
    'archive/2026-27-Q2/cas-ccps/docs/PLATFORM_DOCUMENTATION.html',
    'cas-ccps/docs/CAS_ContextualGates_DesignPrinciples.html',
    'leader-hub/LEADERHUB_PRINCIPLES.md',
  ] },
  { name: 'KOS_CONTEXT_FOUNDATIONS', title: 'The Economics of Depth: the thesis under the whole project, and its assumptions audit', files: [
    'drive-curation/Economics_of_Depth_White_Paper.md',
    'drive-curation/Assumptions_Deep_Dive_v2.md',
  ] },
  { name: 'KOS_CONTEXT_VALUE', title: 'Value proposition, the case for change, and how the systems measure up', files: [
    'archive/summer-2026/meta/CODEBASE_REVIEW.md',
    'cas-ccps/docs/IMPACT_DASHBOARD.html',
    'archive/2026-27-Q2/meta/PRD_CAS_RESEARCH_PIVOT.md',
    'archive/2026-27-Q1/meta/PRODUCT_EXPERIENCE_GAP_AUDIT.md',
    'archive/2026-27-Q1/meta/UX_AUDIT_2026-10-22.md',
  ] },
  { name: 'KOS_CONTEXT_SYSTEMS', title: 'How the three systems are built and fit together', files: [
    'README.md',
    'kos-personal/README.md',
    'kos-personal/docs/architecture.md',
    'kos-personal/docs/runtime-reference.md',
    'kos-personal/docs/vector-weight-calculation.md',
    'kos-personal/docs/registrar-cog-relay.md',
    'kos-personal/docs/license.md',
    'cas-ccps/README.md',
    'cas-ccps/docs/features/settings.md',
    'cas-ccps/docs/features/lesson-schedule.md',
    'cas-ccps/docs/features/lesson-parts.md',
    'cas-ccps/docs/features/turn-in-codes.md',
    'cas-ccps/docs/SYSTEM_ARCHITECTURE.html',
    'leader-hub/README.md',
    'leader-hub/docs/status.md',
    'leader-hub/docs/oauth-crash-and-diagnostics.md',
    'leader-hub/docs/ai-drafting.md',
    'leader-hub/docs/settings.md',
    'leader-hub/docs/dsp-framework-content-removed.md',
    'leader-hub/docs/organizations.md',
    'leader-hub/docs/pacing-and-calendar-import.md',
    'leader-hub/docs/cas-ccps-integration.md',
    'leader-hub/docs/hardcoded-credentials-cleanup.md',
    'leader-hub/docs/src-split.md',
    'leader-hub/docs/jj1-server-deployed-web-app.md',
    'leader-hub/docs/deploy-drift-self-report.md',
    'meta/FLOW_DOCTRINE.md',
  ] },
  { name: 'KOS_CONTEXT_DIRECTION', title: 'Where the work stands and where it is going', dated: true, files: [
    'meta/QUEUE.md',
    'meta/BACKLOG.md',
    'archive/2026-27-Q1/meta/CAS_DESIGN_THREADS_2026-10-16.md',
    'archive/2026-27-Q1/meta/CAS_COGNITIVE_EXHAUST_2026-10-16.md',
  ] },
];

const HANDOFF_TOKEN = 'meta/HANDOFF_<date>.md';

// The dated files in a meta/ folder, by the date in their names:
// { plans (newest first), handoff (the newest), sprints (oldest first) }.
// No handoff or no plan stops the build: the notebook would say nothing
// about where the work stands.
function datedFiles(metaDir) {
  const dir = metaDir || path.join(ROOT, 'meta');
  const names = fs.readdirSync(dir);
  const pick = (re) => names.filter((n) => re.test(n)).sort();
  const handoffs = pick(/^HANDOFF_\d{4}-\d{2}-\d{2}\.md$/);
  // A plan is PLAN_<yyyy-MM>.md or a named one, PLAN_<NAME>_<yyyy-MM>.md;
  // newest first by the month in the name.
  const month = (n) => n.match(/(\d{4}-\d{2})\.md$/)[1];
  const plans = pick(/^PLAN_(?:[A-Z][A-Z_]*_)?\d{4}-\d{2}\.md$/)
    .sort((x, y) => month(x).localeCompare(month(y)) || y.localeCompare(x));
  const sprints = pick(/^SPRINTS_\d{4}-\d{2}\.md$/);
  if (!handoffs.length) throw new Error('notebook-context: no meta/HANDOFF_<yyyy-MM-dd>.md');
  if (!plans.length) throw new Error('notebook-context: no meta/PLAN_<yyyy-MM>.md');
  const rel = (n) => 'meta/' + n;
  return { plans: plans.reverse().map(rel), handoff: rel(handoffs[handoffs.length - 1]), sprints: sprints.map(rel) };
}

// A source's files: the dated ones first (plans, the handoff, the sprints),
// then its listed ones.
function filesOf(s, dated) {
  return s.dated ? dated.plans.concat([dated.handoff], dated.sprints, s.files) : s.files;
}

const words = (s) => (s.match(/\S+/g) || []).length;
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n').trim();

// The guide as the notebook gets it: GUIDE.md with the newest handoff's name.
function renderGuide(text, dated) {
  return text.split(HANDOFF_TOKEN).join(dated.handoff);
}

function build() {
  const dated = datedFiles();
  const missing = SOURCES.flatMap((s) => s.files).concat(GUIDE).filter((p) => !fs.existsSync(path.join(ROOT, p)));
  if (missing.length) throw new Error('notebook-context: missing ' + missing.join(', ') + ' (update SOURCES)');
  const outputs = {};
  const summary = [];
  outputs[GUIDE_NAME + '.md'] = renderGuide(read(GUIDE), dated) + '\n';
  summary.push({ name: GUIDE_NAME, files: [GUIDE], words: words(outputs[GUIDE_NAME + '.md']) });
  for (const s of SOURCES) {
    const files = filesOf(s, dated);
    const parts = files.map((p) => {
      const body = demote(p.endsWith('.html') ? htmlToText(read(p)) : read(p));
      return '## ' + s.name + ' · ' + p + '\n\nFile: `' + p + '`\n\n' + body + '\n';
    });
    // "point-in-time" is one of doc-currency's superseded markers: the copies
    // are checked once, where they live, not again here (the guide's copy
    // carries no marker, so it is checked).
    const text = '# ' + s.name + ' — ' + s.title + '\n\nNotebook source: ' + s.name + '.\n\n' +
      'A point-in-time copy, made by `tools/notebook-context/build.js`, of ' + files.length + ' repo file(s), ' +
      'each its own section headed by its path. Read `' + GUIDE_NAME + '` first: it says which of these are ' +
      'current and which are dated. Do not edit; regenerate.\n\n' + parts.join('\n');
    outputs[s.name + '.md'] = text;
    summary.push({ name: s.name, files: files, words: words(text) });
  }
  return { outputs, summary };
}

function main() {
  const check = process.argv.includes('--check');
  const outDir = resolveOutDir(OUT_DIR);
  const { outputs, summary } = build();
  let stale = 0;
  if (!check) fs.mkdirSync(outDir, { recursive: true });
  Object.keys(outputs).sort().forEach((file) => {
    const target = path.join(outDir, file);
    const current = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : null;
    if (current === outputs[file]) return;
    stale++;
    if (check) console.log('stale: ' + displayDir(outDir) + file);
    else fs.writeFileSync(target, outputs[file]);
  });
  if (!check) {
    fs.readdirSync(outDir).filter((f) => /^KOS_CONTEXT_.*\.md$/.test(f) && !outputs[f])
      .forEach((f) => fs.unlinkSync(path.join(outDir, f)));
  }
  summary.forEach((s) => {
    console.log(s.name.padEnd(26) + String(s.files.length).padStart(3) + ' files ' +
      s.words.toLocaleString('en-US').padStart(8) + ' words' + (s.words > WORD_TARGET ? '  (large: consider splitting)' : ''));
  });
  if (check) {
    console.log(stale ? stale + ' source(s) stale. Run node tools/notebook-context/build.js' + (outDir === OUT_DIR ? '' : ' --out "' + outDir + '"') : 'All sources current.');
    process.exit(stale ? 1 : 0);
  }
  console.log((stale ? 'Wrote ' + stale : 'No changes to') + ' source(s) in ' + displayDir(outDir) + '.');
}

module.exports = { build, datedFiles, filesOf, renderGuide, HANDOFF_TOKEN, SOURCES, GUIDE, GUIDE_NAME, WORD_TARGET };

if (require.main === module) main();
