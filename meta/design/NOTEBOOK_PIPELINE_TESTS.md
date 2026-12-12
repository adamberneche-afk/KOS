# Test and Live-Verification Plan: The Notebook Pipeline

> **Status: planned.** Each new function, file and tool this document names as new does not exist yet; it is a proposal until its item is built, and the item's PR removes it from this note.

> **Filed 2026-12-09** with [`NOTEBOOK_PIPELINE_DESIGN.md`](./NOTEBOOK_PIPELINE_DESIGN.md); scheduled in [`SPRINTS_2027-03.md`](../SPRINTS_2027-03.md) (Q2, Q4).

## How proof is split

| Layer | What it can prove | What it cannot |
| --- | --- | --- |
| CI (`node --test`) | The builders split, name and pick correctly on fixtures and on the real repo | That NotebookLM ingests a large Doc or refreshes it |
| The operator's live runs | The publisher writes every part, and the notebook refreshes | How long the sync takes on another day |

## Baseline, captured before Q2

| Baseline | Value today |
| --- | --- |
| Code sources, and how many are over 1,000,000 characters | 17 and 9 |
| Largest source | about 3.1 million characters |
| Context sources, and how many are over | 6 and 0 |
| Output bytes of the eight code sources that fit | Recorded as a snapshot in the test |

## Q2

**CI.**

- The snapshot test: the eight sources that fit are byte-identical before and after.
- Every output of the real repo is at most 900,000 characters.
- Joining a split source's parts, with the continuation lines removed, equals the unsplit text (run on the generated lesson data).
- A fixture file of 2.5 million characters gives three parts with continuation lines; a fixture of two files each 600,000 gives two parts, one file each.
- Adding a file at the end of a fixture changes only the last part's fingerprint.
- The index lists every part with first file, last file, characters, words and fingerprint.
- A fixture with more than 45 sources fails.
- The `--out` and `--check` options still work (the existing test).

**Live.** Build to the synced folder, run `publishAll()`, and paste the log. Confirm all parts are `written`, none `too-large`. Add the new Docs to the code notebook once. Change one file near a part's edge, rebuild, publish, and confirm two parts rewrote and no new Doc appeared. Ask the notebook a question whose answer is in a late part, and confirm it answers from it.

## Q4

**CI.**

- Two handoffs in a fixture: the newer is chosen.
- No handoff, or no plan: the build fails with the pattern named.
- The guide's date equals the newest handoff's date.
- A new `SPRINTS_*.md` file in the fixture is included without a code change.

**Live.** The next time a handoff is written, run the builder with no edits and confirm the new handoff is in the output.

## Q12

**Gate.** The spike's five checks, pasted back and recorded in the operator queue (`publish-context-notebook` done). Without check 2 (NotebookLM shows an overwritten Doc's text unaided), Q12 is not built.

**CI.**

- Q12a, in `tests/tools/clasp-run.test.js` with a fake clasp and fake builders: a pushing run with `notebook-out.txt` calls both builders with `--out <that folder>` in the unpacked copy; no file, neither is called and one line says so; `--rollback-to`, `--verify` and `--instructions` call neither; a builder that exits 1 is reported and the run's exit code is unchanged.
- Q12b, in `tests/tools/notebook-docs.test.js`: `installDailyPublish()` twice leaves one trigger for `publishAll`; `removeDailyPublish()` leaves none; a run's record reaches `status()`; a run with every source unchanged writes no Doc.

**Live.** Q12a: the next push writes the sources (their modified times change in the synced folder). Q12b: the morning after installing, `status()` shows the scheduled run, and a Doc whose source changed in that push shows the new text in NotebookLM.

## What to paste back

For the spike: the five checks, each passed or failed. Then the publisher's log after the first full run of the code notebook (names, actions and counts only).
