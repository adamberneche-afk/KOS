# Build your course in CAS

For a teacher whose CAS is installed: how to take a course from its
competencies to lessons your students get, all from the Teacher Dashboard's
📅 Lessons panel, with no step in this repo. Each step names the button that
does it. The install itself is [`SETUP_GUIDE.md`](SETUP_GUIDE.md). Lessons
are built in your install by default; the nightly rollout and the Friday
Canvas cartridge are switches in ⚙ Settings (**Nightly lesson rollout**,
**Canvas cartridge on Fridays**), each off until you turn it on for a
course.

The steps, in order:

1. Start the course (once per course)
2. See where your lessons are: the lesson map
3. Set up your designer (once)
4. Design a lesson, from wherever it starts
5. Paste it in, check it, submit it, accept it
6. Schedule it
7. Roll it out: student docs and Canvas
8. Try it as a student

What isn't covered yet is at the end.

---

## 1. Start the course

CAS needs your course's VDOE tasks (its competencies) before anything else.
They come from the course's export in the CTE Resource Center.

1. Download the course's export (a `.imscc` file).
2. In the 📅 Lessons panel, below the schedule, open **Start a course** and
   fill in:
   - **Course code**: the course number, like `8120`.
   - **Word**: the word your class names (Canvas sections and Classroom
     classes) use for the course, like `Finance`.
   - **Title**: the course's name.
   - **Export**: the `.imscc` file.
3. **Preview** reads the export and says how many competencies it found, in
   how many duty areas, which are optional, and which have no skill
   questions. It writes nothing.
4. **Start the course** writes them into CAS, and the course is listed in
   the panel with **+ New lesson**.

A course already built into CAS (8110, 8175 and 8177, in
`cas-ccps/data/courses/courses.json`) is refused: its data comes with the code. Starting a course you
started before, from a newer export, replaces its competencies.

## 2. See where your lessons are

In the 📅 Lessons panel, each course's **Lesson map** lists every lesson of
the course, wherever it started: a lesson CAS already has, a draft you're
writing, or an assignment already in your Canvas course. Each lesson goes
through the same stages, and the map shows each one filled or blank:

| Stage | Filled when |
|---|---|
| Text | it has a title, objective, warm-up anchor, vocabulary and student task |
| Competencies | its VDOE tasks have tiers: one primary, one or two secondary, the rest tertiary |
| In CAS | it's live, or a draft's status (DRAFT, SUBMITTED, PROPOSED, ACCEPTED, RETURNED) |
| Scheduled | it has a start date, or is held |
| Canvas | your course's newest gradebook export has its assignment |

**Next step** says where to fill the first blank. Below the lessons are the
Canvas assignments no lesson matches and the course's tasks no lesson lists
yet.

The map is built when you open it, so a draft you just saved or a date you
just set is in it. The Canvas column is the exception: it comes from the
nightly rollout, which reads your gradebook exports, and the map says when
that last ran.

When a lesson's title matches more than one assignment in your Canvas
course, the Canvas column says "can't tell" and shows a **Pair with this**
button for each, with its Canvas ID (two with one title happen when a
cartridge is imported twice). Choose the right one: CAS keeps that pair by
its Canvas ID from then on, even if you rename the assignment in Canvas.

## 3. Set up your designer

The designer is a thinking partner in your own Claude or Gemini account. It
designs one lesson with you and ends with a lesson block to paste into CAS.
Set it up once, as a Claude Project or as a Gemini skill:
[`lesson-designer/README.md`](../lesson-designer/README.md).

It needs your course's competencies. In the Teacher Dashboard's 📅 Lessons
panel, open any lesson of the course (or **+ New lesson**), open **Paste
from your designer**, and choose **Download <course>'s competencies for your
designer**. Add the file to your Claude Project's files, or attach it in
your Gemini chat each time. Download it again after the course's
competencies change.

## 4. Design a lesson, from wherever it starts

A lesson can start in three places:

- **From the competencies.** Tell the designer what the lesson is about;
  it works through the course's tasks with you.
- **From something you already teach.** Paste the lesson's text (a doc,
  slide text, a Canvas description) into the chat. The designer fills the
  block from it, and asks about each part your material doesn't cover:
  that part comes as `Label: ? question`.
- **From your Canvas course.** In Canvas: Settings, Export Course Content,
  Course, Select specific content, the assignments. In the Lessons panel,
  **+ New lesson**, **Paste from your designer**, choose the `.imscc` file,
  then **Preview the drafts**. **Make the drafts** writes one draft per
  assignment, with its title and its description as the student task;
  each one is in the **Lesson drafts** list. Give each to your designer to
  fill the rest. Quizzes, discussions, assignments that are already a
  lesson or a draft, and any holding an email address are left out, and
  the preview says why.

The designer never sees your students: give it lesson material only, never
a student's name or work.

## 5. Paste it in, check it, submit it, accept it

1. In the Lessons panel, open the draft (**Open**) or start one
   (**+ New lesson**), open **Paste from your designer**, paste the whole
   block (from `=== CAS LESSON ===` to `=== END CAS LESSON ===`) and choose
   **Fill the form**. Nothing is saved yet.
2. Read each field. A part the designer left as a question is blank, and
   the message after **Fill the form** names it with its question ("Left
   blank for you: …"); fill it in.
3. **Save draft.** Until the lesson is complete, **Before it can be
   submitted:** lists what's missing: a required field, or tiers that break
   the rules (one primary and one or two secondaries, each a task of this
   course).
4. **Submit for import.** CAS builds the lesson with the same rules as
   its built-in lessons, and the draft comes back PROPOSED: the student
   task as students will see it, with its "What your work needs to show"
   list, and what the checker will grade.
5. **Accept the proposal**, and the lesson is live in your install, and
   listed in the schedule with no date yet. Or **Return with my note** to
   change it and submit it again.

To change a lesson you already have, choose **Edit** on it in the schedule
and go through the same steps.

## 6. Schedule it

In the Lessons panel's **Lesson schedule**, each lesson has a start date; a
lesson runs until the next one starts.

- Type a lesson's date, or turn on **Use pacing**: each lesson then starts
  when the one before it ends (by its school days, skipping days off), so
  moving one date moves the undated lessons after it.
- **Course starts** with **Re-date the course from this** dates the whole
  course from its first day.
- **Hold** keeps a lesson out of the rollout: no student docs, lesson doc
  or agenda slide.

## 7. Roll it out

Turn on **Nightly lesson rollout** for the course in ⚙ Settings. Each
lesson's student docs are then made two days before it starts and shared
the night before. The schedule's **Last rollout** column says what each
night's run did for each lesson.

For Canvas, turn on **Canvas cartridge on Fridays** for the course in
⚙ Settings. Every Friday night CAS then puts one cartridge per course in
your teacher folder in Drive, holding the coming lessons' assignments with
due dates.
Import it in Canvas: Settings, Import Course Content, Common Cartridge 1.x
Package. A lesson already in Canvas is left out, so nothing is doubled; its
due date is listed for you to set by hand.

## 8. Try it as a student

Before the first class, use a test student account
([`SETUP_GUIDE.md`](SETUP_GUIDE.md), step 10, which also keeps its work out of
your class numbers): open the lesson on the Student
Dashboard, write an answer in its doc, submit it, and read the feedback.

---

## Not covered yet

- **Sharing lessons with other teachers.** Your lessons stay in your own
  Ledger. Sharing waits on knowing who holds the rights to the lessons a
  teacher writes.
- **A lesson in parts, and a student task left to a brief.** These still go
  through the repo import (`LESSON_IMPORT_PROCEDURE.md`), which only the
  operator runs.
- **A started course's pacing guide and warm-up plan, and competencies
  rated outside lessons** (DECA, work-based learning) stay with the courses
  built into CAS ([`ADD_A_COURSE.md`](ADD_A_COURSE.md)).
