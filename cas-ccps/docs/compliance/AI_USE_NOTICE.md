# AI-use notice

> **Status: draft, not reviewed by the operator (2026-12-09; corrected against the code 2026-12-24; pilot register item B1; sprint 5.8). Not to be published until the operator has read it.** Written from the vocabulary contract (`VOCABULARY.md`, `data/Vocabulary.json`), `FERPA_DATA_MAP.md` and `STUDENT_DATA_ACCESS_POLICY.md`. The repo had no earlier text to build on. Every sentence in Part 1 maps to a claim that can be said today (Part 2). Anything the contract lists as pending is **left out** and appears in Part 3 with what it waits on. Nothing here is published until the operator approves it and the division's channel is chosen (item 9.6); publishing it is what turns the vocabulary's pending claim "AI use is disclosed to students and families" into a supported one.

## Part 1: The notice (for students and families)

### The AI feedback helper in this class

In this class, an AI feedback helper reads your work and leaves feedback on your document. It runs inside your school's Google account.

*For families:* the AI is Gemini, a Google tool, running in the school's Google Workspace. Google Translate also helps with the home-language versions of reports.

### What the helper does

- It reads what you submit for an assignment and writes feedback you can use to improve. Its feedback on your document is labeled as AI feedback.
- It gives a result: Passed, or Revise and submit again. This is formative feedback, which means it is meant to help you improve. Your teacher can change the result.
- Your feedback usually arrives as soon as it is checked, before your teacher has read it. Your teacher can review any of it, and sometimes holds new feedback to look at first.
- It also helps write your warm-up questions, writes the feedback on your warm-ups, and checks your answer to the turn-in question.

### What the helper does not do

- It does not decide your competency ratings or your summative grades (the ones that measure what you learned). It can suggest a rating to your teacher. Your teacher decides every one.
- It does not send anything to your family. Your teacher sends the weekly report. Any score or rating in it is one your teacher decided. Whether a piece of work is shown as passed or still being revised comes from the AI's check, and your teacher can change that first.

### Two things it does score

- **Warm-ups.** The AI scores each warm-up answer, and those points count toward one practice grade, up to the goal your teacher sets for the term. Your teacher can change any score, and you can see your progress toward the goal.
- **The turn-in code.** After feedback, you answer one question about it. The AI checks whether your answer addresses the feedback; if it does, you get the code that marks the assignment complete. If it says "Not yet", the card tells you AI checked it. You can answer again, and your teacher can also give you the code.

### What it can see

- For feedback on an assignment, it sees the answers you submit for that assignment, your answers to the reflection questions when you submit, your work on earlier parts of the same lesson, and the grade level your past warm-up answers were written at, so the feedback is written to match.
- For warm-ups, it sees the lesson, a short summary of your progress in this class, the grade level your past answers were written at, and your warm-up answers. It isn't told your name, email or student number.
- For the turn-in code, it sees your answer to the turn-in question and the part of the feedback it asks about.
- Before the AI reads your words, CAS takes out your name, your classmates' and teacher's names, email addresses, phone numbers and student numbers. It can miss one, so leave private details out of your work.
- No other AI company processes your work. Your work is processed by Google's services, under your school's agreement with Google.

### Who sees your work and your feedback

You can see your own work and your own feedback. Other students cannot see yours. Your teacher can see your work and your feedback and can review any of it. You see the rating your teacher confirms, and the evidence the system collected is shown separately.

### If something looks wrong

If the feedback looks wrong or you do not understand it, tell your teacher. Your teacher can review it and decide what happens next. If the same work has come back Revise two or more times, your dashboard also lets you sign up to talk with your teacher about it in person.

## Part 2: Where each sentence comes from

| Notice sentence | Claim or file that supports it |
|---|---|
| The AI is Gemini, running inside the school's Google account | "CAS runs inside the district's Google Workspace"; "Google's services (Gemini through Workspace Studio, and Google Translate for home-language reports) process the AI parts" |
| Its feedback on a document is labeled as AI feedback | `37_FlowInputBuilder.js`: the feedback begins "CAS feedback (AI)", as a comment (this deployment's setting, `FEEDBACK_AS_COMMENT` on `_CONFIG`) or written into the Doc; `25_WarmUpWriter.js` for a warm-up Doc; `13_StudentDashboardPage.html` for the dashboard. Feedback written into a Doc before that label was live has none |
| It helps write the warm-up questions | `41_WarmUpFlowBridge.js`: Flow 3 writes the question, and one from the lesson goes out when the AI's fails its checks |
| Result is Passed or Revise; formative; the teacher can change it | `FI_RESULT_PASSED` and `FI_RESULT_REVISE` in `37_FlowInputBuilder.js`; the glossary in `00e`; `94b_ResultCorrectionTeacher.js` |
| Feedback usually arrives before the teacher reads it; sometimes held | Flow 2's harvest posts without review; the consistency hold (`39g_HeldFeedback.js`) holds new feedback below the agreement threshold |
| It does not decide ratings or summative grades | "Every competency rating and every summative grade is decided by the teacher; the AI's own results (Passed or Revise, a warm-up's score, the turn-in check) are formative, and the teacher can overrule them" |
| It scores warm-ups, which count toward a practice grade; the teacher can change a score | `41_WarmUpFlowBridge.js` (`writeFinalScores_`); `80_WarmUpPoints.js` (the term goal, D27); `80d_WarmUpScores.js` (the change) |
| It checks the turn-in answer; the card says so on a "Not yet"; the teacher can grant the code | `71_TurnInCodes.js`, `71b_TurnInStudent.js`, `72_TurnInCheckFlow.js`, `73_TurnInTeacherPanel.js` |
| It sends nothing to families; what a report's numbers and stage words rest on | "The teacher sends each weekly parent report. Its scores and ratings are the teacher's; where each piece of work stands comes from the AI's check, which the teacher can change" (`36_WeeklyParentReport.js`) |
| Warm-ups are practice; the teacher sets the term goal | Sprint 5.4 (D27): built, with the term goal in the Warm-up points panel; the student guide says warm-ups are practice. **The operator's own wording governs this line** |
| What it sees | `FERPA_DATA_MAP.md`: Flow 2's input carries the submission's answers, the process reflection, the earlier parts' work and the writing grade level (FlowInput, ReflectionLog); Flow 3 the lesson, a progress summary with no name, email or student number ("Flow 3 and the student's name"), the writing grade level (`41c_WarmUpReadingLevel.js`) and the last warm-up answer; Flow 4 the question and the new answer; Flow 6 one answer, its question and competency (TurnInChecks). Flow 5 is retired |
| No other AI company processes your work | "No other AI vendor processes student work and there is no API key" (what the teacher's own AI tools read is in Part 3) |
| Names taken out before the AI reads it | `FERPA_DATA_MAP.md`, "Names and the AI steps"; `40b_NameFilter.js` and `37d_ReadingCopy.js`, held by `name-filter.test.js`; the guardrails card's name filter |
| Who sees your work | `STUDENT_DATA_ACCESS_POLICY.md`; "Students see the teacher-confirmed rating, with CAS evidence shown separately" |
| If it looks wrong, tell your teacher | The result line itself says the teacher can review it. The sign-up: "A student whose work came back Revise at least twice can sign up to talk with the teacher about the feedback" (`91_TalkRequests.js`: one open request at a time, 3 a marking period) |

## Part 3: Lines held until there is proof

These are **not in the notice**. Each waits on the item shown.

| Do not say | Why | Waits on |
|---|---|---|
| Your work is not used to train AI models outside the school's control | Pending in the vocabulary contract | The district's written reply to the confirmation request (5.1), then its words, quoted |
| You can ask for a human review of any result | The sign-up to talk with the teacher covers work that came back Revise at least twice, not every result, and nobody has said whether it is what the statute means by a review | The operator's decision, and the division's (5.2) |
| You can opt out, and here is what happens | A division decision | The division's answer at 5.2, then the procedure (11.3) |
| How long your work and feedback are kept | The retention schedule is adopted but not confirmed by the district | The records officer (D-B) |
| CAS is accessible to WCAG 2.1 AA | Pending in the contract; the audit is at zero findings but the contract wants the audit statement published | The accessibility statement (14.1) |
| The suggested rating (the SCR rating) is never shown to students | Feedback written inside a document showed it until the fix of 2026-12-27, which isn't live yet; older documents keep the line | The next push, then one look at a live submission (5.5) |
| The teacher also uses AI tools of their own that read name-free documents (counts about the class, a family-mail signal, system check results) | All are in the data map; the district has not yet received the disclosure; telling families before the district has it would be out of order | The RTP disclosure and the district's reply (5.1, D-C) |
| Family email is read by AI | The Family Mail Sentinel triages student and parent email with Gemini after redaction. **This notice covers feedback on student work, not that.** Families may expect to be told | A decision: whether a separate family-facing disclosure is made, and when (with the division at 5.2) |
| CAS is managed by the division | Pending in the contract | The division co-owning and administering it (3A) |

## Part 4: Decisions before it is published

1. **Naming Gemini.** The vocabulary contract says Gemini is "named in documentation, not on student screens", so the name is in the families' line only. If both dashboards link this notice, either keep it that way or change the contract.
2. **Wording and reading level.** Part 1 is written for about a ninth-grade reading level. Check it with a student, and have the home-language versions made through the process the weekly reports already use, not by hand.
3. **Where it lives.** Both dashboards link to it, and the division's channel sends it to families (9.6).
4. **Who it is signed by.** A name and a way to ask questions, which only the operator and the division can supply; this draft has no contact line on purpose.
5. **The warm-up and turn-in paragraphs.** Keep, change or remove it; it is the operator's.
6. **Whether the documents the teacher's own AI tools read are named, and whether family email triage is disclosed.** See Part 3. Both are real, and the data map documents them; the order of telling matters more than the wording.

## Keeping it true

The vocabulary check does not scan `docs/compliance` (it excludes the folder), so nothing here is checked automatically: a sentence added here names its supporting claim in Part 2 in the same PR, and a reviewer checks it against the retired phrases in `VOCABULARY.md`. When a Part 3 line gains its proof, it moves into Part 1 and the vocabulary's pending claim is cleared in the same PR.
