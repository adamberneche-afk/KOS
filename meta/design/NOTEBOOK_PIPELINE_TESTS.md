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

**Live.** `run.js --notebooks` with `code` in `notebooks.txt`, and paste its Notebooks lines. Confirm every part is written, none too large. Add the new Docs to the code notebook once. Change one file near a part's edge, rebuild, publish, and confirm two parts rewrote and no new Doc appeared. Ask the notebook a question whose answer is in a late part, and confirm it answers from it.

## Q4

**CI.**

- Two handoffs in a fixture: the newer is chosen.
- No handoff, or no plan: the build fails with the pattern named.
- The guide's date equals the newest handoff's date.
- A new `SPRINTS_*.md` file in the fixture is included without a code change.

**Live.** The next time a handoff is written, run the builder with no edits and confirm the new handoff is in the output.

## Q12

**Gate, as changed 12-20.** The spike's checks gated Q12 as planned (an Apps Script publisher on a trigger). The operator asked on 12-20 for the push itself to write the Docs, so the build went ahead and check 2 (NotebookLM shows an overwritten Doc's text unaided) became the first live check after it, queue row `notebooks-refresh-check`.

**CI.**

- In `tests/tools/notebook-publish.test.js`, against an in-memory Drive behind `fetch`: a first run makes one folder and a Doc per source and lists them to add; a rerun skips every unchanged source; a changed source is rewritten in its same Doc; a removed source keeps its Doc and is named; a write that doesn't read back keeps no hash, fails the run and is written by the next run with no second Doc; no `notebooks.txt` calls nothing; the access token is never printed; every real source names itself and fits a Doc.
- In `tests/tools/clasp-run.test.js` with a fake clasp and a stand-in publisher in the checkout: a full push with `notebooks.txt` runs it after the push; `--only` and `--head-only` don't, and say so; no file, nothing and no line; its failure leaves the push's exit code alone; `--notebooks` pushes nothing and refuses pushing flags; `--verify` prints its last run.

**Live.** `notebooks-first-write`: the first run's Notebooks lines and the Docs added once. `notebooks-refresh-check`: after a push that changes a guide, the notebook answers from the new text with nothing synced by hand.

## What to paste back

For the spike: the five checks, each passed or failed. Then the publisher's log after the first full run of the code notebook (names, actions and counts only).
