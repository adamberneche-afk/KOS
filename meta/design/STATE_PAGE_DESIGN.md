# Technical Design: The State Page

> **Status: planned.** Each new function, file and tool this document names as new does not exist yet; it is a proposal until its item is built, and the item's PR removes it from this note.

> **Filed 2026-12-09** for [`SPRINTS_2027-03.md`](../SPRINTS_2027-03.md) (item Q5). Depends on the operator queue (Q1). Re-verify file references at pickup.

> **Reviewed 2026-12-12 against the code** (four reviewers, the operator's request). Verdict: **deferred until Q1 exists.** A checked-in page that depends on today's date (the sprint in progress, overdue items) goes stale with nothing changed, so its `--check` would fail CI by the calendar, and `state-runs.json` written on every check run churns and conflicts. When Q1 exists, generate only the date-free part (what waits on whom, from the sprint tables); the dated view stays with the daily primer and `KOS_WEEKLY_REVIEW`, which already report it.

The repo has about 663,000 words of Markdown beside about 1.27 million words of code, and the newest handoff covers 25 PRs and a dozen operator steps. The checks keep each document accurate, but nothing shows the whole. One instance of the drift this causes: the Dec 6 handoff listed 7.2's student line under *Decisions waiting* while its *Decided 12-07* section had already settled it.

## Principles that shape the page

- **Generated, not written.** The page is a function of files in the repo. An edit that makes it stale fails a check; a hand edit of the page is overwritten.
- **Facts from files, facts from runs.** What the repo's files can say deterministically is generated and checked. What needs a run (a test count, a check result) comes from a small record that a full check run writes. What lives only in the running system (Flow 3's weekly set-aside rate) is **not** on the page; the page links the latest handoff and shows its date.
- **Counts, not content.** Nothing on the page can carry student data.
- **One screen.** The page is short on purpose; it points to the documents and does not copy them.

## Q5

**Problem.** A reader, including a division reviewer, cannot see the system in an hour, and the handoff's *waiting* list is typed by hand.

**Design.**

- `tools/state-page/build.js` writes `meta/STATE.md`; `--check` fails when it is stale; `--waiting` prints the *Decisions waiting* block that a handoff pastes in.
- Sections, each from a named source:
  1. **Where things stand**: the newest handoff's name and date, and the sprint now in progress (the sprint whose dates contain today's date in `SPRINTS_*.md` headings).
  2. **Due and overdue**: from `meta/OPERATOR_QUEUE.json` (Q1).
  3. **Decisions waiting**: from the *Decisions waiting* tables in the sprint files.
  4. **The pilot's documents**: counts by state (ready, draft, to write, waiting on the division) from the tables in `PILOT_DOCUMENT_REGISTER.md`.
  5. **Notebooks**: whether the code and context sources are current (the builders' `--check`), with the fingerprint of each index.
  6. **Near their limits**: files within 5% of a gas-lint size budget, and sources over 80% of the Docs cap.
  7. **Last full run**: the date, the tests passed and the checks passed, from `meta/state-runs.json`.
- `tools/check-all.js` writes `meta/state-runs.json` only on a full, successful run (a new `--record` option), so a failed run cannot make the page say "passing".
- The sections parse tables by their headings. A heading that is renamed makes the section say "source not found: <heading>", never silently empty.

**Acceptance.**

- On the real repo, the page builds, has every section, and is under 120 lines.
- A fixture with a changed queue row, decision row or register state makes `--check` fail until the page is regenerated.
- A renamed heading yields the named "source not found" line.
- A failed check run leaves `state-runs.json` as it was.
- `student-data-scan` is clean on the page.
- `--waiting` output has the same rows as the sprint tables.

## Not in this design

- Live numbers from the running system.
- A page for LeaderHub or the RTP.
- Any web-served version; the page is a Markdown file.
