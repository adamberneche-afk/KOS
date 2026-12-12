# operator-queue

The operator's queue as data (the quality-of-life lane's Q1,
[`meta/SPRINTS_2027-03.md`](../../meta/SPRINTS_2027-03.md)). Every step the
operator has to run, decide or do is one row in
[`meta/OPERATOR_QUEUE.json`](../../meta/OPERATOR_QUEUE.json). That file is
the only copy kept by hand:

- **The handoff.** `build.js` writes the queue as a table into the newest
  `meta/HANDOFF_<date>.md`, between its `operator-queue BEGIN` and `END`
  lines. The table carries no dates relative to today, so it is the same
  whenever it is built. A new handoff needs the two lines once; copy them
  from the last one.
- **The daily primer.** kos-personal's `38_OperatorQueue.gs` reads the newest
  `OPERATOR_QUEUE.json` in Drive and prints one line: how many steps are
  overdue, due today, due this week and undated, with the overdue and
  today's steps named and the function to run.

```
node tools/operator-queue/build.js              # write the handoff's table
node tools/operator-queue/build.js --check      # exit 1 if a row is bad or the table is stale
node tools/operator-queue/build.js --out <dir>  # also copy the JSON to <dir>, a folder Drive for desktop syncs
```

`tests/tools/operator-queue.test.js` runs the check, so CI fails on a bad row
or a stale handoff.

## A row

| Field | What it holds |
|---|---|
| `id` | lower-case words joined by hyphens; never reused |
| `title` | the step, in a few words |
| `project` | `Central Ledger`, `Family Mail Sentinel`, `kos-personal` or `LeaderHub` (projects with code), or `Repo`, `Drive`, `Gemini`, `Claude Project` |
| `file` | the deployed file the function is in, without its extension (`35_FlowPreflightAndCanary`), or `null` |
| `function` | the function to run in the editor, or `null`; it must be declared in that file (or that project) and must not end in `_` |
| `due` | `yyyy-MM-dd`, or `null` for undated |
| `after` | another row's `id` this step follows, or `null` |
| `kind` | `run` (run it), `paste` (run it and paste the output to Claude Code), `decide`, or `manual` |
| `note` | what the title leaves out, or `null` |
| `done` | the date the operator reported it done, or `null` |

## Who changes it

Claude Code, in a PR: a new step when a PR or a plan adds one, and `done`
when the operator says a step is done (in a session or a pasted output).
A done row stays, listed under "Done" in the handoff, until the handoff
after next. The file holds step names, function names and dates only: no
student data, no Drive IDs.

## Getting it to Drive

The primer reads whatever copy is newest. Two ways to put it there:
`--out` into a folder Drive for desktop syncs (the notebook sources' folder
works), or ask Claude Code to write it through the Drive connector after a
queue PR merges. Until a copy exists, the primer's line says so.
