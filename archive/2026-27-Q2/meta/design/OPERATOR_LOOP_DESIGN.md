# Technical Design: The Operator's Loop

> **Status: Q1 built 2026-12-12** (as reviewed below, not as first written: no Ledger twin, no `showOperatorQueue()`, no `markQueueDone()`; see "Q1 as built"). Q9 built 2026-12-13 (see "Q9 as built"). Q7 built 2026-12-13 as the review replaced it (see "Q7 as built"), not as first written below: no daily test message and no acknowledgment. Each function the first-written Q7 names (`ackAlert()` and the like) does not exist yet; it is a proposal that was replaced.

> **Filed 2026-12-09** for the quality-of-life lane in [`SPRINTS_2027-03.md`](../../archive/2026-27-Q2/meta/SPRINTS_2027-03.md) (items Q1, Q7 and Q9). File and line references come from the Dec 6 handoff and a read of the repo on Dec 9 and **must be re-verified when each PR is picked up**.

> **Reviewed 2026-12-12 against the code** (four reviewers, the operator's request). Verdicts: **Q1 adopt with changes, Q9 adopt with changes, Q7 replaced.**
> - **Q1:** keep the queue as a table in the repo (one row per step, with a due column), rendered into the handoff and the daily primer. No Ledger twin: a copy in the Central Ledger would need a CAS push for every queue edit, and the queue's steps span kos-personal, the Family Mail Sentinel, Gemini and the phone. Done marks belong with the table, not in Script Properties.
> - **Q9 is not read-only as written:** `runFlowPreflightCheck` rewrites the Preflight tab (`35_FlowPreflightAndCanary.js`) and `runFlow1Canary` writes a RubricQueue row. Make it a thin wrapper over `showSetupStatus()` (triggers, the cycle's time, missing installs) plus the config fingerprints (88c); the deploy check is `tools/deploy-drift`'s.
> - **Q7's premise is stale:** the scheduled notices moved to email on 2026-12-07 and `sendCasAlertTest()` was deleted; both notices already mail every school day, all clear included. The real gap was the safety push (60), which failed with HTTP 429 on 12-07 and had no retry (since 12-19 the alert is email only). **Replacement:** the overnight email reports the safety channel's last send (sent, failed, or none) — no new trigger, no daily message.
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

**Problem.** The Dec 6 queue was prose in a handoff. A dated step was remembered or missed, and an item done on Tuesday still read as open on Friday.

**Q1 as built (2026-12-12).** [`meta/OPERATOR_QUEUE.json`](../OPERATOR_QUEUE.json), one row per step (`id`, `title`, `project`, `file`, `function`, `due`, `after`, `kind`, `note`, `done`; the fields and rules are in [`tools/operator-queue/README.md`](../../tools/operator-queue/README.md)).

- `tools/operator-queue/build.js` checks every row and writes the queue as a table into the newest handoff between its `operator-queue BEGIN` and `END` lines; the table has no date relative to today, so it is the same whenever it is built. Its test fails CI on a bad row or a stale handoff.
- The daily primer (kos-personal `38_OperatorQueue.gs`) reads the rows generated into `38b_OperatorQueueData.gs` (Apps Script can't read the repo; GitHub can't send into the domain, so repo data travels as generated code with the push, as the cog personas do in `29_CogPersonasData.gs`) and gives one line: overdue, due today, due this week and undated, naming the overdue and today's steps with the function to run. It is kos-personal, not the Ledger, because the primer is where the operator already starts the day and a kos-personal file needs no CAS push.
- Done marks are the rows' `done` dates, set by Claude Code in a PR when the operator reports a step done. They are not in Script Properties, so a step is done in one place.
- `kind` is `run`, `paste` (run and paste the output), `decide` or `manual`; the design's `paste-log` became `paste`, since a session log is not a step's output.
- Not built: the 86b afternoon-notice line (the primer carries it), and the Ledger functions the first draft named.

**Acceptance, as met.**

- A row with a missing or unknown field, a bad date, an unknown `kind`, a `file` not deployed in its project, a `function` not declared there or ending in `_`, or an `after` naming no row fails `npm test` with the row's id.
- With a fixed clock, a row due yesterday is overdue, one due today is today's, one due within six days is this week's, and a done row is not open.
- The Dec 12 handoff's queue (12 steps, some with sub-steps) is in the file as 24 rows, and the dated ones sort by date.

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

**Q9 as built (2026-12-13), as the review asked.** It is a thin, read-only wrapper.
- **No preflight, canary or deploy report.** The preflight rewrites its Preflight tab and `reportDeployVersion` posts to GitHub, so neither is in it. `tools/deploy-drift` compares what each project runs with git.
- **The checks, in order** (`35b_AfterPush.js`, `AFTER_PUSH_CHECKS`):
  - from `showSetupStatus()`'s data (now `setupStatus_()`, unlogged): the triggers, the setup checklist and the day's trigger time (ALERT over 80%);
  - 10b's three read-only after-push checks: `checkLedgerSchema()`, `checkFlowPrompts()` and `checkFlowBuildSpec()`;
  - whether each project that publishes settings fingerprints (88c) did so in the last 12 hours, which shows its deploy report is still running.
- **How a check reports.** Each returns `{ ok, detail }`; one that throws is ATTENTION. `showSetupStatus()`'s WARN lines are printed as notes and don't change the verdict.
- **What it writes.** Only its own record, the `AFTER_PUSH_LAST` property: the commit from 43's marker, the time and the verdict. `getConfig_()`'s own settings cache aside, it writes nothing else.
- **The morning notice (86)** names a pushed commit with no verdict, or one whose verdict was ATTENTION.
- **The sidebar.** It is first in 10b's After a push group.

## Q7: A daily acknowledged alert

**Problem (as filed; the alert is email only since 2026-12-19).** `sendCasAlertTest()` failed on Dec 6, and the family-safety fixture then depended on a phone alert set up through ntfy with Focus exceptions. A channel that fails quietly is the worst failure for a safety path. The alerts are planned to move off ntfy to Google.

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

**Q7 as built (2026-12-13), as the review replaced it; email only since 2026-12-19 (#792).** The overnight email (34c) says the safety alert's last send. The Central Ledger can't read the Family Mail Sentinel's Script Properties, so the Sentinel copies its last alert (`FAMILY_ALERT_LAST`) to one row of the Ledger's `SafetyAlertRecord` tab every run, when it changed or hourly (`publishSafetyAlertRecord_`, 60d), as the dashboards publish their fingerprints (88c). The tab's shape and the Ledger's reader, `safetyAlertLine_`, are in `60e`, which both projects include.

- The line: the last send and its email result within 24 hours, "none in the last 24 hours" with the last one, "none sent yet", or "nothing recorded yet" before the Sentinel runs this code.
- A problem line, counted in the subject: an alert email that failed in the last 24 hours (with the reason; it is tried again every run), or a Sentinel that has reported before and not for 3 hours (its trigger is off, or `FAMILY_SENTINEL_ENABLED` is false). The second is what the first design was after, a safety channel that stops without telling anyone, and it needs no daily message.
- The record holds `LastAlertAt`, `Test`, `Email` and `ReportedAt`; a web address in an error is taken out before it is written.

## Not in this design

- Calling Apps Script functions from Node (see Principles).
- Anything that changes what a student sees or what is stored about a student.
- The move off ntfy itself: done on 2026-12-19 (#792), the safety alert is email only.
