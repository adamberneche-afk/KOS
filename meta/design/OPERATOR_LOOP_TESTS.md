# Test and Live-Verification Plan: The Operator's Loop

> **Status: planned.** Each new function, file and tool this document names as new does not exist yet; it is a proposal until its item is built, and the item's PR removes it from this note.

> **Filed 2026-12-09** with [`OPERATOR_LOOP_DESIGN.md`](./OPERATOR_LOOP_DESIGN.md); scheduled in [`SPRINTS_2027-03.md`](../SPRINTS_2027-03.md) (Q1, Q7, Q9). Where the two disagree on dates or order, the sprint file wins.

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

- Fixture queue files with one defect each (missing field, bad date, unknown `kind`, `function` defined in no project) fail with the row id named.
- A fixed clock gives the overdue, due-today and later groups; a row with `due: null` is listed as undated.
- `markQueueDone` writes `OPQ_DONE:<id>` only for a known id.
- `build-operator-queue.js --check` fails when the Ledger twin differs from the JSON.
- `student-data-scan` is clean on the queue file.

**Live.** Run `showOperatorQueue()`; paste the output. Mark one step done, run it again, and confirm the step moved. Push, run it a third time, and confirm the done mark survived.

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

The `showOperatorQueue()` output, an `afterPush()` verdict after a real push, and the week's morning-check alert lines. Counts and function names only.
