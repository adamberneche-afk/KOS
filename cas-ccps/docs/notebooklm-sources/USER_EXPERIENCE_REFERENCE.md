<!-- Generated from ../USER_EXPERIENCE_REFERENCE.html by tools/cas-ccps/build-guide-notebook-sources.js. Edit the HTML guide, then re-run it. -->

Classroom Agency System

# User Experience & Reference Guide

Notebook source: USER_EXPERIENCE_REFERENCE.

Each role’s path through the system on one page, and the pipeline behind it. The step-by-step guides are `12_TeacherQuickStartGuide.html`, `TEACHER_REFERENCE_GUIDE.html` and `STUDENT_QUICK_START.html`; this page shows how the pieces fit, not every button.

> **Where each kind of work happens:** students write in their own Google document and do everything else on the Student Dashboard; teachers work from the Teacher Dashboard and grade in Canvas; the AI’s work runs in Workspace Studio flows the Central Ledger feeds. Each AI flow can be paused, and the AI’s feedback is held for the teacher while its grading isn’t consistent.

## The Teacher Experience

👩‍🏫

### Teacher

Works from the Teacher Dashboard. Sets lesson dates, reads what needs a person, and grades in Canvas. Students are enrolled and their documents made and shared without them.

#### Set lesson start dates 📅 Lessons

A lesson runs from its start date until the next one starts. **Hold** keeps the nightly rollout from making or sharing a lesson’s documents (“Held: no student docs”), its lesson doc and its agenda slides until the teacher presses Release. Lesson drafts are written in the same panel; features are switched on or off per course in ⚙ Settings.

#### Students and documents, overnight Automatic

The nightly rollout (`58_LessonRollout.js`, about 9 p.m.) enrolls the Canvas roster, makes each student’s document and shares it the night before the lesson. No one registers students or uploads rubrics one at a time.

#### The morning check Each day

The summary cards (Passed, Checked, not passing yet, Not checked yet, Needs attention) filter the class list; Needs attention comes first. On school days a notice at 6:15 names what waits on the teacher, in counts.

#### Who is waiting Live

The waiting strip under the header lists the teacher’s own students who have waited more than 10 minutes for a check, longest first, each with **Give a code**, which opens 🎟 Turn-in codes on that student and assignment. A light for each checker turns red only when the oldest work and the silence are both 10 minutes old, and a paused flow shows as “Paused on purpose”. It says when it last checked, and says so when it couldn’t.

#### Students who asked to talk In person

A student whose work has come back Revise twice can ask to talk about that feedback: a sign-up, not a message, one open at a time, three per marking period. “Students to talk to” lists them, each with a button that opens the work they asked about; after the conversation the teacher marks it **Talked** with an outcome. After “The feedback was wrong” the list offers **Change the result**.

#### Correcting an AI result When it happens

**Change result** on a checked row sets Passed or Revise and what the work shows for each goal, with a reason from a list. It reaches the roster, the student’s card (which says the teacher changed it), the evidence, the suggested ratings not yet confirmed and the document’s feedback line. The AI’s written feedback stays as it was, every change is logged with what the AI said, and it can be put back. A new submission gets a new result.

A warm-up score is changed in **✏ Warm-up points**: choose the student, read the question and the answer, and press **Change score**. It counts in their points right away, and the nightly scoring never writes over it. A warm-up the AI couldn't check is left out of the student's points, not counted as 0; the panel names the student at the top until it has a score. A student in two of your courses has separate points in each.

#### Held feedback When it happens

While re-grades of the same work disagree, new AI feedback waits for the teacher instead of posting. So does feedback that twice quotes words the student’s work doesn’t have; the panel lists those quotes. A line above the list counts it across every lesson, and **Show them** lists only those rows, each saying “Feedback held for you”; the panel shows the words the student will read in a box the teacher can change (the student is told when they did), and **Release** posts it at the Ledger’s next harvest. The system never releases it on its own, and a held result the student has since replaced is never posted over the newer work. The student’s card says the work is checked and “With your teacher”.

#### Turn-in codes and grading Each week

Each student’s code is checked from a Canvas submissions download in 🎟 Turn-in codes; a code can be given by hand, with a reason. Grading is in Canvas. Competency ratings are confirmed in 🎓 Competency ratings: each one lists the work behind it, the AI suggests, the teacher decides, and a rating can be changed or taken back later.

## The Student Experience

🎒

### Student

Opens everything from the Student Dashboard (📚 My Assignments). The district turns Apps Script off for student accounts, so the document has no menu for them: every button is on the dashboard.

#### Open and write Each lesson

Opens the document from its card, writes under the grey line, and presses **Submit for Feedback** on the dashboard.

#### Wait for feedback Flow 2

The card shows each stage (Submitted, In line, Being checked) and checks for news by itself while the page is open. Feedback arrives as a comment on the document. While feedback is paused the card says “AI feedback is paused; your teacher will look at your work.”, and while it is held, that the teacher may be reviewing it.

#### Revise, or ask to talk If it says Revise

Revises and submits again. After a second Revise on the same work, the card offers **Talk with my teacher about this**.

#### Turn it in Canvas

The Canvas assignment takes a turn-in code for every lesson (setup turns codes on for every course; a course with them off takes the document’s link). Once feedback is ready, the card asks one question built from that feedback, the answer is checked, and the card shows a code to copy and paste into the Canvas assignment’s text entry (the Canvas instructions say whether to paste a code or the document’s link).

#### Warm-ups and the record Each day

Answers the day’s warm-up in the dashboard’s text box. The record tabs show competencies with the teacher’s confirmed rating, past warm-ups and the student’s own context doc.

## The Admin Experience

🔧

### Operator

Deploys, watches the overnight runs, and pauses a flow when it needs to stop.

#### Deploy Each change

Pushes with `tools/clasp-sync/run.js` and follows `cas-ccps/DEPLOYMENT_HANDOFF.md`; `cas-ccps/docs/SETUP_GUIDE.md` is the install guide.

#### The morning check Each day

The CAS signal’s LAST NIGHT section and the daily email (`34c_OvernightHealth.js`) say what ran overnight and what needs a person.

#### Pause a flow When needed

One switch per AI flow (`FLOW_2_PAUSED`, 3, 4 and 6): “all” pauses it, blank runs it. Nothing new is sent, nothing waiting fails or times out, and it all goes once the switch is cleared (`00k_FlowPause.js`). The morning lines and the waiting strip name a paused flow.

## The Student Document

Made and stamped by `stampDocument_` in `02_Form1_IntakeAndWorkspaceGenerator.js`. From the top:

#### Page header

Who and what, the “Your dashboard” link, and a “Feedback:” status line.

#### Title and assignment

The lesson’s title, then the assignment in small text, then a page break.

#### Your response

A “Your response” heading at the top of the next page, the grey response line, and the writing space below it.

#### Last line and footer

“↑ Write your response above. Nothing below this is checked.” ends the writing space; the page footer carries the assignment code that ties the document to its lesson. Feedback arrives as comments, so the document has no feedback zone.

## Full Pipeline

As the code runs it. The Central Ledger’s frequent jobs run from one every-minute trigger, `runLedgerCycle()`, each at its own cadence.

Lessons and Assignments

📅

**Teacher**

Sets start dates in 📅 Lessons; edits or writes lessons as drafts

📥

**Script 65**

Saves the draft to LessonDrafts and builds it at once (65b); Accept puts it live in the Lessons tab

🗂️

**Script 55**

LessonSchedule tab: each lesson’s start date

🌙

**Script 58**

Nightly rollout seeds each lesson in the TeacherMatrix as LIVE

Students and Documents

👥

**Scripts 58 + 52**

Enroll the Canvas roster for lessons starting within 2 days

📄

**Script 02**

Makes and stamps each student’s document

🔓

**Script 58**

Shares it with the student the night before the lesson

🎒

**Student**

Opens it from the Student Dashboard

Evaluation Cycle

✍️

**Student**

Writes, presses Submit for Feedback on the dashboard

📥

**Script 13**

Checks the account, document and length → ReviewQueue

🌉

**Script 03**

Bridges to STAGING_PIPELINE

🚦

**Script 06**

One row per teacher lane → IN_PROCESS

🧾

**Script 37**

Writes a resolved FlowInput row (READY)

⚡

**Flow 2**

Gemini evaluates → GeminiFullOutput, EVALUATED

📝

**Script 37**

Checks it; posts the comment; Ledger result, EvaluationLog

💬

**Student**

Feedback as a comment on the doc

Warm-ups

🌙

**Script 24**

3:30 a.m.: builds the WarmUpQueue

⚡

**Flow 3**

Warm-up text, with a returning student’s lead-in, through Flow3Input (Script 41)

✍️

**Student**

Answers in the dashboard’s text box

⚡

**Flow 4**

Scores it overnight, through Flow4Input (Script 41)

Turning In (the turn-in code)

💬

**Student**

Answers the one question built from their feedback, on the dashboard card (a Revise card too)

🧹

**Script 71**

Screens it at once: too short, or mostly the feedback pasted back, comes straight back

⚡

**Flow 6**

Does the answer address the feedback? ADDRESSES or NOT_YET, one line of reason (Script 72)

🎟

**Script 71**

Issues the student’s one code for the assignment, the same on every resubmission

📬

**Student**

Copies the code and pastes it into the Canvas assignment’s text entry

✅

**Teacher**

Checks the codes from a Canvas submissions download in 🎟 Turn-in codes (Script 74) and grades in Canvas; can grant a code by hand, with a reason

The code shows the student used the feedback, never that the work is good: it earns completion credit only. Revising after the code is in is for learning and the final grade. Where a Canvas assignment still asks for a link, the student pastes the document’s link as before.
