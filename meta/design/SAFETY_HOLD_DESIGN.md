# Technical Design: The Safety Hold

> **Status: planned.** Each new function, file and tool this document names as new does not exist yet; it is a proposal until its item is built, and the item's PR removes it from this note.

> **Filed 2026-12-09** for item 7.3 in [`SPRINTS_2027-01.md`](../../archive/2026-27-Q2/meta/SPRINTS_2027-01.md) (readiness review, build 6). **It touches student safety and what a student sees. It is a proposal until the division has given its procedure and the operator says "build".** Tested with made-up text only. Re-verify references at pickup.

> **2026-12-24: the alert is built on its own, switched off** (`96_WritingAlerts.js`, 96b to 96e): the word check, the two emails, the teacher's list and a test alert. The hold itself, and the model's flag, are still only proposed. The alert's tab is `WritingAlerts`.

> **Reviewed 2026-12-12 against the code** (four reviewers, the operator's request). Verdict: **adopt with changes; do not build until the alert channel is proven and the division's procedure is in hand.**
> - **Build on 39g, not beside it:** `39g_HeldFeedback.js` already has the HELD state, `reviewHeldFeedback`/`releaseHeldFeedback`, supersede on resubmit, the teacher's "HELD FOR YOUR REVIEW" label and the student line. Add a hold reason; no `SafetyHolds` tab or second release path.
> - **The student line** is the decided one, "Your teacher may be reviewing this feedback" (12-07); a different line would reveal which holds are safety holds.
> - The screen runs in 37's input build inside the cycle, not at submit; 37 is over budget, so the hook is one line.
> - **The Flow 2 prompt flag:** 15b's prompt literal is budget-capped, and a prompt change resets 7.2's agreement baseline; schedule it after the 80% review.
> - **The alert:** when this was reviewed, the Sentinel's alert was an ntfy push that failed with HTTP 429 on 12-07. Since 2026-12-19 the Sentinel's safety alert is email only (`sendFamilySafetyAlerts` in `60_FamilyMailSentinel.js`). Before go-live: the hold's alert is an immediate email to the teacher, with its own cap and failed sends counted in the notices. Any-hour alerts falling on one teacher are the division's procedure to settle.

When a student's work suggests the student may be in danger, an AI's reply is the wrong thing to send. This design holds the AI's feedback, tells a teacher at once, and leaves everything that follows to people and to the division's own procedure. CAS is not a crisis service and this does not make it one.

## Principles that shape the design

- **Hold, do not respond.** CAS never writes to the student about the concern, never contacts a family, counselor or anyone else, and never generates advice. It holds feedback and tells the teacher.
- **Two independent checks.** A keyword tripwire before any model sees the text, and a flag from the model. Either one holds. The Family Mail Sentinel's safety path (`60_FamilyMailSentinel.js`: `_fmsSafetyTripwire_`, `sendFamilySafetyAlerts`) is the model for how the two are combined and how the alert is sent.
- **Counts and ids in every record and message.** The alert carries a count and the lesson, not the student's words. The hold row carries ids and which check fired, never the matched phrase or the text; the text stays where it already lives, in the student's own work.
- **Urgent alerts are rare on purpose.** A student who may be in danger is the one urgent alert CAS has. System problems stay on the scheduled notices (`86`, `86b`).
- **The division's procedure governs the response.** Who is told, in what time, and after hours is theirs. This build waits for it.
- **Errors fail toward holding.** If a check cannot run, the feedback is held, not sent.
- **Made-up text in every test**, using a neutral placeholder as the term, never real phrases.

## What is open and must come from the division

| Decision | Why it cannot be made here |
|---|---|
| Who receives the alert (the teacher only, or also a counselor) and how fast they are expected to act | It is the school's duty, not the platform's |
| After-hours handling | Same |
| The term list and who maintains it | A counselor should own the words, not a developer |
| The line a held student sees | A counselor should approve it. The suggested neutral wording is "Your teacher will look at your work." |
| How long a hold may sit before it escalates | The division's expectation |

## The flow

1. **At submit** (where the injection screen `00f_SystemTextScreen` already runs): a tripwire reads the submitted text against a term list held as data. A match creates a hold and an alert, and **no AI job is created** for that submission.
2. **At harvest** (`harvestFlowInputResults()` in `37_FlowInputBuilder.js`): if Flow 2's result carries a safety flag, the feedback is **not posted**; a hold and an alert are created instead. This needs a field in Flow 2's return schema and a line in its prompt (`FLOW_2_SYSTEM_PROMPT` in `15b`), which is a Studio-flow change; verify at pickup how Flow 2's result is shaped and whether the prompt and the flow's settings must change together.
3. **The student's view:** the neutral line in place of feedback.
4. **The teacher's view:** the hold appears at the top of the waiting strip with the lesson and attempt; opening it shows the student's own work in their Doc. The teacher then **releases** the feedback (it is posted once), **discards** it, or leaves it held, and records what they did.
5. **Escalation:** a hold still open after the division's set time sends a second alert and shows in the morning check.

## The data

A new Ledger tab, `SafetyHolds`: HeldAt, ConfigID, LessonID, Attempt, Check (`TRIPWIRE`, `MODEL` or `BOTH`), Status (`HELD`, `RELEASED`, `DISCARDED`), ReviewedAt, a reviewer role, and Outcome (one of a short fixed list). No text, no matched phrase. Visible to the student's teacher and the operator only. In `FERPA_DATA_MAP.md` and the retention schedule, with the tier decided with D-B. It is excluded from the division report except as counts above the minimum size.

## The settings

`SAFETY_HOLD_ENABLED` (on by default; turning it off is logged by `ConfigChangeLog` and shown in the morning check), the term list as a data file, the alert topic and the escalation hours. The term list is changed through a reviewed PR, not in the sheet.

## The alert

By email to the teacher, at once, with a count and no student detail, as the Sentinel's safety alert has been since 2026-12-19. The daily acknowledged alert (Q7 in [`SPRINTS_2027-03.md`](../../archive/2026-27-Q2/meta/SPRINTS_2027-03.md)) is what proves a safety channel works every day. **This build should not go live before that channel is proven.** A fixture, like `runFamilySafetyAlertFixture()`, sends a test alert on demand.

## Acceptance

- A submission containing the test term creates a hold and an alert, and **no AI job**; no text and no matched phrase appear in any row, log or alert.
- A Flow 2 result carrying the flag posts no feedback and creates a hold; a result without it posts as before.
- If the tripwire throws, the submission is held, not sent.
- Release posts the held feedback exactly once; discard posts nothing; neither can be done twice.
- A hold open past the set time sends one escalation and shows in the morning check.
- The student's view shows only the neutral line, with no status words that would reveal why.
- Turning the setting off appears in `ConfigChangeLog` and the morning check.
- `student-data-scan` is clean; the tab is in the data map and the retention check names it.

## Not in this design

- Any message to a student, family or counselor from CAS.
- Detection beyond the two checks, or any score of risk.
- Storing, summarizing or forwarding the student's words.
