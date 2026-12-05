# Sprints, December 2026 to February 2027

Laid out 2026-12-02 from the AIS pilot readiness review (Va. Code
§ 22.1-20.2:1, fetched 2026-12-01), the audit of the CAS brand and
engineering package, and the decisions D23 to D27 in
[`PLAN_2026-11.md`](./PLAN_2026-11.md). Every claim about the code was
checked at `KOS-main_86`; where a document and the code disagree, the code
won. The reviews and drafts behind this file were written in Claude Docs and
are not in the repo until item 5.8 files them.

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
| 5.0 | **Stabilize first** (the operator, 12-04) | [`HANDOFF_2026-12-04.md`](./HANDOFF_2026-12-04.md) | The Ledger's trigger time back under Google's 6 h a day (101% on 12-04): #639 pushed and its repair run, `LEDGER_CYCLE_EVERY` slowing the warm-up jobs, then a fix for whatever job the next `showSetupStatus()` shows heaviest; the flows' failures and Studio's "Couldn't start the trigger" bursts back to occasional | The per-job lines |
| 5.1 | **Send the two district letters** | the confirmation request; the RTP disclosure | Both name the Claude Project's read of the counts-only CAS summary, so send them together. File the replies: the model-training statement in the FERPA data map, and RTP's `claims.pending` in its vocabulary | The operator's edits of the CONFIRM items |
| 5.2 | **Meet the division** | readiness review, section 5 | Six questions: a sponsor; who administers CAS if it becomes division-managed; the board's AI policy status; the Canvas and Google editions; what evaluation data and research approval need; what the district's privacy review needs | A meeting |
| 5.3 | **Capture the baseline** | readiness review, section 3 | Counts from prior-year work on matched assignments; a two-week sample of feedback and grading minutes, before the spring term; the `EvaluationLog` counts since 10-23 | 5.2's rules for anything beyond normal instruction |
| 5.4 | **The two high-stakes findings** | the high-stakes statement | Warm-up scores: the script header describes AI grammar and engagement scores that become a term-end total, with no teacher review seen. Add a review and override if they feed a grade, or call warm-ups practice and say so in the notice. The Passed or Revise result: label it formative and add a visible "your teacher can review this" line | D27 |
| 5.5 | **Is the suggested score visible to a student?** | the AI-use notice, open item 8 | `37_FlowInputBuilder.js` strips the suggested-score line from the comment a student reads and keeps it in the Doc for the retired turn-in gate. Open one live submission and look. If a student can see it, strip it | One live submission |
| 5.6 | **Unsupported claims in the impact record** | brand audit | `cas-ccps/docs/IMPACT_DASHBOARD.html` states that students now submit two to three drafts, that formative grading burden is eliminated, and that no student data leaves the school. Source each or remove it before any application | — |
| 5.7 | **Apply the session package** | the 12-02 session | **Done 12-04 (#640).** The vocabularies' `--check`s join `npm run check` and CI after the operator reviews their `--scan` lists | — |
| 5.8 | **File the drafts in the repo** | this session | Export the reviewed drafts as markdown: the AI-use notice, the confirmation request, the high-stakes statement, the readiness review, the brand audit, the vocabulary contract and the brand narrative into `cas-ccps/docs/compliance/`; the RTP disclosure into `kos-personal/docs/`; the architecture into `meta/ecosystem/` | The operator's edits |
| 5.9 | **License headers** | ecosystem map | `cas-ccps/LICENSE` says Classroom Assessment System (the repo says Agency 28 times); `kos-personal/LICENSE` names the Knowledge Operating System. Decide what each covers, then update the headers and delete the known-inconsistency entries | The operator (legal text) |

**Operator, this sprint:** the live check in 5.5; the notice's opt-out
question (the division's decision); the account's administrators, for the
disclosure.

## Sprint 6 — safety and visibility (Jan 4–8)

All new files; no edits to 07 or 13.

| # | Item | From | Scope | Needs |
|---|---|---|---|---|
| 6.1 | **Ask my teacher to review, and an incident log** | readiness review, build 1 | A button on a feedback card in a new file (13f is free) writes a row to a new Ledger tab (`ReviewRequests`: when, which result, a short note, status, resolution, severity); the teacher's waiting queue lists them; counts feed Measures. In the FERPA data map and the retention schedule | 5.4 |
| 6.2 | **A teacher-readable record of what a student was told** | readiness review, build 4 | First check whether the Doc's comment history survives edits and resolved comments. If it does not, a record at harvest time | A decision on keeping feedback text in the Ledger (more student data) |
| 6.3 | **An administrator's usage view and alerts** | readiness review, build 3 | A read-only Sheet of weekly counts by course from `FlowMeasures` (no names), shared view-only with the division's administrator; the queue watchdog's alert goes to that address too | 5.2: who the administrator is |
| 6.4 | **Configuration-change audit** | readiness review, build 7 | Find what already logs changes to Script Properties and Studio flow settings. If nothing does, a small append-only log written by the preflight | — |

## Sprint 7 — evidence (Jan 11–22)

| # | Item | From | Scope | Needs |
|---|---|---|---|---|
| 7.1 | **A de-identified weekly evaluation export** | readiness review, build 2 | Pseudonymous student IDs (a keyed hash the teacher holds), course, week, drafts, results, teacher-confirmed rating changes. No names. The division joins group data under the protocol from 5.2 and reports only groups above its minimum size | 5.2 |
| 7.2 | **The consistency and bias test** | readiness review, build 5 | The zero-shot fixtures (`39c`, `39d`) plus made-up variants (dialect, second-language writing, length) through the evaluation on a schedule, via the drift probe; agreement per prompt version; a threshold that pauses auto-delivery of feedback when it drops | The threshold |
| 7.3 | **A moderation and safe-messaging path** | readiness review, build 6 | A teacher-configurable hold on AI feedback when student text matches safety terms, with an alert. It touches student safety, so it is tested with made-up text only | The division's procedure |
| 7.4 | **The evaluation plan** | readiness review, section 3 | Write it: the learning measure and its comparison, the workload sample, the equity analysis, the incident log; review it with the division | 5.2, 5.3 |

## Sprint 8 — accessibility, SOL and the renames (Jan 25–Feb 5)

| # | Item | From | Scope | Needs |
|---|---|---|---|---|
| 8.1 | **Accessibility audit** | brand audit | Both dashboards against WCAG 2.1 AA: keyboard, screen reader, contrast, 200% zoom, focus rings on dark surfaces; fixes in new CSS files. The Department of Justice's date for a county of this size is April 26, 2027 | — |
| 8.2 | **A source for 8110's SOL correlations** | `cas-ccps/docs/compliance/SOL_ALIGNMENT.md` | All 101 competencies need one. 27 share exact wording with correlated 8175 or 8177 competencies (leads, not correlations). Ask the CTE Resource Center or the supervisor | The supervisor |
| 8.3 | **The RTP rename pass** | D23 | About 100 places in `kos-personal/` still say KOS for RTP; `node tools/kos-personal/build-vocabulary.js --scan` lists them. The app's strings first (29), tests alongside | — |
| 8.4 | **Amend SMP-004** | the RTP disclosure | Through the SMP process: record RTP as deployed under the district account, and say what the air gap still is | The operator |
| 8.5 | **RTP's data statement, final** | the RTP disclosure | Set the retention rule, fill the inventory, file it; move its pending claims to "today" | The district's reply |
| 8.6 | **A stale line** | ecosystem work | `kos-personal/docs/architecture.md` names a "Start an advisor panel review" button; the app has none. Reviews start when a draft is added to `SMP_DRAFTS` | — |
| 8.7 | **An AI-literacy module for educators** | readiness review, section 2 | A short module and a completion record; the pilot requires professional development | A division owner |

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

## Not pursued, and why

| Item | Why |
|---|---|
| A Chrome extension for students | Needs district allow-listing and a privacy review, adds a data surface the FERPA map and scan do not cover, loads the web app's concurrent-execution cap, and undercuts "no new vendor" |
| Renaming `kos-personal/` to `rtp/` | Touches clasp, tests, tools and URLs for little gain; the name of the system and the name of the folder can differ |
| Calling CAS "sovereign", "zero-server" or "FERPA-scoped" in public text | Not true of the deployment, or not the district's statement: see the retired claims |
