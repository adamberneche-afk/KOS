# Test and Live-Verification Plan: The Pilot's Reliability

> **Status (2026-12-20): 9.5 replaced, its cuts in progress** (#723, #799, #830); 10.6 deferred ([`PILOT_RELIABILITY_DESIGN.md`](./PILOT_RELIABILITY_DESIGN.md)). The tests for what was built are in each PR.

> **Filed 2026-12-09** with [`PILOT_RELIABILITY_DESIGN.md`](./PILOT_RELIABILITY_DESIGN.md); scheduled in [`SPRINTS_2027-02.md`](../SPRINTS_2027-02.md) (9.5, 10.6).

## How proof is split

| Layer | What it can prove | What it cannot |
| --- | --- | --- |
| CI (`node --test`) | The setup is paid once; each job's result is unchanged; a trigger without a row fails | Google's actual accounting of trigger time, which only a real day shows |
| The operator's live days | The projected and the actual share of the daily limit | A future day with a different load |

## Baseline, captured before 9.5

| Baseline | How |
| --- | --- |
| Projected share of the daily limit (82% after `LEDGER_CYCLE_EVERY`, 101% on Dec 4) | `showSetupStatus()` |
| The cycle's own time | The new line, or the per-job lines summed |
| Cycles that ran out of time in a week | The overnight email and the morning check |
| The trigger inventory | The first generated table |

## 9.5

**CI.**

- A five-job fixture cycle with a counted setup calls the setup once.
- Each job's output on a shared fixture is byte-identical before and after.
- Each job still runs alone from its own entry point.
- The inventory test: every installed trigger has a row; a new trigger without one fails; shares sum to the reported total.

**Live.** Push, run the cycle a day, read `showSetupStatus()` and paste the cycle line and the projected share. A week later, paste the count of cycles that ran out of time.

## 10.6

**CI.** A moved job runs from its event and, with the event withheld, from the fallback timer; the watchdog and morning check are unchanged.

**Live.** After each move, the projected share before and after. A move that did not lower it is reverted.

## What to paste back

The trigger inventory, the projected share before and after each change, and the week's count of cycles that ran out of time.
