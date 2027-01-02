# The pilot's documents

Laid out 2026-12-09 for the AIS pilot (Va. Code § 22.1-20.2:1), alongside
[`SPRINTS_2027-02.md`](./SPRINTS_2027-02.md). It lists every document the
application and its sponsor are likely to need, what each one proves, its
state today, who writes it, the sprint that produces it and where it lives.

**What is known and what is assumed.** The statute's tests are known: a
division-managed platform (alignment with the Standards of Learning,
administrator visibility, no model training outside the division's control,
role-based access, oversight, audit logging, configurable moderation);
guidance on privacy, transparency, bias, high-stakes decisions and
accessibility; and the pilot's own requirements (professional development, an
evaluation of student learning, teacher workload and equity outcomes, and
reporting). The Department's guidelines and application are not published.
Part E, the application package, is therefore an assumption drawn from what
grant applications of this kind usually hold. When the guidelines appear,
Part E is rewritten to match them and the other parts stay.

**Status words.** *In repo*: the file exists and a check covers it. *Draft,
outside the repo*: written in Claude Docs; item 5.8 files it. *To write*:
nothing exists. *Division*: the division writes or signs it. *Generated*: a
tool writes it from the data; edit the data, not the file.

## A. What the platform is and does (the statute's tests)

| # | Document | What it proves | State | Writes | Sprint | Lives in |
|---|---|---|---|---|---|---|
| A1 | **The SOL alignment record** | Alignment with the Standards of Learning, competency by competency, with where there is none and why | Generated for all three courses; the CTE supervisor's review is open | Tool, from the data | 9.7 | `cas-ccps/docs/compliance/` |
| A2 | **The FERPA data map** | What student data is stored where, for what, and for how long | In repo | The operator | Each build | `cas-ccps/docs/FERPA_DATA_MAP.md` |
| A3 | **The student data access policy** | Role-based access, in code and in writing | In repo | The operator | | `cas-ccps/docs/STUDENT_DATA_ACCESS_POLICY.md` |
| A4 | **The processor register** | Who receives CAS data, what, under which terms | Draft in the repo; the terms column waits on the district | The operator, with district IT | 9.2 | `cas-ccps/docs/compliance/PROCESSOR_REGISTER.md` |
| A5 | **The guardrails card** | What the AI is stopped from doing and who can change it | Generated (`tools/cas-ccps/build-guardrails-card.js`); read by the operator 12-19, who kept it a technical page: an admin view was built instead (#801, #802), and a shareable report comes later (queue row `guardrails-report-audience`) | The operator | 10.2 | `cas-ccps/docs/compliance/GUARDRAILS_CARD.md` |
| A6 | **The audit trail description** | What is logged (settings, access, AI responses, family contacts), where, for how long, who can read it | To write | The operator | 10.1, 12.3 | `cas-ccps/docs/` |
| A7 | **The administrator guide** | What a division's administrator sees and can change | To write | The operator | 14.2 | The handover kit |
| A8 | **The second operator's runbook** | Oversight that does not depend on one person | Written: `meta/RUNBOOK.md`, with its generated trigger table and "A two-week absence"; the tabletop run is left (6.5) | The operator | 6.5 | `meta/` |
| A9 | **The known gaps list** | Honesty about what CAS does not yet do | In repo | The operator | Each sprint | `cas-ccps/docs/KNOWN_GAPS.md` |

## B. Transparency, fairness and the human in the loop

| # | Document | What it proves | State | Writes | Sprint | Lives in |
|---|---|---|---|---|---|---|
| B1 | **The AI-use notice** | Students and families are told, in plain language | Draft in the repo (`cas-ccps/docs/compliance/AI_USE_NOTICE.md`, written 12-09 from the supported claims; none existed before) | The operator | 5.8, 9.6 | Both dashboards; the division's channel |
| B2 | **The high-stakes statement** | The AI never decides a grade or a consequence alone | Draft in the repo (written 12-09; none existed before) | The operator | 5.8 | `cas-ccps/docs/` |
| B3 | **The opt-out procedure** | What a student or family who opts out gets | To write | The operator, with the division | 11.3 | `cas-ccps/docs/` |
| B4 | **The family-facing one-page summary** | What CAS is, what it stores, who sees it, whom to ask | To write | The operator | 9.6 | The division's channel |
| B5 | **The fairness report** | Consistency across dialect, second-language writing and length, with the teacher's sample counts | To write | Tool and the teacher | 15.3 | `meta/` |
| B6 | **The teacher sampling checklist** | A human reviews the AI's feedback on a schedule | Draft in the repo (`cas-ccps/docs/BLIND_GRADING_CHECK.md`, written 12-26); no round run yet | The operator | 10.5 | `cas-ccps/docs/` |
| B7 | **The incident procedure and log description** | What happens when something goes wrong, and the safety hold's path | To write; builds on 6.1 (now talk sign-ups, `91`) and 7.3 | The operator | 7.3, 10.2 | `cas-ccps/docs/` |

## C. Privacy and records

| # | Document | What it proves | State | Writes | Sprint | Lives in |
|---|---|---|---|---|---|---|
| C1 | **The confirmation request** and the district's written reply | The statement about model training | Draft in the repo (written 12-09; none existed before); the reply is awaited | The operator; the district | 5.1, 18.3 | The FERPA map; the vocabulary's pending claim |
| C2 | **The RTP disclosure** and its reply | The Claude Project's read of the counts-only summary is known to the district | Draft in the repo (`kos-personal/docs/RTP_DISCLOSURE.md`, written 12-09) | The operator | 5.1 | `kos-personal/` and the district's file |
| C3 | **The retention table** and the records officer's confirmation | How long each store is kept, and what happens at the end | In the data map; unconfirmed | The operator; the records officer | 5.2, 10.3, 16.2 | The FERPA map |
| C4 | **The data privacy agreement** | The division's agreement on data use | Division | The division | 18.3 | The division's file; filed in the data map |
| C5 | **The COPPA position** | Students' ages and the consent basis | Awaiting the division | The division | 5.2 | The FERPA map |
| C6 | **The disposition record** | What was deleted or kept, when, with whose approval | To write | The operator | 16.2 | `cas-ccps/docs/` |

## D. Evaluation and training

| # | Document | What it proves | State | Writes | Sprint | Lives in |
|---|---|---|---|---|---|---|
| D1 | **The baseline report** | A starting point for drafts and for the minutes spent on feedback, grading and running CAS | To write | The operator | 5.3, 10.4 | `meta/` |
| D2 | **The evaluation plan** | The learning measure, the comparison, the workload sample, the equity analysis | Draft in the repo (`meta/PILOT_EVALUATION_PLAN.md`); thresholds and comparison set with the division | The operator, with the division | 7.4, 14.3 | `meta/` |
| D3 | **The unaided-task design and results** | An outcome measure that does not depend on the AI's feedback | Draft in the repo (`cas-ccps/docs/UNAIDED_CHECKPOINT.md`, written 12-26); no round run yet | The operator | 11.5, 12.2, 15.2 | `cas-ccps/docs/` |
| D4 | **The device and home-access summary** | The equity picture the plan needs | To write | The operator | 11.2 | `meta/` |
| D5 | **The year's evidence report** | What happened, in counts, with small cells suppressed | To write | The operator | 16.1 | `meta/` |
| D6 | **The educators' module** and its facilitator's guide | Professional development, with a completion record | To write (8.7) | The operator | 12.4, 13.1 | The handover kit |
| D7 | **The completion record's description** | Who completed what and when, as counts | To write | The operator | 13.1 | `cas-ccps/docs/` |
| D8 | **The accessibility conformance report** | What was tested, how, what failed, what was fixed | To write, from the audit | The operator | 13.4 | `cas-ccps/docs/` |
| D9 | **The accessibility statement** | A public statement before April 26, 2027 | To write | The operator | 14.1 | Both dashboards |

## E. The application package (assumed; confirm against the guidelines)

| # | Document | What it proves | State | Writes | Sprint | Lives in |
|---|---|---|---|---|---|---|
| E1 | **The project narrative** | The need, the design, how it meets each part of the statute | To write | The operator | 17.1 | The application |
| E2 | **The logic model and timeline** | What happens when, with what result | To write | The operator | 17.1 | The application |
| E3 | **The budget and its narrative** | What the pilot needs, sized to the Department's guidance | To write | The operator and the division | 17.2 | The application |
| E4 | **The sponsor's commitment** | A division applies and administers | Division | The division | 18.1 | The application |
| E5 | **A letter or memorandum of understanding between divisions**, if a consortium | Who does what | Division | The divisions | 18.1 | The application |
| E6 | **The ownership and license acknowledgment** | Who owns CAS and what the division may do | To write | The operator and the division | 18.2 | The application |
| E7 | **The sustainability plan** | How the pilot continues without the operator | To write | The operator | 19.2 | The application |
| E8 | **The reporting template** | What the annual report will hold, de-identified | To write | The operator | 17.1 | The application |
| E9 | **The handover kit** | A division could run CAS without the operator | To write | The operator | 19.2 | A folder, linked from the application |
| E10 | **The claims check** | Every sentence has proof | To write | The operator | 17.3 | `meta/` |
| E11 | **The outside reader's report** | A colleague's read-through | To write | A colleague | 19.1 | `meta/` |

## Readiness list (item 19.3)

Every row above ends in one of three states: ready, waiting on the
Department, or dropped with a reason written next to it. A row waiting on
the division names the person.

## What these documents do not claim

- That CAS is division-managed. That is true only when the division co-owns
  and administers it (3A, item 14.2).
- That 8110 is aligned to the current Standards of Learning. A1 shows the state's 2022
  correlations for 86 of its 101 competencies; the document lists none for the other 15.
- That students learn more. D3 and D5 are written to find out, not to say so.
- That student work is not used to train outside models, until C1's reply and
  C4 are filed.
