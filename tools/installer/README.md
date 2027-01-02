# tools/installer: the teacher's installer package

One zip a teacher unzips on a Windows laptop and runs with nothing else
installed and no admin rights: the official Windows `node.exe`, clasp, the
code, and the `kos` launcher. Only **Update KOS.cmd** downloads anything: a
newer one of these.

```
node tools/installer/build.js            # dist/KOS-installer-<commit>.zip, and package.json about it
node tools/installer/build.js --node-zip <a downloaded node-v…-win-x64.zip>
```

The build downloads the pinned Node zip from nodejs.org (or uses
`--node-zip`) and refuses it unless its SHA-256 is the one in `build.js`.
It installs clasp from `clasp/package-lock.json` with `npm ci`, trims
googleapis to the APIs clasp calls (`drive`, `logging`, `script`,
`serviceusage`; all 335 are 209 MB), checks the trimmed clasp starts, and
refuses native code. It takes the repo's committed files, less `archive/`
and `tests/`, so build from a clean checkout of what you mean to release.
About 50 MB, 5,100 files.

## Releases

`.github/workflows/installer.yml` builds the package on Windows, unzips it
and runs what a laptop runs (the bundled `node.exe`, `clasp.cmd`, `kos
help`, `kos whoami`, `kos start` refusing with no one signed in, `Set up
KOS.cmd` up to its sign-in, and `Update KOS.cmd` with no install). Then it
puts a second copy of the package in place of the first while `node.exe` and
a `.cmd` in it are running, as an update does. A pull request that touches
the installer stops there.

To publish: **Actions → Installer package → Run workflow** with *publish*
ticked. The zip and its `package.json` (number, note, SHA-256) become the
GitHub release `installer-<number>`, only after the Windows run passed, in a
job of its own: the job that builds and runs the package can't write to the
repo. The
number is the release record's, and one that is out already is refused:
[`tools/kos-library/`](../kos-library/README.md) says how to raise it and how
teachers hear of it. The repo is public, so a teacher downloads the first one
from the release page with no account.

## In the package

| Path | What |
|---|---|
| `KOS/Set up KOS.cmd` | the setup walkthrough, `kos setup` |
| `KOS/Update KOS.cmd` | the newest release, `kos update` |
| `KOS/Open KOS.cmd` | a command window in the folder, where `kos` works |
| `KOS/kos.cmd` | the launcher: `node\node.exe code\tools\installer\kos.js` |
| `KOS/node/` | `node.exe` and its license |
| `KOS/clasp/` | clasp's packages and `clasp.cmd`, which `run.js` calls (`KOS_RUN_CLASP`) |
| `KOS/code/` | the repo |
| `KOS/README.txt` | what to do, and the versions inside |

## The walkthrough: `kos setup`

[`setup.js`](./setup.js) runs the setup guide's steps 1 to 7 in one window. It
calls the commands below for what a computer can do, opens each Google page a
person must click on, and says what to click. Every step is checked before the
next: against the install's folder, against Google (the permissions the
sign-in was given, the account's Apps Script API, the wizard's last page; all
only read), or, for what only the person can see, by the word `done` typed. Those last go in
`KOS-install\setup-progress.json` (step names and times), so it can be closed
at any point and carries on when opened again. A command that fails is tried
again on Enter, or after `signin`, with a new sign-in; its step isn't passed.

## The update: `kos update`

[`update.js`](./update.js) asks the central library which release is the
newest. If it is newer than this package's:

1. It downloads that release's zip from GitHub (Windows' own `curl`) into
   `update-files`, and uses it only if its SHA-256 is the one the library
   names, it is a KOS package, and it says it is that release.
2. It unpacks it beside the old one, then the two change places: `clasp`,
   each other file that differs, and `code` last, since `code` says which
   release this is. `node.exe` is renamed, since Windows won't overwrite a
   program that is running. A step that fails undoes the ones before it. The
   teacher's own files in the folder stay.
3. The new release's own `update.js` pushes everything, asks for a permission
   the release added (`approvals.json`), and opens the Teacher Dashboard.

It can be closed at any point. `update.json` in the install's folder says
which release was last pushed whole (any `kos push` with no `--only` that
finished), so a release in place but not pushed is pushed next time, and so is
a newer package someone unzipped by hand. If a window closed in the middle of
step 2, **Update KOS.cmd** puts the old folder back and does it again. A second
window opened meanwhile says so and stops.

The steps the Central Ledger needs after that (new tabs and columns, new jobs,
the prompts tab) it does by itself: it sees that its release number changed
and starts them, within half an hour (`35d_AfterUpdate.js`).

## The commands

`kos login`, `kos start "<name>"`, `kos bind`, `kos push`, `kos verify`,
`kos notebooks` ([the notebooks' Docs](../notebook-publish/README.md)):
each one a call to `tools/clasp-sync/run.js` or the package's clasp
([`kos.js`](./kos.js); `kos help` lists them). The install's registry is
`%USERPROFILE%\KOS-install`, outside the package, so a newer package uses
the same install; `KOS_REGISTRY` points elsewhere.

## Updating the pins

- **Node:** `NODE_VERSION` and `NODE_SHA256` in `build.js`, the hash from
  `https://nodejs.org/dist/v<version>/SHASUMS256.txt` (the `win-x64.zip` line).
- **clasp:** the version in `clasp/package.json`, then in `clasp/`
  `npm install --package-lock-only --ignore-scripts`. If googleapis changed
  its index files' form, the trim stops the build and says which line.

Tests: `tests/tools/installer.test.js`, the walkthrough's,
`tests/tools/installer-setup.test.js`, and the update's,
`tests/tools/installer-update.test.js` (on Windows, in the workflow,
`tests/tools/installer-update-windows.js`, with the update's other tests).
