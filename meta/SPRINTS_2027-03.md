# Sprints, December to March: the quality-of-life lane

> **Status (2026-12-20):** Q1–Q5, Q7, Q9, Q10 and Q12 are built; Q6 and Q8 are rejected; Q11 is the operator's run (`check-in-a-clone`). Each row says what was built and where.

> **Reviewed against the code 2026-12-12** (the operator's request; each design carries its own note). **Kept, with changes:** Q1 (a table in the repo, no Ledger twin), Q2 (exclude generated data first; no 900k cap), Q3 (report-only before it gates), Q4 (keep or state the 10-26 plan), Q9 (a wrapper over `showSetupStatus()`, read-only), Q11. **Replaced:** Q7, by a line in the overnight email on the safety push's last send (the scheduled notices already moved to email). **Deferred:** Q5, until Q1. **Rejected:** Q6 and Q10 (they copy `importCourseData`/`checkCourseData` and `SOL_ALIGNMENT.md`; an "add a course" runbook instead) and Q8 (a heartbeat test would fail CI by the calendar).

Laid out 2026-12-09 from the list of quality-of-life improvements the
operator asked to have written up. It is a **lane that runs beside**
[`SPRINTS_2027-01.md`](./SPRINTS_2027-01.md) and
[`SPRINTS_2027-02.md`](./SPRINTS_2027-02.md), not a replacement for them: the
sprint numbers are the same sprints, and every item here is capped so that it
saves the operator more time than it costs.

The aim is fewer things to remember and less waiting. Each item either turns
something the operator has to recall into something that is told to them, or
turns minutes of waiting into seconds, or stops a document from going stale
on its own.

Rules for every item are the ones in `SPRINTS_2027-01.md`: one PR each, on the
session's branch, merged on the operator's "merge"; `npm run check` green; a
file at its size budget takes new code in a new file; FERPA: made-up names
only in tests; a public statement about CAS is made only when its proof
exists. An item that touches what a student sees, or what is stored about a
student, is a proposal until the operator says "build". None of the items
below does either.

**Operator load.** The lane's cap is about 2 hours of the operator's time in
any sprint, taken from the sprint's 14 hours; the lane's builds are Claude
Code's. Where an item has an operator step, it is named in the Needs column.

**The documents.** Each work package has a design and a test plan, in the
shape `meta/design/` already uses (principles, then per item: problem,
design, acceptance). They are filed with this plan and are the first thing to
read before an item is picked up. Their file and line references must be
re-verified at pickup, as the older designs say.

| Package | Items | Design | Test plan |
|---|---|---|---|
| The operator's loop | Q1, Q7, Q9 | [`OPERATOR_LOOP_DESIGN.md`](./design/OPERATOR_LOOP_DESIGN.md) | [`OPERATOR_LOOP_TESTS.md`](./design/OPERATOR_LOOP_TESTS.md) |
| The notebook pipeline | Q2, Q4, Q12 | [`NOTEBOOK_PIPELINE_DESIGN.md`](./design/NOTEBOOK_PIPELINE_DESIGN.md) | [`NOTEBOOK_PIPELINE_TESTS.md`](./design/NOTEBOOK_PIPELINE_TESTS.md) |
| Fast feedback | Q3, Q8 | [`FAST_FEEDBACK_DESIGN.md`](./design/FAST_FEEDBACK_DESIGN.md) | [`FAST_FEEDBACK_TESTS.md`](./design/FAST_FEEDBACK_TESTS.md) |
| The state page | Q5 | [`STATE_PAGE_DESIGN.md`](./design/STATE_PAGE_DESIGN.md) | [`STATE_PAGE_TESTS.md`](./design/STATE_PAGE_TESTS.md) |
| The course loader | Q6 (the readiness report), Q10 | [`COURSE_LOADER_DESIGN.md`](./design/COURSE_LOADER_DESIGN.md) | [`COURSE_LOADER_TESTS.md`](./design/COURSE_LOADER_TESTS.md) |

## The items

Numbered Q1 to Q10 so that they cannot be mistaken for the main plan's items.
"From" names the improvement in the operator's list.

| # | Item | From | What it removes | Package |
|---|---|---|---|---|
| Q1 | **The operator's queue as data** (built 2026-12-12: the handoff's table and a primer line; no `showOperatorQueue()`) | 1 | Recalling a 12-step prose list and its dated steps | Operator loop |
| Q2 | **A size-based split for the code notebook** (built 2026-12-13, #738) | 2 | Nine code sources too large for a Doc | Notebook pipeline |
| Q3 | **A changed-files test runner** (built 2026-12-13, #741) | 3 | A 4-minute run for a one-file change | Fast feedback |
| Q4 | **The context builder picks the newest handoff and sprints** (built 2026-12-12) | 4 | Editing the builder for every new handoff | Notebook pipeline |
| Q5 | **A generated state page (date-free parts only)** (built 2026-12-13, #743, narrowed) | 5 | A handoff's "waiting" list that can contradict the plan | State page |
| Q6 | **Rejected: a course readiness report (copies `checkCourseData`)** | 9 | Checking a loaded course by hand | Course loader |
| Q7 | **Replaced: the safety alert's last send in the overnight email** (built 2026-12-13, #742; email only since #792) | 7 | A safety alert that can fail unseen (the push's HTTP 429 on 12-07, before the alert became email only) | Operator loop |
| Q8 | **Rejected: the decision log, compacted** | 8 | 153 of 154 entries saying the same thing | Fast feedback |
| Q9 | **`afterPush()`: one verdict after a push** (built 2026-12-13, #740) | 1 | Running the post-push checks in the right order | Operator loop |
| Q12 | **The notebooks refresh with the push, no upkeep** (built 2026-12-20: the push writes the Docs; the operator's word, 12-20) | 12-12 | A refresh by hand (build, wait for the upload, `publishAll()`) that is skipped and leaves the notebook quietly stale | Notebook pipeline |
| Q10 | **Rejected: a course loader (copies `importCourseData`); an "add a course" runbook instead** (written 2026-12-13, #739) | 9 | Loading a course by hand | Course loader |
| Q11 | **The two skipped checks, run in a clone** | 6 | Two checks that never run on the zip | None; an operator step |

## Schedule

Sprint dates are the ones in the two main plans. Where a sprint is not in
this table the lane has no item in it.

### Sprint 5 (Dec 7–18): small and mostly no-regret

| # | Item | Scope | Needs |
|---|---|---|---|
| Q4 | **Newest handoff, automatically: built 2026-12-12** | `tools/notebook-context/build.js` picks the newest `HANDOFF_*.md`, `PLAN_*.md` and `SPRINTS_*.md` by name instead of a fixed list; a test fails if none exists. The README's stale mention of the Nov 19 handoff goes | Approved 12-12 |
| Q11 | **Run the skipped checks in a clone** | In a git clone, `npm run check`; record that all 10 steps pass on the same commit | The operator, 10 minutes |
| Spike | **Replaced by Q12 as built (12-20)** | The publisher it tried is retired; its check that NotebookLM refreshes a rewritten Doc is queue row `notebooks-refresh-check` | — |

### Sprint 6 (Jan 4–8)

| # | Item | Scope | Needs |
|---|---|---|---|
| Q12a | **Built 2026-12-20, ahead of this sprint: the push writes the notebook Docs** | `tools/notebook-publish/publish.js`: after a full push, the sources of the notebooks in the registry's `notebooks.txt` go straight into standing Google Docs with clasp's sign-in; unchanged ones skipped; a failure never fails the push. See the design's "Q12 as built" | The operator writes `notebooks.txt` once and adds the Docs once (`notebooks-first-write`) |
| Q12b | **Dropped 12-20** | The push writes the Docs itself, so there is no publisher to run daily | — |
| Q8 | **Rejected** | An outside reviewer appends the log by commit, so a compaction PR conflicts with it, and a heartbeat test would fail `npm test` by the calendar. At most a one-off report | — |
| Q3 | **Changed-files test runner, part one** | The mapper and `--list` mode: what it would run, without running it. **Built 12-13 with part two:** a map traced from a full run, `npm run test:changed -- --list` | None |

### Sprint 7 (Jan 11–22)

| # | Item | Scope | Needs |
|---|---|---|---|
| Q3 | **Changed-files test runner, part two** | `npm run test:changed`; the rule for files that affect everything; the check that fails CI if the mapper misses a test. **Built 12-13, early:** the run and the wide-file rule; the coverage check is the `--uncovered` report, not yet in CI (the review's "report until accurate") | None |
| Q1 | **The queue as data: built 2026-12-12, early** | `meta/OPERATOR_QUEUE.json` (a table, one row per step, with a due column) rendered into the handoff (`tools/operator-queue/`) and the daily primer (kos-personal 38, its rows generated into 38b); no Ledger copy | None: the Dec 12 queue was moved into the file with the build; the primer's copy (kos-personal 38b) is generated and goes out with the push |

### Sprint 8 (Jan 25–Feb 5)

| # | Item | Scope | Needs |
|---|---|---|---|
| Q9 | **`afterPush()`** | One read-only Ledger function over `showSetupStatus()` and the config fingerprints, printing one verdict (no preflight write, no canary). **Built 12-13** (`35b`): also the Ledger columns, the flow prompts and the build spec (10b's read-only after-push checks); its verdict is stored, and the 6:15 notice says when the pushed commit has none | A push, to try it |
| Q2 | **The code notebook split** | `notebook-codebase` leaves out the generated data files, as it does `79b`; then splits what is still over the Doc cap at file boundaries, with stable names. **Built 12-13:** generated code left out by its header (13 files); 7 sources split into parts of at most 900,000 characters; 28 outputs | None |

### Sprint 9 (Feb 8–19)

| # | Item | Scope | Needs |
|---|---|---|---|
| Q2 | **Publish the code notebook: folded into `notebooks-first-write` (12-20)** | The push writes the split sources with the other two notebooks; the Docs are added to a notebook once | The operator, with Q12's first run |
| Q7 | **The safety push's last send, reported** | The overnight email (34c) gains one line: the Family Mail Sentinel's last safety push sent, failed (with the reason), or none in the window. No new trigger and no daily message; the push itself gains a retry on 429 and an email alongside it under 7.3. **Built 12-13, early:** the Sentinel copies its last alert to the Ledger's `SafetyAlertRecord` tab (60d, 60e); a failed alert or a Sentinel quiet for 3 hours is a problem line. **Since 12-19 (#792)** there is no push: the record is `LastAlertAt`, `Test`, `Email`, `ReportedAt` | None |

### Sprint 10 (Feb 22–Mar 5)

| # | Item | Scope | Needs |
|---|---|---|---|
| Q5 | **The state page** | `tools/state-page/build.js` writes `meta/STATE.md` from the checks, the sprint tables, the queue file and the notebook fingerprints; only its date-free parts are checked in; the dated view stays with the primer and the weekly review. **Built 12-13, early and narrowed:** where to start, the queue's open steps and decisions, the pilot documents by state, the size budgets; the handoff's decisions moved into the queue and its list generated; no sprint status, notebooks or run record (the design's "Q5 as built") | Q1 |

### Sprint 11 (Mar 8–19)

| # | Item | Scope | Needs |
|---|---|---|---|
| Q6 | **Rejected** | `importCourseData()` and `checkCourseData()` (51) already load and verify a course against `courses.json`; `SOL_ALIGNMENT.md` already counts its correlations | — |
| Q10 | **"Add a course", a runbook** | One page: `courses.json`, the sync, the builders, `importCourseData()`, then `checkCourseData()`; at most a `--course` filter on the existing tools. **Built 12-13:** `cas-ccps/docs/ADD_A_COURSE.md`, no new tool (the cartridge importer already takes `--course`; the others build every course, and the test suite checks them all) | The 8110 import is its first use |

## What the lane does not do

| Not planned | Why |
|---|---|
| Replacing `npm test` with the changed-files runner | The full run stays the gate in CI; the runner is for the loop at the desk |
| Running Apps Script functions from Node | It needs an executable API deployment and its authorization; Q1 and Q9 stay in the editor, where the queue's steps already run |
| A generated page for LeaderHub or the RTP | The state page covers the repo's checks and the CAS queue; the others can join if it proves useful |

## Done when

- The context notebook refreshes from standing Docs with nothing done by hand
  beyond the push (Q12), and the code notebook follows after Q2.
- A change to one file is tested in seconds, and CI still runs everything.
- The operator opens one page, `meta/STATE.md`, for where the repo stands,
  and the handoff's queue table (and the primer) for what is due. The
  handoff's decisions list is written from the queue's `decide` rows, as the
  page's is.
- The safety alert's last send is a line in the overnight email (Q7, as replaced; email only since #792).
- A new course is added by the runbook, `cas-ccps/docs/ADD_A_COURSE.md` (Q10; the loader, Q6, was rejected).
