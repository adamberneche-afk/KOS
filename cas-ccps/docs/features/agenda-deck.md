# The daily agenda deck (script 67)

Moved from `cas-ccps/README.md` on 2026-11-21 (meta/AUDIT_STRUCTURE_2026-11-20.md,
4.2); the README's "Features" table links every file in this folder.

`67_AgendaDeck.js` (Central Ledger and Teacher Dashboard, 2026-10-27; one
slide a day since 2026-11-19) keeps one Google Slides deck per school year,
"Agenda — 2026–27", in an *Agendas* folder, and adds one slide per school
day, newest first: no new file a day, and the deck becomes the record of
what each day took, for later pacing guides. Every course that meets that
day is on the same slide (the operator, 2026-11-19): with two, the date and
schedule run across the top, each course gets a column (its lesson and
day, its plan with each block's title across the column and its minutes
under it ("35 min P1 · 85 min P2, P3-Even"), its first two learning targets),
and the bell schedule marks each block with the periods meeting in it
("· P1"), not the course.
With one course meeting, the slide is that course's alone, laid out as
follows. Each slide holds everything for the day on one screen: the lesson and the day
("Day 2 of 3", "last day"), the schedule, **Today's plan** (each
itinerary block with its mode and each meeting period's minutes, then
"Before you go" when there is room), the **bell schedule** (the day's block
times in order, the course's blocks marked, the lunch waves when the 3rd
block meets: `BELL_SCHEDULE.times` in 00, Clover Hill's by default),
**Announcements** (the `AgendaAnnouncements` tab's rows first: from, to,
course, text, where the course is blank, `all`, or a list such as "8175,
8177"; then at most two lines of what is due, from the same rule as the
Student Dashboard's cards, the rest counted) and the lesson's **learning
targets** (up to three "I can" goals). Text is sized to fit its box and cut
with "…" rather than spilled; announcements that don't fit become "+N more"
on the slide and are listed in full in the speaker notes, and a row that
can't be used (no readable date, "to" before "from", a course that isn't
the school's, no text) is logged by row number. The speaker notes hold each
block's detail (the teacher's script) and a **YOUR NOTES** section for how the day went, kept when the slide is
remade. The blocks come from the lesson doc's itinerary table, so the
teacher's edits there carry in, or from the lesson's plan when no doc
exists; a multi-day lesson uses the plan's day for that meeting. Minutes
are the doc's column for the block on Schedule A or B; any other day fits
the A column to the period. Made by the nightly rollout for the next school
day (courses with it on) and by **Today's agenda** in 📅 Lessons, which
opens the deck at that day's slide (either course's button makes the same
day's slide); remaking a day replaces its slide in place. The `AgendaDecks`
tab records each day (`all`, date, deck, slide);
decks made before 2026-11-19, one a day, are left where they are.
`node tools/cas-ccps/render-agenda-slide.js <date> <lesson key>=<periods> [<lesson key>=<periods>]`
draws the slide as a PNG without Google (the same layout data), and lists
any box whose text would spill. Needs the presentations scope in the
Central Ledger and Teacher Dashboard.

## Announcements from email (`60c`, 2026-12-05)

Announcements and altered bell days mostly arrive by email, so the Family
Mail Sentinel's project (which already holds the Gmail scope) reads the mail
the teacher labels **Agenda** (the label is `AGENDA_MAIL_LABEL`), every hour
(`installAgendaMailTrigger()`). Canvas itself can't be read without a
developer key from its admin.

**The filter** (backtested against the fall's mail, 2026-12-05): the bell
days come in the principal's weekly staff email, whose "Week at A Glance"
names each day's bell. It caught all three schedule changes since October;
the faculty list's other mail is mostly staff business, and a broad filter
would have posted a subject with a student's name in it. So the filter is
narrow: from the principal, subject `"STAFF Highlights" OR TODAY`, applying
**Agenda**. Other announcements the teacher labels by hand. Canvas's
notification emails and the counselors' schedule-change emails carry
students' names: never filter them in.

- **Each message is read once** and labelled `Agenda/Read`.
- **Its subject is posted** to `AgendaAnnouncements` for every course, with
  no review (the operator's choice): on the day it names ("Thursday",
  "12/10", "Dec 10", "tomorrow") and the school day before, or else on the
  next two school days (from the next school day when it came after 3 p.m.).
  The row's `source` column keeps a message from posting twice; edit or
  delete the row as any other.
- **An altered bell day** (a 2-hour delay, an early dismissal, an activity
  schedule) on a named day becomes a `ScheduleProposals` row. Tick its
  `approve` box and the next run adds the day to `SCHEDULE_DAYS`, which the
  slide's bell schedule, the lesson doc and the itinerary's minutes follow;
  the row then says APPLIED. Nothing changes until it is ticked.
- **A weekly digest** (a body with a "Week at A Glance" section) is never
  posted. Each of its day lines whose bell differs from the calendar's
  ("Thursday: A Bell" on a B day, "Friday: Early Release @ Noon") is
  proposed. A subject that is only a day ("TODAY") isn't posted either; its
  body can propose that day ("Activity Bell Schedule"). No proposal is made
  for a day already on that bell.
- **Data boundary:** only labelled mail is read; only the subject is
  posted, so a subject with a student's name would show on the slide. The
  body is read for a date and a bell change and never stored. Logs carry
  counts only.

The prose above also changed on 2026-12-05: each block's minutes carry
"min", the warm-up shows 💻 (it is answered on the Student Dashboard), and
the Checkout Slip is no longer in the plan.

