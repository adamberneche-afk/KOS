# CAS — Process History

This is the reconciliation/build-session narration split out of
`README.md` (external product review, Finding 10 / "structural" tier —
the review correctly flagged this style of process narration as decaying
fastest and mattering least to a new reader; the review's own high praise
for this repo's code comments is unaffected — those are untouched, still
living in the source files they've always been in). If you're trying to
understand what this system currently does or how to set it up, you want
`README.md`, not this file. Come here when you need to know *why* something
is the way it is, or what a past session already checked and fixed so a
future one doesn't re-derive it from scratch.

`README.md`'s own "Known gaps" section stays in `README.md`, not here,
even though it also contains resolution write-ups for closed items — that
section is a live, cross-referenced reference list explicitly kept "so a
future session doesn't re-derive them," not decaying narration; moving it
here would break its own internal "see resolution N above" pointers for no
real benefit.

---

<!-- archive:pointer (tools/archive/file.js writes this) -->
**Entries before 2026-12-28** are archived word for word by school quarter: [2026-27, 1st quarter](../archive/2026-27-Q1/cas-ccps/HISTORY.md), [2026-27, 2nd quarter](../archive/2026-27-Q2/cas-ccps/HISTORY.md).
This file holds the current plan of record's era; `node tools/archive/search.js --entries`
searches the archived ones entry by entry.
<!-- /archive:pointer -->

### A file found by name is always the account's own (2026-12-30)

The CAS signal (34b), when its Doc is gone, takes the newest Doc of that name,
and the course builder (51c) looks for an export outside the teacher folder; a
search by name in Drive also finds what other people have shared. Both now take
only a file the script's account owns. An export someone shared has to be copied
first, and the message says so. The FERPA repair (50) and health check (10)
still search everything on purpose: they look for what is over-shared.

### The system-text screen reads the rest of Unicode's look-alikes (2026-12-30)

The screen (`00f`) caught Cyrillic, Greek and small-capital spellings of a
system token, and the 12-28 sweep of the repos found three more alphabets and
two kinds of invisible character it let through. Measured against Unicode's
own list of look-alikes, the gap was wider, so the letter table now holds every
one on it that a token's letters need and that is one character wide in Apps
Script. Every character Unicode says to ignore in display is dropped before the
match. A token written only in tag characters, an invisible copy of plain
letters, is read as well. 1, | and 0 count as the I, L or O they stand for.

Rarer look-alikes outside that range (old scripts such as Deseret) still pass.
Ordinary writing in those alphabets, flags and emoji come back as written.

### The CAS signal says the safety alert's last send (2026-12-28)

The operator asked whether the RTP's startup would show the overnight email's
"Safety alert" line. It wouldn't: only the email added it (34c), after the
night's result was made. So an alert that failed, or a Sentinel that had
stopped, was a problem in the email while `KOS_CAS_SIGNAL` said all clear, and
the RTP reads that line out word for word.

`withSafetyAlert_` (34c) now adds it to the result that the email, the signal
and the two daily notices share, with Module 2 off or the rest of the check
failing too. A healthy line follows the all-clear on its own line, so the RTP's
instructions didn't have to change. An email address in a send error is now
taken out with the web addresses (60d), because the signal is read outside CAS.

### Names stay out of what the AI steps read (2026-12-28)

The division's list of approved AI tools says no name, employee number or
student number goes into one. Two pieces follow that rule. `40b` takes names,
email addresses, phone numbers and student numbers out of a student's words
before Flows 2, 3, 4 and 6 get them. It works from the Ledger's names, matched
with 00s's folding, and leaves a tag that says what was there, so no prompt had
to change and the grader's version didn't move.

`37d` writes the Doc Flow 2 reads: a copy of the response with a fixed title and
no header, so nothing about the Doc names the student. A new last column,
`WorkDocID`, keeps the student's own Doc for the feedback, the quote check and the
held-feedback panel. Studio's flow is unchanged: same column, same markers.

A name that is also a coursework word was the hard part: a student named Price
must not cost anyone the four Ps. Those words go only beside the rest of the
name, or after words like "my name is". Both fail closed: no names to check
against, or no copy, and nothing is sent. `AI_NAME_FILTER` = `off` is the way
back without a push.

### The steps after a push run by themselves in the operator's copy (2026-12-28)

Nineteen queue rows waited for the next push, most of them a function to run and
a log to read. A teacher's install already did its own steps after an update
(`35d`); the same engine now runs `35e`'s list in the operator's copy, going by
the pushed commit, since no release is built in. The day's steps come first,
with one email. Two repairs of stored data (competency IDs, names in old warm-up
rows) wait for 1:00 to 2:50 a.m.: a dashboard writes a rating by row number, so
no row may move while anyone rates. Each counts first, and a count that fails
stops the repair. Both, and the count of late zeros, run once ever; take their
steps out once they have.

`afterPushLine_` ("No afterPush() since the push: run it") is gone: the notice now
says what is stuck, and asks a check that needed attention again each morning.
The reports that need a school day behind them run after the 3:45 notice
(`86b`), which has a trigger already and knows school days. The Family Mail
Sentinel deletes its two old phone settings and sends one TEST alert itself; it
waits behind a real alert, whose result the overnight email has to say first.

### A count of the warm-ups sent late and scored 0 (2026-12-28)

Before 41g ended a warm-up at the close of its lesson day, some reached
students a day or more late, and the nightly run scored the unanswered ones 0.
`reportLateWarmUpZeros()` (`41h`) counts them by marking period and course and
runs the points tally twice, as it is and with full marks on those, to say how
many students are under the goal and how far that would take them. It was a
snippet to paste; the operator pastes no code. Counts and dates only, and it
changes nothing. One-off: the file goes once the zeros are dealt with.


### The November plan's design papers are archived (2026-12-28)

Comments and docs that cite the November plan, the December and January
sprints, the turn-in code plan or a built item's design now point into
`archive/2026-27-Q2/meta/`. No code changed. The research PRD is closed: two
of its ideas, shorter warm-up minimums for a student whose plan allows them
and spaced review, are in `meta/BACKLOG.md`.
