# High-stakes statement

> **Status: draft, not reviewed by the operator (2026-12-09; corrected against the code 2026-12-12; pilot register item B2; sprint 5.8). Not to be sent until the operator has read it.** Written from `Vocabulary.json`, `STUDENT_DATA_ACCESS_POLICY.md`, `30_SCRSuggestionEngine.js` and the sprint record. It answers the statute's test that an AI system must not be the sole basis for a high-stakes decision. Each row names the file that proves it; a statement without a proof is in the last table and is not made.

## The statement

CAS gives students feedback and gives the teacher information. **No summative grade, competency rating or consequence is decided by the AI: the teacher decides each one.** Two low-stakes, formative outcomes are scored by the AI and stay under the teacher's control: warm-up points, and the turn-in code that marks an assignment complete. Feedback is released to the student without the teacher reading it first, unless the consistency hold is on.

## Decisions and who makes them

| Decision | What the AI does | Who decides | Proof |
|---|---|---|---|
| A score on an assignment | Nothing that counts: it writes feedback and a pass or revise result that is formative | The teacher | "Scores are decided by the teacher; ratings are confirmed or overridden by the teacher" (the vocabulary contract); `STUDENT_DATA_ACCESS_POLICY.md` |
| A competency rating (the state's SCR scale, 1 to 5, 1 the highest) | Suggests a rating of 2, 3 or 4 from the evidence, for the teacher to see | The teacher, who confirms or overrides it | `30_SCRSuggestionEngine.js` (the rule); `00_SharedConfig.js` (`SCR_RATING_LABELS`); the contract |
| Warm-up points | **Scores each answer** (grammar 0–1, engagement 0–3) and writes practice feedback; the points count toward one formative grade, up to the term's goal | The teacher sets the term's goal, sees every score with the question and the answer, and can change any score the AI gave, with a reason; warm-ups are practice (D27) | `41_WarmUpFlowBridge.js` (`writeFinalScores_`, after a range and plausibility check); `80_WarmUpPoints.js`; `80d_WarmUpScores.js` (the change) |
| Completion credit (the turn-in code) | **Judges whether the student's answer to one question about their feedback addresses it** (Flow 6); an answer that does earns the code, and a valid code gives full completion points in Canvas | The teacher can grant a code with a logged reason; the teacher uploads the completion CSV to Canvas | `71_TurnInCodes.js`, `72_TurnInCheckFlow.js`, `73` (the grant), `74_TurnInCanvasCheck.js` (the CSV) |
| When feedback reaches the student | Releases it as soon as it is checked, without the teacher reading it first | The consistency hold: below the agreement threshold (80%), new feedback waits for the teacher (`releaseHeldFeedback()`) | `39g_HeldFeedback.js` |
| What a family hears | Nothing | The teacher: weekly reports are built from teacher-confirmed decisions only and sent by the teacher | The contract; `36_WeeklyParentReport.js` |
| What a student sees as their rating | Nothing | The teacher-confirmed rating, with CAS evidence shown separately | The contract; the access policy |

## What keeps the human in the loop

- Flow 2 feedback posted as a comment (this deployment's setting, `FEEDBACK_AS_COMMENT` on `_CONFIG`) is labeled "CAS feedback (AI)", and its result line says the teacher can review it. Feedback written into the Doc instead, warm-up feedback and a turn-in "Not yet" carry no AI label (`37_FlowInputBuilder.js`, `25_WarmUpWriter.js`, `71b_TurnInStudent.js`).
- When the consistency test shows the AI's results agreeing with themselves less than the threshold, new feedback is held for the teacher (`39g_HeldFeedback.js`). The hold fails open: if the test can't be read, nothing is held, and the overnight check reports the unreadable test.
- The teacher reads the feedback and the work in the student's own Doc and can change anything.
- The teacher can change an AI result from the dashboard: Passed or Revise, and what the work shows for each goal. The change replaces the AI's outcome in the evidence behind suggested ratings, is logged with the AI's own result and a reason, and the student's card says the teacher changed it (`94b_ResultCorrectionTeacher.js`).
- The teacher can change one warm-up's score from the dashboard (✏ Warm-up points, then the student). The change counts in the points right away, is logged with the AI's own score and a reason, is never written over by the AI, and can be put back; the card of a student's last warm-up says the teacher set the score (`80d_WarmUpScores.js`).
- Student data stays under the access policy: a student sees their own, only the assigning teacher grades.
- The teacher sees the work behind each suggested rating, with a link to open it, before they decide. They can change a rating they gave or take it back; every decision stays in `SCRDecisionLog` with the rating before it (`95_CompetencyRatings.js`).
- The AI-use notice says, in plain language, that scores and ratings are the teacher's.

## What this statement does not claim

| Not claimed | Why | Waits on |
|---|---|---|
| That a student can never see the suggested rating (the SCR rating) | `37_FlowInputBuilder.js` strips it from the comment a student reads, but keeps it in the Doc when feedback is written into the Doc; one live submission has not been checked | 5.5 |
| That a student can ask for a human review in the product | The button is not built | 6.1 (proposed) |
| That CAS responds to a student in danger | It does not. A concern is handled by people and the school's own procedure; an automated hold is only proposed | 7.3 (proposed), and the division's procedure |
| That overrides and rating changes are tracked | They will be, with the pseudonymous export | 7.1 |
| That the feedback is the same for every student | A consistency probe tests agreement on dialect variants; it does not prove fairness | 7.2, 10.2 |

## How it would be noticed if this stopped being true

The teacher reads the waiting strip daily, and rating decisions are recorded in `SCRDecisionLog`. A change that gave the AI a further decision would be a change to the scoring or release code, made in a reviewed PR; no automated test checks for it today. A monthly division review (11.4) is planned, not in place.

## Keeping it true

A sentence added here names its proof in the same PR. When a "not claimed" row gains its proof, it moves up in the same PR and the vocabulary's pending claim is cleared.
