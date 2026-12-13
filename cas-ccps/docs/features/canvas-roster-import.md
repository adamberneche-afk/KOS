# Canvas roster import (script 52)

Moved from `cas-ccps/README.md` on 2026-11-21 (meta/AUDIT_STRUCTURE_2026-11-20.md,
4.2); the README's "Features" table links every file in this folder.

Warm-ups, profiles and dashboards only see a student with a Ledger row, and
the only way in used to be the intake form. `52_CanvasRosterImport.js`
(Central Ledger) enrolls a whole roster from Canvas gradebook exports:

1. In each Canvas course, Grades → Export → Export Entire Gradebook, and
   upload the CSV to your Drive. The import reads any `.csv` with "Grades" in
   its name from the `TEACHER_FOLDER_ID` folder if Central Ledger has that
   property, otherwise from anywhere in your own Drive (the setup wizard
   writes `TEACHER_*` properties into the Unified Manual project, not this one).
   Only the newest export of each Canvas course is read (the part of the name
   after "Grades-", a Drive copy's " (1)" ignored), so an older export left in
   the folder can't keep a student who has left on the roster; a renamed file
   without "Grades-" counts as its own course. Before any assignment is LIVE you can run `prepareRosterSections()`: it
   fills the `CanvasSectionMap` tab from the exports and logs each section's
   student count (and, once mapped, its period and course). It needs no
   Config ID and enrolls no one.
2. Set `ROSTER_CONFIG_ID`, as a Script Property or a row of the Ledger's
   `_CONFIG` tab, to a LIVE assignment's Config ID (the editor's Run button
   can't pass an argument; an ID passed in wins over both).
   Then `previewRosterEnrollment()` against that assignment lists
   who would be enrolled and fills the `CanvasSectionMap` tab with every
   Canvas section; put each section's class period next to it. A section
   code ending `-P01]` fills in period 1 for you; check it and correct it
   in the tab if it's wrong.
3. `applyRosterEnrollment()` enrolls each student through
   `intakeStudent_()` (02), the same function the intake form uses: their
   doc for that assignment, shared with them and you, and a Ledger row.

It reads only Student, SIS Login ID and Section, and refuses any login that
isn't a district student account. It enrolls only students whose section
is in the assignment's course (TeacherMatrix CourseName, 8175 or 8177): the
section's own name decides ("...MARKETING... [74-C8175H-P01]"), because both
courses can meet in one period, and a section without one takes its period's
course. Run it once per course with that course's Config ID; the rest are
skipped as `OTHER_COURSE`. It skips students who already have a workspace
for this assignment (an earlier unit's doesn't count), as recorded in the
`StudentAssignments` tab, and reports, never removes, students who left the
course. A workspace made before that tab existed is skipped as
`UNRECORDED_WORKSPACE` until `previewRosterRepair()` / `repairRosterDuplicates()`
records its assignment (from the doc's name and the TeacherMatrix), keeping one
workspace per student and archiving the duplicates that re-runs made. Since
2026-10-31 it opens every duplicate first (KOS Audit Docket III item 18): the
one kept is one with the student's work (a submit or check on its Ledger row,
or writing below the response line), and a duplicate that also has work, or
that can't be opened, is never trashed; it gets a Notes line for the teacher.

A student listed in the `PeriodOverride` tab (`student_account`, `period`)
takes that period whatever their Canvas section, in enrollment, the nightly
rollout and `applyPeriodRelabel()`. It exists for a period whose groups share
one Canvas section (period 3's `3-Odd` and `3-Even`), so the export needs no
hand tagging. `previewPeriodOverrideSeed()` / `seedPeriodOverrides()` fill it
from the Ledger with each student whose period isn't the one their section
code gives; run them while the Ledger's periods are right. A student who
joins such a period later needs a row typed in by hand.

A student who joins after a lesson went out is enrolled in it from ⚙️ Admin
Controls › Enroll a Student in an Earlier Lesson: the lesson's key as in
LessonSchedule and the student's account (or bare student ID), a preview, then Enroll now. Only
that student is enrolled. A lesson in parts is typed by its own key (as
`8175-L15`): Part 1 is shared at once and the later parts are made locked,
as the nightly rollout makes them, each opening when the part before it is
MET. A part not yet in the Teacher Matrix is named with
`applyLessonPartsCatchUp()`, which seeds it.

If Drive refuses to share a student's new doc with them (an account Google
doesn't know yet, say), the doc and its Ledger row are still made, and the
row's Notes says "Not shared with the student yet". The run counts it as
NOT SHARED and the late-joiner menu says it. The nightly rollout tries the
share again each night and clears the note once it works; sharing the file
from Drive also does the job.

A student who leaves a course is unenrolled from ⚙️ Admin Controls ›
Unenroll a Student from a Course: their account (or student ID) and the
course, a preview, then Go ahead. It writes one row to the Ledger's
`Unenrolled` tab and changes nothing else: their Ledger rows, docs,
sharing, evidence and grades stay, and the Teacher Dashboard still shows
their work, with an Unenrolled label beside the name. For that course, enrollment skips them (`UNENROLLED`), the
nightly release leaves their docs made ahead unshared, the share retry and
part unlocks pass them by, and they leave the period's warm-up list.
Re-Enroll a Student in a Course undoes it. Nothing unenrolls anyone on its
own: the rollout's ENROLL row says how many of the course's students are
no longer in the newest Canvas export, which is when to look.
