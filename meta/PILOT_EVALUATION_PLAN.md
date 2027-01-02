# The pilot evaluation plan (draft)

> **Status: draft, 2026-12-09 (pilot register item D2; sprint 7.4).** Written from the January sprints (5.3, 7.4, now in [`PLAN_2027-01.md`](./PLAN_2027-01.md)), `SPRINTS_2027-02.md` (11A to 11C), the research-alignment PRD and what the code measures today. **Thresholds, comparison groups and anything that involves students beyond normal instruction are set with the division under the protocol from 5.2, not here.** Where this plan says "propose", it is a proposal.

The statute asks the pilot to be evaluated on student learning, teacher workload and equity outcomes. CAS measures process well and learning not at all, so this plan is built to find out rather than to say.

## What the plan will and will not claim

- It will report what happened, in counts, with groups below the minimum size suppressed.
- It will not say that students learn more unless the unaided-task measure shows it against the baseline.
- It will not describe 8110 as evaluated: the course has no baseline and no year of data.

## Questions

1. **Learning.** Do students who use CAS's feedback do better on a skill task they do without it?
2. **Process.** Do they revise more, and does feedback arrive fast enough to use? (Drafts per student, revision rate, minutes to feedback.)
3. **Workload.** Does CAS reduce the time a teacher spends giving and checking feedback, or only move it?
4. **Equity.** Do the answers differ by group, and does device or home access change who can use it?
5. **Safety and trust.** How often did a teacher review, override or hold the AI's feedback, and why?

## Measures, and where each comes from

| Question | Measure | Source today | Needs |
|---|---|---|---|
| Learning | An **unaided task**: a skill task done without feedback, repeated weeks apart, scored by the teacher against a rubric | Designed 12-26 (11.5): `cas-ccps/docs/UNAIDED_CHECKPOINT.md`; no round run yet; its rules were settled by the operator 12-28 | The division's approval to use its results for the pilot, or to compare groups |
| Process | Drafts per student per lesson (marking period 2 averages of 1.71 and 1.69, 40% and 39% revised, from the 12-06 handoff); minutes from submit to feedback (median 5 for Flow 2) | `EvaluationLog`, `Measures`, `FlowMeasures` | The baseline (5.3) to compare against |
| Workload | Minutes a teacher spends on feedback, grading and running CAS in a two-week sample, before and during; minutes to mark 20 pieces and comment on five by hand | The teacher's own timing, recorded as counts; `cas-ccps/docs/BLIND_GRADING_CHECK.md` | The baseline sample; the same sample later |
| Equity | The process measures and the unaided task by group where the group is above the minimum size; device and home access (counts) | The data above; a short survey (11.2) | The division's grouping rules and minimum cell size |
| Safety and trust | Review requests, held feedback, teacher changes, by week | The review log (6.1), the hold (7.3), rating changes (7.1) | Those builds |
| Accuracy | How often the AI's Passed or Revise matches the teacher's own, on 20 pieces a marking period marked before the AI reads them (counts only) | `cas-ccps/docs/BLIND_GRADING_CHECK.md` (10.5); no round run yet; its numbers were settled by the operator 12-26 and 12-28 | The next push |
| Fairness check | Agreement of the AI's feedback on an answer as written and as rewritten in made-up dialect, per variant | The consistency probe (7.2, `39d`/`39e`) | The adversarial fixtures (10.2) |

## Design

- **Baseline first (5.3).** Counts from prior-year work on matched assignments, a two-week sample of the minutes spent on feedback, grading and running CAS before the spring term, and the `EvaluationLog` counts since Oct 23. Repeated once mid-spring (10.4).
- **Unaided task.** Given three times to the same sections: January (the starting point), March (12.2) and May (15.2). The same skill and marking guide each time, with three cases rotated so that an easier one can't look like growth. The teacher marks with names out of sight, and in May marks ten January papers again to check that the marking hasn't moved. A second scorer would be stronger. The task, the comparison and the limits are in `cas-ccps/docs/UNAIDED_CHECKPOINT.md`.
- **Comparison (11C).** Propose one of: last year's cohort on the matched assignments; or two sections on a staggered start. The choice needs the division's rules on research and is made at item 14.3, not here. Without a comparison the plan reports change over time only and says so.
- **Privacy.** Everything reported is counts. Student references in any working file use the keyed pseudonym (7.1). Nothing leaves the division except de-identified counts above the minimum size.

## What would count as a result

To be set with the division at 14.3 and recorded before the data is seen. Propose the form: a stated direction and size for the unaided task, a stated change in teacher minutes, and a stated bound on any group gap. A result that misses its bound is reported as a miss.

## Limits to state up front

- One teacher, one school, two courses with a year of data: results do not generalize by themselves.
- The AI and the teacher both shape the feedback, so the process measures describe the system, not the AI alone.
- Students who opt out (a division decision at 5.2) change who is in each group; the plan reports how many.
- The measures depend on Flow 3 and the Ledger being healthy; weeks with outages are marked, not dropped.

## Schedule

| When | Step | Item |
|---|---|---|
| Dec to Jan | Baseline; unaided task, round 1 | 5.3, 11.5 |
| Jan | This plan reviewed with the division | 7.4 |
| Feb to Mar | Mid-spring baseline | 10.4 |
| Mar to Apr | Unaided task, round 2; device and home count | 12.2, 11.2 |
| Apr | Plan version two, with the comparison decided | 14.3 |
| May | Unaided task, round 3 | 15.2 |
| May | The year's analysis | 16.1 |

## Reporting

An annual report in counts, with each section's source named, the limits above restated, and every miss shown. The same document is the pilot application's evaluation section.
