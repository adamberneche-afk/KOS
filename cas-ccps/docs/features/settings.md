# Where settings come from

Moved from `cas-ccps/README.md` on 2026-11-21 (meta/AUDIT_STRUCTURE_2026-11-20.md,
4.2); the README's "Features" table links every file in this folder.

`getConfig_()` (`00_SharedConfig.js`) checks four places in order:
1. The project's own Script Properties.
2. For the Central Ledger ID only, the spreadsheet the project is attached to.
3. The Central Ledger's `_CONFIG` tab, for district-wide values and the
   switches and calendar every project shares (`SHARED_CONFIG_KEYS` in
   `00`; the generated list is
   [`SETUP_GUIDE_REFERENCE.md`](../SETUP_GUIDE_REFERENCE.md) §3.0). The
   Teacher Dashboard's ⚙ Settings writes the per-course switches there.
4. In a teacher's install, what `run.js` writes into the build
   (`INSTALL_VALUES`: the Ledger and student template IDs, `TEACHER_EMAIL`,
   the dashboards' addresses;
   [`INSTALLS.md`](../../../tools/clasp-sync/INSTALLS.md)).

A project that is attached to the Ledger, or to a teacher's cloned sheet,
therefore needs no properties for these at all. The dashboards need the
Ledger's ID (`CENTRAL_LEDGER_SS_ID`, `ADMIN_SS_ID`) and the Teacher Dashboard
also `TEACHER_EMAIL`, its access gate, never read from `_CONFIG`: in an
install `run.js` builds them in; otherwise they are Script Properties. Per-teacher values and secrets are never read from
the shared tab. `seedLedgerConfigTab()` builds the tab from existing
properties; `showConfigSources()` shows where each value came from. See
[`docs/deployment/script-properties.md`](../deployment/script-properties.md#script-properties-reference)
for which properties are safe to delete afterwards.

**The school, from configuration (packaging step 1, 2026-11-01).** What used
to be written into the code is now read through `schoolProfile_()` (`00`,
"THE SCHOOL"). Each value is a shared key, so it can be set as a Script
Property or in the Ledger's `_CONFIG` tab, and today's school is the default
when a value is unset:
- `SCHOOL_COURSES` (the course table's list, today
  `8110=exploration,8175=marketing,8177=management`): the courses and a word
  that names each; set it only to override `courses.json`. It drives `schoolCourseOf_()`, the one course-from-name
  rule that 00, 24 and 51 share, and every "for each course" loop (53, 55, 65).
- `STUDENT_EMAIL_DOMAIN` (`ccpsnet.net`) and `STUDENT_ID_PATTERN` (`\d{7}`):
  what a student account looks like (29's `_studentIdPattern_()`,
  `studentIdRegex_()`).
- `STUDENT_MAIL_DOMAIN` and `STAFF_MAIL_DOMAIN`: the Family Mail Sentinel's
  student and staff mail. A student account (`STUDENT_ID_PATTERN` at
  `STUDENT_EMAIL_DOMAIN`) is student mail whatever these say.
- `PRACTICE_ACCOUNTS` (blank): the student IDs, or whole accounts, that aren't
  real students, a comma between two. `52f_PracticeAccounts.js` reads it. A
  practice account gets lessons, warm-ups and feedback as a student does, and
  stays out of class numbers and family reports; that file lists each place.
  A real student's ID typed here would drop them from those too, so the
  Teacher Dashboard marks every such row Practice.
- `SCHOOL_YEAR_DAYS` (`2026-08-24,2027-06-04`, the first and last school day):
  no day outside them is a school day, so the Ledger cycle's quiet hours,
  the morning check (86) and the held-part count rest over the summer.
  Set it for each new school year; summer school stays outside unless it
  is widened. A value that doesn't name two dates keeps the default.
- `EARLY_RELEASE_DAYS`, `SCHOOL_DAYS_OFF` and `BELL_SCHEDULE` (JSON: class
  minutes per schedule, labels, and a rotation by weekday): the calendar.
  They feed `bellScheduleFor_()`, the lesson doc and agenda deck, the
  ⚙ Settings day choices, and `isSchoolDay_()`, which the held-part count
  (68) uses. The days off are the Ledger's `NoSchoolDays` tab (the
  district calendar; add a snow day there) plus any extra in
  `SCHOOL_DAYS_OFF`, read the first time a day is checked. A date typed
  into `_CONFIG` is read as the `yyyy-MM-dd` it was typed as.

A value that doesn't parse falls back to its default and logs `[SCHOOL]`.
Some things stay course-specific on purpose:
- the lesson and unit data (53b, 55b);
- the pacing guide's `objective_8175` / `_8177` columns (31, 23);
- 51's expected registry counts.

`tests/cas-ccps/school-profile.test.js` pins the defaults and checks each
override.
