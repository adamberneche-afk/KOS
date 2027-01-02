# Technical Design: Fast Feedback

> **Status: Q3 built 2026-12-13** (see "Q3 as built": a traced map, not name matching, and the CI check still a report); Q8 rejected.

> **Filed 2026-12-09** for [`SPRINTS_2027-03.md`](../../archive/2026-27-Q2/meta/SPRINTS_2027-03.md) (items Q3 and Q8). Re-verify file references at pickup.

> **Reviewed 2026-12-12 against the code** (four reviewers, the operator's request). Verdicts: **Q3 adopt with changes, Q8 rejected.**
> - **Q3:** ship `--list` and the changed-files run; the CI mapper check runs as a report until it is accurate ("a check is accurate before it gates"). Most tests load explicit file lists through `loadGasFiles`, and `00_SharedConfig` is in most of them, so a change to 00 maps to nearly everything.
> - **Q8 rejected:** the decision log is written by an automated reviewer that commits to git, so a compaction PR conflicts with its appends whatever the in-file guard says; and a heartbeat test would fail `npm test` on the calendar date, for a cause outside the repo. At most, a one-off report of the log.

The full test run takes about four minutes (3,255 tests on Dec 9), and the only shortcut today is `check:fast`, which skips the tests. The decision log is the other drag: 153 of its 154 entries say `no_findings`, so it is long and says little.

## Principles that shape both items

- **CI stays complete.** The changed-files runner is for the loop at the desk. `npm test` and CI keep running everything, and nothing in this design weakens that.
- **A miss must be loud.** A mapper that quietly selects too few tests is worse than a slow run. When it cannot decide, it runs more.
- **Counts, not content.** The decision-log summary carries counts and dates.

## Q3: A changed-files test runner

**Problem.** A one-file change reruns 3,255 tests. The suite is split across `tests/cas-ccps` (160 files), `tests/kos-personal`, `tests/leaderhub` and `tests/tools`, and most tests load whole projects through `loadGasFiles` using `tools/gas-lint/project-map.json`.

**Design.**

- `tools/test-changed/run.js`, wired as `npm run test:changed`. The changed set is `git diff --name-only` against a base (default `HEAD`, plus untracked files), or an explicit `--files a b` list for a checkout that is not a git repository.
- Selection, in this order:
  1. A changed test file selects itself.
  2. A changed source file selects every test file whose text contains the file's name without its extension (for example `88_ConfigChangeLog`), and every test that loads that file's project through `project-map.json`.
  3. A changed data file under `cas-ccps/data/` selects the tests that name it, plus `data-axioms`.
  4. A **wide** file selects everything: the test harness, `tools/lib/`, `tools/gas-lint/` configuration, `package.json`, the shared config (`00_SharedConfig.js`) and anything not recognized at all.
- `--list` prints what would run and why, without running; the default run prints the count and an estimate (selected tests over the last full run's rate).
- A file under `tools/`, `cas-ccps/scripts/`, `kos-personal/scripts/` or `leader-hub/` that selects **no** tests fails unless it is on a named exceptions list with a reason. This is what makes a miss loud.
- A CI test runs the mapper over every source file in the repo and fails on any such file that is neither covered nor on the list.

**Acceptance.**

- On the real repo, a change to one numbered Ledger file selects its tests and the Ledger project's tests, and fewer than the whole suite.
- A change to `00_SharedConfig.js`, the harness or `package.json` selects everything.
- A changed test file selects only itself.
- An unrecognized path selects everything and prints why.
- With no git, `--files` works; with neither, it exits with a usage message.

**Q3 as built (2026-12-13).** Measured first: of 310 test files, 82 name `project-map.json` and 33 load whole projects by key, and many scan folders or run a generator in a child process, so a mapper reading test text would miss tests. The map is recorded instead: `--record` runs the whole suite with [`trace.js`](../../tools/test-changed/trace.js) preloaded into every process (child processes included), which records the repo files each test file reads, the folders it lists, and whether it sees the repo through git. The map is `.test-changed/map.json`, local and gitignored; a run refreshes the entries of the tests it ran, and a test edited since it was traced runs again.

- Selection: a changed test runs; a source runs the tests that read it; an added or deleted file runs the tests that list its folder (or an ancestor) or call git; a test not in the map runs. `package.json`, `tests/harness/` and the runner itself select everything. `00_SharedConfig.js` is not a wide file: 176 of 310 test files read it, and those are the ones it selects. Code (`.js`, `.gs`, `.json`, `.html`) that no test read selects everything, as "an unrecognized path" did; a document no test reads selects nothing and is named.
- `--uncovered` is the coverage check, as a report: source files no test reads (8 on the real repo, all tools run by hand), not counting the two notebook builders' tests, which read the whole repo without testing it. It is not in CI and has no exceptions list yet; it gates once it is accurate, per the review.
- On the real repo: a change to `41f_WarmUpTiming.js` selects 43 of 311 test files and runs in 21 seconds against 71 for `npm test`; with a bug planted in 41f, the quick run and the full run failed the same 3 tests. A change to `package.json` selects all 311.

## Q8: The decision log, kept readable

**Problem.** `ai_decision_log.json` is a list of 154 entries (timestamp, mode, commit, outcome, issue URL, summary), and 153 of them are `no_findings`. The writer is not in this repository (no workflow here mentions the file), so it cannot be changed from here. "Log only findings" would also leave the file nearly empty, which loses the one thing a clean log proves: that the review ran.

**Design.**

- `tools/decision-log/compact.js` rewrites the file in place: it keeps every entry whose outcome is not `no_findings`, keeps all entries from the last 14 days, and replaces older `no_findings` entries with one **roll-up entry per month** (`outcome: "rollup"`, a count by `mode`, the first and last timestamp, and no commit SHAs).
- It never drops an entry with an issue URL or a summary.
- `--check` reports what it would drop and exits 0; the default writes. It is run by hand or from CI on `main`, never concurrently with the external writer: the tool refuses if the file changed in the last minute.
- A heartbeat test fails when the newest entry (or roll-up) is older than a limit set in the test, so a review that has stopped is visible.
- The shape stays a JSON list, so whatever reads it is unaffected.

**Acceptance.**

- On a copy of today's file, the output keeps the one non-clean entry and the last 14 days, and has one roll-up per older month.
- Counts in the roll-ups plus kept entries equal the original total.
- Running it twice changes nothing the second time.
- Entries with a summary or issue URL survive.
- A fixture whose newest entry is too old fails the heartbeat test.

## Not in this design

- Changing the external writer.
- Replacing CI's full run.
- Test sharding or parallel workers.
