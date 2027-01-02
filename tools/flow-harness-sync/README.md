# flow-harness-sync

The standard remedy for one specific class of duplication in this repo:
**the same constant or algorithm, hand-duplicated across two or more GAS
projects, with nothing watching for the copies drifting apart.** Written
up here as a named, repeatable playbook (process-hardening sprint, Phase
0c — see `archive/2026-27-Q1/meta/PROCESS_HARDENING_SPRINT.md`) after building the first real
instance of it, so the *next* occurrence is a known move instead of a
bespoke design exercise.

## When this applies

GAS gives each deployed project (`kos-personal`, `cas-ccps`'s 9
sub-projects, `leader-hub`) its own execution scope — there is no
`import`/cross-project function call, ever. When the *exact same* logic or
data genuinely needs to exist in two or more of them, someone writes it
twice, and nothing ever compares the copies again. That's exactly how the
AI-groundedness/plausibility gate's phrase lists drifted: `cas-ccps` caught
"could not open" and `leader-hub` didn't; `leader-hub` caught "insufficient
context" and `cas-ccps` didn't; neither realized until an external
redundancy review diffed all three by hand.

**This does NOT apply** to logic that's merely *similar* across systems —
input construction, output routing, and anything that depends on a
system's own architecture or FERPA boundary stays genuinely separate, per
`drive-curation/Flow_Harness_Extraction_Proposal_2026-09-10.md`'s own scope
line (not committed to this repo — an external proposal doc, referenced
here because its reasoning is directly relevant). Forcing a shared
abstraction over logic that's legitimately different per system produces a
config object flexible enough to be its own programming language — worse
than the duplication it replaces. This playbook is for the case where the
duplicated piece really is (or should be) byte-identical data or algorithm,
not merely shaped the same.

## The recipe

1. **A canonical source**, one file, under `shared/flow-harness/` — plain
   JSON for data (phrase lists, thresholds, stopwords), since every
   consuming file is either `.gs` or `.js` and can parse JSON's shape
   directly into whatever literal syntax it needs. Comment the file's own
   `$comment` key with why it exists and which systems read from it — the
   file itself is the reference, not a separate doc that can drift from it.

2. **A generator**, `tools/flow-harness-sync/sync-<name>.js`, that does a
   **targeted, in-place replacement** of specific named `const` blocks in
   each consuming file — never a full-file rewrite. Same shape
   `tools/cas-ccps/generate-flow-prompts.js` already established for prompt
   constants: read the canonical source, render each target's constant in
   that file's own literal syntax (an array, an object, a bare number —
   whatever it already is), regex-replace the existing `const NAME = ...;`
   block, and diff before writing so an unchanged file is a true no-op.
   Support a `--check` mode that reports drift without writing, and export
   the diffing logic (`computeUpdates()` or equivalent) so a gas-lint check
   can call it directly instead of shelling out.

   **The one-time manual step**: a target constant has to already exist in
   the consuming file before the generator can find-and-replace it. If a
   system doesn't have the constant yet (this happened for `kos-personal`,
   which had no phrase-list check at all before the plausibility-gate
   consolidation), introduce it by hand first — with a real initial value,
   since the generator's first run will immediately overwrite it and prove
   the round-trip is correct. The generator's job is keeping something in
   sync going forward, not originating it.

3. **A gas-lint check** that calls the generator's `--check`-equivalent
   logic and reports drift the same way every other `gas-lint` finding is
   reported — so `node tools/gas-lint/check.js` stays the one command that
   catches this class of problem alongside everything else, rather than
   being one more tool someone has to remember to run separately.

4. **Tests** for the generator's pure rendering/diffing functions (not
   `main()` itself, which writes real files) plus a "drift guard" test that
   asserts the real, currently-committed consumer files still match what
   the generator would produce right now — the same role
   `tests/cas-ccps/flow-prompts.test.js`/`tests/kos-personal/flow-prompts.test.js`
   already play for prompt-constant drift.

## Worked example: the plausibility-gate phrase lists

- Canonical source: `shared/flow-harness/plausibility-phrases.json`
  (`nonAccessFragments`, `nonAccessPatterns`, `stopwords`, `distinguishingWordRegex`,
  `maxCandidates`).
- Generator: `sync-plausibility-phrases.js`, managing three named constants
  per consumer (`FI_NON_ACCESS_PATTERNS`/`FI_PLAUSIBILITY_STOPWORDS`/
  `FI_PLAUSIBILITY_MAX_CANDIDATES` in `cas-ccps`,
  `AI_NON_ACCESS_PATTERNS`/`AI_PLAUSIBILITY_STOPWORDS`/
  `AI_PLAUSIBILITY_MAX_CANDIDATES` in `leader-hub`,
  `SR_NON_ACCESS_PATTERNS`/`SR_GROUNDEDNESS_STOPWORDS`/
  `SR_GROUNDEDNESS_MAX_CANDIDATES` in `kos-personal` — three different
  naming conventions, because each system named its own constants
  independently before this existed; the generator's `TARGETS` array is
  where that per-system naming is declared, once, rather than assumed).
- gas-lint check: Check L, `checkPlausibilityGateDrift`
  (`tools/gas-lint/check.js`).
- Tests: `tests/tools/flow-harness-sync.test.js` (the drift guard plus unit
  tests for the rendering/diffing functions).

## Second instance: the deploy-version report (code, not data)

Structure audit 3.8 (2026-11-21). The report each Apps Script project sends
to deploy-drift had three hand copies, and they had drifted: only cas-ccps's
checked that the project's permissions were granted (#495), a gap any
project can have.

- Canonical source: `shared/deploy-report/deploy-version-report.js`, Apps
  Script itself, since what is shared is code: `_reportDeployVersion_`, the
  permission probes, the sender, and `_installDeployVersionReportTrigger_`.
  `DEPLOY_PROJECT_SCOPES` is left empty there and filled from every
  project's manifest, so the copies are byte-identical.
- Generator: `sync-deploy-report.js` replaces everything between its BEGIN
  and END lines in each target (cas-ccps `00_SharedConfig.js`, kos-personal
  `17_DeployVersionReport.gs`, leader-hub `DeployVersionReport.gs`). A
  block, not named constants, because the unit is a group of functions.
- What stays per project: the marker file with its stamped SHA, and the
  public `reportDeployVersion()` and whatever installs its trigger, each with
  that project's caller guard.
- Tests: `tests/tools/deploy-report-sync.test.js` (the copies match; no
  report or trigger outside the block; kos-personal and leader-hub fail on
  a missing permission) and the three systems' own report tests.
- Not done: generating the marker files at sync time. They are stamped by
  `tools/deploy-drift/stamp.js` and by `run.js` at push, so that change
  belongs with the deploy path, not here.

## Third instance: the sheet timestamp parser (code)

Sprint 1.2 (2026-11-28). A Studio flow writes "Now." as text ("October 20,
2026 at 3:29 AM EDT"), which `new Date()` reads as NaN. cas-ccps had a parser
(`sheetTimestampMs_`) since 2026-10-21; kos-personal had none, so a
harvested STUDIO_RETURN row with a text date was never pruned.

- Canonical source: `shared/sheet-timestamp/sheet-timestamp.js`.
- Generator: `sync-sheet-timestamp.js` replaces the block between its BEGIN
  and END lines in cas-ccps `00_SharedConfig.js` and kos-personal
  `31_SheetTimestamp.gs`. It and `sync-deploy-report.js` share
  `tools/lib/block-sync.js`, the block-replacing half both had needed.
- Tests: `tests/tools/sheet-timestamp-sync.test.js` (the copies match; no
  parser outside the block) and `tests/kos-personal/sheet-timestamp.test.js`
  (the text form, pruning).

Fourth: the run record (2026-12-21). Every system that records what its
checks, reports and previews logged holds the same recorder.

- Canonical source: `shared/run-record/run-record.js`.
- Generator: `sync-run-record.js` replaces the block between its BEGIN and
  END lines in cas-ccps `00r_RunRecord.js`, kos-personal `39_RunRecord.gs`
  and leader-hub `RunRecord.gs`. Each keeps its own name screen,
  `runRecordNames_()`, outside the block: CAS the Ledger's roster, the other
  two the capitalized words their own code uses (`tools/run-record/build-words.js`).
- Tests: `tests/tools/run-record-sync.test.js` and `tests/cas-ccps/run-record.test.js`.

## Adding a new managed constant to an existing sync script

Add the value to the canonical JSON, add a render call for it in the
generator (reusing `renderPatternArray`/`renderStopwordObject`/
`renderMaxCandidates`-style helpers where the shape already matches, or a
new one if it doesn't), and add the constant's name to each consumer's
entry in `TARGETS`. Run the generator once, confirm the diff looks right,
commit the result.

## Building a new sync script for a different duplication

Don't try to generalize `sync-plausibility-phrases.js` itself into a
framework for arbitrary duplications — write a new, separate
`sync-<name>.js` following the same four-part recipe above. Two instances
of a pattern is not yet a rule about how the third must look; premature
abstraction here would cost more than the small amount of boilerplate a
second script repeats.
