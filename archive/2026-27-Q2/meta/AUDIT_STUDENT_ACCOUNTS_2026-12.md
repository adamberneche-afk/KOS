# Discovery audit: how a student comes to exist in CAS (2026-12-13)

Sprint item 7.7, X1 (`SPRINTS_2027-01.md`; the procedure is in
[`design/RESILIENCE_DESIGN.md`](../archive/2026-27-Q2/meta/design/RESILIENCE_DESIGN.md), "X1–X4 —
Discovery days"): student account creation end to end. How the roster gets
into the Central Ledger, how a student is enrolled in lessons (late joiners
included), how a student reaches the Student Dashboard, what is made for a
student, and how a student leaves. Also what the setup guide, ADD_A_COURSE
and the runbook say against the code, and what CAS would need from the test
student account the plan has asked District IT for since November.

## Method

- Read the paths: `52_CanvasRosterImport.js` (the roster, the late-joiner
  menu, relabel, overrides, repair), `02_Form1_IntakeAndWorkspaceGenerator.js`
  (`intakeStudent_`, the one path that makes a workspace), `58_LessonRollout.js`
  (the nightly enrollment), `13_StudentDashboard.js` and
  `13g_StudentDashboardCards.js` (identity and the empty page), `24_WarmUpBridge.js`
  (who gets warm-ups), `10_AdminRecoveryPanel.js` (the menu), and the
  Student Dashboard's manifest.
- Read the docs: `cas-ccps/docs/SETUP_GUIDE.md` steps 7, 9 and 10,
  `cas-ccps/docs/ADD_A_COURSE.md` step 8, `meta/RUNBOOK.md`,
  `cas-ccps/docs/features/canvas-roster-import.md`, `cas-ccps/DEPLOYMENT_HANDOFF.md`
  rows 17 and 17b, and `FERPA_DATA_MAP.md` on the roster tabs.
- Ran seven test files, 145 tests, all passing: `canvas-roster-import` (30),
  `lesson-rollout` (37), `student-data-access-intake` (10),
  `form1-intake-id-validation` (11), `student-dashboard-navigation` (20),
  `term-marking-periods` (8), `student-dashboard-warmups` (29).
- Exercised in the sandbox (`tests/harness/gas-sandbox.js`), with two probe
  files kept outside the repo, built on the roster test's fixture and the
  term test's dashboard fixture, made-up accounts only: the late-joiner
  helper with a lesson in parts, with a bare student ID and with a
  lowercase key; enrollment with a student present only in an older export;
  the Student Dashboard for an unknown account, a blank account, an
  upper-case account, and a student whose only rows are SCHEDULED.

## Verified

1. **The roster comes from Canvas gradebook exports**, any `.csv` with
   "Grades" in its name, from `TEACHER_FOLDER_ID` or else the owner's Drive
   (52:371-384). Only Student, SIS Login ID and Section are read; the Points
   Possible row and Canvas's own Test Student are skipped by name (52:390-411;
   test "_criParseGradebook_ reads names…").
2. **Only district student accounts get in.** A bare ID gets the domain and
   is lower-cased (00:629-633); an account must match `STUDENT_ID_PATTERN`
   (seven digits) at `STUDENT_EMAIL_DOMAIN` (00:456-457, 29:55-62). The
   roster refuses others as `INVALID_ACCOUNT` (52:278), and so does
   `intakeStudent_` before any share (02:195).
3. **Section to period to course.** `CanvasSectionMap` gets every new
   section, with the period filled from a "-P01]" code where it can be
   (52:419-458); a `PeriodOverride` row wins (52:282); the section's name
   decides the course, else the period's only course (52:487-492). All three
   hand-edited tabs are read by header (52:429, 466, 602; test "…columns
   swapped").
4. **No double enrollment from the roster path.** A student with a workspace
   for this assignment (StudentAssignments) is skipped; one with an
   unrecorded workspace waits for the repair (52:250-266, 293-300; tests "a
   re-run enrolls no one twice", "a workspace with no recorded assignment…").
5. **What is made for a student** (02:180-282): a copy of the master
   template in the admin folder Subject / Course / Teacher / Period N /
   student (02:233-243), stamped with its IDs and the dashboard URL
   (02:255-259, 838); shared with the student as editor and the assigning
   teacher as commenter without email (02:862-886); a Ledger row with the
   current marking period (02:925-956); a StudentAssignments row (02:274).
   A form, deck or sheet part gets a copy of its template, a snapshot doc
   and a FormSnapshots row instead (02:292-325). The assigning teacher is the
   matrix owner, never the form's typed email (02:203-214).
6. **Canvas holds no per-student link.** The cartridges carry the one
   Student Dashboard URL from `data/deployment-urls.json`
   (`tools/cas-ccps/build-canvas-cartridge.js:78-83`).
7. **The nightly rollout enrolls new students on its own.** Each night it
   enrolls the current lesson and those starting within two days from the
   exports; the current and tomorrow's are shared at once, the rest are
   SCHEDULED (58:15-21, 80, 318-341, 591-608). So a late joiner in a fresh
   export gets the current lesson the next night. A newest export over 7 days
   old is a PROBLEM row (58:85, 451-457).
8. **U4, one late joiner into one earlier lesson, works for a whole lesson.**
   Admin Controls › Enroll a Student in an Earlier Lesson (10:25) previews,
   asks, then applies (52:86-98); `onlyAccounts` leaves everyone else alone
   (52:269-276). A not-LIVE lesson stops with a message and LIVE status is
   not changed (52:193-198). Tests 487-526; the probe accepted a lowercase
   key ("8175-l11").
9. **Identity on the Student Dashboard** is the signed-in Google account:
   the web app runs as the deployer with domain access
   (`clasp/manifests/student-dashboard.appsscript.json`), reads
   `Session.getActiveUser()` (13g:18) and matches Ledger rows without case
   (13g:141; the probe's upper-case account got its card). A blank account
   gets "Could not identify your Google account" (13g:20-24, probe). An
   account with no rows gets the troubleshooting text naming the account
   (13g:379-385, probe). SCHEDULED rows show no card (13g:168).
10. **Demo mode is teacher-only** and fails closed (13:52-67).
11. **Duplicate repair never trashes work**: each duplicate is opened first,
    one with work is kept, an unreadable one is never trashed (52:720-829;
    three repair tests).
12. **Setup guide step 9 and DEPLOYMENT_HANDOFF row 17 match the code**: two
    days ahead, shared the night before; `ROSTER_CONFIG_ID` per course;
    `prepareRosterSections()` before any lesson is LIVE.

## Defects

| # | Where (file:line) | Finding | Severity | Suggested fix |
|---|---|---|---|---|
| 1 | 52:222-231, 52:371-384 | The roster is the union of every export found, not the newest per course. A student who left stays on the roster as long as any older export with them is in the folder: the nightly rollout keeps making and sharing their new lesson docs, and they never count as "left". Probe: a student only in the older of two exports was planned for enrollment. The stale-export check looks only at the newest file's age (58:451-457). **Fixed 12-13** (the operator's word): `_criFindExports_` keeps the newest export of each Canvas course. | high | In `_criFindExports_`, keep only the newest export per Canvas course (the name after "Grades-"); a test with two exports of one course. |
| 2 | 52:271, 52:360-363; 58:648-652; 24:560-575 | No path for a student who leaves or changes course. Nothing archives their rows: non-ARCHIVED rows keep them in their period's warm-up list (24:570-575). The "left the course" count goes only to the execution log; the rollout runs quiet and its RolloutLog line has skip reasons only, so nobody sees it. A course change enrolls the new course and leaves the old rows ACTIVE; `applyPeriodRelabel()` then moves the old course's rows to the new period too (52:543-561). **Fixed 12-13** (the operator's decision: an unenrolled state that keeps the records and leaves the nightly rollout): Admin Controls › Unenroll a Student from a Course writes the `Unenrolled` tab; enrollment, the release, the share retry, part unlocks and the warm-up list skip them for that course; the rollout's ENROLL row counts who is no longer in Canvas. The period relabel is unchanged. | medium | Add the not-in-any-export count to the rollout's ENROLL detail (counts only). The leaving step itself waits on the operator's decision below. |
| 3 | 52:74, 52:90 | The late-joiner menu asks for the lesson "as in LessonSchedule", but a lesson in parts (65 lessons in `LESSON_PARTS`) is LIVE only by part. Probe: "8175-L15" gives "No LIVE assignment has Config ID CAS-8175-L15"; "8175-L15-P1" works. Nothing says to type the part key, or that later parts come from `applyLessonPartsCatchUp()`. **Fixed 12-13** (the operator's word): the menu takes the lesson's own key, enrolls Part 1 shared and the later parts locked (as the rollout makes them), and names `applyLessonPartsCatchUp()` for a part not yet in the Teacher Matrix; a lesson students already have whole stays whole. | medium | When `lessonPartsOf_(key)` has parts, use Part 1's Config ID and say that the later parts come from `applyLessonPartsCatchUp()`. |
| 4 | 02:267-274, 02:862-876, 02:309 | A failed student share is only logged. `intakeStudent_` still returns ok and writes an ACTIVE row, so the student gets a card for a doc they can't open, and neither the roster's result nor the RolloutLog counts it. **Fixed 12-13** (the operator's word): the row's Notes says the file isn't shared, the roster's result counts it (`shareFailed`), the late-joiner menu says so, and the nightly rollout retries the share (its own step) until it works, a PROBLEM row while it fails. | medium | Return a flag from `shareToStudentDrive_` and count a failed share in the result (a PROBLEM row in the rollout). |
| 5 | 52:72 | The menu doesn't normalize the account. Probe: a bare seven-digit ID gives "is not in any Canvas gradebook export", which is wrong. **Fixed 12-13** (the operator's word): the account goes through `canvasLoginAccount_`, and the prompt says a student ID is fine. | low | Pass the account through `canvasLoginAccount_` (00:629). |
| 6 | 02:19-63, 02:180-282 | The intake form path has no "already enrolled" check: a second submission for the same assignment makes a second workspace. The roster path checks (52:293). Matters only if the form is in use. **Closed 12-13:** the operator says no one uses the form, so it was retired instead of fixed (`18` deleted, `02`'s form handler and `16`'s form removed). | low | Skip, and say so, when StudentAssignments already has this account and assignment. |
| 7 | 10:785-821 | "Re-Send Student Document Link" shows the first Ledger row that matches, of any year or status, usually the student's oldest lesson. Its header says it writes the link into the doc's feedback zone; it doesn't. **Fixed 12-13:** the newest ACTIVE row this school year, else the newest, said so with a count of the others; the header corrected. | low | Prefer the newest ACTIVE row this school year; correct the header. |
| 8 | 52:44-46 | The header says a student with any Ledger row for this teacher this term is skipped. The code skips only a workspace for this assignment (52:293), as 52:38-39 says. **Fixed** in #753 (the sentence went with the newest-export change). | low | Delete the stale sentence. |
| 9 | 02:104-107; `cas-ccps/README.md:97` | The no-template email tells the admin to bind scripts 09 and 17, and the README lists them on the Master Student Template. Neither exists; the project is 00, 01 and 45 (`tools/gas-lint/project-map.json:166-174`). **Fixed 12-13.** | low | Say "00, 01 and 45" in both. |
| 10 | `docs/features/canvas-roster-import.md` step 2; SETUP_GUIDE step 9; `meta/RUNBOOK.md` | The feature doc says `ROSTER_CONFIG_ID` is a Script Property only; the code also reads the `_CONFIG` tab (52:179-180). The late-joiner menu is in none of the three docs (only the README's file table). **Fixed 12-13:** the `_CONFIG` row in the feature doc and the setup guide; the late-joiner and unenroll menus in the setup guide's step 9 and the runbook. | low | One line each: the `_CONFIG` row, and the menu for a late joiner. |
| 11 | SETUP_GUIDE step 10 | The test-student step doesn't say the account must be seven digits at the student domain, or that it must be a real Canvas enrollment to appear in an export. Any other account is refused (02:195, 52:278). **Fixed 12-13.** | low | Add both to step 10. |
| 12 | 13g:146 vs 13g:168; 13:633-636; 13g:385 | A student whose only rows are SCHEDULED (enrolled, docs not shared yet) counts as having rows, so the page says "Your work from earlier marking periods isn't listed here any more" (probe). The no-rows text says "Wait a few minutes if you were just registered"; a roster student's first doc comes with the nightly rollout. **Fixed 12-13:** `ownRows` counts rows the student can see; the text says the first lesson appears the night before it starts. | low | Count only shown statuses in `ownRows`; say "after tonight's update" instead of "a few minutes". |
| 13 | 57:57; `FERPA_DATA_MAP.md:306` | `PeriodOverride` holds student accounts and is "cleared when the school year ends", but no code clears it and no runbook step says to. **Fixed 12-13:** the runbook's "The end of the school year" clears it and the new `Unenrolled` tab; the data map and 57 point there. | low | A year-end line in the runbook. |
| 14 | 52:54-55; 35:1113 | `CanvasSectionMap` and `PeriodOverride` are not in 00's `TABS`; the first name is typed again in 35. **Fixed 12-13:** both in `TABS`; 52 reads them there, and the setup-status test pins 35's checklist name to `TABS`. | low | Move both names to `TABS` and read them from there. |

## Needs the operator

- Count the "Grades" CSVs in the teacher folder (or Drive). More than one per Canvas course means defect 1 is happening now.
- Say whether students still use the intake form (is `dispatchFormSubmit` installed on the Central Ledger?). If not, defect 6 can go, and with it the form's code. **Answered 12-13:** no one uses it; the form was retired.
- Decide what leaving means: set the student's rows ARCHIVED (warm-ups stop, the docs stay shared), also unshare the docs, or nothing. A course change follows the same rule. **Decided 12-13:** unenrolled by the teacher, records kept, out of the nightly rollout and the warm-ups; the docs stay shared (defect 2).
- Ask District IT for the test student account in this form: a seven-digit ID at the student domain (or CAS refuses it), enrolled in one Canvas section of each course as a real student (Canvas's "Test Student" is skipped). With it come step 10's first submit, the Talk sign-up check (queue 12-16) and the sandbox install (PLAN_2026-11 step 4).
- Decide whether the test account may count in class numbers. Nothing in CAS leaves it out of warm-ups, the class map, the lesson report or the parent-report drafts. **Decided 12-26:** it doesn't count; `PRACTICE_ACCOUNTS` keeps it out of class numbers and family reports, and it still gets its warm-ups (`52f`, with the next push).
- After a fresh export, run `previewRosterEnrollment()` (not quiet) for one course and read the "not in any export" count: it is the number of students who have left but still have ACTIVE rows.

## Suggested order

1. Defect 1, the newest export per course: one function and one test, and
   it stops docs going to students who left.
2. Defect 2's count in the RolloutLog line, then the leaving step once the
   operator decides it.
3. Defects 3 and 5 together: the late-joiner menu for lessons in parts and
   for a bare ID (one small PR in 52).
4. Defect 4, a failed share counted.
5. Defects 7, 8, 9 to 13 as one wording and docs PR.
6. Defect 6 (or the form's retirement) and defect 14 when next in 02 or 52.
