# tools/contract-suite/

The repo's tests run the Apps Script files against a small copy of Google's
services ([`tests/harness/gas-sandbox.js`](../../tests/harness/gas-sandbox.js)).
Whatever that copy gets wrong, every test gets wrong with it. These ten
probes write down what Google really does, so the copy can be checked.

| File | What it is |
|---|---|
| [`ContractSuite.gs`](./ContractSuite.gs) | the ten probes, pasted into a new, empty Apps Script project |
| [`compare.js`](./compare.js) | saves a pasted log, and compares it with the copy |
| `live-results.json` | the last live run, and why each difference that stays is there. It exists once a run is recorded |

## The probes

Dates written as text; text read as dates; what a cell turns a value into, in
an ordinary column and in one set to plain text; the edges of a sheet (empty,
cleared, out of range, tab names, a full cell); what Script Properties and the
cache change or refuse; locks; who is running and in which time zone; the
JavaScript the scripts use; and text as bytes (one-way codes, base64, CSV).

**Not covered:** two runs at once. One button starts one run, so a lock that
another run holds is only tested in the copy
([`two-at-once.js`](../../tests/harness/two-at-once.js)). Docs, Drive, mail and
forms aren't probed either.

## Running it (a browser is enough)

1. Open `script.new`, signed in to the school account. Use this new project
   only, never the Central Ledger or another KOS project.
2. On GitHub, open `ContractSuite.gs` and press **Copy raw file**.
3. In the new project, delete what is in the editor, paste, and save.
4. Choose **runContractSuite** and press **Run**. Google asks for access to
   your spreadsheets, because it makes one new one to write in, and to your
   email address, because it checks whether a script can see it. It prints
   only "blank" or "an address".
5. When the log says `contract suite done`, copy the whole log and give it to
   Claude Code.
6. Delete the project, and the spreadsheet "KOS contract suite (delete me)".

It opens nothing you already have. In a project that belongs to a file or has
settings, it stops before it does anything.

## After a run (Claude Code)

1. `node tools/contract-suite/compare.js --record <log.txt> --ran <yyyy-mm-dd>`.
   A log with a missing line is refused.
2. For each difference it lists, fix the copy. If the copy should stay as it
   is, add the line to `explained` in `live-results.json`:
   `{ "copySays": "<what it gives now>", "why": "<reason>" }`.
3. Look at the code that relied on the wrong answer, too: a test that passed
   because of the copy may hide a real bug.

Once a run is recorded, `tests/tools/contract-suite.test.js` fails on any
difference that is neither fixed nor explained, on an explanation that no
longer applies, and when the probes have changed since the run.
