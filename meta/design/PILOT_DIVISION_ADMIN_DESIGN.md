# Technical Design: The Division Administrator's View

> **Status (2026-12-20): deferred until 5.2 names a person** (the review below). Each function this document names as new does not exist yet. The handover kit (19.2) is the installer package and the setup guide (`cas-ccps/docs/SETUP_GUIDE.md`), since packaging resumed 12-19 (the operator, 12-20).

> **Filed 2026-12-09** for [`SPRINTS_2027-02.md`](../SPRINTS_2027-02.md) (items 11.4, 14.2 and 19.2), from the VDOE pilot audit's finding that CAS has one administrator and the statute asks for administrative oversight inside the division. It builds on 6.3 (the administrator's usage view), 6.5 (the runbook) and 6.4 (the configuration audit), all in [`SPRINTS_2027-01.md`](../../archive/2026-27-Q2/meta/SPRINTS_2027-01.md). Re-verify references at pickup.

> **Reviewed 2026-12-12 against the code** (four reviewers, the operator's request). Verdict: **deferred until 5.2 names a person.** It builds on 6.3 (not built), and five of the report's seven sections depend on unbuilt items. The co-administrator "running the morning check" would not receive it: the notices mail the teacher only (`86b`). Then: build the report from sections whose sources exist, and add the notice recipient. The handover kit stays documents while packaging is paused (since changed: see the status above).

"Division-managed" means more than a read-only Sheet. A named person in the division should be able to see how CAS is used, how it is guarded, what changed and what is waiting, without being able to see a student, and should be able to run the morning check if the operator is out.

## Principles that shape every item

- **Oversight without student data.** Everything the administrator sees is counts, settings and dates. No names, emails, pseudonyms or text.
- **Small cells are suppressed**, using the minimum group size the division sets in the protocol from 5.2.
- **Read-only.** The administrator's view changes nothing. Where an action is needed, the view names the function and the operator or the administrator runs it in the editor.
- **One place.** The monthly review reads one report, not six tabs.
- **If another division sponsors, the same kit is theirs** (the handover kit, 19.2). Nothing here assumes Chesterfield.

## 14.2: The monthly division report

**Problem.** 6.3 gives weekly counts by course from `FlowMeasures`. The pilot's oversight needs more: guardrails, change history, review requests, access counts and alert health, in one view.

**Design.** A `DivisionReport` tab in a view-only Sheet shared with the administrator, rebuilt by a new `reportDivisionMonthly()` from existing records, with one section each:

1. **Use:** responses by flow and course, and the share that were held, reviewed or changed (12.3).
2. **Reliability:** set-aside and never-returned rates by flow, and cycles that ran out of time (FlowMeasures; 5.0).
3. **Guardrails:** the panel's list with current values, and the number of changes to any guardrail this month (9.3; `ConfigChangeLog`). Built on its own 2026-12-26, weekly and as a Doc (`93d_GuardrailsReport.js`): what the checks did, without the setting values or the changes.
4. **Human review:** review requests opened and resolved, with median time to resolve (6.1).
5. **Access:** counts of dashboard reads by role and view (10.1). No pseudonyms.
6. **Alerts:** the daily acknowledged-alert record for the month (Q7).
7. **Open items:** the pilot document register's counts by state, and decisions waiting.

The administrator is not given access to the Central Ledger. If a number needs to be explained, the operator opens the Ledger with them.

**Acceptance.**

- The report has every section, built from fixtures, and no cell holds a name, email, pseudonym or text (`student-data-scan`).
- A group below the minimum size is shown as "fewer than N".
- Rebuilding twice gives the same report.
- The administrator's sharing is view-only and the test checks the share setting in the build's output.

## 11.4: The monthly review

**Design.** A 30-minute meeting that reads the report, with a fixed agenda: anything marked ATTENTION, any guardrail change, review requests over a set age, and what is waiting on whom. Decisions are written to the repo as decision rows with the date and the reason, so the record is the repo's, not a memory.

**Acceptance.** The agenda is a short document in the handover kit; the first meeting produces at least one decision row or a note that there was none.

## 14.2 (continued): The co-administrator's first week

**Design.**

- The administrator gets the report, the runbook (6.5) and a walk-through; for a week they run the morning check themselves (reading the "all clear" notice, 86b) with the operator watching.
- The runbook names, in one page, what to do for each ATTENTION line, and who to call.
- If the person is the division's, their access is to the report and the notices only. They do not hold the Ledger.

**Acceptance.** After the week, the administrator can say from the report alone what is waiting and what to do about the one ATTENTION line the operator planted for the exercise.

## 19.2: The handover kit

The kit is a folder that a division could use without the operator: the runbook, this report and its build steps, the administrator guide, the guardrails card, the educators' module, the evaluation plan and the data map. It is assembled once the shape is decided at 15.4. This design supplies the report and the guide; the rest comes from the other packages.

## Not in this design

- A division-owned deployment through the first-time setup tool; that is the 3B alternative, decided at 15.4.
- Giving the administrator access to the Ledger or any student view.
- Anything a student sees.
