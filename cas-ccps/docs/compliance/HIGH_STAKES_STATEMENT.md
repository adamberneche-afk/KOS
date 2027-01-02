# High-stakes statement

> **Status: draft, not reviewed by the operator (2026-12-09; corrected against the code 2026-12-24; pilot register item B2; sprint 5.8). Not to be sent until the operator has read it.** Written from `Vocabulary.json`, `STUDENT_DATA_ACCESS_POLICY.md`, `30_SCRSuggestionEngine.js` and the sprint record. It answers the statute's test that an AI system must not be the sole basis for a high-stakes decision. Each row names the file that proves it; a statement without a proof is in the last table and is not made.

## The statement

CAS gives students feedback and gives the teacher information. **No summative grade, competency rating or consequence is decided by the AI: the teacher decides each one.** Three low-stakes, formative outcomes are the AI's, and the teacher can overrule each: the Passed or Revise result on a submission, warm-up points, and the turn-in check that marks an assignment complete. Feedback is released to the student without the teacher reading it first, unless the consistency hold is on.

## Decisions and who makes them

| Decision | What the AI does | Who decides | Proof |
|---|---|---|---|
| A summative grade | Nothing: CAS gives none and stores none (its turn-in score review is retired) | The teacher, in Canvas | `00_SharedConfig.js` (`LEDGER`: nothing writes the old score columns); the vocabulary contract |
| An assignment's result (Passed or Revise) | **Gives it**, with feedback. It is formative, and a student can revise and submit again. The student sees it, and the weekly family report shows it | The teacher can change it, and what the check found for each goal, with a reason; the change is logged | `37_FlowInputBuilder.js`; `94b_ResultCorrectionTeacher.js` (the change) |
| A competency rating (the state's SCR scale, 1 to 5, 1 the highest) | Suggests a rating of 2, 3 or 4 from the evidence, for the teacher to see | The teacher, who confirms or overrides it | `30_SCRSuggestionEngine.js` (the rule); `00_SharedConfig.js` (`SCR_RATING_LABELS`); the contract |
| Warm-up points | **Scores each answer** (grammar 0–1, engagement 0–3) and writes practice feedback; the points count toward one formative grade, up to the term's goal | The teacher sets the term's goal, sees every score with the question and the answer, and can change any score the AI gave, with a reason; warm-ups are practice (D27) | `41_WarmUpFlowBridge.js` (`writeFinalScores_`, after a range and plausibility check); `80_WarmUpPoints.js`; `80d_WarmUpScores.js` (the change) |
| Completion credit (the turn-in code) | **Judges whether the student's answer to one question about their feedback addresses it** (Flow 6); an answer that does earns the code, and a valid code gives full completion points in Canvas | The teacher can grant a code with a logged reason; the teacher uploads the completion CSV to Canvas | `71_TurnInCodes.js`, `72_TurnInCheckFlow.js`, `73` (the grant), `74_TurnInCanvasCheck.js` (the CSV) |
| When feedback reaches the student | Releases it as soon as it is checked, without the teacher reading it first | The consistency hold: below the agreement threshold (80%), new feedback waits for the teacher, who reads it, can change its words, and releases it | `39g_HeldFeedback.js`; `39i_HeldFeedbackTeacher.js` (the change and the release) |
| What a family hears | Supplies where each piece of work stands: "Passed" and "Revising" in the weekly report are the AI check's results. It sends nothing and supplies no number | The teacher reads each report, can change a result first, and sends it from their own email. Scores and ratings in it are only ones the teacher decided. The report says parts were suggested by an AI system | The contract; `36_WeeklyParentReport.js` (`_prItemStatus_`) |
| What a student sees as their rating | Nothing | The teacher-confirmed rating, with CAS evidence shown separately | The contract; the access policy |

## What keeps the human in the loop

- Flow 2 feedback, posted as a comment (this deployment's setting, `FEEDBACK_AS_COMMENT` on `_CONFIG`) or written into the Doc, is labeled "CAS feedback (AI)", and its result line says the teacher can review it (`37_FlowInputBuilder.js`). So is the feedback in a warm-up Doc (`25_WarmUpWriter.js`). The Student Dashboard labels a Passed or Revise and a warm-up's score and feedback as the AI's, and says the teacher can change them (`13_StudentDashboardPage.html`). A turn-in "Not yet" says AI checked the answer and that the teacher can give the code (`71b_TurnInStudent.js`).
- When the consistency test shows the AI's results agreeing with themselves less than the threshold, new feedback is held for the teacher (`39g_HeldFeedback.js`). The teacher can change its words before releasing it, and the student is told when they did; the AI's result stays as it was, and is changed separately (`39i_HeldFeedbackTeacher.js`). The hold fails open: if the test can't be read, nothing is held, and the overnight check reports the unreadable test.
- The teacher reads the feedback and the work in the student's own Doc and can change anything.
- The teacher can change an AI result from the dashboard: Passed or Revise, and what the work shows for each goal. The change replaces the AI's outcome in the evidence behind suggested ratings, is logged with the AI's own result and a reason, and the student's card says the teacher changed it (`94b_ResultCorrectionTeacher.js`).
- The teacher can change one warm-up's score from the dashboard (✏ Warm-up points, then the student). The change counts in the points right away, is logged with the AI's own score and a reason, is never written over by the AI, and can be put back; the card of a student's last warm-up says the teacher set the score (`80d_WarmUpScores.js`). An answer the AI couldn't check is never counted as 0: it stays out of the points until the teacher scores it, or a new check does (`80_WarmUpPoints.js`).
- Student data stays under the access policy: a student sees their own, only the assigning teacher grades.
- The teacher sees the work behind each suggested rating, with a link to open it, before they decide. They can change a rating they gave or take it back; every decision stays in `SCRDecisionLog` with the rating before it (`95_CompetencyRatings.js`).
- A student whose work has come back Revise at least twice can sign up on the Student Dashboard to talk with the teacher about it, face to face: one open request at a time, 3 a marking period. The teacher sees the list, and records how the talk ended (`91_TalkRequests.js`, `91b`, `91d`).
- The AI-use notice (a draft, not yet given to students) says in plain language which results are the AI's, and that ratings and summative grades are the teacher's.

## What this statement does not claim

| Not claimed | Why | Waits on |
|---|---|---|
| That a student can never see the suggested rating (the SCR rating) | The code now takes it out of both the comment and feedback written inside the Doc (`39h_HeldFeedbackRows.js`). Documents written before that is live keep the line, and one live submission has not been checked | The next push, then 5.5 |
| That a student can ask for a human review of any result | The sign-up to talk (above) covers work that came back Revise at least twice, not a first result, a warm-up score or a rating; whether it is the review the statute describes isn't decided | The operator, and the division (5.2) |
| That CAS notices or responds to a student in danger | It does not. A word check that would email the teacher is built and switched off (`96`); even switched on it can miss things, and a person decides what a match means. A concern is handled by people and the school's own procedure; an automated hold is only proposed | A counselor's review of the word list, a named backup person, and the division's procedure (7.3) |
| How often the teacher changes an AI result | Every change is logged with the AI's own result (`ResultCorrections`, `WarmUpScoreChanges`, `SCRDecisionLog`), but nothing adds them up yet | 7.1 |
| That the AI's results match the teacher's | They haven't been compared yet. A check is drafted: the teacher marks 20 pieces each marking period before the AI reads them (`BLIND_GRADING_CHECK.md`) | 10.5 |
| That the feedback is the same for every student | A consistency probe tests agreement on dialect variants; it does not prove fairness | 7.2, 10.2 |

## How it would be noticed if this stopped being true

The teacher reads the waiting strip daily, and rating decisions are recorded in `SCRDecisionLog`. A change that gave the AI a further decision would be a change to the scoring or release code, made in a reviewed PR; no automated test checks for it today. A monthly division review (11.4) is planned, not in place.

## Keeping it true

A sentence added here names its proof in the same PR. When a "not claimed" row gains its proof, it moves up in the same PR and the vocabulary's pending claim is cleared.
