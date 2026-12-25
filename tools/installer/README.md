# tools/installer: the teacher's installer package

One zip a teacher unzips on a Windows laptop and runs with nothing else
installed and no admin rights: the official Windows `node.exe`, clasp, the
code, and the `kos` launcher. Nothing in it downloads anything when it runs.

```
node tools/installer/build.js            # dist/KOS-installer-<commit>.zip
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
help`, `kos whoami`, `kos start` refusing with no one signed in, and `Set up
KOS.cmd` up to its sign-in). A pull
request that touches the installer stops there. To publish: push a tag
`installer-<name>` (`git tag installer-2026-12-20 && git push origin
installer-2026-12-20`), or **Actions → Installer package → Run workflow**
with a tag name. The zip becomes that tag's GitHub release, only after the
Windows run passed. The repo is public, so a teacher downloads it from the
release page with no account.

## In the package

| Path | What |
|---|---|
| `KOS/Set up KOS.cmd` | the setup walkthrough, `kos setup` |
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

Tests: `tests/tools/installer.test.js`, and the walkthrough's,
`tests/tools/installer-setup.test.js`.
