# Readiness review: CAS against the AIS pilot statute

> **Status: draft, not reviewed by the operator (filed 2026-12-11; corrected against the code 2026-12-24; pilot register; sprint 5.8).** A repo version of the pilot audit written on 2026-12-07 in Claude Docs. It measures CAS (`cas-ccps/`) against Va. Code § 22.1-20.2:1. The RTP and LeaderHub are out of scope for evaluation (neither is student-facing) but in scope for the data chain: the RTP reads two signals derived from student data, and LeaderHub can receive CAS's roster and holds SCR scores (`PROCESSOR_REGISTER.md`). This is not legal advice. Live numbers (Flow 3's rates, the Ledger's trigger share) come from the operator's reports in the Dec 6 handoff, not from anything checked here; 3,255 tests and the repo checks were run on `KOS-main_91`.

## Verdict

CAS is a strong technical fit and **not yet an application-ready candidate**. On the statute's tests it is close to what the law describes: teacher-controlled, logged, accessible, mapped to the Standards of Learning, counts-only in its reporting. What is missing is mostly outside the code: a division that applies, written answers on data and ownership, professional development, an evaluation baseline, and a division-managed administration model.

The applicant is a school division, not a teacher. The Department's guidelines and application are not published, and the only date in circulation (August 1, 2027) comes from a grant-listing site, not VDOE.

## The statute's tests and where CAS stands

**Met** (code and records support it), **Partial**, **Unconfirmed** (waits on an answer), **Not met**. "Closes in" names the sprint item.

| Test | Status | Evidence and gap | Closes in |
|---|---|---|---|
| Alignment with the Standards of Learning | Partial | `SOL_ALIGNMENT.md` is generated from the data. 8175 and 8177 are mapped from official VDOE correlations. 8110's come from the state's 2022 document: 86 of 101 competencies, with none listed for the other 15 (imported 12-27). The CTE supervisor has not reviewed any of the three | the sign-off block |
| Administrator visibility into usage | Partial | The Teacher Dashboard and the weekly counts exist; a weekly guardrails report, counts only, is built for an administrator (93d) and starts with the next push; there is no division-level view | 6.3, 14.2 |
| No training of outside models on student data | Unconfirmed | The claim is pending in `Vocabulary.json`; only the district's written reply can settle it | 5.1 |
| Role-based access | Partial | `STUDENT_DATA_ACCESS_POLICY.md`, enforced script by script and tested; its known gap: student docs made before the menu change still need student access to the Central Ledger until they age out at year end (`50`'s access report counts them) | Year end |
| Administrative oversight | Not met | One administrator | 3A, 14.2 |
| Audit logging | Partial | Setting changes, family contacts, evaluation counts and every teacher change to an AI result, a warm-up score or a rating are logged; who read student data is not | 9.4, 10.1, 12.3 |
| Configurable moderation | Partial | A submit-time screen, a shape gate and a consistency hold, listed with their settings in the Ledger's Guardrails view (`93`), a pause switch per flow (`00k`), and test cases in CI (`GUARDRAILS_CARD.md`). A word check of students' writing for signs that someone is in danger is built and switched off (`96`), so nothing screens for that today: it waits on a counselor's review of the words, a backup person and the division's procedure | 7.3 |
| FERPA and COPPA | Partial | A tab-by-tab data map and counts-only reporting; the students' ages are a question for the division | 5.2 |
| Transparency | Partial | Feedback on a student's Doc is labeled "CAS feedback (AI)", as a comment or written in, and the Student Dashboard labels the AI's results, its warm-up scores and feedback, and a turn-in "Not yet". The notice is drafted (`AI_USE_NOTICE.md`) and unpublished | 9.6 |
| Bias and discrimination | Partial | A consistency probe runs answers as written and in made-up dialect; no review of the feedback itself yet; a blind check against the teacher's own marks is drafted (`BLIND_GRADING_CHECK.md`) | 7.2, 10.2, 10.5 |
| No sole reliance on AI for high-stakes decisions | Met for summative grades and ratings; one open check | `HIGH_STAKES_STATEMENT.md`. The AI does give three formative outcomes, each of which the teacher can overrule: Passed or Revise on a submission (also shown to families in the weekly report), warm-up points (one practice grade) and the turn-in check (Canvas completion credit, which the teacher can grant). One live submission to confirm the suggested rating is hidden | 5.5 |
| Accessibility and equitable access | Partial | WCAG 2.1 AA audit at zero findings; no screen-reader pass; no device and home-access plan | 11.1, 11.2 |
| Teachers can read the AI interactions | Partial | Feedback is in the student's Doc; `EvaluationLog` records Flow 2 results; other flows record less | 12.3 |
| Dashboards, alerts, audit logs for monitoring | Met / Partial | Strong on dashboards and alerts; logs as above | |
| A student can ask for a human review | Partial | Built 12-12: a student whose work came back Revise at least twice can sign up to talk with the teacher (one open request, 3 a marking period; `91_TalkRequests.js`). A first result, a warm-up score and a rating have no request; whether the sign-up meets the test is the operator's and the division's to say | 5.2 |
| Professional development on AIS literacy | Not met | The module is planned | 8.7 |
| Evaluation of learning, workload and equity | Partial | Process measures exist; no baseline or outcome measure yet; a draft plan is filed, and a task done without the AI is drafted (`UNAIDED_CHECKPOINT.md`) | 5.3, 7.4, 11.5, 14.3 |

## What changed since the 2026-12-07 audit

- **Corrected 12-24, against the code:** the weekly family report shows the AI check's result for each piece of work, which these papers had said came only from the teacher; Claude Code also reads the monthly run results Doc; and Flow 3's input row held a full name and email beside a first-name prompt. Since 12-24 neither the row nor the prompt names the student, and `applyWarmUpInputNameScrub()`, a step on the operator's queue, takes the name out of older rows. `FERPA_DATA_MAP.md` and `PROCESSOR_REGISTER.md` now say so.
- **Flow 3's high set-aside rate had a cause**: IDs had gained two extra characters and the flows could not route. The operator reports it fixed; recovery over a full school week is not yet confirmed.
- **8110's data is in the repo**: its 101 competencies and rubrics. The audit's "no data" wording was wrong for the repo; its SOL correlations were added on 12-27.
- **The data chain is wider than the audit said.** The RTP's Claude Project reads two name-free documents (`KOS_CAS_SIGNAL` and `KOS_FAMILY_SIGNAL`) through a Drive connector and can search the operator's Gmail with two known gaps (`FERPA_DATA_MAP.md`). `RTP_DISCLOSURE.md` states it plainly.
- **The drafts did not exist.** The sprint rows referred to a notice, a confirmation request, a high-stakes statement and a readiness review kept outside the repo; none existed. They were written in the repo on 12-09 to 12-11 from the vocabulary contract, the data map and the code.
- **12.3 is smaller than planned**: `EvaluationLog` already records a row per Flow 2 result with code and prompt versions.
- **Google Translate** (home-language reports) was missing from the first processor list and is now in `PROCESSOR_REGISTER.md`, with the Family Mail Sentinel.

## What is still open, by weight

**High**
- **The Ledger's trigger time** projected at about 102% of the daily limit on a school day (the operator's 12-07 setup status), up from 82% on Dec 6; a second teacher or course pushes it over (item 5.0, 9.5, 10.6).
- **Student text reaches a model prompt.** The guards are a submit-time screen with test cases in CI (10.2, built 12-13) and a rule in both grading prompts that a student's words are work to read, never instructions (12-23). No run of attack text through the live model has been recorded.
- **Ownership and license.** The operator's position is that the code is in a personal GitHub account and was built with a personally paid Claude account, so the district has no claim. Courts weigh the work's nature, the employer's purpose and use of district resources, and the contract and board policy can change the default, so the division will ask. The repo is under a noncommercial license, public history still holds Drive IDs (release audit, Nov 8), and nothing in writing from the division exists. Decision D-A is open; this is not legal advice.

**Medium**
- One person builds, administers and teaches (6.5 second-operator runbook; 14.2).
- The safety alert is email only, to the teacher's own address inside Google (the ntfy.sh push was removed on 12-19 after it kept failing with "too many requests"); its result is reported in the overnight check.
- Vendor dependence: the Gems retirement on 2027-06-01; Gmail stays off for Gemini until the skills review's fixes are verified.
- No outcome evidence (5.3, 11.5; the unaided task is drafted, not run).
- Documentation volume (the state page and the handoff's generated waiting list).
- Retention is adopted but unconfirmed (D-B).

## Where the work lives

| What | Where |
|---|---|
| The plan | `meta/PLAN_2027-01.md`, and `meta/SPRINTS_2027-02.md` (the pilot) |
| Documents the application needs | `meta/PILOT_DOCUMENT_REGISTER.md` |
| Designs and test plans | `meta/design/` (the pilot, the safety hold, review requests and the quality-of-life packages) |
| Drafts for the district (all unreviewed) | `CONFIRMATION_REQUEST.md`, `AI_USE_NOTICE.md`, `HIGH_STAKES_STATEMENT.md`, `PROCESSOR_REGISTER.md` here; `kos-personal/docs/RTP_DISCLOSURE.md` |
| The evaluation plan | `meta/PILOT_EVALUATION_PLAN.md` |

## Not checked

Live behavior, triggers and quotas; the district's agreements with Google and any other processor; Workspace admin audit logs; rendered dashboards and a screen-reader pass; each script line by line; VDOE's guidelines, which are not published; and the two repo checks that need a git checkout.

## Keeping it true

A status changes in the same PR that supplies its proof. When VDOE publishes its guidelines, this review is re-run against them; the statute's tests above are the part that does not change.
