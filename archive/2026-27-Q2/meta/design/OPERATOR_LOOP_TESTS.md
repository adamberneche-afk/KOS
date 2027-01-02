# Test and Live-Verification Plan: The Operator's Loop

> **Status: Q1 built 2026-12-12** (its CI tests below are in `tests/tools/operator-queue.test.js` and `tests/kos-personal/operator-queue.test.js`; there is no Ledger twin, `showOperatorQueue()` or `markQueueDone()`, so those lines no longer apply). Q9 built 2026-12-13: its tests are `tests/cas-ccps/after-push.test.js`, and the morning line's are in `morning-check.test.js`. Q7 built 2026-12-13 as the review replaced it: its tests are in `overnight-health.test.js` (the line: sent, none lately, none yet; a failed push and a quiet Sentinel as problems) and `family-mail-sentinel.test.js` (the copy to the Ledger, its address and topic taken out, hourly when unchanged); the acknowledgment table below no longer applies. Each function the first-written Q7 names does not exist yet; it was replaced.

> **Filed 2026-12-09** with [`OPERATOR_LOOP_DESIGN.md`](../../archive/2026-27-Q2/meta/design/OPERATOR_LOOP_DESIGN.md); scheduled in [`SPRINTS_2027-03.md`](../../archive/2026-27-Q2/meta/SPRINTS_2027-03.md) (Q1, Q7, Q9). Where the two disagree on dates or order, the sprint file wins.

This says how each change is proven: what CI proves, what only the operator can prove live, and what to paste back.

## How proof is split

| Layer | What it can prove | What it cannot |
| --- | --- | --- |
| CI (`node --test`, gas-lint, `data-axioms`, `student-data-scan`) | The logic is right against the repo's fake of Apps Script; bad queue rows fail; the generated twin matches the JSON | That real Apps Script, the real alert channel or a phone behaves the same |
| The operator's live runs | `showOperatorQueue()`, `afterPush()` and the alert heartbeat in the real Ledger | Anything about days not yet run |

A test passing is not evidence that an alert reaches a phone. "It arrived" is what the operator confirms by saying so.

## Baseline, captured before Q1

| Baseline | How |
| --- | --- |
| The Dec 6 queue's open steps (12, some dated) | Count from the handoff |
| Minutes spent after a push getting through the checks | The operator times the next push once |
| Alert test result today | `sendCasAlertTest()` run once, with its error text |

## Q1: the queue

**CI.**

- One defect per row (missing field, bad date, unknown `kind`, a `file` not deployed, a `function` declared nowhere in that file or ending in `_`, an `after` naming no row) fails with the row id named.
- A fixed clock gives the overdue, due-today, this-week and undated groups; a done row is not open.
- The newest handoff's table and kos-personal's `38b_OperatorQueueData.gs` match the JSON (`node tools/operator-queue/build.js --check`).
- `student-data-scan` and the release check are clean on the queue file.

**Live.** After kos-personal is pushed, read the next morning's primer line: the counts should match the handoff's table for that date. When a step is marked done and kos-personal is pushed, the next primer no longer counts it.

## Q9: `afterPush()`

**CI.**

- Stub each of the six checks to pass: PASS. Make one fail, then one throw: ATTENTION with that name each time.
- Record the property and sheet writes during a run: none but the verdict record.
- Two runs on the same stubs give the same verdict.

**Live.** After the next real push run `afterPush()` and paste the verdict. Then deliberately skip one expected piece (for example run it before a file is pushed) and confirm ATTENTION names it.

## Q7: the acknowledged alert

**CI.** A state machine over a fake clock and fake channels:

| State | Expected |
| --- | --- |
| Sent, acknowledged in time | No second message |
| Sent, not acknowledged by the cutoff | One message on the other channel, once, even if the check runs twice |
| First send fails | Recorded as failed with the error; the second channel is used at once |
| Heartbeat setting off | Nothing sent; the morning check line says it is off |

**Live (the operator).** For one week: acknowledge on four days, deliberately skip one, and confirm the second channel fires and the morning check line shows the date of the last acknowledgment. Confirm the message arrives on the phone with the Focus settings in use.

## What to paste back

The next primer's operator-queue line, an `afterPush()` verdict after a real push, and the week's morning-check alert lines. Counts and function names only.
