# operator-queue

The operator's queue as data (the quality-of-life lane's Q1,
[`archive/2026-27-Q2/meta/SPRINTS_2027-03.md`](../../archive/2026-27-Q2/meta/SPRINTS_2027-03.md)). Every step the
operator has to run, decide or do is one row in
[`meta/OPERATOR_QUEUE.json`](../../meta/OPERATOR_QUEUE.json). That file is
the only copy kept by hand. Each open step is in a **batch**: the steps done in
one sitting, or in one place. `build.js` writes:

- **The operator's page**, [`meta/QUEUE.md`](../../meta/QUEUE.md): the batch they
  are on (the first with an open step) in full, the dates to keep in the
  others, and the rest folded.
- **The handoff.** A line per batch and what is done, in the newest
  `meta/HANDOFF_<date>.md`, between its `operator-queue BEGIN` and `END`
  lines. Neither carries a date relative to today, so both are the same
  whenever they are built. A new handoff needs the two lines once; copy them
  from the last one.
- **The daily primer.** `build.js` also writes the rows into
  `kos-personal/38b_OperatorQueueData.gs`. Apps Script can't read the repo
  (GitHub can't send into the domain), so, like the cog personas, the queue
  travels as generated code and goes out with kos-personal's push.
  `38_OperatorQueue.gs` compares the due dates with today each morning and
  prints one line: how many steps are overdue, due today, due this week and
  open in all, with the overdue and today's steps named and the function to
  run, then the batch the operator is on with its steps. The others stay out.
  A done mark reaches the primer at the next kos-personal push.

```
node tools/operator-queue/build.js              # write the page, the handoff's block and 38b
node tools/operator-queue/build.js --check      # exit 1 if a row is bad or one is stale
```

`tests/tools/operator-queue.test.js` runs the check, so CI fails on a bad row,
a stale page, handoff or 38b.

## A batch

`batches`, in the order they are done: `id`, `title`, `when` (when or where it
is done, in a few words) and `how` (a sentence for the top of the batch). A
batch with no open step is left out by itself.

## A row

| Field | What it holds |
|---|---|
| `id` | lower-case words joined by hyphens; never reused |
| `title` | the step, in a few words |
| `project` | `Central Ledger`, `Family Mail Sentinel`, `Teacher Dashboard`, `kos-personal` or `LeaderHub` (projects with code), or `Repo`, `Drive`, `Gemini`, `Claude Project` |
| `file` | the deployed file the function is in, without its extension (`35_FlowPreflightAndCanary`), or `null` |
| `function` | the function to run in the editor, or `null`; it must be declared in that file (or that project) and must not end in `_` |
| `due` | `yyyy-MM-dd`, or `null` for undated |
| `after` | another row's `id` this step follows, or `null` |
| `kind` | `run` (run it), `record` (run it: its output goes to the month's "KOS run results" Doc, which Claude Code reads, so nothing is pasted; the function must be recorded, `tools/run-record`), `paste` (run it and paste the output to Claude Code; an open `paste` row whose function is recorded fails: it is `record`), `decide`, or `manual` |
| `note` | what the title leaves out, or `null` |
| `done` | the date the operator reported it done, or `null` |
| `batch` | the batch's `id`, on every open row not on hold. Rows in a batch are done in the file's order, so a row stands after the one it follows |
| `hold` | optional: `true` on a `decide` row that is paused with no date (no `due`). It is in no batch and not in the primer, and goes on the handoff's On hold line |

The open `decide` rows are also the handoff's "Decisions waiting on the operator" list, written between the `operator-queue-decisions` BEGIN and END lines; a new handoff copies both pairs of lines.

## Who changes it

Claude Code, in a PR: a new step when a PR or a plan adds one, and `done`
when the operator says a step is done (in a session or a pasted output).
A done row stays, listed under "Done" in the handoff, until the handoff
after next. The file holds step names, function names and dates only: no
student data, no Drive IDs.
