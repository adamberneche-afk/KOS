# Technical Design: Fast Feedback

> **Status: planned.** Each new function, file and tool this document names as new does not exist yet; it is a proposal until its item is built, and the item's PR removes it from this note.

> **Filed 2026-12-09** for [`SPRINTS_2027-03.md`](../SPRINTS_2027-03.md) (items Q3 and Q8). Re-verify file references at pickup.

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
