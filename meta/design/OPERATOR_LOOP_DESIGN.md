# Technical Design: The Operator's Loop

> **Status: planned.** Each new function, file and tool this document names as new does not exist yet; it is a proposal until its item is built, and the item's PR removes it from this note.

> **Filed 2026-12-09** for the quality-of-life lane in [`SPRINTS_2027-03.md`](../SPRINTS_2027-03.md) (items Q1, Q7 and Q9). File and line references come from the Dec 6 handoff and a read of the repo on Dec 9 and **must be re-verified when each PR is picked up**.

> **Reviewed 2026-12-12 against the code** (four reviewers, the operator's request). Verdicts: **Q1 adopt with changes, Q9 adopt with changes, Q7 replaced.**
> - **Q1:** keep the queue as a table in the repo (one row per step, with a due column), rendered into the handoff and the daily primer. No Ledger twin: a copy in the Central Ledger would need a CAS push for every queue edit, and the queue's steps span kos-personal, the Family Mail Sentinel, Gemini and the phone. Done marks belong with the table, not in Script Properties.
> - **Q9 is not read-only as written:** `runFlowPreflightCheck` rewrites the Preflight tab (`35_FlowPreflightAndCanary.js`) and `runFlow1Canary` writes a RubricQueue row. Make it a thin wrapper over `showSetupStatus()` (triggers, the cycle's time, missing installs) plus the config fingerprints (88c); the deploy check is `tools/deploy-drift`'s.
> - **Q7's premise is stale:** the scheduled notices moved to email on 2026-12-07 and `sendCasAlertTest()` was deleted; both notices already mail every school day, all clear included. The real gap is the safety push (60), which failed with HTTP 429 on 12-07 and has no retry. **Replacement:** the overnight email reports the safety channel's last send (sent, failed, or none) — no new trigger, no daily message.
> - `86_MorningCheck.js` is not budget-listed (only `00` is, `tools/gas-lint/size-budgets.json`).

The operator's loop is: push, run some functions in the editor, check some results, wait for a dated step, and remember the next one. The Dec 6 handoff holds that loop as 12 prose steps, several with dates ("about 12-12", "Monday after 7:15"). This design turns what must be recalled into what is told.

## Principles that shape every item

- **Told, not recalled.** Anything with a date or an order is data that a function reads out, not a sentence to remember.
- **Read-only by default.** `afterPush()` and `showOperatorQueue()` change nothing but their own log lines and the queue's done marks. Installing a trigger or writing student data is never part of either.
- **Counts, not content.** Output carries counts, function names and tab names. No student text, names, emails or IDs.
- **No growth in files at their size budget.** `00_SharedConfig.js` and `86_MorningCheck.js` take new code only in new files; a one-line call into a budgeted file is allowed only if the budget has room at pickup.
- **Settings, not code.** Anything an operator might want off is a `_CONFIG` setting.
- **The editor is where the steps run.** Apps Script functions are called from the editor today, and calling them from Node needs an executable API deployment and its authorization. This design does not add that.

## Q1: The queue as data

**Problem.** The Dec 6 queue is prose in a handoff. A dated step (`reportWarmUpReadingLevel()` about 12-12, `reportFlow2Consistency()` about 12-14) is remembered or missed, and an item done on Tuesday still reads as open on Friday.

**Design.**

- `meta/OPERATOR_QUEUE.json`: one row per step with `id`, `title`, `project` (Central Ledger, kos-personal and so on), `function` (the name to run, or `null` when it is not a function), `due` (a date, or `null`), `after` (`"push"`, a sprint item id or `null`), `kind` (`run`, `decide`, `paste-log`, `manual`), and `note`. No student data; a test and `student-data-scan` cover it.
- `tools/cas-ccps/build-operator-queue.js` generates the file's JS twin for the Central Ledger (a new numbered file after `88d`, the number chosen at pickup, with a sync test as `build-vocabulary.js` has for the vocabulary). `--check` fails when the twin is stale.
- `showOperatorQueue()` in the Central Ledger prints, in order: overdue, due today, due this week, open and undated, and what was marked done in the last 7 days, each with the function to run and its project. `markQueueDone(id)` records the date in Script Properties (`OPQ_DONE:<id>`); done marks live there, not in the repo, so a push never undoes them.
- One line is added to the afternoon notice (`86b`) when it has room: "N queue item(s) due or overdue." If the budget has no room, the line goes in a new file and `86b` calls it.
- The handoff's "waiting" list is generated from the same file by the state page (Q5), so the two cannot disagree.

**Acceptance.**

- A row with a missing field, a bad date, an unknown `kind` or a `function` that is not defined in any project fails `npm test`.
- With a fixed clock, a row due yesterday is overdue and a row due tomorrow is not.
- `markQueueDone` for an unknown id says so and writes nothing.
- The Dec 6 queue's 12 steps are in the file, and the dated ones sort correctly.

## Q9: `afterPush()`

**Problem.** After a push the operator runs several checks and must know the order and read each result. A push whose one check was skipped looks like a push that passed.

**Design.**

- `afterPush()` in the Central Ledger runs read-only checks in a fixed order and prints one verdict, **PASS** or **ATTENTION**, then the named failures. The order: the deploy version report against what git expects (`shared/deploy-report`); `showSetupStatus()`'s summary (in `35`); the config fingerprints (`88c`); the flow preflight and canary (`35`); the cycle's own time against the trigger budget; that the watchdog and the morning check are installed.
- Each check is a function that returns `{ name, ok, detail }`, so a check can be added without changing the runner. A check that throws is **ATTENTION** with its name, never a silent skip.
- It never installs, repairs or writes. Where a repair exists (`41d_FlowKeyRepair`), the verdict names it and does not call it.
- The last verdict is stored in a Script Property with its time, so the morning check can say "no `afterPush()` since the last push" if the deploy marker is newer.

**Acceptance.**

- With every stubbed check ok, the verdict is PASS; with one failing or throwing, ATTENTION and that check named.
- The function makes no `setProperty` call except its own verdict record, no trigger call, and no write to any sheet.
- Run twice with nothing changed, it gives the same verdict.

## Q7: A daily acknowledged alert

**Problem.** `sendCasAlertTest()` failed on Dec 6, and the family-safety fixture depends on a phone alert that was set up through ntfy with Focus exceptions. A channel that fails quietly is the worst failure for a safety path. The alerts are planned to move off ntfy to Google.

**Design.**

- One test message each morning, through whichever channel is in use, saying that it is a test and how to acknowledge it. The acknowledgment is recorded with its time.
- If it is not acknowledged by a set time, a second message goes through a **different** channel (email if the first was chat or ntfy), and the morning check shows "alerts: last acknowledged <date>" in plain text.
- **How to acknowledge is open.** Two candidates: a link to a small endpoint that records the acknowledgment, or running `ackAlert()` in the editor. The first works on a phone and needs a deployed web app with a token; the second needs nothing deployed and is no use away from a desk. The choice is made at pickup after checking what the Central Ledger already deploys. The acceptance below does not depend on it.
- The family-safety fixture (`runFamilySafetyAlertFixture()` and `sendFamilyAlertTest()`) stays as it is and stays separate; this is a heartbeat, not a replacement.
- A `_CONFIG` setting turns the daily message off, and the morning check says so when it is off.

**Acceptance.**

- Unacknowledged past its time, the second message goes out through the other channel exactly once.
- Acknowledged before its time, nothing further is sent.
- A failed send is recorded as a failure with its error text, never as sent.
- The morning check line is present whether the heartbeat is on, off, acknowledged or overdue.

## Not in this design

- Calling Apps Script functions from Node (see Principles).
- Anything that changes what a student sees or what is stored about a student.
- The move off ntfy itself, which is planned separately; Q7 follows it.
