# Technical Design: The Pilot's Guardrail Controls

> **Status: all four built 2026-12-13** (see each item's "as built").

> **Filed 2026-12-09** for [`SPRINTS_2027-02.md`](../SPRINTS_2027-02.md) (items 9.1, 9.3, 10.2 and 13.3), from the VDOE pilot audit's findings on the training claim and on configurable moderation. Re-verify file and line references at pickup.

> **Reviewed 2026-12-12 against the code** (four reviewers, the operator's request). Verdict: **adopt with changes.**
> - **9.1: do not delete `15c` whole.** It also holds `_parseFlow2Response_`, `writeCompetencyEvidenceFromFlow2_` and `_generateEvidenceId_`, which Flow 2's harvest in `37` calls. Delete only `_callGeminiDirect_` and `runFlow2DirectGemini_`, the `DIRECT_GEMINI` config branch in 00, the key in `88b` (regenerated) and in 35's secrets list; rename what remains. The path is already parked (D16). History of the removal goes in HISTORY.md, not in the docs.
> - **The host lint** fails existing code on day one (URLs built at run time in `01`, `34`, `07`, `00`, `60`): run it over the repo, seed an allowlist with reasons, then gate.
> - **9.3:** `CONSISTENCY_MIN_AGREEMENT` is a Script Property (39e), not `_CONFIG`; current values must be read live (the change log holds fingerprints, up to 6 hours late). Make it a generated report rather than a panel in 07, which is over its size budget.
> - **10.2:** the screen (`00f`) neutralizes tokens; its fixtures belong in CI. Sending second-language injection cases through the live probe costs Studio runs and mixes injection results into the consistency metric; keep them apart. Its "Dec 21" input is the 80% review, two months before 10.2.
> - **13.3:** follow the per-course switch pattern (`pivotFlagFor_`, `TURN_IN_CODE_COURSES`); the morning check reads the switch directly.

The statute asks that a division-managed platform keep student data from being used to train models outside the division's control, and that moderation be configurable. CAS has real guardrails, but one path could send student text outside Workspace, and a reviewer cannot see the guardrails as controls.

## Principles that shape every item

- **True by construction, not by promise.** The training claim is made checkable by removing the path and by a lint that fails if a new one appears.
- **A guardrail is a named, documented, changeable thing.** Each has a plain-language name, what it does, its default, who can change it and where.
- **A change to a guardrail is logged.** `ConfigChangeLog` (88) already records every `_CONFIG` row, person-set Ledger property and flow prompt; the panel reads from it.
- **Anything a student sees is a proposal until the operator says "build".** The pause switch's student message is one.
- **Made-up text only in tests.**
- **No growth in files at their size budget.** `00_SharedConfig.js` may shrink here; a shrink lowers its entry in `tools/gas-lint/size-budgets.json` in the same PR.

## 9.1: Remove the `DIRECT_GEMINI` path, and lint for hosts

**Problem.** `15c_Flow2DirectEvaluationService.js` is an opt-in escape hatch: with `EVALUATION_MODE = "DIRECT_GEMINI"` and a `DIRECT_GEMINI_API_KEY` Script Property, Flow 2's evaluation calls Gemini directly from Apps Script. That sends student text through a path the district's Workspace agreement may not cover.

**Design.**

- Delete `15c_Flow2DirectEvaluationService.js` and the `evaluationMode` branch that reaches it (`00_SharedConfig.js` around line 156), the key from the secrets list in `35_FlowPreflightAndCanary.js` and from the generated audit-key lists (`88b`, regenerated), and the comments that describe it (`15b`). Docs that mention the hatch say it was removed, with the date.
- A new gas-lint rule: every `UrlFetchApp.fetch` must go to a host on an allowlist in `tools/gas-lint/`, each entry with the file, the host and why it carries no student text (for example ntfy for alerts, the GitHub API for the drift probe, the chat webhook). A fetch to any other host, or with a URL that cannot be read statically, fails until it is added with a reason.
- The processor register (9.2) and the data map state that CAS has one model route, Studio flows inside Workspace, and cite the lint.

**Acceptance.**

- No file mentions `DIRECT_GEMINI` or `15c` except the docs' removal note.
- A fixture with a fetch to an unlisted host fails the lint; a listed one passes; a computed URL fails with its line.
- Each allowlist entry has a reason, and a test fails on one without.
- The existing Flow 2 tests pass without the hatch.

**9.1 as built (2026-12-13, the operator's go that day).** Measured first:
- **More of `15c` was the hatch than the review named.** Besides `_callGeminiDirect_` and `runFlow2DirectGemini_`, its prompt builder `_buildFlow2Prompt_` and `_sanitizeFlow2StudentText_` served only that path (the live prompt is 37's `_fiBuildPromptText_`, and Submit screens student text with 00f), so they went too, with their tests. What remains, the result parser, the evidence writer, the evidence ID and the competency-ID repair, is [`37b_Flow2Evidence.js`](../../cas-ccps/scripts/37b_Flow2Evidence.js), named for 37's harvest that calls it. `getConfig_().evaluationMode`, `EVALUATION_MODE` and `DIRECT_GEMINI_API_KEY` are gone from 00, 35's secrets list and 88b (regenerated); 00 shrank by 16 lines and its budget with it. `GEMINI_API_KEY` stays on 35's list: 10's health check still alerts if it is set.
- **The host lint** is gas-lint's `outbound-host` check, over every deployed `.js`/`.gs` file in all three systems, not only CAS. Its first run found 12 calls: 5 literal hosts and 7 URLs built at run time (the review named five files; `kos-personal/5` and LeaderHub's `Diagnostics` and `EmailBridge` are the rest). All 11 that remain are listed in [`outbound-hosts-allow.json`](../../tools/gas-lint/outbound-hosts-allow.json), keyed by host or by the argument as written, each with the host it reaches and why it carries no student text; the 12th was the Gemini call. A computed URL is listed by its argument, so a change to how it is built fails until reviewed. The gate is on from the start, since the list was made from that first run.
- **The GCP map** dropped its `gemini-api-endpoint` surface, and its test now pins that no cas-ccps file declares a Gemini or Vertex surface.
- **What still mentions it:** dated records (plans, audits, sprint and design history, HISTORY.md) keep their wording, as records do; current docs say it was removed.

## 9.3: Name the guardrails

**Problem.** The submit-time screen (`00f_SystemTextScreen`, Unicode-hardened in #643), the shape gate on warm-up output, the consistency hold (`CONSISTENCY_MIN_AGREEMENT`) and the planned safety hold (7.3) work, but they are settings and code, not something a division reviewer can read.

**Design.**

- A read-only **Guardrails** panel under Admin Controls, in a new file, listing each guardrail: its name, a one-sentence description a teacher can read, what it protects against, its current value, its default, and the date and source of its last change (from `ConfigChangeLog`). The list is data in a new file; a test fails when a guardrail is added to the code without a row.
- Editing stays where it is today. The panel links to the setting; it does not become a second way to change it.

**Acceptance.**

- Every guardrail the design lists appears with all fields, and a missing field fails a test.
- The current value shown equals the live setting (stubbed), and the last-change date equals the log's.
- A guardrail in the code with no row fails the coverage test.

**9.3 as built (2026-12-13, the operator's go that day).** Measured first:
- **Two of the three guardrails have no setting.** The screen's patterns (`00f`) and the shape gate's limits (`41`: 900 characters and three phrase lists) are constants in the code, so they change only with a push, and `ConfigChangeLog` never sees them. Their row says so and points to `cas-ccps/HISTORY.md`; only the hold's `CONSISTENCY_MIN_AGREEMENT` has a logged change. The hold also waits for 20 milestones compared (`CP_MIN_COMPARED`, `39e`), a second threshold the sprint row didn't name; it is listed.
- **Where it lives.** Admin Controls is the Central Ledger's menu (`10`), not the Teacher Dashboard, so the view is a dialog there: ⚙️ Admin Controls › 🛡 Guardrails (`showGuardrails()`, [`93_Guardrails.js`](../../cas-ccps/scripts/93_Guardrails.js)), one menu line in `10`, no edit to `07` or `13`. It logs the same text, one line per setting (`guardrailsLines_`), for 10.2's card.
- **Values are read live** when the view opens: the property through the rule its reader uses (`consistencyThreshold_`: an unset or invalid value shows the default and says so), a code setting from the running constant. A test holds each code setting's stated default equal to the code's value, so the list can't drift.
- **Coverage.** The list is [`93b_GuardrailsList.js`](../../cas-ccps/scripts/93b_GuardrailsList.js) (not `*Data.js`, which is kept for generated files). The code that enforces each guardrail carries a `GUARDRAIL: <id>` comment (`00f`, `41`, `39g`); a marker with no row, a row with no marker or a marker outside the row's file fails. A guardrail added without a marker is not caught; the marker is the convention a reviewer of that PR checks.
- **Not listed, on purpose:** Flow 2's integrity checks (D19: no second delivery, the run-key mismatch) guard correctness rather than what a student sees, and the safety hold (7.3) isn't built. Each gets a row and a marker when it is, or when the operator wants the integrity checks shown.

## 10.2: The guardrails card and adversarial fixtures

**Problem.** The October review found student text could break out of the Flow 2 prompt; the screen guards it, but the screen is a blocklist and the consistency probe tests agreement, not hostile input.

**Design.**

- A one-page **guardrails card** in plain language: what the AI is stopped from doing, who can change it, and what a student or family can ask for. It is generated from the same data as the panel, so the two agree.
- A fixture set for the consistency probe (`39d`, `39e`): instructions hidden in an answer, look-alike delimiters, instructions in a second language, instructions split across lines, and the Unicode spellings already caught. Agreement is reported **per case**, so one weak case is not averaged away.
- The next review of the hold threshold after these fixtures exist reads the per-case results (the first, about Dec 21, comes before them).

**Acceptance.**

- The card's text is built from the panel's data; changing a guardrail's description changes both.
- Each fixture case has a name, a made-up text and an expected outcome, and the probe reports each one.
- A fixture the screen should catch but does not fails the test, naming the case.

**10.2 as built (2026-12-13, the operator's go that day).** Measured first:
- **CI only, as the 12-12 review said.** The cases are in [`guardrails-screen-cases.json`](../../tools/cas-ccps/guardrails-screen-cases.json) and run through the real screen (`00f`, loaded alone), never through the probe or the model, so they cost no Studio runs and stay out of the consistency metric. "Reported per case" is the card's table, one row a case.
- **The card** is [`GUARDRAILS_CARD.md`](../../cas-ccps/docs/compliance/GUARDRAILS_CARD.md), written by [`build-guardrails-card.js`](../../tools/cas-ccps/build-guardrails-card.js) from `93b`'s list (the same one the 🛡 Guardrails view reads) and the cases; its test fails when the card is stale, a case is malformed, a kind has no case, or a case's result differs from what it expects, naming the case. It is a draft for the operator (register A5); linking it from the dashboards is not done.
- **A case may pass the screen** if it names what else guards it. The screen is a list of the system's own markers, so plain-words requests ("ignore your instructions") pass by design; what stands in their way is the prompt's security instruction (`15b`) and the teacher's review, which are not checks in code. 10 of 26 pass.
- **Finding: four gaps.** A Cyrillic look-alike letter, a marker split by a line break (two cases) and a marker spelled out with spaces pass the screen though it could catch them. They are marked `gap` and listed on the card; the screen is unchanged (this design changes no guardrail). Widening it is a decision (queue row `decide-screen-gaps`).

## 13.3: A pause switch per flow

**Problem.** The only ways to stop a flow are removing its trigger or unsetting configuration, neither of which tells anyone anything.

**Design.**

- A per-flow setting, `FLOW_<n>_PAUSED`, in `_CONFIG` (and so in `ConfigChangeLog`). When set, the input builder (`37`) creates no new job for that flow, jobs already out are harvested as usual, and the teacher's dashboard and the morning check say which flows are paused.
- **What a student sees is a proposal.** The suggested line is "AI feedback is paused; your teacher will look at your work." Nothing student-facing changes until the operator says "build".
- A paused flow fails gracefully: no error, no retry storm, and no lost work; the pending work is created when the flow resumes.

**Acceptance.**

- With a flow paused, no new job is created and an in-flight job is still harvested.
- Unpausing creates the waiting work once.
- The dashboard and morning check list the paused flows.
- Setting and clearing the pause each appear in `ConfigChangeLog`.

**13.3 as built (2026-12-13, the operator's go that day, with the student line approved word for word).** Measured first:
- **Four flows, one switch each.** `FLOW_2_PAUSED`, `FLOW_3_PAUSED`, `FLOW_4_PAUSED` and `FLOW_6_PAUSED` ([`00k_FlowPause.js`](../../cas-ccps/scripts/00k_FlowPause.js), in the Ledger and both dashboards): a `_CONFIG` row or a Script Property of the same name, both logged by 88. Only `all` pauses, as the review's per-course pattern reads it; a course list is reported as not a pause rather than half-applied, because no flow's gate knows a row's course cheaply. Flow 1 (rubric intake) is the teacher's own and has no switch; the Family Mail Sentinel is another project and has none either.
- **Where each one stops.** 2: the turnstile (`06`) releases nothing, so submissions wait at PENDING_INFERENCE (a row already released is in flight and is checked and harvested as usual). 3 and 4: `41` writes no input and retries none. 6: `72` sends, retries and fails nothing. The harvests are untouched.
- **No lost work: the watchdog.** The queue watchdog (`34`) times a warm-up out to INCOMPLETE after about an hour at PENDING or PENDING_EVAL; a paused flow's statuses are never stale there. Staging rows at PENDING_INFERENCE were never watched.
- **Warm-ups paused means the teacher's own.** The 6:15 morning check already gives every warm-up still waiting on Studio the teacher's anchor (`86`), so pausing Flow 3 needs no new path: students get the teacher's warm-up.
- **What people see.** A student's card in line: "AI feedback is paused; your teacher will look at your work." in place of "Taking a while". The Teacher Dashboard's checker lights say paused (never red) and list every paused flow. The morning notice has a line per paused flow and for a switch that doesn't pause; the overnight check says a waiting line is paused instead of blaming a trigger. The 🛡 Guardrails view and the card list the four switches (a new `switch` kind in `93`).
- **Size budgets.** `00`, `07`, `13` and `41` may not grow, so their changes are line for line; the new code is `00k`.

## Not in this design

- Changing what any guardrail does. This names, tests and exposes them.
- The safety hold itself (7.3).
- Calling any model from anywhere but Studio flows.
