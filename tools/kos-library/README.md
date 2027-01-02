# tools/kos-library: the central library

One Google Sheet, "KOS central library", that every teacher's install checks
overnight. It says which release of KOS is the newest, and holds each Studio
prompt and each flow's version. A prompt whose wording alone changed goes into
use from it the same night, with no update to run. The person who releases KOS
owns it; the school can only view it. It holds no student data, and nothing
that isn't already public in this repo.

| File | What |
|---|---|
| [`release.json`](./release.json) | the release record: the release's number and note, each prompt's version, fingerprint and the first version whose code can use its wording, each flow's version, and the sheet's fingerprint |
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
has updated.

## How a new wording gets to teachers

The night after it is in the sheet, each Ledger uses it in place of its code's
own (`flowPromptText_()`, 40), for everything it sends to Studio from then on.
Work already sent keeps the prompt it went with. A Ledger takes a wording only
when all of this holds; otherwise it goes on with the one it has:

- its version is above the one the Ledger's code was pushed with;
- that code can use it: `from` in the record, the first version of the prompt
  whose code can, is no higher than the code's own;
- its row matches its fingerprint, which covers the versions too;
- the placeholders, markers, labels, JSON keys, numbers, lengths and opening
  words are those of the code's own wording, checked by the Ledger itself
  (`flowPromptFixed_()`).

When the sheet moves on to a wording that needs newer code, a Ledger that
isn't there yet keeps the last one it could use. After going back to an older
package, a Ledger uses that code's own wording until the sheet's fits it
again. The overnight email says once that a wording changed, `ConfigChangeLog` keeps when, and every Flow 2 result
in `EvaluationLog` has the version it was graded with.

The operator's own Ledger never reads the sheet: its prompts change with the
push. **A full push sends a new wording to teachers that same night.** To try
it on your own students first, push the Ledger alone
(`node run.js --only central-ledger`), which leaves the sheet as it is, and make
the full push when you're satisfied.

**To take a wording back,** change the text back and record that with
`--wording`: it is a new version, and goes out the same way. Undoing the PR in
git puts the old version number back too, and teachers never go back to a lower
one, so the push refuses to write it, or a number used twice, and prints the
command that gives it a number above (`release.js --above FLOW_2:3 --wording FLOW_2`).

## When a prompt or a flow changes

CI fails until the record says so. In the same PR:

```
node tools/kos-library/release.js                     # teachers get it with their next update, with the code it came with
node tools/kos-library/release.js --wording FLOW_2    # only the wording changed: teachers get it overnight, on the code they have
node tools/kos-library/release.js --flow "Flow 2"     # a flow's steps changed in Studio: teachers need a new copy
```

A change to the code that fills in a prompt or reads its answer goes out with
that code, which is the default. `--wording` is refused when a placeholder,
marker, label, JSON key, number, length, their order or the opening words
changed. It can't tell whether the new words ask for an answer the older code
would misread, so that is yours to judge, against the code of the last release
and not of main: a reworded instruction is wording; a new section, another way
to answer, or using what an earlier PR made room for isn't. A flow's version
goes up by itself when the tab, column or status a step is bound to changes in
the build spec.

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
until then a changed prompt or version no longer matches its fingerprint, and
every Ledger keeps its last good copy. Someone who can edit the sheet could change a
fingerprint too, and with it what every teacher's KOS tells the AI, so share it
to view only: each push warns when anyone else can edit it.

Tests: `tests/tools/kos-library.test.js`, `tests/cas-ccps/kos-library-sync.test.js`,
`tests/cas-ccps/library-prompts.test.js`.
