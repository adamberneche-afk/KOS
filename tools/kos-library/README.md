# tools/kos-library: the central library

One Google Sheet, "KOS central library", that every teacher's install checks
overnight. It says which release of KOS is the newest, and holds each Studio
prompt and each flow's version. The person who releases KOS owns it; the
school can only view it. It holds no student data, and nothing that isn't
already public in this repo.

| File | What |
|---|---|
| [`release.json`](./release.json) | the release record: the release's number and note, each prompt's fingerprint with the lowest release its wording works with, each flow's version, and the sheet's fingerprint |
| [`release.js`](./release.js) | keeps the record; `--check` is a CI step |
| [`publish.js`](./publish.js) | writes the sheet, from the operator's laptop (`run.js --library`, then after every full push) |
| [`find.js`](./find.js) | an install's side: which sheet is the library, and which package it names |

## How a teacher gets an update

1. Their Ledger reads the sheet once a night (`98_KosLibrary.js`), checks
   every row, and keeps the last good copy on its `KosLibrary` tab.
2. When the sheet names a newer release than the one their Teacher Dashboard
   was built from, a strip at the top of the dashboard says so
   (`98b_UpdateNotice.js`).
3. They double-click **Update KOS** in the KOS folder: it downloads that
   release's package, uses it only if its SHA-256 is the one the sheet names,
   puts it in place and pushes it ([`tools/installer/`](../installer/README.md)).
4. Their Ledger does the steps that follow, by itself (`35d_AfterUpdate.js`):
   tabs, course data, scheduled jobs, prompts, the assignments already made.
   A PR that adds one of those puts it in `finishSetupSteps_()` (35c), once,
   for new installs and updated ones; CI fails on a scheduled job left out.
   Something to do once, for one release (a repair of stored data, a new time
   for a job teachers already have), is a step with `when: "update"` and
   `release: <number>`.

An install sends the library nothing, and the operator can't see from it who
has updated. No flow reads the sheet or the copy: prompts come with the push.

## When a prompt or a flow changes

CI fails until the record says so. In the same PR:

```
node tools/kos-library/release.js                     # new wording, for the next release and later
node tools/kos-library/release.js --wording FLOW_2    # only the wording changed: it still works with the code teachers have
node tools/kos-library/release.js --flow "Flow 2"     # a flow's steps changed in Studio: teachers need a new copy
```

A change to the code that fills in a prompt or reads its answer means the
next release, which is the default. A flow's version goes up by itself when
the tab, column or status a step is bound to changes in the build spec.

## Putting a release out

1. A PR with `node tools/kos-library/release.js --next "What is new, in a
   sentence teachers read."` The number goes up by one. The same release
   can't go out twice.
2. After the merge: **Actions › Installer package › Run workflow**, with
   *publish* ticked. It builds and tries the package on Windows, then makes
   the GitHub release `installer-<number>`.
3. Download a new `KOS-main` zip, then a full push, `node run.js --latest`,
   or the sheet alone, `node run.js --latest --library`. The sheet names a
   release only once its package is on GitHub, so doing this before step 2 is
   harmless: teachers hear of it at the next one.

The sheet never goes back to an older release: a release that turns out bad is
fixed by a newer one. Packages are downloaded from this repo's public releases,
so if the repo goes private, updates stop until the packages have another home.

## Setting the library up, once

`node run.js --library --share` makes the sheet in your Drive, lets the
school view it and find it in search, and prints its fingerprint (64
characters, a SHA-256 of its file ID). `release.js --library <fingerprint>`
records it, in a PR. Installs from then on take that sheet and no other, so a
sheet someone else gives the same name is ignored, and no file ID is in the
repo. Keep the sheet: a new one has another fingerprint, and installs refuse
it until they have a release that names it.

Nobody edits the sheet. If someone does, the next full push writes it again;
until then a changed prompt no longer matches its fingerprint, and every Ledger
keeps its last good copy.

Tests: `tests/tools/kos-library.test.js`, `tests/cas-ccps/kos-library-sync.test.js`.
