# Test and Live-Verification Plan: Fast Feedback

> **Status (2026-12-20):** Q3 is built (#741; "As built" below); Q8 was rejected 12-12 ([`SPRINTS_2027-03.md`](../../archive/2026-27-Q2/meta/SPRINTS_2027-03.md)).

> **Filed 2026-12-09** with [`FAST_FEEDBACK_DESIGN.md`](../../archive/2026-27-Q2/meta/design/FAST_FEEDBACK_DESIGN.md); scheduled in [`SPRINTS_2027-03.md`](../../archive/2026-27-Q2/meta/SPRINTS_2027-03.md) (Q3, Q8).

## How proof is split

| Layer | What it can prove | What it cannot |
| --- | --- | --- |
| CI (`node --test`) | The mapper selects the right files on fixtures and on the real repo; the compactor is exact and repeatable | That a developer will trust the quick run enough to use it |
| The operator's desk | The runner's time saving in practice | Whether a miss would be caught by a human |

## Baseline, captured before Q3

| Baseline | How |
| --- | --- |
| Full `npm test`: tests and seconds (3,255 and about 240 on Dec 9) | Run once in a git checkout |
| Test files by suite (CAS 160 files; the others counted at pickup) | `ls` |
| Time for `check:fast` (about 35 seconds) | Recorded |

## Q3

**CI.**

- Fixture repo: a changed test selects itself; a changed source selects the tests that name it and those that load its project; a changed data file selects its tests plus `data-axioms`.
- Each wide file (harness, `tools/lib`, gas-lint configuration, `package.json`, `00_SharedConfig.js`) selects everything.
- An unrecognized path selects everything and says so.
- `--list` prints and runs nothing.
- The coverage test over every source file: any file selecting no tests and not on the exceptions list fails, naming the file.
- Every entry on the exceptions list has a reason, and a test fails on an entry with none.

**As built (2026-12-13).** The fixture is a map, not a repo: the tests are `tests/tools/test-changed.test.js` (selection, git-status parsing, the coverage report, a stale test, and the tracer on a throwaway test). The wide files are `package.json`, `tests/harness/` and the runner; `00_SharedConfig.js` selects the tests that read it, and unread code selects everything. The coverage check is the `--uncovered` report, with no exceptions list until it gates. The desk check was run: 43 of 311 test files, 21 seconds against 71, the same 3 failures for a planted bug.

**Desk.** Make a one-line change to a numbered Ledger file; run `npm run test:changed`; record the seconds and the count. Then run `npm test` and confirm that no test the full run fails was left out of the quick one.

## Q8

**CI.**

- On a copy of the real file: one non-clean entry kept; entries in the last 14 days kept; one roll-up per older month.
- Roll-up counts plus kept entries equal the original total, by mode.
- A second run is a no-op.
- Any entry with a summary or an issue URL survives.
- The tool refuses when the file changed in the last minute.
- The heartbeat test passes on a fixture with a recent entry and fails on a stale one.

**Live.** None; the file's external writer is checked once by watching the next real entry append to the compacted file without error.

## What to paste back

The baseline numbers, the quick run's seconds on one real change, and the log's size before and after.
