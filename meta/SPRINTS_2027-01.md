# Sprints, December 2026 to February 2027

Laid out 2026-12-02 from the AIS pilot readiness review (Va. Code
§ 22.1-20.2:1, fetched 2026-12-01), the audit of the CAS brand and
engineering package, and the decisions D23 to D27 in
[`PLAN_2026-11.md`](./PLAN_2026-11.md). Every claim about the code was
checked at `KOS-main_86`; where a document and the code disagree, the code
won. The reviews and drafts behind this file were written in Claude Docs and
are not in the repo until item 5.8 files them.

Two earlier plans, drafted 2026-11-24 and never filed, are folded in here
(2026-12-05, the operator): **Loud Checks** (items A–D) and **Resilience,
Polish and Discovery** (O, R, S, P, H, U, X). Their designs and test plans are
in [`design/`](./design/); their item letters are kept so the designs still
read. Each was re-checked against the code at #640: what the December sprints
already did is marked, and what was still true is scheduled below.

Rules for every item: one PR each, on the session's branch, merged on the
operator's "merge"; `npm run check` green; a file at its size budget takes
new code in a new file (07, 13, 60, kos-personal's `8_WebApp_UI.html`); FERPA:
made-up names only in tests; a new tab or store that holds student data is
entered in `cas-ccps/docs/FERPA_DATA_MAP.md` in the same PR. A public
statement about CAS or RTP is made only when its proof exists: see
`cas-ccps/data/Vocabulary.json` and `kos-personal/data/Vocabulary.json`. An
item marked **needs** waits for that decision or answer; the rest can be
built when the sprint starts.

## Sprint 5 — the district and the baseline (Dec 7–18)

| # | Item | From | Scope | Needs |
|---|---|---|---|---|
| 5.0 | **Stabilize first** (the operator, 12-04) | [`HANDOFF_2026-12-04.md`](../archive/2026-27-Q2/meta/HANDOFF_2026-12-04.md) | The Ledger's trigger time back under Google's 6 h a day (101% on 12-04): #639 pushed and its repair run, `LEDGER_CYCLE_EVERY` slowing the warm-up jobs, then a fix for whatever job the next `showSetupStatus()` shows heaviest; the flows' failures and Studio's "Couldn't start the trigger" bursts back to occasional. **12-07:** projected at about 102% on a school day again; the cycle's base was 3.8 s a run, 2.8 s of it settings and state. **12-12:** that part cut (#723: one property read and one write a cycle, 23 calls to 10 in the stand-in); the watchdog (about 90 s a run) and `harvestFlowInputResults` (its check finds work almost every minute) are next | The next `showSetupStatus()` after a push |
| 5.1 | **Send the two district letters** | the confirmation request; the RTP disclosure | Both name the Claude Project's read of the counts-only CAS summary, so send them together. File the replies: the model-training statement in the FERPA data map, and RTP's `claims.pending` in its vocabulary | The operator's edits of the CONFIRM items |
| 5.2 | **Meet the division** | readiness review, section 5 | Six questions: a sponsor; who administers CAS if it becomes division-managed; the board's AI policy status; the Canvas and Google editions; what evaluation data and research approval need; what the district's privacy review needs | A meeting |
| 5.3 | **Capture the baseline** | readiness review, section 3 | Counts from prior-year work on matched assignments; a two-week sample of feedback and grading minutes, before the spring term; the `EvaluationLog` counts since 10-23 | 5.2's rules for anything beyond normal instruction |
| 5.4 | **The two high-stakes findings** | the high-stakes statement | Warm-up scores: the script header describes AI grammar and engagement scores that become a term-end total, with no teacher review seen. Add a review and override if they feed a grade, or call warm-ups practice and say so in the notice. The Passed or Revise result: label it formative and add a visible "your teacher can review this" line. **12-07 (D27): practice.** Built: the term goal each teacher sets in the Warm-up points panel (100 unless set), the grade toward it plus extra credit, shown to the student. Then the result line in the doc and the comment, the dashboard's glossary and the student guide: "Formative feedback: your teacher can review this", and the guide says warm-ups are practice. **Done.** The AI-use notice is a draft outside the repo (5.8): its warm-up sentence is the operator's | — |
| 5.5 | **Is the suggested score visible to a student?** | the AI-use notice, open item 8 | `37_FlowInputBuilder.js` strips the suggested-score line from the comment a student reads and keeps it in the Doc for the retired turn-in gate. Open one live submission and look. If a student can see it, strip it | One live submission |
| 5.6 | **Unsupported claims in the impact record** | brand audit | `cas-ccps/docs/IMPACT_DASHBOARD.html` states that students now submit two to three drafts, that formative grading burden is eliminated, and that no student data leaves the school. Source each or remove it before any application | **Done 12-05.** None had a source: each is now what the deployment supports (processed only by Google services under the district's agreement; drafts per student to come from the baseline and logged outcomes; the teacher decides every score), and the district line no longer claims no DPA or procurement. The three are retired claims in `Vocabulary.json`, so `--check` fails if one returns. The notebook guide's retired names and claims fixed the same day |
| 5.7 | **Apply the session package** | the 12-02 session | **Done 12-04 (#640).** The vocabularies' `--check`s join `npm run check` and CI after the operator reviews their `--scan` lists | — |
| 5.8 | **File the drafts in the repo** | this session | Export the reviewed drafts as markdown: the AI-use notice, the confirmation request, the high-stakes statement, the readiness review, the brand audit, the vocabulary contract and the brand narrative into `cas-ccps/docs/compliance/`; the RTP disclosure into `kos-personal/docs/`; the architecture into `meta/ecosystem/` (12-11: the notice, the confirmation request, the high-stakes statement and the readiness review did not exist outside the repo and were written in it from the vocabulary contract and the data map; the RTP disclosure is in `kos-personal/docs/`. 12-12: corrected against the code and filed as drafts the operator has not yet reviewed, which is this row's remaining need) | The operator's edits |
| 5.9 | **License headers** | ecosystem map | **12-07 (9A): names only, terms unchanged.** `cas-ccps/LICENSE` now says Classroom Agency System and its known-inconsistency entry is gone. `kos-personal/LICENSE` still names the Knowledge Operating System: what it covers stays the operator's | The operator (kos-personal's) |

**Operator, this sprint:** the live check in 5.5; the notice's opt-out
question (the division's decision); the account's administrators, for the
disclosure.

### Sprint 5, also: loud checks and before the break (Dec 7–18)

| # | Item | From | Scope | Needs |
|---|---|---|---|---|
| 5.10 | **O1: the calendar against the primer** | Resilience, O1 | **The code's side done 12-05:** the district's 2026-27 calendar (PDF, the operator) matches the code's defaults date for date: the 28 weekday days off (`CYB_NO_SCHOOL_2026_27`, `51`), the 7 early releases (`EARLY_RELEASE_DAYS`, `00`) and the 4 marking-period ends. Left for the operator: `checkCourseData()` reports 28 no-school days from the live tab; `_CONFIG` has no conflicting `SCHOOL_DAYS_OFF` or `EARLY_RELEASE_DAYS` row; the school's activity and delay days (`SCHEDULE_DAYS`) against the primer. The steps, for later terms: for each school day to the end of the term: what the primer says (bell, early release, no school) beside `NoSchoolDays` and `_CONFIG` (`SCHEDULE_DAYS`, `SCHOOL_DAYS_OFF`, `EARLY_RELEASE_DAYS`); a date missing from the sheet counts as a school day, so a missing break day is the thing to find. A table in the handoff; mismatches fixed in the sheet. Before the break, and again each term | The operator |
| 5.11 | **S2: the injection screen against Unicode** | Resilience, S2 ([design](../archive/2026-27-Q2/meta/design/RESILIENCE_DESIGN.md)) | **Done 12-05 (#643):** 13 of 18 look-alike spellings got past; all are caught now (`00f`, out of `00`, which shrank 43 lines). The plan was: tests first: fullwidth brackets, zero-width characters, soft hyphens, bidi controls inside a system marker. `00` has no normalization today (checked 12-05). If any test gets through, normalize before matching in a new file; stored student text never changes | — |
| 5.12 | **A1: one safe timestamp reader** | Loud Checks, A1 ([design](../archive/2026-27-Q2/meta/design/LOUD_CHECKS_DESIGN.md)) | **Done 12-05 (#644)** with the parser that already existed (`sheetTimestampMs_`, shared): the six sites read through it, and the liveness checks count an unreadable time. The gas-lint check moved to B.10. The plan was: six raw `new Date(cell)` reads remain (12-05): `37` (two), kos-personal `12` and `13` (three), LeaderHub `EmailBridge`. A reader that returns `null`, never `NaN`; an unreadable time named in the liveness checks; gas-lint `raw-sheet-date` in report mode first. The December sprint's 1.2 fixed the other kos-personal sites | — |
| 5.13 | **A2: `_CONFIG` rows nobody reads, reported** | Loud Checks, A2 | **Done 12-05 (#645):** `87`, and a line in 34c's six-hourly setup checks. The plan was: `checkConfigTab()` names ignored keys (nearest known key suggested, never a value); `ROSTER_CONFIG_ID` read through the resolver (today Script Properties only, `52`). Warn, never fail | — |
| 5.14 | **A3: agenda announcements that can't vanish** | Loud Checks, A3 | **Done 12-05 (#646).** Was still true 12-05 (`67`): a course cell "8175, 8177" matches neither course, the system's due lines come before the teacher's, and an overflow is dropped with no cue. Teacher lines first, at most two due lines, "+N more", invalid rows counted | — |
| 5.15 | **C1: a reason code on every bounce** | Loud Checks, C1 | **Done 12-05 (#647):** `33_ReasonCodes.gs`; the week's tally in `getRegistrarStatus()` and `reportBounceReasons()`. Was: RTP's Registrar: `_bounceRegistrarRow` takes free text today; codes with a retryable flag, tallied weekly | — |
| 5.16 | **U4: enroll one late joiner in one earlier lesson** | Resilience, U4 ([design](../archive/2026-27-Q2/meta/design/RESILIENCE_DESIGN.md)) | **Done 12-05 (#648):** ⚙️ Admin Controls › Enroll a Student in an Earlier Lesson. Was: a Ledger menu entry: lesson and student, preview, apply; `enrollCanvasRoster_` restricted to that account; no Script Property; a non-LIVE lesson refused | — |
| 5.17 | **R2: the signal writer's own heartbeat** | Resilience, R2 | **Done 12-05 (#649), moved:** 34c runs inside 34b and the overnight email comes from 34b, so a check there could never fire once the writer stopped; 86's morning check (its own trigger) reads 34b's new `CAS_SIGNAL_WRITTEN_AT` and emails when it's over an hour old (notices are email only since #713). Was: `34b` stores no last-write time and `34c` doesn't check one (12-05), so a stopped writer reads as all clear. Its last write joins the overnight stages' check with a short limit | — |
| 5.18 | **Label AI output where it is read** | the vocabulary contract, rule 3 | **Done 12-05 (#650), the wording approved 12-05.** The Doc comment opens "CAS feedback (AI)" (`37`); a line on the Student Dashboard's feedback card ("AI feedback. Your teacher decides your score.", reworded 12-24: the AI gives that result, and the teacher can change it); a line on the weekly parent report saying which parts were suggested and that the teacher sent it | The wording (below) |
| 5.19 | **H1: CI actions pinned by commit** | Resilience, H1 | **Code side done 12-05 (#651):** each action pinned to the commit its tag pointed to that day (checkout v4.4.0 and v7.0.1, setup-node v7.2.0, codeql-action v4.39.5, lychee-action v2.9.0), so nothing runs differently; `workflow-pins.test.js` fails on a tag; Dependabot already covered `github-actions`. Was: every `uses:` in `.github/workflows/` by SHA with its version in a comment (tags today); Dependabot proposes updates; the operator confirms the deploy-drift token is fine-grained | The token check |

## Over the break (Dec 21–Jan 1): code only, as time allows

Each is verified by CI alone; nothing needs the operator until January.

| # | Item | From | Scope |
|---|---|---|---|
| B.1 | **B1: `data-axioms` over the repo's data** | Loud Checks, B1 | **Done 12-05 (#652):** `tools/data-axioms/check.js`, S1–S6 as designed; the first run found nothing, so it gates CI now (no report-only period; `--report` stays). Was: report mode first; it gates CI only after its false positives are fixed |
| B.2 | **D1: property tests for the calendar functions** | Loud Checks, D1 | **Done 12-05 (#653):** P1–P5 in `calendar-properties.test.js`; two found bugs, fixed: a lesson before winter break had no due day (`schoolDayBefore_` looked back 14 days, the break is 17), and a tight plan's itinerary could overrun its block. Was: `schoolDayBefore_`, `lessonDueDay_`, `bellScheduleFor_`, the itinerary fit, the A1 reader; seeded, no new dependency |
| B.3 | **C2: the rejection reaches the retry** | Loud Checks, C2 | **Code done 12-05 (#654), off:** `_rgRetryFeedback_` (24) feeds back the Error_Log's last line when it is a retryable bounce to the same stage; switched on with 7.6. Was: Behind `REGISTRAR_RETRY_FEEDBACK`, off until C3's prompt change |
| B.4 | **S3: two owner guards** | Resilience, S3 | **Done 12-05 (#655), narrowed:** not every web-callable admin function: a trigger in the Ledger runs some of the dashboards' shared functions, and the strict guard would stop it. gas-lint's `owner-guard-kind` gives a function a trigger can run the trigger-safe guard and every other public one the interactive guard (28 moved). Was: `requireScriptOwner_` lets a blank identity through (right for a trigger); a web-callable admin function gets a guard that refuses it, and gas-lint says which to use |
| B.5 | **R5: the tools without `.git`** | Resilience, R5 | **Done 12-05 (#656):** an unzipped copy had 3 false failures (gas-lint's size budgets, the release check, a lib test); now gas-lint walks the folder, the release check and the stale-reference scan print SKIPPED with the reason, `npm run check` counts skips (10 in a copy), and under `CI=true` a skip fails. Was: A skip says why and is counted; never a false failure from an unzipped copy; in CI a skip is an error |
| B.6 | **P1–P2: one column-access style; one liveness helper** | Resilience, P1–P2 | **52 done 12-05 (#657):** `00g`'s `hdrMap_`; 52's three tabs by name. **66 done 12-05 (#658):** the lesson doc's and agenda's periods. **24 and 51 done 12-05 (#659):** every ClassSchedule reader by name. Measured: 52 had 8 position reads (not 35), 4_Vector_Router 4 (not 20), `scrRetryRoles_` already by named constants (#585). 28's setup write and the headers listed in 23 and 28 stay. **P2, pushback (12-05), not built:** the three age loops share two lines since 5.12 (the `sheetTimestampMs_` read and its unreadable count), their filters and reports differ, and a shared `sheetAgeMinutes_` would go through the `shared/` sync into 00, which is at its budget, to save about one line a site; the canaries' `step()` is one line each. Was: `hdrMap_`, behind characterization tests; the December sprint's 1.3 (#585) did the first files. One PR per file |
| B.7 | **P3: the largest functions, decomposed** | Resilience, P3 | **`getStudentDashboardData` done 12-05 (#660):** `_dashData_` to `13g` as read, cards, enrich, shape; output byte-identical over 64 captured results; 13's budget 3149 → 2813. **The rest, pushback (12-05):** re-measured, `createSubPlanDoc_` is 35 lines (not 603) and `requeueStagingRows` 134 (not 318, and twelve functions are longer). The longest now are `buildWarmUpQueuesFor_` (300), `_ferpaHealthChecks_` (272), `runFlow2Canary` (265), `harvestFlowInputResults` and kos `processInferenceQueue` (253 each); each would be its own PR behind captured output, worth doing when that code is next changed rather than as a break project. Was: `getStudentDashboardData` first (the December sprint's 1.4, #587, bounded its read; 3.4's caching still waits on the measurement), then `createSubPlanDoc_` and `requeueStagingRows`, each behind characterization tests |
| B.8 | **H2: the CAS README as a map** | Resilience, H2 | **Done 12-05 (#661):** a "Where to start" table; the policy table to `docs/STUDENT_DATA_ACCESS_POLICY.md` and the known gaps to `docs/KNOWN_GAPS.md`, word for word; 325 → 217 lines, under the 250 budget, so its size-budget entry is gone. Was: It is at its line budget; the policy table moves to `docs/` |
| B.9 | **The school year's first and last days** | 5.10 (12-05) | **Done 12-05 (#662):** `SCHOOL_YEAR_DAYS` (default `2026-08-24,2027-06-04`) bounds `isSchoolDay_`; the morning check asks it too (weekends, days off, summer). Was: `isSchoolDay_` (`00`) knows weekends and days off but not the year's ends, so every weekday after June 4 counts as a school day and the nightly rollout and morning check look for work all summer. A shared setting (`SCHOOL_YEAR_DAYS`, "2026-08-24,2027-06-04"; `_CONFIG` or Script Properties) with this year's as the default; outside it, no school day. Summer school (Jun 21 to Jul 15) stays outside unless the operator says otherwise. Before June |
| B.10 | **The raw cell reads, classified, then gated** | 5.12 (12-05) | **Done 12-05 (#663):** 40 single-argument reads found (the 45 counted included dates built from parts); every one is of a cell a script or a form writes, or not a cell (a constant, a map of milliseconds); each listed with who writes it in `raw-sheet-date-allow.json`, and gas-lint's `raw-sheet-date` fails on a new one. Was: 45 raw `new Date(<cell>)` reads remain across CAS, RTP and LeaderHub (counted 12-05), nearly all of times a script wrote. Each classified (script-written, so safe; or one a flow or a person writes, so read through `sheetTimestampMs_`); then gas-lint's `raw-sheet-date` gates, with the safe ones listed and why |

## Sprint 6 — safety and visibility (Jan 4–8)

All new files; no edits to 07 or 13.

| # | Item | From | Scope | Needs |
|---|---|---|---|---|
| 6.1 | **Talk to my teacher about feedback, and an incident log** | readiness review, build 1 ([design](./design/REVIEW_REQUESTS_DESIGN.md), [tests](./design/REVIEW_REQUESTS_TESTS.md)) | **Built 12-12** (`91`–`91e`), redesigned by the operator: a sign-up for a face-to-face talk, no typed text either way. Offered from the second Revise, one open at a time, 3 per marking period, a fixed reason; the teacher's Talk to list and a fixed outcome; a new Ledger tab `TalkRequests`, in the FERPA data map and the retention schedule. **Weekly counts built 12-13** (`91f`): the TalkMeasures tab, with 69's weekly report | 5.4 |
| 6.2 | **A teacher-readable record of what a student was told** | readiness review, build 4 | **12-07 (3A):** first check whether the Doc's comment history survives edits and resolved comments. If it does, a feedback history view that reads the Doc live (no new copy of feedback text). If it does not, back to the operator. **The check is built (`89`, `checkCommentHistory()`)**: the operator runs it once; Google documents that resolved comments are kept, so the view is the likely next step. **Run 12-07:** a resolved comment is still returned with its replies; an edit keeps only the latest text; a deletion leaves a marker with no text. So the view can read the Doc live (3A). **The view, built 2026-12-12 (`90`, `90b`):** "Show feedback history" on a student's page reads the AI feedback comments from the student's doc, deck and feedback pages live, newest first, with replies and resolving; nothing copied; the Teacher Dashboard's manifest enables the Drive API (v3) | Push the Teacher Dashboard; open a student with feedback |
| 6.3 | **An administrator's usage view and alerts** | readiness review, build 3 | A read-only Sheet of weekly counts by course from `FlowMeasures` (no names), shared view-only with the division's administrator; the queue watchdog's alert goes to that address too | 5.2: who the administrator is |
| 6.4 | **Configuration-change audit** | readiness review, build 7 | Find what already logs changes to Script Properties and Studio flow settings. If nothing does, a small append-only log written by the preflight. **Done 2026-12-06:** only ⚙ Settings logged (SettingsLog); `88` logs every _CONFIG row, person-set Ledger property and FlowPrompts text, by fingerprint, from 34c's 6-hourly setup checks rather than the preflight (which runs on a push, not on a hand edit). Other projects' properties are not covered. **The gap, closed 2026-12-07:** the Teacher Dashboard, the Student Dashboard and the Unified Manual publish their person-set keys' fingerprints (88b, generated per project) to the Ledger's ConfigFingerprints tab with each 6-hourly deploy report (`88c`), and 88 logs a change there as "<project> property". Keys a project's own code writes (the Unified Manual's setup wizard's) are not settings and are not watched | — |

| 6.5 | **R1: a second operator's runbook** | Resilience, R1 ([design](../archive/2026-27-Q2/meta/design/RESILIENCE_DESIGN.md)) | Built from the code's 45 trigger sites, with a currency check; what runs, how to tell it ran, what breaks first, how to restart; no IDs, names or secrets. A tabletop drill to finish. **Started 2026-12-06:** measured first, the setup guide's scanner already lists every trigger (48 sites, none unresolved), so no new tool: `tools/runbook/build.js` writes [`RUNBOOK.md`](./RUNBOOK.md)'s table for every project from it, checked by its test; notes for the priority jobs (the cycle, the 3 a.m. stages, the rollout, the notices, the family sentinel, deploy versions, the primer, the weekly review, intake). Every handler noted the same day, and the check gates (a trigger without a note fails). Left: the absence drill, the tabletop. **The absence drill, written 2026-12-07** (`RUNBOOK.md`, "A two-week absence"): days 1, 3, 7 and 14 from the code, what to do before leaving and the order on return. Left: the tabletop (the operator) | — |
| 6.6 | **R4: the live contract suite** | Resilience, R4 | About ten probes in a scratch Apps Script project (never the Ledger), run from the editor; the results committed and compared with the Node sandbox | The operator's run |

## Sprint 7 — evidence (Jan 11–22)

| # | Item | From | Scope | Needs |
|---|---|---|---|---|
| 7.1 | **A de-identified weekly evaluation export** | readiness review, build 2 | Pseudonymous student IDs (a keyed hash the teacher holds), course, week, drafts, results, teacher-confirmed rating changes. No names. The division joins group data under the protocol from 5.2 and reports only groups above its minimum size | 5.2 |
| 7.2 | **The consistency and bias test** | readiness review, build 5 | The zero-shot fixtures (`39c`, `39d`) plus made-up variants (dialect, second-language writing, length) through the evaluation on a schedule, via the drift probe; agreement per prompt version; a threshold that pauses auto-delivery of feedback when it drops. **Built 2026-12-06 (measure and report):** `39e` sends three lessons' cold answers as written and as dialect, second-language and short variants (`39f`, 12 cases) through the live Flow 2, three a day; agreement per prompt version and model, each voice against the same work as written. The threshold (`CONSISTENCY_MIN_AGREEMENT`) only adds an overnight line: there is no delivery hold to pause yet, so the pause waits on the operator's threshold and on a decision about what pausing does **Decided 2026-12-07 (the operator):** under the threshold, new AI feedback waits for the teacher's review instead of posting; 80% until two weeks of results are in, then revisited for how tightly to scope it. The 80% is the code's default now (`CP_DEFAULT_MIN_AGREEMENT`). **The hold, built 2026-12-07 (`39g`):** under the threshold each new result is HELD (no doc, Ledger or evidence; the lane freed), the student reads "Your teacher may be reviewing this feedback" (the operator's words), the overnight email counts them, and only `releaseHeldFeedback()` posts them; a dashboard panel can follow | — |
| 7.3 | **A moderation and safe-messaging path** | readiness review, build 6 ([design](./design/SAFETY_HOLD_DESIGN.md), [tests](./design/SAFETY_HOLD_TESTS.md)) | A teacher-configurable hold on AI feedback when student text matches safety terms, with an alert. It touches student safety, so it is tested with made-up text only. **The alert (the operator, 12-06):** a student who may be in danger is the only urgent alert there is: the Family Mail Sentinel's safety push (60) is the model: two independent checks (a keyword tripwire before Gemini, and Gemini's flag), ntfy's top priority on the safety topic only, at any hour, with a count and no student detail; the feedback held, not sent. System problems go on the scheduled notices (86, 86b). **The alert path, 12-12 (#724, `60d`):** the push retried up to three times on a 429 (it failed so on 12-07), an email to the teacher beside it, a failed push retried every run, `familyAlertStatus()`. The hold itself builds on 39g (the design's 12-12 review) **Since 12-19 (#792) the alert is email only:** ntfy and its retries are removed; `60d` sends one email per thread to the teacher, and the design's push wording is history | The division's procedure |
| 7.4 | **The evaluation plan** | readiness review, section 3 | Write it: the learning measure and its comparison, the workload sample, the equity analysis, the incident log; review it with the division | 5.2, 5.3 |

| 7.5 | **B2: `checkDataAxioms()` over the live sheets** | Loud Checks, B2 | **Built 12-13 (`92`):** R1–R5 read-only, by tab and row; the hard ones (a start on a day without school, a due day before its start) marked; the nightly rollout logs one line. R6 (one workspace per student and assignment) not built: it reads the whole Ledger. Report only for two weeks from the push, then the operator decides whether the hard axioms stop the rollout | 5.10, 5.12, 5.13 |
| 7.6 | **C3: evidence quotes** | Loud Checks, C3 | RTP's Registrar output quotes its source and the harvest checks each quote; `REGISTRAR_EVIDENCE_MODE` off, report, enforce; one prompt change re-pasted into the Studio flow. **Built 2026-12-07, in report mode:** the push carries the prompt (nothing re-pasted); the week's would-bounce counts are in `getRegistrarStatus` and `reportBounceReasons()`; the operator sets `REGISTRAR_EVIDENCE_MODE=enforce` after two weeks of them | 5.15's weekly counts |
| 7.7 | **X1–X4: discovery days** | Resilience, X | **Done 12-13:** the four audits in `meta/` (`AUDIT_STUDENT_ACCOUNTS_`, `AUDIT_SUBMISSION_CHECK_`, `AUDIT_CURRICULUM_PLANNING_`, `AUDIT_DASHBOARD_UX_2026-12.md`; 47 defects, 3 high) and X3's `pacingWhatIf_` (56, tested, P6); reading them is the queue's `discovery-audits-read`. The plan was: one day each, an audit in the usual form: student account creation, the check across downloaded submissions, the curriculum planning tools (with a "what if we lose a day" function), and the dashboards' UX | — |

## Sprint 8 — accessibility, SOL and the renames (Jan 25–Feb 5)

| # | Item | From | Scope | Needs |
|---|---|---|---|---|
| 8.1 | **Accessibility audit** | brand audit | Both dashboards against WCAG 2.1 AA: keyboard, screen reader, contrast, 200% zoom, focus rings on dark surfaces; fixes in new CSS files. The Department of Justice's date for a county of this size is April 26, 2027 | **Done 12-05**, with the brand's logo, fonts and colors (approved 12-05) in `00i_CasTheme.js`: every check at zero on both dashboards, held by a test; the package's Ochre contrast claim was wrong (2.36:1), so Ochre is a fill, never text (`AUDIT_ACCESSIBILITY_2026-12.md`). Left: older per-component accents, a screen-reader pass by the operator |
| 8.2 | **A source for 8110's SOL correlations** | `cas-ccps/docs/compliance/SOL_ALIGNMENT.md` | All 101 competencies need one. 27 share exact wording with correlated 8175 or 8177 competencies (leads, not correlations). **Decided 12-20 (the operator): imported from the VDOE framework the course was built from** (`SPRINTS_2027-02.md`, gap 2), not requested. Was: ask the CTE Resource Center or the supervisor | The framework's correlations |
| 8.3 | **The RTP rename pass** | D23 | About 100 places in `kos-personal/` still say KOS for RTP; `node tools/kos-personal/build-vocabulary.js --scan` lists them. The app's strings first (29), tests alongside | **Done 12-05.** Measured first: of the scan's ~100 hits most are the folder's name in paths or names scripts read; 35 prose uses were renamed (the web app's title, tooltips and Terms, which now define RTP first; the README, User Guide, docs and the Claude Project README). Kept, read by scripts or naming things as they are: the `KOS_*` docs, `KOS SESSION LOG`, `KOS/Family`, the Studio flows' names, the Drive folder, the Claude Project's name, and the pasted instructions (renamed at the harness rebuild, `design/RTP_ANY_HARNESS_DESIGN.md`) |
| 8.4 | **Amend SMP-004** | the RTP disclosure | Through the SMP process: record RTP as deployed under the district account, and say what the air gap still is | The operator |
| 8.5 | **RTP's data statement, final** | the RTP disclosure | Set the retention rule, fill the inventory, file it; move its pending claims to "today" | The district's reply |
| 8.6 | **A stale line** | ecosystem work | `kos-personal/docs/architecture.md` names a "Start an advisor panel review" button; the app has none. Reviews start when a draft is added to `SMP_DRAFTS` | **Done 12-05.** The paragraph described the old path (the button, a removed 2-hourly trigger); it now says how a review starts and runs (30's `runSmpReview`, one Cog Review run per persona) |
| 8.7 | **An AI-literacy module for educators** | readiness review, section 2 | A short module and a completion record; the pilot requires professional development | A division owner |

| 8.8 | **U1, U2, U5: the agenda's two-course layout, its sizes, the 8175 titles** | Resilience, U | Subtitles and all three targets when they fit, cut at a sentence; larger minimum sizes, checked from the back of the room; 8175's all-caps titles fixed at the source with an acronym list. **U1 and U2 built 12-07:** cuts end at a sentence or clause; three targets on two courses (each one's "I can" core when the whole ones don't fit); the mode under a row when it fits; floors `AG_MIN_PT` 10 and `AG_BELL_PT` 12 (the bell steps down before the announcements would). **U5 built 12-07** (the operator: Title Case): the 36 8175 headings fixed at the source, every generated file rebuilt, and an older Ledger row's all-caps name shown in the same Title Case | U2's floors: the operator checks a slide from the back of the room |
| 8.9 | **S4: LeaderHub's scopes** | Resilience, S4 | Each scope beside the call that needs it; narrowed, or "can't, because". **Tabled 2026-12-07** ([`leader-hub/docs/scopes.md`](../leader-hub/docs/scopes.md)): seven of eight can't narrow, each with its reason. Drive is held, not narrowed: everything the app touches is a file it made, so `drive.file` would do, but whether `DriveApp` and the Org Sync relay accept it can't be checked from the repo. A four-step test on a copy settles it | The operator's test |

## Decisions waiting (from the 12-01 and 12-02 drafts)

- **Decided 12-07:** students see "AI feedback helper" (the AI labels'
  wording, 5.18, was approved 12-05).
- **Decided 12-05:** the brand's visual identity (the logo, the fonts, the colors), applied with 8.1. Not its claims (retired) or its tagline.
- **Decided 12-07, the tagline:** "Automate the machine. Protect the human
  moments."
- **Decided 12-07, the name:** "Classroom Agency System", defined at first
  use on each surface ("an AI system built to protect student and teacher
  agency"), since "Agency" can read as "AI agent". **Applied:** the
  vocabulary's definitions (family, teacher, district), the CAS README, the
  teacher guide and the Teacher Dashboard's Terms; students get "AI feedback
  helper" in their guide and Terms.
- **Opt-out** for a student or family: the division's decision (5.2).
- **For 5.2's meeting, also:** the students' ages (COPPA), the records
  officer's confirmation of the retention schedule, and device and home
  access for the equity plan (7.4).
- **The RTP disclosure's CONFIRMs** (before 5.1): whether older archived
  sessions mention students, who in district IT has admin access, and what
  the curriculum-drafts folder keeps.
- **5.8 needs three drafts** not seen here: the AI-use notice, the CAS
  confirmation request and the high-stakes statement.
- **The 11-24 plans' own decisions** take their stated defaults unless the
  operator says otherwise: the teacher's agenda lines first (A3); an unknown
  `_CONFIG` row warns, never fails (A2); evidence quotes for RTP's flows
  first, Flow 2's only after a measured week (C3); the runtime axioms
  report only for two weeks (B2); the runbook written for "a competent
  colleague with Drive access", no name (R1); LeaderHub stays owner-only
  (S4); no shortened-day cue for now (U3).

## Parked

- **The AIS pilot application (D26).** The Department's guidelines are not
  published and the one date found (August 1, 2027) comes from a listing
  site, not the Department. Revisit when 5.2 has a sponsor.
- **A Canvas LTI tool.** A launch and Deep Linking would replace the weekly
  cartridge, and grade passback would send teacher-confirmed scores. It needs
  the Canvas admin's yes on an LTI 1.3 developer key, a small HTTPS relay (Apps
  Script cannot be the tool alone) and the district's approval of a new
  processor. Ask the admin three questions first: see the backlog.
- **RTP into its own repo.** The ties are listed in `meta/ecosystem/ECOSYSTEM.md`.
- **From the 11-24 plans:** P4 (duplicated helpers, likely intentional
  stubs), P5 (per-cell writes, measure first), U3 (a shortened-day cue), and
  the carry-ins F1–F4 (Flow 2 evidence quotes, retry feedback in the Studio
  builders, a data-health line in the primer, the axioms gating), each after
  its condition. **R3** (the platform-retirement memo) shrinks to Apps
  Script's place on student accounts: the Gem it named was frozen and
  replaced by the Claude Project (ADR-010).

## Not pursued, and why

| Item | Why |
|---|---|
| A Chrome extension for students | Needs district allow-listing and a privacy review, adds a data surface the FERPA map and scan do not cover, loads the web app's concurrent-execution cap, and undercuts "no new vendor" |
| Renaming `kos-personal/` to `rtp/` | Touches clasp, tests, tools and URLs for little gain; the name of the system and the name of the folder can differ |
| Calling CAS "sovereign", "zero-server" or "FERPA-scoped" in public text | Not true of the deployment, or not the district's statement: see the retired claims |
