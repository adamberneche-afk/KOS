# Technical Design: The State Page

> **Status: Q5 built 2026-12-13, narrowed** (see "Q5 as built"): four sections, no date-dependent part. The `--waiting` option, `meta/state-runs.json` and `check-all.js --record` were not built and do not exist; the reasons are in "Q5 as built".

> **Filed 2026-12-09** for [`SPRINTS_2027-03.md`](../../archive/2026-27-Q2/meta/SPRINTS_2027-03.md) (item Q5). Depends on the operator queue (Q1). Re-verify file references at pickup.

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

## Q5 as built (2026-12-13)

Measured against the sources first, as the review asked. Four of the seven sections were built; each comes from a structured source, and a missing heading or column gives "source not found".

- **Built:**
  - *Where to start*: the newest handoff, the plans and the sprint plans, by the dates in their names (`datedFiles`, notebook-context).
  - *Waiting on the operator*: the open rows of `OPERATOR_QUEUE.json`, counted by kind and by what they wait on, with the `decide` rows named. No due or overdue status: that depends on the date.
  - *The pilot's documents*: the register's State column, counted by the register's own status words. A state outside them is named (today A8, "Written", and C3, "In the data map; unconfirmed"), not counted as done.
  - *Near their limits*: how many files, literals and READMEs `size-budgets.json` holds, and the unlisted ones within 5% of a budget, named without their sizes so a one-line edit doesn't make the page stale.
- **Not built, and why:**
  - *The sprint in progress* and *due and overdue*: they depend on today's date (the review).
  - *Decisions waiting* from the sprint files, and `--waiting`: there are no "Decisions waiting" tables. `SPRINTS_2027-01.md` has one such section, a bullet list mixing decided and open items, and the handoff's list was typed by hand. **Instead (the operator, 12-13: "put in decisions"):** the handoff's eleven decisions became `decide` rows in the queue, three of them `"hold": true` (D10, packaging step 4, the history rewrite). `tools/operator-queue/build.js` writes the handoff's "Decisions waiting on the operator" from those rows, between its own BEGIN and END lines, and the page names the same rows, so the two can't disagree.
  - Open sprint items were also left out: the sprint tables don't record status consistently (3.1's "Done" is in its Scope text, Q-rows' in the Item, many built items have no mark).
  - *Notebooks*: the outputs are gitignored, so the repo can't say whether they are current, and their fingerprints change with every PR.
  - *Last full run* (`state-runs.json`, `check-all.js --record`): a file written by each run churns and conflicts (the review).
- `--check` runs in `tests/tools/state-page.test.js`, like the other generators' checks. gas-lint's file collection for the size budgets became `sizeBudgetFiles()`, which the page reuses.

## Not in this design

- Live numbers from the running system.
- A page for LeaderHub or the RTP.
- Any web-served version; the page is a Markdown file.
