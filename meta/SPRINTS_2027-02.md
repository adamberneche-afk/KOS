# Sprints, February to July 2027: the AIS pilot

> **Status: proposed, and conditional on 5.2 naming a sponsor.** The application is parked until 5.2 has one. The picks below are recommendations; none is recorded as the operator's decision yet, so record each in [`PLAN_2027-01.md`](./PLAN_2027-01.md) before its item is built. **Not conditional, since 2026-12-28:** the accessibility work (11.1, 12.1, 13.4 and 14.1), which has a legal date; the plan of record carries it. **Reviewed against the code 2026-12-12** (the operator's request); the corrections are in the items and in each design's review note: 9.1 keeps 15c's parser and evidence writer; 9.5 is replaced by the measured cut, which needs no February slot; 10.1 and the division report (11.4, 14.2) wait for a second person; 10.6 waits on the onChange probe; 7.3 builds on 39g's hold.

Laid out 2026-12-09 from the pilot audit of CAS against Va. Code
§ 22.1-20.2:1 and a gap-closing plan (three proposals per gap, a
recommended pick for each). It continues
[`SPRINTS_2027-01.md`](../archive/2026-27-Q2/meta/SPRINTS_2027-01.md), which runs to February 5, and
does not repeat it: where an adopted proposal is already an item there, the
crosswalk below points to it. The audit and the plan were written in Claude
Docs and are not in the repo until item 5.8 files them.

Rules for every item are the ones in `SPRINTS_2027-01.md`: one PR each, on
the session's branch, merged on the operator's "merge"; `npm run check`
green; a file at its size budget takes new code in a new file; FERPA:
made-up names only in tests; a new tab or store that holds student data is
entered in `cas-ccps/docs/FERPA_DATA_MAP.md` in the same PR; a public
statement about CAS is made only when its proof exists (see
`cas-ccps/data/Vocabulary.json`). An item that touches what a student sees
or what is stored about a student is a proposal until the operator says
"build".

**Capacity.** The operator plans 7 or more hours a week. Each sprint below
is two weeks and is sized to about 14 operator hours: approvals, operator
steps (`clasp push`, live checks, meetings) and review. Builds are Claude
Code's. A sprint that runs over moves its last item, not its first.

**Dates are the plan's, not the Department's.** VDOE's guidelines and
application are not published, and the one date found (August 1, 2027) comes
from a listing site. Every two weeks, sprint item W checks for the guidelines.
If they appear, Sprints 17 to 20 move forward and the application's documents
(see [`PILOT_DOCUMENT_REGISTER.md`](./PILOT_DOCUMENT_REGISTER.md)) are
reordered to match what the Department asks for.

**Two applicant paths.** The plan serves both a Chesterfield sponsorship and a
sponsorship by another division or a consortium; the choice follows the
meeting in 5.2. Where the paths differ, the item says so. Everything that a
sponsor needs is built to be handed over (the handover kit, item 19.2), so
that it does not depend on the operator being in the room.

## Designs and test plans

The pilot's builds are grouped into four packages, each with a design and a
test plan in [`design/`](./design/) in the shape the older designs use. Read
the design before picking an item up; re-verify its references then.

| Package | Items | Design | Test plan |
|---|---|---|---|
| The audit trail | 9.4, 10.1, 12.3 | [`PILOT_AUDIT_TRAIL_DESIGN.md`](./design/PILOT_AUDIT_TRAIL_DESIGN.md) | [`PILOT_AUDIT_TRAIL_TESTS.md`](./design/PILOT_AUDIT_TRAIL_TESTS.md) |
| The guardrail controls | 9.1, 9.3, 10.2, 13.3 | [`PILOT_GUARDRAIL_CONTROLS_DESIGN.md`](../archive/2026-27-Q2/meta/design/PILOT_GUARDRAIL_CONTROLS_DESIGN.md) | [`PILOT_GUARDRAIL_CONTROLS_TESTS.md`](../archive/2026-27-Q2/meta/design/PILOT_GUARDRAIL_CONTROLS_TESTS.md) |
| Reliability | 9.5, 10.6, the condition at 15.4 | [`PILOT_RELIABILITY_DESIGN.md`](./design/PILOT_RELIABILITY_DESIGN.md) | [`PILOT_RELIABILITY_TESTS.md`](./design/PILOT_RELIABILITY_TESTS.md) |
| The division administrator's view | 11.4, 14.2, 19.2 | [`PILOT_DIVISION_ADMIN_DESIGN.md`](./design/PILOT_DIVISION_ADMIN_DESIGN.md) | [`PILOT_DIVISION_ADMIN_TESTS.md`](./design/PILOT_DIVISION_ADMIN_TESTS.md) |

Items without a design here (the processor register, the notice, the
opt-out procedure, the educators' module, the evaluation plan, the
accessibility work) are documents or reuse an item in `SPRINTS_2027-01.md`;
the register lists them.

## Crosswalk: the adopted proposals

"Existing" means an item in `SPRINTS_2027-01.md`.

| Gap | Adopted proposals | Where they are scheduled |
|---|---|---|
| 1. Training claim | 1A the district's written reply; 1B a processor register; 1C remove the `DIRECT_GEMINI` path and lint for hosts | 1A is existing 5.1. 1B is 9.2. 1C is 9.1 |
| 2. 8110 SOL correlations | Import from the VDOE framework the course was built from | Existing 8.2, revised: an import, not a request. 9.7 regenerates the record and the application's wording |
| 3. Division administrator | 3A a named co-administrator and a read-only view; 3C a monthly review; 3B if another division sponsors | 3A is 14.2 with existing 6.3 and 6.5. 3C is 11.4. 3B is 19.2, decided at 15.4 |
| 4. Audit log | 4A Workspace's own audit logs; 4B an access log; 4C an AI-interaction ledger | 4A is 9.4. 4B is 10.1. 4C is 12.3. Existing 6.2 and 6.4 are inputs |
| 5. Moderation controls | 5A name the guardrails; 5C a guardrails card and adversarial fixtures; 5B a pause switch per flow | 5A is 9.3. 5C is 10.2. 5B is 13.3. Existing 7.3 is the safety hold |
| 6. COPPA and the identifier | 6A confirm ages with the division; 6C trim what is stored; 6B a pseudonymous ID later | 6A is a question in existing 5.2. 6C is 10.3. 6B grows from existing 7.1 at 16.3 |
| 7. Notice and review | 7A publish the notice; 7B the review button; 7C an opt-out procedure | 7A is 9.6 after existing 5.8. 7B is existing 6.1. 7C is 11.3 |
| 8. Bias review | 8A the fairness test; 8B teacher sampling; 8C equity cuts | 8A is existing 7.2, reported at 15.3. 8B is 10.5. 8C is inside existing 7.4 and 16.1 |
| 9. Accessibility and equity | 9A a screen-reader pass; 9B a device and home-access count; 9C reading-level and language supports | 9A is 11.1 and 12.1, with existing 8.1. 9B is 11.2. 9C is 13.2 |
| 10. Professional development | 10A a self-paced module; 10B a workshop; 10C a teacher cohort | 10A is existing 8.7, built at 12.4 and 13.1. 10B is 15.1. 10C is 16.4, if the division wants it |
| 11. Evaluation | 11A the baseline; 11B an unaided-task measure; 11C a comparison design | 11A is existing 5.3. 11B is 11.5, 12.2 and 15.2. 11C is in existing 7.4 and 14.3 |
| 12. Reliability | 12A cut the Ledger's fixed cost; 12C event triggers; 12B per-teacher Ledgers if a second teacher joins | 12A is 9.5. 12C is 10.6. 12B is a condition at 15.4. Existing 5.0 and 6.5 stay |

## Before this file starts (existing sprints, as they affect the pilot)

Sprint 5 (Dec 7–18): 5.0 the Ledger's trigger time, 5.1 the two district
letters, 5.2 the division meeting, 5.3 the baseline, 5.8 the drafts in the
repo. Sprint 6 (Jan 4–8): 6.1 ask my teacher to review, 6.3 the
administrator's view, 6.4 configuration-change audit, 6.5 the runbook.
Sprint 7 (Jan 11–22): 7.1 the pseudonymous export, 7.2 the consistency and
bias test, 7.3 the safety hold, 7.4 the evaluation plan. Sprint 8 (Jan
25–Feb 5): 8.1 the accessibility audit, 8.2 the 8110 source, 8.7 the
educators' module. The plan below assumes these land; where one slips, the
items that depend on it say so in the Needs column.

**Operator, outside any sprint:** nothing by hand. Flow 3's timing and the
cycle's own time are checked by themselves each school day after the push
(`86b`). (8.2's correlations are in: 12-27.)

## Sprint 9: the technical door and the visible guardrails (Feb 8–19)

| # | Item | From | Scope | Needs |
|---|---|---|---|---|
| 9.1 | **Remove the `DIRECT_GEMINI` path and lint for hosts** | Gap 1, 1C | **Built 12-13 (`37b`, gas-lint's `outbound-host`), on the operator's go:** the hatch's prompt builder went with it, and the lint covers all three systems: 12 calls found, 11 listed with reasons (the design's "9.1 as built"). Delete the opt-in path that would send student text outside Workspace (`_callGeminiDirect_` and `runFlow2DirectGemini_` only: the rest of 15c is Flow 2's parser and evidence writer, which 37 calls); add a gas-lint rule that fails when student text can reach a host outside Google's. A test names the one remaining model route. FERPA data map and vocabulary updated in the same PR | The operator's approval |
| 9.2 | **A processor register** | Gap 1, 1B | One page: each processor that touches CAS data (Google Workspace, Gemini in Studio, Canvas), what it receives, the edition and settings, and the district's terms that apply, quoted from the source the district's IT or procurement gives. Filed beside the FERPA map | District IT or procurement; 5.1's reply |
| 9.3 | **Name the guardrails** | Gap 5, 5A | **Built 12-13 (`93`, `93b`), on the operator's go:** a read-only dialog under the Ledger's Admin Controls; two of the three guardrails are code constants, so their history is a push, not `ConfigChangeLog` (the design's "9.3 as built"). Each existing guardrail (the submit-time screen, the shape gate, the low-agreement hold and their thresholds, in Script Properties and `_CONFIG`) gets a plain-language name, description and default in Admin Controls, with its change history from `ConfigChangeLog`. New file; no edits to 07 or 13 | None |
| 9.4 | **Workspace's audit logs, documented** | Gap 4, 4A | Find which Drive, Docs and Sheets events the district already records, who can export them, and for how long; ask IT for a monthly export; describe it in the runbook (6.5). No code | District IT; 5.2 |
| 9.5 | **Cut the Ledger's fixed cost per cycle** | Gap 12, 12A | **Replaced (review 12-12):** the cycle already shares its settings and spreadsheets per run and measures its fixed cost by part. Cut the largest measured part now (12-07: settings and state 2.8 s of a 3.8 s base; the watchdog and `harvestFlowInputResults` the largest jobs), re-measuring after each change. The target is unchanged | 5.0's measurements |
| 9.6 | **Publish the AI-use notice** | Gap 7, 7A | After 5.8 files the draft: finalize it, link it from both dashboards, and send it through the division's channel to students and families. The opt-out wording waits for the division (11.3) | 5.8; 5.2's answer on opt-out |
| 9.7 | **8110's alignment, regenerated** | Gap 2 | After 8.2's import, run `tools/cas-ccps/build-sol-alignment.js`, report the new counts, and change the application's wording for 8110 only as far as the counts allow. A competency listed at course level and not per competency stays "needs a source" until the CTE supervisor confirms it. **Done 12-27:** 86 of 101 correlated, 15 listed by the state with none, 0 without a source; the readiness review, the register and the administrator's page say so | 8.2 |
| W | **Watch VDOE** | the pilot plan | Check the Department's site and the General Assembly's budget item; record what changed | None |

## Sprint 10: the access trail (Feb 22–Mar 5)

| # | Item | From | Scope | Needs |
|---|---|---|---|---|
| 10.1 | **An access log (deferred, review 12-12: it records one actor, the teacher; wait for a second person who reads student data, or the division's requirement)** | Gap 4, 4B | Record actor, role, student pseudonym and page for every Teacher Dashboard read of student data, with no content. A new Ledger tab under the retention rule, entered in the FERPA data map. Report only for two weeks before it counts for anything | 7.1's pseudonymous ID; D-B |
| 10.2 | **The guardrails card and adversarial fixtures** (built 12-13: `GUARDRAILS_CARD.md`, generated; the cases in CI) | Gap 5, 5C | One page in plain language: what the AI is stopped from doing and who can change it. A fixture set for `39d`: instructions hidden in an answer, look-alike delimiters, instructions in a second language, with agreement reported per case. The next look at the 80% hold threshold (kept 12-27; again after 20 comparisons) takes the results | 7.2 |
| 10.3 | **Store less** | Gap 6, 6C | Stop copying names and full snapshots into queue rows where an ID will do; shorten retention on the heaviest tabs once the records officer confirms. A new-tab rule applies to anything added | D-B; 5.2 |
| 10.4 | **A mid-spring baseline check** | Gap 11, 11A | Repeat 5.3's two-week sample of the minutes spent on feedback, grading and running CAS, so the workload comparison has a second point | 5.3 |
| 10.5 | **Teacher sampling** | Gap 8, 8B | A short checklist and a set number of AI feedback samples the teacher reviews each marking period; counts only are recorded. The checklist is a document (see the register). **Drafted 12-26: `cas-ccps/docs/BLIND_GRADING_CHECK.md`**, 20 pieces marked while feedback is paused, then compared; the operator settled its scores 12-26 and runs the rounds | 7.2; the next push |
| 10.6 | **Light jobs to event triggers (after `onLedgerChangeProbe` answers whether Studio's writes fire onChange)** | Gap 12, 12C | Move the lightest timed jobs to event triggers and keep the heavy ones on timers; each move is measured and reversible. The watchdog stays at 30 minutes or faster | 9.5 |
| W | **Watch VDOE** | | As above | |

## Sprint 11: before the accessibility date (Mar 8–19)

The Department of Justice's rule applies to a county of this size from April
26, 2027. 11.1 and 12.1 must be done before 14.1.

| # | Item | From | Scope | Needs |
|---|---|---|---|---|
| 11.1 | **A screen-reader pass** | Gap 9, 9A | Both dashboards with NVDA and VoiceOver, against a short script of tasks (sign in, open feedback, ask for review, read a warm-up, change a setting). Findings go into the audit's format with a count that a test holds at zero | 8.1 |
| 11.2 | **A device and home-access count** | Gap 9, 9B | A short survey, counts only, and a plan so that feedback is also available in class windows. Feeds the equity analysis in 7.4 | 5.2; the division's rules on surveys |
| 11.3 | **The opt-out procedure** | Gap 7, 7C | A one-page procedure for what a student or family who opts out gets (for example teacher-written feedback), who tells whom, and how it is recorded. Written to the division's decision | The division's decision (5.2) |
| 11.4 | **A monthly governance review** | Gap 3, 3C | A 30-minute review with the division stakeholder reading a one-page counts-only report (from 6.3; the guardrails part is built, 93d, 12-26); decisions recorded in the repo. First meeting this sprint | A division stakeholder |
| 11.5 | **Design the unaided-task measure** | Gap 11, 11B | The skill task, its rubric, how often and how far apart it is given, who scores it, and what the comparison is. Written with the division's evaluator if there is one. **Drafted 12-26: `cas-ccps/docs/UNAIDED_CHECKPOINT.md`**, one survey task for both courses, on paper, with a first round in January; its rules were settled by the operator 12-28 | 7.4 |
| W | **Watch VDOE** | | As above | |

## Sprint 12: fixes and first runs (Mar 22–Apr 2)

Spring break falls somewhere in March or April; the operator moves this
sprint's items around it.

| # | Item | From | Scope | Needs |
|---|---|---|---|---|
| 12.1 | **Fix what the screen-reader pass found** | Gap 9, 9A | In new CSS or theme files; each fix has a test. Done before 14.1 | 11.1 |
| 12.2 | **The unaided task, round 2** | Gap 11, 11B | Give the task to both courses by Mar 25; score it; record counts only. Round 1, by Jan 22, is the starting point (`cas-ccps/docs/UNAIDED_CHECKPOINT.md`) | 11.5 |
| 12.3 | **The AI-interaction record, extended** | Gap 4, 4C | `EvaluationLog` already holds one row per Flow 2 result with code and prompt versions. First an inventory of what each flow records, then the same fields for the flows that record less, with the teacher's response joined by id from the talk sign-ups (6.1's redesign, `91`), 7.1 and 7.3. No student text. In the FERPA data map; under the retention rule | D-B (not 10.1: the design joins by id; the operator, 12-20) |
| 12.4 | **Build the educators' module** | Gap 10, 10A | The module in 8.7: short slides, a five-question form, and a completion record in the Ledger. Written for a teacher who has not seen CAS | A division owner for 8.7 |
| W | **Watch VDOE** | | As above | |

## Sprint 13: access and the module (Apr 5–16)

| # | Item | From | Scope | Needs |
|---|---|---|---|---|
| 13.1 | **Finish the module and its facilitator's guide** | Gap 10, 10A | Test it on one colleague who has not seen CAS; fix what confuses them; the completion record works end to end | 12.4 |
| 13.2 | **Reading-level and language supports** | Gap 9, 9C | A plain-language option for feedback and text-to-speech friendly markup. A proposal until tested with students | 11.2's findings |
| 13.3 | **A pause switch per flow** (built 12-13: `00k`, `FLOW_<n>_PAUSED`) | Gap 5, 5B | A division control with a notice to teachers and students when a flow is paused; a paused flow fails gracefully and says why. New file | 9.3 |
| 13.4 | **The accessibility conformance report** | Gap 9 | The audit's results from 8.1 and 11.1 in a form a division can attach: what was tested, how, what failed and was fixed, what remains | 12.1 |
| W | **Watch VDOE** | | As above | |

## Sprint 14: the date and the plan (Apr 19–30)

| # | Item | From | Scope | Needs |
|---|---|---|---|---|
| 14.1 | **Publish the accessibility statement** | Gap 9 | Linked from both dashboards, on or before April 26; says what has been tested and how to ask for help | 13.4 |
| 14.2 | **Onboard the co-administrator** | Gap 3, 3A | A named person in the division gets the read-only administrator view (6.3), the runbook (6.5) and a walk-through; they run one week of the morning check themselves. If another division sponsors, the person is theirs | A willing person; 5.2 |
| 14.3 | **The evaluation plan, second version** | Gap 11, 11C | The plan in 7.4 updated with what the baseline, the first unaided task and the equity count showed; the comparison design decided with the division's rules on research | 10.4; 12.2; 11.2 |
| W | **Watch VDOE** | | As above | |

## Sprint 15: delivery and decisions (May 3–14)

| # | Item | From | Scope | Needs |
|---|---|---|---|---|
| 15.1 | **The workshop** | Gap 10, 10B | A 45-minute session with the division, using the module, plus a follow-up on reviewing AI feedback. Attendance recorded as counts | 13.1; a division owner |
| 15.2 | **The unaided task, round 3** | Gap 11, 11B | Weeks after 12.2, on the same design, by May 14 | 12.2 |
| 15.3 | **The fairness report** | Gap 8, 8A | The consistency test's results by variant (dialect, second-language writing, length) over the spring, with the 8B sampling counts beside them | 7.2; 10.5 |
| 15.4 | **Decide the handover shape** | Gap 3, 3B | Three conditions decide it: whether Chesterfield is the sponsor, whether another division joins, and whether a second teacher joins (which brings 12B's per-teacher Ledgers). The result is a decision row, not code | 5.2; 14.2 |
| W | **Watch VDOE** | | As above | |

## Sprint 16: the year's evidence (May 17–28)

| # | Item | From | Scope | Needs |
|---|---|---|---|---|
| 16.1 | **Pull and analyze the year** | Gap 11, 8C | Drafts per student against the baseline, the minutes spent on feedback, grading and running CAS, the unaided-task result, set-aside and hold rates, and the equity cuts wherever a group is large enough to report. Counts only; small cells suppressed | 10.4; 12.2; 15.2 |
| 16.2 | **Run disposition under the confirmed schedule** | D-B | Apply the records officer's schedule to the year's data, with the approval code the process already requires; nothing is deleted automatically | D-B's answer |
| 16.3 | **A pseudonymous ID throughout** | Gap 6, 6B | Plan the move of Ledger and analysis tabs to the keyed hash from 7.1, keeping the email only in the roster. A design and a test plan, not a build, unless the baseline allows it | 7.1; 16.1 |
| 16.4 | **A teacher cohort**, if the division wants one | Gap 10, 10C | A monthly session to practice reviewing feedback and share what each teacher changed | 15.1 |
| W | **Watch VDOE** | | As above | |

## Sprint 17: the application's text (Jun 1–12)

| # | Item | From | Scope | Needs |
|---|---|---|---|---|
| 17.1 | **The narrative** | the register | The project, its need, its design, how it meets each part of the statute (each claim against `Vocabulary.json`), and what 8110 is and is not | 16.1 |
| 17.2 | **The budget and its narrative** | the register | What the project needs from a pilot: professional development, evaluation, a division administrator's time, and hosting; not the platform itself. Sized to the Department's guidance when it exists | The Department's guidance |
| 17.3 | **The claims check** | the register | Every sentence in the application checked against the vocabularies and the data; a claim without proof is cut | 17.1 |
| W | **Watch VDOE** | | As above | |

## Sprint 18: the agreements (Jun 15–26)

| # | Item | From | Scope | Needs |
|---|---|---|---|---|
| 18.1 | **The sponsor's commitment** | the register | A letter or memorandum from the sponsoring division: who applies, who administers, who owns the data | The division |
| 18.2 | **Ownership and license, in writing** | D-A | The acknowledgment the operator chose: who owns CAS and what license the division holds. The employment agreement and the board's policy on employee-created materials are read first; an attorney reviews it if they are ambiguous | The operator's decision on D-A; the division |
| 18.3 | **The data privacy agreement, final** | Gap 1 | The agreement and the district's written statement about model training, filed in the FERPA map; the vocabulary's pending claim is cleared | 5.1; 9.2 |
| W | **Watch VDOE** | | As above | |

## Sprint 19: the handover kit and a read-through (Jun 29–Jul 10)

| # | Item | From | Scope | Needs |
|---|---|---|---|---|
| 19.1 | **A dry run by an outside reader** | the register | A colleague who has not seen CAS reads the application and the attachments and reports what they could not follow | 17.3 |
| 19.2 | **Assemble the handover kit** | Gap 3, 3B | The runbook, the administrator guide, the module, the evaluation plan, the data map and the guardrails card in one folder a division could use without the operator; the shape follows 15.4 | 15.4 |
| 19.3 | **Close the open items in the readiness list** | the register | Every row in the document register is "ready", "waiting on the Department" or "dropped, with a reason" | All of the above |

## Sprint 20: buffer and submission (Jul 13–24)

| # | Item | From | Scope | Needs |
|---|---|---|---|---|
| 20.1 | **The buffer** | | The last sprint is empty on purpose. It absorbs the items that slipped and a Department date that moved earlier | |
| 20.2 | **Submit, or hold** | | If the Department's guidelines and date are published, submit through the sponsor. If not, hold the package current and keep the two-weekly watch | The Department |

## Decisions the plan waits on

| Decision | Needed by | Why |
|---|---|---|
| D-A: ownership and license (acknowledgment, deployment license, or transfer) | Sprint 18, and the reading of the agreements by March | The sponsor will ask; it changes who may host the code |
| D-B: retention (confirm, shorter defaults, or minimize) | Sprint 10 | 10.1, 10.3 and 12.3 write new stores under it |
| D-C: the personal Claude account in the RTP's data chain (remove, move to an approved plan, or disclose and approve) | With 5.1's letters | **Settled for the RTP 12-27 (D33):** it moves to a NotebookLM notebook, inside Google. Claude Code still reads the session logs and the run results, so the letter still says so |
| Applicant path | After 5.2 | 14.2 and 15.4 differ |
| Opt-out wording | After 5.2 | 9.6 and 11.3 |

## Not planned, and why

| Item | Why |
|---|---|
| Per-teacher Ledgers (12B) | Only if a second teacher joins; the condition is checked at 15.4 |
| A division-owned deployment through the first-time setup tool | A large build; scheduled only if another division sponsors, and then ahead of 14.2 |
| A comparison with another section or last year's cohort before the division's research rules are known | 14.3 decides it, not earlier |
| A Canvas LTI tool | Parked in `SPRINTS_2027-01.md` for the reasons stated there |
