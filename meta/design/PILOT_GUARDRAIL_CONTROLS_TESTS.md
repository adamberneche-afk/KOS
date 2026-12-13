# Test and Live-Verification Plan: The Pilot's Guardrail Controls

> **Status: planned.** Each new function, file and tool this document names as new does not exist yet; it is a proposal until its item is built, and the item's PR removes it from this note.

> **Filed 2026-12-09** with [`PILOT_GUARDRAIL_CONTROLS_DESIGN.md`](./PILOT_GUARDRAIL_CONTROLS_DESIGN.md); scheduled in [`SPRINTS_2027-02.md`](../SPRINTS_2027-02.md) (9.1, 9.3, 10.2, 13.3).

## How proof is split

| Layer | What it can prove | What it cannot |
| --- | --- | --- |
| CI (`node --test`, gas-lint) | The path is gone; no new host slips in; the panel and card match the settings; a paused flow makes no job | That the screen stops every real attack, or that the real Studio flow behaves as the fake does |
| The operator's live runs | The panel reads the live settings; a pause takes effect on the real Ledger | The quality of the AI's feedback |

## Baseline, captured before 9.1

| Baseline | How |
| --- | --- |
| Every `UrlFetchApp.fetch` site, with its host | The first run of the lint, listed in the PR |
| The guardrails that exist today, with their settings | The 9.3 data file |
| The consistency probe's agreement per lesson | `reportFlow2Consistency()`, once |

## 9.1

**CI** (built 2026-12-13: [`gas-lint-outbound-host.test.js`](../../tests/tools/gas-lint-outbound-host.test.js), and the Flow 2 suite with [`flow2-evidence.test.js`](../../tests/cas-ccps/flow2-evidence.test.js) in place of the direct-path tests). As built, no deployed file names a model API's host, and the GCP map declares no Gemini or Vertex surface; dated records keep their mentions of `15c`.

- A search for `DIRECT_GEMINI` and `15c` finds only the docs' removal note.
- Unlisted host: fails. Listed host: passes. A computed URL: fails with the line. An entry without a reason, or with no call left: fails. The repo's list matches its code.
- The Flow 2 suite passes without the hatch.
- Secrets lists and the generated audit-key files are regenerated and a stale one fails `--check`.

**Live.** After the push, `showSetupStatus()` no longer lists the key, and one Flow 2 submission completes normally (queue row `direct-gemini-removed-check`).

## 9.3

**CI** (built 2026-12-13, [`guardrails.test.js`](../../tests/cas-ccps/guardrails.test.js)). Every guardrail in the list (`93b`) shows all fields, and a copy missing one fails; each code setting's default equals the running constant; the shown property value equals the stubbed one (set, unset and invalid); the last-change date is the log's newest for that key, other sources and keys ignored; a `GUARDRAIL:` marker with no row, or a row with no marker, fails; the view writes nothing.

**Live.** Admin Controls › 🛡 Guardrails; compare three settings with Project Settings and the repo (queue row `guardrails-view-check`).

## 10.2

**CI** (built 2026-12-13, [`guardrails-card.test.js`](../../tests/tools/guardrails-card.test.js); the cases go through the screen, not the probe: see the design's "10.2 as built"). The card is current; a changed description reaches it; the cases file is well formed with every kind covered; each case meets its expectation, and one that doesn't is named. As planned:

- The card is built from the panel's data; changing a description changes both.
- Each adversarial fixture has a name, a made-up text and an expected outcome; the probe prints each.
- A fixture the screen should block, passed through the screen, is blocked; one it misses fails the test and names the case.

**Live.** None: the cases never reach the model (the 12-12 review). The Dec 21 threshold review reads the probe's own results, as before. The operator reads the card (queue row `guardrails-card-read`).

## 13.3

**CI** (built 2026-12-13; `flow-pause.test.js`, and beside each flow's own tests). Paused: no new job and no retry (`staging-turnstile`, `warmup-flow-pacing`, `turn-in-check-flow`), an in-flight one still harvested (`turn-in-check-flow`), nothing waiting timed out or failed (`queue-watchdog`, `turn-in-check-flow`). Unpaused: the waiting work goes once. The dashboard (`teacher-dashboard-waiting-strip`), the morning check (`morning-check`) and the student's card (`student-dashboard-stages`) say so. Setting and clearing are in `ConfigChangeLog` (`config-change-log`). Only `all` pauses (`flow-pause`).

**Live.** Pause one flow for one school day on a test class; confirm nothing new is sent and the notice appears; unpause and confirm the work resumes (queue row `flow-pause-live-check`).

## What to paste back

The first lint run's host list, the panel's contents, the per-case fixture results, and one pause's morning-check line.
