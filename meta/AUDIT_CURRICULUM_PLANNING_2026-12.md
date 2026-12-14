# Curriculum planning audit: calendar, dates and pacing (2026-12-13)

Sprint item 7.7, X3 (`SPRINTS_2027-01.md` row 7.7; `design/RESILIENCE_DESIGN.md`,
"X1–X4 — Discovery days"). The topic is how a lesson gets its dates. That
covers the school calendar, due days, seeding and dating lessons, the agenda,
lesson order, and what happens to later lessons when a day is lost. The design
also names one pure function, `pacingWhatIf_`. It is not built here. Its
section below says what it should be. Code wins over docs throughout, and all
data used in the runs is made up.

## Method

- Read the calendar and due-day helpers in `00_SharedConfig.js`, the course
  loader (51), the schedule (55), pacing (56), the lesson doc (66), the agenda
  (67), the rollout's agenda step (58), the data axioms (92), the Student
  Dashboard's due cards (13, 13g) and the Canvas cartridge (79). Also read
  `docs/ADD_A_COURSE.md` and `docs/features/lesson-schedule.md`.
- Ran 12 test files: `node --test` over `calendar-properties`, `agenda-deck`,
  `agenda-mail`, `class-map`, `course-year-builder`, `due-dates`,
  `lesson-drafts`, `lesson-pacing`, `lesson-schedule`,
  `teacher-dashboard-lesson-schedule`, `warmup-flow-pacing` and
  `school-profile` (all in `tests/cas-ccps/`). Result: 136 pass, 0 fail.
- Ran `node tools/data-axioms/check.js`. Result: 0 findings.
- Exercised functions offline in `tests/harness/gas-sandbox.js` with
  scratch scripts (probe, probe2, probe3, proto; none are in the repo). Each is
  cited below as "run P", "run P2", "run P3" or "run W".

## Verified

1. **What a school day is.** `isSchoolDay_` (00:642-648) counts a weekday
   inside `SCHOOL_YEAR_DAYS` that is in neither the Ledger's `NoSchoolDays`
   tab nor `SCHOOL_DAYS_OFF` (00:520-546). Run P2 confirmed both kinds of day
   off (2027-03-03 from the setting, 2027-03-04 from the tab) and that
   2027-06-07, after the last day, is not a school day.
2. **The defaults all describe 2026-27.** `SCHOOL_YEAR_DAYS` is
   `2026-08-24,2027-06-04` and there are seven `EARLY_RELEASE_DAYS`
   (00:454-463). `DEFAULT_MARKING_PERIOD_ENDS` ends MP4 on 2027-06-04
   (00:1251), and `CYB_NO_SCHOOL_2026_27` lists 28 days (51:60-71). No
   early-release day is also a day off. `course-year-builder.test.js` keeps
   51's list equal to leader-hub's copy (it passed).
3. **An early release never moves a lesson.** It is still a school day
   (`isSchoolDay_` ignores it). Only the bell schedule changes:
   `bellScheduleFor_` returns `EARLY_RELEASE` (00:2769-2783). The agenda fits
   the itinerary to the shorter periods (00's `itineraryFor_`, property P4).
4. **Due days.** `schoolDayBefore_` and `lessonDueDay_` (00:698-714) are
   pure when given `isDay`. Property tests P1 and P2 hold them to their rules
   with 500 seeded cases each, plus the winter-break case
   (`calendar-properties.test.js`).
5. **Start dates are stored. Due days are computed.** `LessonSchedule` holds
   `course, lesson_key, lesson, start_date, config_id, notes, release` (55:46),
   plus `days` and `date_source` once pacing is used (56:102-114). No tab
   stores a due day. Every surface derives it with `lessonDueDay_`: 13:688,
   66:512, 67:478-480, 79:181 and 92:149.
6. **Which lesson is running.** It is the one with the latest start on or
   before the date (55:115-122; 67:226-232). A lesson runs until the next one
   starts.
7. **Pacing (56).** `lessonPacing_` (56:75-102) is pure. It keeps a TYPED
   date and starts a PACING lesson when the one before it ends
   (`lpAddSchoolDays_`, 56:38-46). Through `lpReflow_` it uses
   `isSchoolDay_` (56:155). Run P: losing 2027-03-02 moved two PACING lessons
   one day later. The next TYPED lesson took up the shift, and nothing after
   it moved.
8. **A lost day changes nothing on its own.** Adding a snow day to
   `NoSchoolDays` re-dates nothing and reports nothing (run P3: all four
   starts unchanged). With pacing off, start dates never move. The lesson
   running that day simply has one class day fewer.
9. **The data axioms catch the worst case.** 92 flags a start on a day
   without school and a due day before the start, both as hard violations
   (92:138, 92:150). The rollout logs the summary nightly (92:4).
10. **The order lessons are seeded in.** `seedLessonSchedule` adds rows in
    `LESSON_ORDER` order and never changes a typed date (55:58-84). Pacing
    reads the tab's row order (56:116-128).
11. **Adding a course.** `ADD_A_COURSE.md` step 4 dates a course through
    "Course starts" in the 📅 Lessons panel, which calls `setCoursePacing`.
    That function asks before it writes (56:201-223).
12. **The class map (84) is not a planning tool.** It is built from evidence
    and reads no calendar (84:1-22). It is out of scope for dates.

## Defects

| # | Where (file:line) | Finding | Severity | Suggested fix |
|---|---|---|---|---|
| 1 | 56:225-243, 56b:62 | When pacing is on, `setLessonDays` writes and re-dates the whole course without asking. That breaks the file's own rule ("Every writer asks first", 56:23). After a snow day has been added, changing one lesson's length moves earlier lessons too. Run P3: setting L04's length moved L02, L03 and L04 by one day each, with no confirm. A start date already in the past can move, and the due dates the dashboard and Canvas show move with it. **Fixed 12-13:** with pacing on, a length that would move any date asks first, listing every move (the lesson's own included) and saying when lessons up to this one move because a day off changed; cancelled, nothing is written. | high | Give it the `confirmed` argument and the `lpReflow_(…, false)` preview that `setCoursePacing` uses. In 56b, `window.confirm` the moves. |
| 2 | 56:16-20, 92:124-151 | A day off added after the dates were set leaves PACING dates stale. Nothing reports it until the next panel edit applies the shift (see #1). | medium | Have the 📅 Lessons panel load `lpReflow_` with write off and show "N lessons would move" (built on `pacingWhatIf_`, below). **Fixed 12-14:** the panel runs `lpReflow_` without writing for each paced course and, when dates are out of step, names the lessons that would move, with **Update the dates** (it asks first). `lpReflow_` under today's calendar is the check itself; `pacingWhatIf_` answers "what if this day were lost", a different question, and is still unused. |
| 3 | 13g:290, 79:166+181 vs 66:511, 67:469 | Due days disagree when the next lesson is on HOLD. The dashboard and Canvas count held rows. The lesson doc and the agenda drop them. Run P: 2027-02-05 vs 2027-02-12 for the same lesson. 67:466 says the agenda matches the dashboard's cards. | medium | Use one rule. 55:26-27 says a held lesson is still taught on its dates, so remove the `!r.hold` filter in 66 and 67 (operator to confirm). **Fixed 12-13** (the operator: a held lesson counts everywhere): the filter is gone; the lesson doc and the agenda's speaker notes (not the slide) name the hold. |
| 4 | 66:221-238 | `_ldocMeetings_` reads only weekends and the `NoSchoolDays` tab. It counts a `SCHOOL_DAYS_OFF` day and days after `SCHOOL_YEAR_DAYS` as class meetings (run P2: 2027-03-03 and 2027-06-07 were listed). The agenda's "Day n of m" (67:87) uses this, and so does `nextAgendaDay_` (67:179-193), so the agenda can schedule a slide on a day off.  **Fixed 12-13:** it asks `isSchoolDay_`, so the agenda's day count and slide dates follow. | medium | Replace the weekend and tab check with `isSchoolDay_(ymd)`. |
| 5 | 51:244-245 | The lesson builder skips weekends and the tab, but not `SCHOOL_DAYS_OFF` (run P2 planned 2027-03-03). It stays in the year only through the pacing guide's range. Whether 24 then queues a warm-up for that day is unverified.  **Fixed 12-13:** a `SCHOOL_DAYS_OFF` day or one outside the year is skipped as `NO_SCHOOL`; `_cybNoSchoolDays_` now only seeds the tab. | low | Skip when `!isSchoolDay_(dateStr)`, keeping reason `NO_SCHOOL`. Keep `_cybNoSchoolDays_` only for seeding the tab. |
| 6 | 55:172-173 | `seedWarmUpPlan` checks column 7 of the WarmUpPlan tab, which is LessonSchedule's `release` column, and writes "release" there. Run P2 showed the header became `date,course,lesson_key,notes,,,release`. | low | Delete the `else if` branch; WarmUpPlan has 4 columns. **Fixed 12-14.** A live tab that already got the stray header keeps it; it is read by nothing and can be deleted. |
| 7 | 66:164-178 | `_ldocScheduleRows_` is a fourth reader of LessonSchedule. Its reason ("not through 55") came before 00's `lessonScheduleRows_` (00:722), which 66 itself already uses at 66:511. | low | Read through 00's reader. That also gives the `hold` flag #3 needs. **Fixed 12-14:** 66 and 67 read `lessonScheduleRows_`; `_ldocScheduleRows_` is gone. |
| 8 | 56:16, `features/lesson-schedule.md`:64, 00:516-517 | The docs say pacing skips "weekends and NoSchoolDays". The code uses `isSchoolDay_`, which also skips `SCHOOL_DAYS_OFF` and days outside the year. 00's comment names 51 and 66 as readers of the tab, which is the cause of #4 and #5.  **Fixed 12-13** with #4 and #5 (56, the feature doc, 00, and 51's header). | low | Reword after #4 and #5 land. |

## pacingWhatIf_: what it should be

**Built in the same PR as this audit**, as written here: `pacingWhatIf_`
in `56_LessonPacing.js`, the four cases below in `lesson-pacing.test.js`
and P6 in `calendar-properties.test.js`. Nothing calls it yet; showing it
in the 📅 Lessons panel is a later item.

**Inputs.** The inputs are one course's `LessonSchedule` rows in the tab's
row order: `key`, `start` (stored text, `YYYY-MM-DD` or blank), `days` and
`date_source` (56's columns, by name through `_lpColumns_`), and `release`
(HOLD). Start dates are stored. Due days are never stored: they are computed
by `lessonDueDay_`. So the function reports start moves (pacing on only) and
due-day moves (always).

**The helpers it builds on** (00):

```
schoolDayBefore_(ymd, isDay)        00:698  "YYYY-MM-DD" of the nearest school day before ymd,
                                            "" if none in the 31 days before it.
lessonDueDay_(rows, lesson, isDay)  00:710  schoolDayBefore_ of the first row starting after
                                            lesson.start; "" for the course's last dated lesson.
                                            rows: [{ key, start }], any order.
```

It also needs 56's `lessonPacing_(rows, isDay, opts)` (56:75). On its own,
`lessonDueDay_` cannot say what moves, because with pacing on the starts
themselves move. This is a correction to the design, which names only the
two 00 helpers.

**Where.** `56_LessonPacing.js` (264 lines, not in the size budget). 00 is
listed at 2,866 lines in `size-budgets.json` and may not grow. 56 holds the
rule the function reuses, and it is in the Teacher Dashboard, where the
📅 Lessons panel would show the result. 56 is not in the Central Ledger
(`project-map.json`). If 92 should use the function too, adding 56 to that
project is a separate decision.

**Pure: yes.** Pass in the lessons and `isDay`. It needs no Sheets read.

```
pacingWhatIf_(rows, removedDays, isDay)
  -> [{ key, startFrom, startTo, dueFrom, dueTo, flags: [] }]   // changed or flagged rows only
```

Steps:

1. Ignore any removed day that is not `isDay`.
2. Build `less(d) = isDay(d) && !removed.includes(d)`.
3. If any row has a `source` (pacing is on), set `a = lessonPacing_(rows, isDay)`
   and then `b = lessonPacing_(a, less)`. Otherwise `b = a = rows`.
4. Compare the starts, and the due days with `lessonDueDay_` over the dated
   rows (holds kept, per #3).

Run W prototyped this in scratch and produced the cases below.

**Edge cases.**

- **A lost day that is not a school day** (a weekend, a day already off, a
  day outside the year). Nothing changes, and the result is `[]` (run P,
  run W T4).
- **A lost day after the last lesson's start.** That lesson has no due day
  and nothing follows it, so nothing moves (T4).
- **A lesson that starts and is due the same day, when that day is lost.**
  This is the trickiest case. With pacing off, the start stays on the lost
  day and the due day falls back to the school day before the start
  (2027-03-12 < 2027-03-15, run P). Flag it `STARTS_ON_LOST_DAY` and
  `DUE_BEFORE_START`, as 92's R1 would. With pacing on, the lesson moves a
  day and every PACING lesson up to the next TYPED one moves too.
- **Run `lessonPacing_` under the old calendar first.** A row with a blank
  `days` takes its length from the dates under whatever calendar is passed.
  Under the new calendar it would shrink instead of shifting (run P: N-1 went
  from 5 days to 4 and nothing moved). Running the old calendar first fixes
  each lesson's length.
- **The year's last day.** A PACING lesson pushed past `SCHOOL_YEAR_DAYS`
  gets `start ""` (run P: Y-2 2027-06-04 → ""). Flag it `OFF_THE_YEAR`
  rather than report a move to "no date".
- **Two lessons on one start date.** `lessonDueDay_` skips the other one, so
  both take the next later start. 92 already flags the pair.

**Test cases** (run W's outputs, all made-up IDs, 2027 weekdays):

1. Pacing on: P-1 TYPED 03-01 (3 days), P-2 PACING (2), P-3 PACING (4),
   P-4 TYPED 03-22 (3), P-5 PACING (2). Lose 03-02. P-1's due goes from
   03-03 to 03-04. P-2 moves from 03-04 to 03-05 (due 03-05 → 03-08). P-3
   moves from 03-08 to 03-09 (due 03-19 unchanged). P-4 and P-5 are not
   listed.
2. Pacing off: X-L01 03-01, X-L02 03-04, X-L03 03-08. Lose 03-03. Only
   X-L01 is listed: due 03-03 → 03-02, and no starts move.
3. One-day lesson: T-A 03-15, T-B 03-16. Lose 03-15. T-A's due goes from
   03-15 to 03-12, flagged `STARTS_ON_LOST_DAY` and `DUE_BEFORE_START`.
4. Year end: Y-1 TYPED 06-01 (3 days), Y-2 PACING (2). Lose 06-02. Y-1's
   due goes from 06-03 to "", and Y-2 goes from 06-04 to "", flagged
   `OFF_THE_YEAR`. Also: losing Saturday 03-06 and 03-10 (after the last
   lesson's start) returns `[]`.

Add these cases to the unit tests, and add a property P6 to
`calendar-properties.test.js`. P6: after any loss, no start moves earlier, no
TYPED start moves, and a moved row is PACING.

## Needs the operator

1. **Decided 12-13: a held lesson counts everywhere; fixed.** **Holds (#3).** When the next lesson is HELD, is the current lesson due
   before the held lesson's start (as the dashboard and Canvas say now) or
   before the next released lesson's start (as the agenda and lesson doc say)?
2. **Is pacing on for either live course?** If it is, #1 can already move
   dates silently, and #1 should come first.
3. **The 2027-28 calendar, before August 2027.** That means
   `SCHOOL_YEAR_DAYS`, `EARLY_RELEASE_DAYS`, `MARKING_PERIOD_ENDS` and next
   year's `NoSchoolDays` rows. 51 seeds the tab only when it is empty
   (51:153-160), so the 2026-27 days stay until someone replaces them.
4. **Built 12-14 as suggested: shown, never applied by itself** (#2); still yours to change. **Should a lost day ever re-date lessons on its own,** or only show what
   would move (#2)? This audit suggests showing it only. Every writer asks
   first.

## Suggested order

1. #1 (a small PR in 56 and 56b, with a test like run P3).
2. #6 and #7 (one-line and reader cleanups).
3. #4 and #5 together (`isSchoolDay_` in 66 and 51, then #8's wording).
4. #3, once the operator answers question 1.
5. `pacingWhatIf_` in 56 with the four tests and P6, then the panel notice
   that closes #2.
