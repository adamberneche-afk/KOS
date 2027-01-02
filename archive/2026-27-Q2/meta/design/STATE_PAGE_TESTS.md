# Test and Live-Verification Plan: The State Page

> **Status: Q5 built 2026-12-13, narrowed** (the design's "Q5 as built"): the CI tests are `tests/tools/state-page.test.js`. The lines below on `state-runs.json` and `--waiting` no longer apply: neither was built, and neither exists.

> **Filed 2026-12-09** with [`STATE_PAGE_DESIGN.md`](../../archive/2026-27-Q2/meta/design/STATE_PAGE_DESIGN.md); scheduled in [`SPRINTS_2027-03.md`](../../archive/2026-27-Q2/meta/SPRINTS_2027-03.md) (Q5).

## How proof is split

| Layer | What it can prove | What it cannot |
| --- | --- | --- |
| CI (`node --test`, `doc-currency`) | The page is a faithful, current function of the repo's files | That the page is useful to a reader |
| A cold read | Whether a person new to the repo understands the state in about ten minutes | Anything about the running system |

## Baseline, captured before Q5

| Baseline | How |
| --- | --- |
| Minutes for the operator to answer "what is waiting?" from the handoff | Time it once |
| Number of places the waiting list appears (handoff, sprint tables) | Count |

## CI

- The real repo builds the page; every section is present; it is under 120 lines.
- A fixture changes one queue row, one decision row and one register state in turn; `--check` fails each time and passes after regeneration.
- A renamed heading in a fixture sprint file gives "source not found: <heading>".
- A fixture where the full run failed leaves `state-runs.json` unchanged; one where it passed updates it.
- `--waiting` equals the rows of the *Decisions waiting* tables, in order.
- The page contains no email address, no Drive ID and no student-looking name (`student-data-scan`).
- `doc-currency` accepts the page's links.

## Cold read

Ask someone who has not seen the repo (the same outside reader as the pilot dry run, item 19.1) to read only `meta/STATE.md` and say what is live, what is waiting, and what is near a limit. Record what they got wrong.

## What to paste back

The baseline minutes, the page itself, and the cold reader's misreadings.
