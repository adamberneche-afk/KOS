# Dashboard UX audit: the Teacher and Student Dashboards (2026-12-13)

Sprint item 7.7, discovery day X4 (`SPRINTS_2027-01.md`; defined in
`design/RESILIENCE_DESIGN.md`): the two dashboards' user experience. X4 starts from
the earlier UX audits. Two are archived: the 10-22 UX audit
(`archive/2026-27-Q1/meta/UX_AUDIT_2026-10-22.md`) and the product-experience gap
audit (`archive/2026-27-Q1/meta/PRODUCT_EXPERIENCE_GAP_AUDIT.md`). The search also
found the 10-26 dashboard walk-through and the 10-29 dead-ends audit next to them.
Their findings are cited in the code as "walk-through finding N", so they are
not walked again here. Three live documents were read too:
`cas-ccps/docs/USER_EXPERIENCE_REFERENCE.html`, `AUDIT_ACCESSIBILITY_2026-12.md`
(8.1, done; accessibility is not redone here) and
`AUDIT_STUDENT_QUESTIONS_2026-11-17.md`. Nothing was changed except this file.
No real names appear; the renders use made-up students only.

## Method

- Found the earlier audits with `node tools/archive/search.js --kind audit` and
  `"UX audit|product-experience"`, and kept the rows about the two dashboards.
  Each row was checked against the code on main.
- Drew both pages in Playwright Chromium from the code at 1280 px and 390 px.
  The Teacher Dashboard used `render-teacher-dashboard.js`'s fixture class and
  the Student Dashboard used 13's demo student, through the same builds
  `a11y-audit.js` uses. Then: a waiting strip with a red and a paused light,
  a talk list, a held row with its Review button pressed, one student's page,
  the student page empty, failing to load, and a paused waiting card and a
  pending turn-in card drawn through the page's own functions. The screenshots
  are scratch files, not in the repo.
- Walked the main tasks in code. Teacher: who is waiting, a student's page,
  held feedback, the waiting strip, the health lights, talk requests. Student:
  today's lesson and warm-up, Submit, feedback, the stages, news, the paused
  note. For each one I looked at the empty, loading, error and paused states.
- Ran `node --test` on `tests/cas-ccps/dashboard-*`, `student-dashboard-*`,
  `teacher-dashboard-*`, `talk-requests`, `turn-in-teacher` and
  `lesson-parts-dashboards`: 282 tests, all pass. The Playwright tests ran
  here (they are skipped in CI).

**Size budgets.** `07_TeacherDashboard.js` (2,530 lines),
`07_TeacherDashboardPage.html` (4,368), `13_StudentDashboard.js` (2,812) and
`13_StudentDashboardPage.html` (2,185) are listed in
`tools/gas-lint/size-budgets.json` and may not grow. Each fix below says
where new code goes: a split file the project already loads (`91e`,
`71b`, `13g`, `00k`, `00d`), or a new split file listed in
`project-map.json`. A one-line change in a budgeted file has to be paid for
by a line removed in the same file.

## The earlier audits, revisited

Only the rows about the two dashboards. Rows about other surfaces (docs,
Canvas, emails, leader-hub, kos-personal) are left to their own owners.

| Finding (audit, row) | Now | Evidence |
|---|---|---|
| UX fix-first 1: the 1–5 scales run opposite ways and show as bare N/5 | fixed, one leftover | Words and direction on the roster and in the modal (`07_TeacherDashboardPage.html:3323,1162-1177`; 00's `scoreLabel`). The pending-review note still says "3/5" (defect 6) |
| UX fix-first 2: after Submit the card says "Not started" with Submit active | fixed | `submitDone` sets "Waiting for feedback", turns Submit off and starts the stages (`13_StudentDashboardPage.html:1970-1984`) |
| UX fix-first 4: a timeout reads as the student's fault | fixed | Student: "Couldn't be checked ⚠ · Your teacher knows. You can submit again", plus Try again (`retryMyCheck`, 13 page `:655-664`). Teacher: a reason and a next step (`07_TeacherDashboard.js:2440-2448`); the email has plain steps (`03_QueueBridge.js:552-568`). The teacher's row only points at the email (defect 11) |
| UX fix-first 9: 📅 Lessons saves a date on the first keystroke | fixed | Saves only a whole date, on change; a re-render waits for focus to leave (`07 page:1599-1631`) |
| UX fix-first 10: a failed save wipes the lesson editor; Back discards | fixed | Discard-confirm dialog (`07 page:448-462`); errors show next to the field |
| Students: six names for one state | fixed on the dashboards | Pills and notes come from 13's `resolveStudentPill_`/`statusNote` and 00's terms |
| Students: extra-credit reply with no word count | fixed | "0 of 10 words needed for extra credit" (render) |
| Students: status pills too wide at 390 px | fixed | Done 11-07; 8.1 measured no reflow at 320 px |
| Students: warm-up drafts lost on reload | fixed, within the rule | Nothing is stored in the browser, so a `beforeunload` guard asks first (13 page `:697-698`) |
| Students: header tap targets about 24 px | fixed | 44 px on touch screens; 8.1 |
| Students: button still says "Save answer" after saving | fixed | "Update answer" / "Update reply" (13 page `:1678`) |
| Students: contrast; term select white on white | fixed | 8.1: zero axe failures with the theme |
| Students: a failed refresh is silent | fixed (student only) | "Couldn't refresh. Showing what loaded at …" (13 page `:835`). The teacher page is still silent (defect 5) |
| Students: "Last evaluation: No evaluations yet" | fixed | "Last checked: <date> · AI feedback. Your teacher decides your score." |
| Students: a rejected sign-up shows an empty page | fixed | The empty state gives sign-in and registration steps (`13g_StudentDashboardCards.js:379-386`) |
| Students: "My Context" jargon, no way back | fixed | Renamed Student Context; the tab is on the student page |
| Teacher: flagged rows sorted into the middle | fixed | `needsYou` puts them first in each lesson (`07 page:3239-3241`) |
| Teacher: SCR queue counts INSUFFICIENT_EVIDENCE | fixed | Shows suggestions only, with a "Show them" toggle (`07 page:2828-2896`) |
| Teacher: zeros print as blank ("2 met, not met") | fixed | `escNum` (`07 page:1016-1020`) |
| Teacher: modals ignore Escape and lose focus | fixed | `_openPanel`/`_closePanel`; 8.1's keyboard walk |
| Teacher: five unstyled header buttons, no counts | mostly fixed | More ▾ menu (#395). Count badges were never built (left as is) |
| Teacher: two "+ New Lesson" buttons | fixed | "+ Log today's lesson" (`07 page:296`) |
| Teacher: can't answer "who hasn't submitted" or "this period" | fixed | Course, period and student filters, and "📭 N haven't submitted yet" (render). The count has a leftover (defect 9) |
| Teacher: two "current" lessons | fixed | Both read LessonSchedule (`23_StudentProfileManager.js:867-871`) |
| Teacher: readiness filter count disagrees | fixed | `scopedReadiness` (`07 page:745`) |
| Teacher: no "Saved" after a date change; no warning on shared docs | fixed | "Saved ✓"; a confirm on a moved or held lesson (`07 page:1637,1686`) |
| Teacher: rollout column "Problem 2 ⚠" | fixed | Steps and problems in words (`07 page:1517-1530`) |
| Teacher: lesson editor says "say 'import the lesson drafts' in a Claude session", "PR merged" | still true | `07 page:1721,1725` (defect 10) |
| Teacher: parent reports retyped weekly | moot | D1 changed the flow: KOS writes the report and the teacher copies and sends it (ParentReportLog; student page "Past reports") |
| Gap audit: the shadow matrix's personalising is invisible | fixed | The line under today's warm-up says what it was made from and that it is "written for your reading level" (`13e`) |
| Gap audit: why revisions, not a grade, at the moment of Revise | fixed on the dashboard | "Revise, then submit again" and "AI feedback. Your teacher decides your score." on every checked card. The doc side is not X4's |
| Gap audit: live word counter for the 25-word minimum | moot here | A doc finding. The dashboard counts words for warm-ups, reflections and turn-in answers |
| Gap audit: real conglomerate milestones shown back to the student | still true | A design question the audit gave the operator; nothing built (Needs the operator) |
| Gap audit: "Flow may not be built yet" in AI Flow Health | moot | That view is gone; the health lights replaced it |

**Count:** 34 rows: 29 fixed (5 with a leftover, listed under Defects), 2 still true, 3 moot.

## Verified

- **Teacher, who is waiting.** The strip lists students waiting over 10
  minutes, longest first, with "Give a code" (render). The lights read "2
  waiting, no answer for 40 min", "paused, finishing 2 already sent" and
  "Paused on purpose: Flow 2, …", and a light turning red is announced once.
- **Teacher, a student's page.** A name opens the parent report, last week's
  report, past reports, Student Context and the student's rows. Each part
  has its own empty line ("No Student Context doc yet…") and error line.
- **Teacher, talk requests.** The list shows name, period, lesson, attempt,
  reason, days, uses this period and an outcome picker (render). It hides
  when no one has asked.
- **Teacher, load errors.** A first load that fails shows a message and Try
  Again; a refused identity shows its own message (`07 page:3058-3092`).
- **Student, today.** Do next lists couldn't-be-checked, revise and
  "Submit to open Part n" first. Today's warm-up has its date, its source
  line and a word count. A part's lock line says what to do.
- **Student, waiting.** The stages (Submitted, In line, Being checked,
  Feedback ready) show times the server found. "Taking a while. Your work
  is saved." comes after 8 minutes, with Check again. While Flow 2 is
  paused the card says "AI feedback is paused; your teacher will look at
  your work." (`dashStages_`, 13 `:2402`; drawn).
- **Student, news.** Polls every 20–40 s while a card waits, backs off on
  errors, stops after 60 polls and says so. Then a polite banner, the tab
  title and a scroll that skips a student who is typing.
- **Student, empty and error.** No rows: sign-in and registration steps
  (render). Nothing in this term: a plain line. A load failure: message
  and Try Again (render).
- **Both.** Same masthead, theme and terms. Held feedback reads "your
  teacher may be reviewing this feedback" on the student's card
  (13 `:2091`).

## Defects

| # | Where (file:line) | Finding | Severity | Suggested fix |
|---|---|---|---|---|
| 1 | `07_TeacherDashboard.js:2425,2467`; `07_TeacherDashboardPage.html:3302-3311,1168-1171`; `07_TeacherDashboard.js:864` | **Held feedback (7.2) is a dead end on the dashboard.** A HELD row gets the turn-in review class: "Waiting for your review" and "Review Submission →". The button opens the turn-in score modal, which says "This submission passed all automated checks, but was evaluated before AI scoring was added" (render). Saving is refused: "not awaiting review (current status: …)". Releasing works only from the Ledger editor (`releaseHeldFeedback()`, 39g), and the Pending Review count mixes the two kinds. **Fixed 12-13** (the operator: release from the dashboard): its own row and a read-and-release panel, 39i and 39j. | high | Give HELD its own class and words ("Feedback held for you") and no score button. Show it as a link to read the held result and a Release that calls 39g's release through a teacher-guarded call. New client code goes in a new split file (like `91e`); the server function goes in a new file in the Teacher Dashboard project, because 07 may not grow. 39g is Ledger-bound, so the release needs a cross-project path or an editor step the row names. Also changes the student's experience: Needs the operator |
| 2 | `71b_TurnInStudent.js:254-255`; `13_StudentDashboard.js:1468-1470`; `00k_FlowPause.js:91` | **Only Flow 2's pause is shown to the student.** With Flow 6 paused, the turn-in card keeps saying "Checking your answer… This takes a few minutes" (drawn). With Flow 4 paused, a warm-up says "Being checked — your work is saved" until the switch clears. The page polls up to 60 times, then says it stopped. **Fixed 12-13** (the operator: the proposed lines): 00k's `FLOW_PAUSED_TURN_IN_LINE` and `FLOW_PAUSED_WARMUP_LINE`, shown by 71b's card and 13's warm-up status. | medium | Add a pause line per flow in `00k` (next to `flowPausedStudentNote_`) and show it in `71b`'s card and on the warm-up status (`13g` or `13e`, not 13). Student-facing: Needs the operator |
| 3 | `91e_TalkListPanel.html:49-52,72`; `07_TeacherDashboardPage.html:337` | **The talk list loads once per page visit.** ↻ Refresh calls `loadData()` only, so a student who signs up during class does not appear until the browser reloads. A failed load does nothing (empty failure handler), so it looks like no one asked. The fragile-concepts card and the done-for-you line also load once. | medium | In `91e`, reload on a timer or when ↻ Refresh fires, and show a "Couldn't load the talk list" line on failure. Do the same in `81`/`82`. Hook Refresh through an event rather than new lines in 07's page **Fixed 12-14:** each panel listens for clicks on ↻ Refresh (no lines in 07); the talk list also reloads every 5 minutes while the page is in view, and a failed load says "Couldn't load the talk list, so someone who asked may be missing" and keeps the list it had. 81 keeps its card when a reload fails; 82 replaces its line. |
| 4 | `07_TeacherDashboardPage.html:4279-4283`; `07_TeacherDashboard.js:782` | **The waiting strip shows old data as current.** A failed call only backs off, so the last strip ("No one waiting for a check") stays up with no time on it. The server returns `checkedAt` and the page never shows it. | medium | Show "as of <checkedAt>", and "Couldn't check the queue; last checked <time>" after a failure. The strip's code is in 07's page (budgeted), so move it into a split file first **Fixed 12-14:** the strip's script moved to `07b_WaitStripPanel.html` (07's page down 92 lines); it ends "As of <checkedAt>", or "Couldn't check the queue just now; last checked <time>. It tries again by itself." after a failed or refused check, and a first check that fails says so instead of staying hidden. |
| 5 | `07_TeacherDashboardPage.html:3065,3083` | **The teacher's ↻ Refresh fails silently** when a cached copy is on screen. The footer keeps the old "Last refreshed" time. The Student Dashboard says "Couldn't refresh. Showing what loaded at …" (fixed there for the 10-22 audit). | low | The same note as the student page, written into the footer the page already has. A two-line change in 07's page, paid for by removing the stale comment block above `loadData` **Fixed 12-14:** "Couldn't refresh. Showing what loaded at <time>. Press ↻ Refresh to try again." (with the server's reason when it sent one); the footer is a polite live region. |
| 6 | `07_TeacherDashboardPage.html:3310,1223` | A pending-review row says "AI-suggested score: 3/5." directly under "3 — Solid (2–4, higher is better)" (render). The toast after saving says "N/5". This is what's left of UX fix-first 1.  **Fixed 12-13:** both read `scoreLabel`, "3 — Solid". | low | Use the page's score-label helper (`scoreLabel`, in the client script 00 writes, 00:1784) in both places (a same-length edit) |
| 7 | `tools/cas-ccps/render-teacher-dashboard.js:75-77`; `07_TeacherDashboardPage.html:4305` | **The render fixture is stale.** `getWaitingStrip` returns `waiting: []` rather than the `over` and `waitingCount` the page reads, so `waitStripHtml` throws and the strip is never drawn. 8.1's accessibility run and the layout test both use this fixture, so they never saw the strip, its lights or its Show button. | low | Fix the fixture (two waiting students, one red light) and rerun `a11y-audit.js`. Tool only; no deployed code **Fixed 12-14:** the fixture is `_tdWaitingStrip_`'s shape, and the render's `waitStrip` measurement fails the layout test when the strip isn't drawn. The rerun found one thing: on a phone the strip's Show button was under 44px; it is now in the page's 44px list. `a11y-audit.js` with axe: 0 on every page. The layout baseline's first-row numbers rose by the strip's height. |
| 8 | `13_StudentDashboardPage.html:910`; `13g_StudentDashboardCards.js:276` | The student's class heading is the raw Drive folder label: "BLOCK 3O - 8177 … - <teacher>" (render). The teacher page calls the same class "Period 3". **Fixed 12-13** (the operator): 13g's `dashClassHeading_`, "Period 3, odd days · 8177 … · <teacher>". | low | Build the heading from period, course and teacher in `13g` (for example "Period 3, odd days · 8177 …"). Student-facing: Needs the operator |
| 9 | `07_TeacherDashboardPage.html:678` | "📭 N haven't submitted yet" counts any row with a blank SubmissionTS, including checked or passed rows from before #186 (render: a "✅ Passed" row under the filter).  **Fixed 12-13.** | low | Also require `evalState === "NOT_CHECKED"` and no checks (a same-line edit) |
| 10 | `07_TeacherDashboardPage.html:1721,1725` | The lesson-draft states still say "say 'import the lesson drafts' in a Claude session" and "after the PR is merged and pushed" (10-22 audit, still true).  **Fixed 12-13.** | low | "Imported this evening" and "Goes live after the next update", same length |
| 11 | `07_TeacherDashboard.js:2441-2443` | A timed-out row's reason sends the teacher to an email ("follow the steps in the 'Feedback didn't finish' email"). The steps are short: wait; after an hour, have the student press Submit or Try again.  **Fixed 12-13:** the email's steps (wait, it restarts itself; after an hour, the student presses Submit for Feedback again). | low | Put the steps in the reason (a same-line edit) |
| 12 | `91e_TalkListPanel.html:37`; `07_TeacherDashboardPage.html:3220-3221` | The talk list and the status filter bar still use the pre-theme Google greys and yellow (`#fff8e1`, `#3c4043`, `#f1f3f4`, `#5f6368`), though 8.1 says every component colour moved to the palette. Contrast is fine; the look is not consistent. | low | Theme tokens; add those values to `cas-theme.test.js`'s old-accent list **Fixed 12-14, smaller, with pushback.** The talk list's yellow is now the theme's Ochre wash (it matches the shakiest-concepts card), and `cas-theme.test.js` now scans the five dashboard panel files it missed (07b, 80c, 90b, 91c, 91e), so the yellow fails it. Pushback: the greys (`#3c4043`, `#5f6368`, `#f1f3f4`, `#dadce0`) are the dashboards' neutrals, about 110 uses across both pages, not leftovers. The brand pass replaced accents only. The status filter bar uses the same greys as the roster filters beside it, so it matches the page; adding the greys to the old-accent list would fail every page. Moving the neutrals to theme tokens is its own pass. Also seen: the talk list's buttons are unstyled browser buttons. Later on 12-14: the talk list's controls styled in the palette; the greys moved to 00i's `--neutral-N` variables, same values, so a change of shade is one place |
| 13 | `91e_TalkListPanel.html:28-31,63-66` | Marking the last student "Talked" hides the whole panel, and the "Marked: talked with …" confirmation goes with it. | low | Keep the panel for one render with the message, or toast it **Fixed 12-14:** the panel stays with the message until the next load. |
| 14 | `13_StudentDashboardPage.html:582-587` | The student's news banner ("Feedback is ready: L04 …") never clears. Nothing calls `_newsSay("")`, so it stays after the card is read, until the next piece of news. **Fixed 12-13** (the operator: both): it clears when the student clicks in a card it names, and a ✕ closes any banner. | low | Clear it when the title clears (`_clearNewsTitle`), or give it a close button. Student-facing: Needs the operator |
| 15 | `cas-ccps/docs/USER_EXPERIENCE_REFERENCE.html:277-279` | The UX reference's Teacher and Student sections still describe Module 1, under a 10-23 banner. Its note says nothing of the waiting strip, talk requests, held feedback or pauses. | low | Rewrite the two experience sections around today's dashboards, or archive the reference and point to the quick starts. **Fixed 12-14, rewritten:** the Module 1 sections, the 10-23 note and Folder Structure are gone; Teacher, Student and Admin now describe today's dashboards (waiting strip, talk list, held feedback, pauses, turn-in codes) and point to the quick starts, with the student document's layout and the Full Pipeline kept. Rewritten rather than archived so the user-guide notebook keeps a current source. Follow-up, built 12-14 in the next PR: the teacher reference guide and quick start now cover the waiting strip, talk requests, held feedback and pauses, and their word lists are held equal to the Terms panel |

**Count:** 15 defects: 1 high, 3 medium, 11 low.

Unverified: whether a student whose only waiting card is HELD keeps polling
(the card's `waiting` flag for HELD was not traced). Also not checked: how
the pages behave with a real roster's size and speed. The fixture has 16
students.

## Needs the operator

1. **Decided 12-13: from the dashboard; fixed.** **Held feedback on the dashboard (defect 1).** Should the teacher read
   and release held feedback from the Teacher Dashboard, or stay in the
   Ledger editor with the row saying so? Releasing changes what the student
   sees and when.
2. **Decided 12-13: these two lines; fixed.** **A pause line for turn-in checks and warm-up scoring (defect 2).**
   Proposed wording for the student: "Turn-in checks are paused; your
   teacher can give you a code." and "Warm-up scoring is paused; your answer
   is saved." Student-facing.
3. **Decided 12-13: period, course and teacher; fixed.** **The class heading (defect 8).** "Block 3O" becomes period words
   matching the teacher page. Student-facing.
4. **Decided 12-13: it clears when its card is opened, and has a ✕; fixed.** **The news banner (defect 14).** Clear it once the student is back on
   the page, or keep it until dismissed. Student-facing.
5. **The conglomerate's milestones** (the gap audit's open design
   question): whether the student should ever see the real tracked
   milestones. Nothing is proposed until you decide.

## Suggested order

1. Defect 7 (the fixture), so the next renders and 8.1's check include the
   waiting strip. Tool only.
2. Defects 6, 9, 10 and 11: same-length wording edits in budgeted files,
   one PR.
3. Defect 1, once the operator answers 1. This needs a split file and a
   cross-project release path.
4. Defects 3, 4 and 5: the teacher page's stale or silent states. Split the
   strip out of 07's page first.
5. Defects 2, 8 and 14, after the operator's answers 2 to 4.
6. Defects 12, 13 and 15 when their files are next touched.
