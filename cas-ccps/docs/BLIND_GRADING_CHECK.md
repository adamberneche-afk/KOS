# The blind grading check

> **Status: draft (2026-12-26; pilot register item B6; sprint 10.5).** The operator settled the scores in "What the result means" on 2026-12-26 and the number in the language check on 2026-12-28, both before any result. The rest of the page hasn't been reviewed.

Once each marking period, the teacher marks 20 pieces of student work before the AI has read them. Then the two sets of marks are compared.

CAS already checks every day that the AI agrees with itself (`39e_ConsistencyProbe.js`). Nothing checks that it agrees with a teacher. An AI can be steady and still be too easy, or too strict.

## Why the marking is blind

A teacher who sees "Passed" first tends to look for reasons to agree. So the AI is paused while the teacher marks. The students' work waits, nothing is lost, and there is no AI result to see. This uses the pause switch CAS already has, so nothing new has to be installed.

## Before the first round

- [ ] Reread "What the result means" and the language check. Both are settled. Don't change them after seeing a result.
- [ ] Pick a school day when students will turn in new writing. The pause covers every course, so choose a day when a few hours' wait for feedback is fine.
- [ ] If an update to the grading instructions is waiting, install it first. Otherwise the round measures instructions that are about to change.
- [ ] Print the mark sheet at the end of this page.

## The day

1. **Pause feedback before class.** In the Central Ledger's `_CONFIG` tab, set `FLOW_2_PAUSED` to `all`. The Teacher Dashboard then says "Paused on purpose", and a student who submits sees "AI feedback is paused; your teacher will look at your work."
2. **Choose the work before opening any of it.** On the Teacher Dashboard, use rows marked "Not checked yet" that have a "submitted" time. Take 10 from each course, one per student. If there are more than 10, go down the list and take every second or third.
   - Skip work that was checked before: its old feedback is in the document.
   - Skip Part 2 and later of a lesson: the AI also reads the earlier parts.
3. **Mark each piece on the mark sheet.** Use the list in the document under "What your work needs to show". Don't type in the documents.
   - **Required goal:** Shown, Partly shown or Not shown yet.
   - **Anything else not shown yet?** Yes or no. This covers the other goals, any terms the assignment says to use, specific examples, and finishing every part of the task.
   - **Your result:** Passed if the required goal is Shown and the next answer is No. Otherwise Revise. This is the rule the AI is given.
4. **Write five comments.** For pieces 1, 5, 9, 13 and 17, write the comment you would normally leave a student, and time those five separately. Marking alone leaves out most of the work the AI takes on. The comments are yours to use or throw away.
5. **Turn feedback back on.** Clear the `FLOW_2_PAUSED` cell. The waiting work goes to the AI, and students get their feedback as usual.

If one day doesn't bring 20 pieces, do another. Write down when you start and stop marking, and when you start and stop the comments. Both times go into the sum in `PLAN_2027-01.md`, "When to cut back".

## The comparison

Once the feedback is back, open each document's "CAS feedback (AI)" comment. Copy the AI's result and its mark for the required goal onto the sheet (MET is Shown, PARTIALLY MET is Partly shown, NOT MET is Not shown yet). Then count:

| Count | What it tells you |
|---|---|
| Same result | How often the AI and the teacher agree |
| AI said Passed, you said Revise | The AI is too easy: a student is told weak work is fine, and it counts toward a suggested rating |
| AI said Revise, you said Passed | The AI is too strict: a student is sent back to redo good work |
| Same mark on the required goal | Whether they agree for the same reason |

Reread each piece where the results differ. Write one line on why, with no names. If the AI was wrong, fix it with **Change result** on the Teacher Dashboard and tell the student. If you were wrong, still count it as a difference.

## What the result means

| Same result, of 20 | What to do |
|---|---|
| 16 or more | Carry on. This is the same 80% bar the daily check uses |
| 13 to 15 | Look for one cause in the differences, fix it, and mark another 20 within two weeks |
| 12 or fewer | Read every new AI result yourself, and confirm no suggested rating that rests on one, until a new 20 reaches 16 |

A second teacher starts using CAS only after a round reaches 16.

At any score, if four or more differences all go the same way, look for the cause: the instructions may be too easy or too strict.

## The language check, on the same day

The daily check also gives the AI the same answers rewritten in dialect, in a second-language writer's English, and shorter. CAS measures the difference but doesn't warn anyone about it yet, so read it once a round: run `reportFlow2Consistency()` in the Central Ledger's script editor.

Each rewritten version has 12 marks to compare. If one version has at least 3 more marks lower than higher, treat it as a problem. Read those answers and their feedback before the next round.

## What gets recorded

Counts only, in this table. The mark sheet has students' names on it: keep it with your own school records and shred it once the counts are written down.

| Round | Finish by | Pieces | Same result | AI too easy | AI too strict | Same mark on the required goal | Language versions marked lower | What changed after |
|---|---|---:|---:|---:|---:|---:|---|---|
| Marking period 2 | January 22, 2027 | | | | | | | |
| Marking period 3 | March 25, 2027 | | | | | | | |
| Marking period 4 | June 4, 2027 | | | | | | | |

| Round | Minutes to mark the 20 | Minutes to write the five comments |
|---|---:|---:|
| Marking period 2 | | |
| Marking period 3 | | |
| Marking period 4 | | |

## What it can't show

- **Small differences.** Twenty pieces find a big problem, not a small one. If 16 of 20 match, the true rate could be anywhere from about 58% to 92%. Three rounds of 20 at the same rate narrow that to about 68% to 88%. Add rounds together only if the grading instructions didn't change between them.
- **Every kind of work.** The pieces come from a day or two, not the whole marking period.
- **Who is right.** One teacher's marks are not the truth. A second teacher marking the same pieces would show how far two teachers differ. The division decides who else may read student work.
- **A fully blind reading.** The AI's result is hidden, but the student's name is not.
- **Fairness.** Twenty pieces are too few to compare groups of students, so the record doesn't try.

## Mark sheet

Round: ____________  Date: ____________  Marking started: ________  Stopped: ________

Comments on 1, 5, 9, 13 and 17 started: ________  Stopped: ________

| # | Student and assignment | Required goal | Anything else not shown yet? | Your result | AI: required goal | AI: result | Same result? |
|---:|---|---|---|---|---|---|---|
| 1 | | | | | | | |
| 2 | | | | | | | |
| 3 | | | | | | | |
| 4 | | | | | | | |
| 5 | | | | | | | |
| 6 | | | | | | | |
| 7 | | | | | | | |
| 8 | | | | | | | |
| 9 | | | | | | | |
| 10 | | | | | | | |
| 11 | | | | | | | |
| 12 | | | | | | | |
| 13 | | | | | | | |
| 14 | | | | | | | |
| 15 | | | | | | | |
| 16 | | | | | | | |
| 17 | | | | | | | |
| 18 | | | | | | | |
| 19 | | | | | | | |
| 20 | | | | | | | |
