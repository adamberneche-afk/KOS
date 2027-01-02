# KOS history

<!-- archive:pointer (tools/archive/file.js writes this) -->
**Entries before 2026-12-28** are archived word for word by school quarter: [2026-27, 1st quarter](../archive/2026-27-Q1/kos-personal/HISTORY.md), [2026-27, 2nd quarter](../archive/2026-27-Q2/kos-personal/HISTORY.md).
This file holds the current plan of record's era; `node tools/archive/search.js --entries`
searches the archived ones entry by entry.
<!-- /archive:pointer -->

### An ordinary file named "KOS …" stays where it is (2027-01-02)

The Semantic Sweeper took any loose file at the top of My Drive whose name
started with "KOS " or "CE ", stamped its name and moved it to Raw Exhaust. Those
two are catch-alls and also ordinary first words, so they now need the colon
SMP-001 asks for. A full `CE-` tag is filed as before. Both sweeps have their
first tests (`tests/kos-personal/semantic-sweeper.test.js`), and their two
entries leave the coverage allowlist. It is the first step of the filing map
(D39 in the plan).

### A file found by name is always the account's own (2026-12-30)

A search of all of Drive by name also returns what other people have shared, so
a same-named file from someone else could have been mailed as the weekly review,
linked as the index, or cleared for the onboarding answers. Every such search
now goes through `ownDriveItemsNamed_` (1), or asks for `'me' in owners` itself:
the weekly review (26, 38), the stored-ID fallback (`_findSystemAssetByName_`),
`CORE_THESIS`, the RTP manual, the licence report's folder and the source docs a
deploy copies. Looking inside a known folder is unchanged. The operator's Drive
held no such file from anyone else when this was checked.
`tests/tools/own-files-by-name.test.js` holds all three systems to it.

### The run results Doc is always the account's own (2026-12-30)

The run record (`shared/run-record/`, in all three systems) found its folder
and the month's Doc by name, and a search by name in Drive also finds what
other people have shared. It now takes only a folder and a Doc the script's
account owns and that aren't in the trash, and makes them when there are none
(the 12-28 sweep of the repos). The roster import (52) reads the gradebook
exports the same way when the Ledger has no `TEACHER_FOLDER_ID`; a test now
holds it to that.

### The primer names the batch of steps the operator is on (2026-12-28)

The queue line ended in a count of undated steps, 39 of them, which said nothing
about what to do next. Each open step is now in a batch, the steps of one
sitting or one place, and the line names the first batch with an open step and
its steps. Overdue and due-today steps are still named, whatever their batch.
`meta/QUEUE.md` is the same thing in full, for reading on GitHub.

### The Registrar's bounce reasons are recorded every Monday (2026-12-28)

`sendWeeklyReview()` runs `reportBounceReasons()` first, so nobody has to
remember it; its lines go to the run results Doc. A failure there doesn't stop
the mail.

### The RTP moves to its notebook; the older steps are closed (2026-12-28)

The operator is moving the RTP to the NotebookLM notebook (D33,
`meta/PLAN_2027-01.md`), so re-pasting the Claude Project and setting up the
Gemini skills are closed without being done. The Project is disconnected once
the notebook works. The notebook's setup now also lists `KOS_CAS_SIGNAL` and
`KOS_CODE_REPLY`: `start` reads both, and the README named six live Docs
without them. The vocabulary's pending claim about amending SMP-004 is
dropped (the operator); the rule itself, that only the operator pushes, stays.
