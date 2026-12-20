# AI-use notice

> **Status: draft, not reviewed by the operator (2026-12-09; corrected against the code 2026-12-12; pilot register item B1; sprint 5.8). Not to be published until the operator has read it.** Written from the vocabulary contract (`VOCABULARY.md`, `data/Vocabulary.json`), `FERPA_DATA_MAP.md` and `STUDENT_DATA_ACCESS_POLICY.md`. The repo had no earlier text to build on. Every sentence in Part 1 maps to a claim that can be said today (Part 2). Anything the contract lists as pending is **left out** and appears in Part 3 with what it waits on. Nothing here is published until the operator approves it and the division's channel is chosen (item 9.6); publishing it is what turns the vocabulary's pending claim "AI use is disclosed to students and families" into a supported one.

## Part 1: The notice (for students and families)

### The AI feedback helper in this class

In this class, an AI feedback helper reads your work and leaves feedback on your document. It runs inside your school's Google account.

*For families:* the AI is Gemini, a Google tool, running in the school's Google Workspace. Google Translate also helps with the home-language versions of reports.

### What the helper does

- It reads what you submit for an assignment and writes feedback you can use to improve. Its comments on your document are labeled as AI feedback.
- It gives a result: Passed, or Revise and submit again. This is formative feedback, which means it is meant to help you improve.
- Your feedback usually arrives as soon as it is checked, before your teacher has read it. Your teacher can review any of it, and sometimes holds new feedback to look at first.
- It also writes the feedback on your warm-ups, and it checks your answer to the turn-in question.

### What the helper does not do

- It does not decide your competency ratings or the grades on your assignments. Your teacher confirms or changes every rating and decides your grades.
- It does not send anything to your family. Weekly parent reports are built from your teacher's confirmed decisions, and your teacher sends them.

### Two things it does score

- **Warm-ups.** The AI scores each warm-up answer, and those points count toward one practice grade, up to the goal your teacher sets for the term. Your teacher can review any score, and you can see your progress toward the goal.
- **The turn-in code.** After feedback, you answer one question about it. The AI checks whether your answer addresses the feedback; if it does, you get the code that marks the assignment complete. If it says "Not yet", you can answer again, and your teacher can also give you the code.

### What it can see

- For feedback on an assignment, it sees the answers you submit for that assignment, your answers to the reflection questions when you submit, and your work on earlier parts of the same lesson.
- For warm-ups, it sees the lesson, a short summary of your progress in this class with your first name only, and your warm-up answer.
- For the turn-in code, it sees your answer to the turn-in question and the part of the feedback it asks about.
- No other AI company processes your work. Your work is processed by Google's services, under your school's agreement with Google.

### Who sees your work and your feedback

You can see your own work and your own feedback. Other students cannot see yours. Your teacher can see your work and your feedback and can review any of it. You see the rating your teacher confirms, and the evidence the system collected is shown separately.

### If something looks wrong

If the feedback looks wrong or you do not understand it, tell your teacher. Your teacher can review it and decide what happens next.

## Part 2: Where each sentence comes from

| Notice sentence | Claim or file that supports it |
|---|---|
| The AI is Gemini, running inside the school's Google account | "CAS runs inside the district's Google Workspace"; "Google's services (Gemini through Workspace Studio, and Google Translate for home-language reports) process the AI parts" |
| Its comments are labeled as AI feedback | `37_FlowInputBuilder.js`: the comment begins "CAS feedback (AI)". This deployment posts feedback as a comment (`FEEDBACK_AS_COMMENT` on `_CONFIG`); feedback written into the Doc, warm-up feedback and a turn-in "Not yet" are not labeled, so the notice says only that comments are |
| Result is Passed or Revise; formative | `FI_RESULT_PASSED` and `FI_RESULT_REVISE` in `37_FlowInputBuilder.js`; the glossary in `00e` |
| Feedback usually arrives before the teacher reads it; sometimes held | Flow 2's harvest posts without review; the consistency hold (`39g_HeldFeedback.js`) holds new feedback below the agreement threshold |
| It does not decide ratings or assignment grades | "Scores are decided by the teacher; ratings are confirmed or overridden by the teacher" |
| It scores warm-ups, which count toward a practice grade | `41_WarmUpFlowBridge.js` (`writeFinalScores_`); `80_WarmUpPoints.js` (the term goal, D27) |
| It checks the turn-in answer; the teacher can grant the code | `71_TurnInCodes.js`, `72_TurnInCheckFlow.js`, `73_TurnInTeacherPanel.js` |
| It sends nothing to families; reports come from the teacher's confirmed decisions | "Weekly parent reports are built from teacher-confirmed decisions only and sent by the teacher" |
| Warm-ups are practice; the teacher sets the term goal | Sprint 5.4 (D27): built, with the term goal in the Warm-up points panel; the student guide says warm-ups are practice. **The operator's own wording governs this line** |
| What it sees | `FERPA_DATA_MAP.md`: Flow 2's input carries the submission's answers, the process reflection and the earlier parts' work (FlowInput, ReflectionLog); Flows 3 and 4 the lesson, a profile snapshot with first name only, and the warm-up answer; Flow 6 one answer, its question and competency (TurnInChecks). Flow 5 is retired |
| No other AI company processes your work | "No other AI vendor processes student work and there is no API key" (the counts-only link is in Part 3) |
| Who sees your work | `STUDENT_DATA_ACCESS_POLICY.md`; "Students see the teacher-confirmed rating, with CAS evidence shown separately" |
| If it looks wrong, tell your teacher | The result line itself says the teacher can review it. This sentence does not promise a button or a form |

## Part 3: Lines held until there is proof

These are **not in the notice**. Each waits on the item shown.

| Do not say | Why | Waits on |
|---|---|---|
| Your work is not used to train AI models outside the school's control | Pending in the vocabulary contract | The district's written reply to the confirmation request (5.1), then its words, quoted |
| You can ask for a human review with one tap | The feature is not built | 6.1 built and live (a student-facing design, proposed) |
| You can opt out, and here is what happens | A division decision | The division's answer at 5.2, then the procedure (11.3) |
| How long your work and feedback are kept | The retention schedule is adopted but not confirmed by the district | The records officer (D-B) |
| CAS is accessible to WCAG 2.1 AA | Pending in the contract; the audit is at zero findings but the contract wants the audit statement published | The accessibility statement (14.1) |
| The suggested rating (the SCR rating) is never shown to students | An open live check | 5.5: open one live submission and look |
| The teacher also uses a separate AI tool that reads two name-free summaries (counts about the class and a family-mail signal) | Both are in the data map; the district has not yet received the disclosure; telling families before the district has it would be out of order. The vocabulary's supported claim says "the one link", which understates it | The RTP disclosure and the district's reply (5.1, D-C), and an update to the contract's wording |
| Family email is read by AI | The Family Mail Sentinel triages student and parent email with Gemini after redaction. **This notice covers feedback on student work, not that.** Families may expect to be told | A decision: whether a separate family-facing disclosure is made, and when (with the division at 5.2) |
| CAS is managed by the division | Pending in the contract | The division co-owning and administering it (3A) |

## Part 4: Decisions before it is published

1. **Naming Gemini.** The vocabulary contract says Gemini is "named in documentation, not on student screens", so the name is in the families' line only. If both dashboards link this notice, either keep it that way or change the contract.
2. **Wording and reading level.** Part 1 is written for about a ninth-grade reading level. Check it with a student, and have the home-language versions made through the process the weekly reports already use, not by hand.
3. **Where it lives.** Both dashboards link to it, and the division's channel sends it to families (9.6).
4. **Who it is signed by.** A name and a way to ask questions, which only the operator and the division can supply; this draft has no contact line on purpose.
5. **The warm-up and turn-in paragraphs.** Keep, change or remove it; it is the operator's.
6. **Whether the Claude Project's two summaries are named, and whether family email triage is disclosed.** See Part 3. Both are real, and the data map documents them; the order of telling matters more than the wording.

## Keeping it true

The vocabulary check does not scan `docs/compliance` (it excludes the folder), so nothing here is checked automatically: a sentence added here names its supporting claim in Part 2 in the same PR, and a reviewer checks it against the retired phrases in `VOCABULARY.md`. When a Part 3 line gains its proof, it moves into Part 1 and the vocabulary's pending claim is cleared in the same PR.
