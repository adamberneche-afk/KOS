# One registry per install

`run.js` pushes whichever install its `--registry` folder describes. Since
2026-11-30 (packaging step 3, `archive/2026-27-Q2/meta/PLAN_2026-11.md`), a registry can say
which install it is, and `run.js` holds every push to it. One machine can
hold the operator's install and a pilot teacher's, each in its own folder.

## Start an install

On a teacher's Windows laptop, the installer package
([`tools/installer/`](../installer/README.md)) runs these same steps with
its own Node and clasp: `kos start`, `kos bind`, `kos push`, or all of
setup in one window, `kos setup`.

```
node run.js --init C:\installs\pilot-8110 --name "Pilot 8110" --account teacher@school.example
```

It makes the folder (outside the repo, and only if it doesn't exist or is
empty) with:

- `install.json`: the install's name, the Google account that owns it, and
  its projects: the six CAS projects. kos-personal and leader-hub are the
  operator's own systems and are left out; `family-sentinel` is optional
  (add it to `projects` to push it).
- `notebooks.txt`: the notebooks every full push writes into Google Docs,
  `guides` (the user guides) and `rtp-teacher` (the teacher's own thinking
  partner; [`cas-ccps/teacher-rtp/`](../../cas-ccps/teacher-rtp/README.md)),
  each notebook the publisher marks for a teacher.
  The context, code and course notebooks are the operator's until lesson
  rights are confirmed.
- `cas-ccps\<project>\README.txt` in each project's folder, saying what goes
  there and at which step of `cas-ccps/docs/SETUP_GUIDE.md`.

Nothing is pushed and clasp isn't called. The notebooks need the push's
clasp sign-in; until it exists, a push reports them not written and pushes
all the same. Then follow the setup guide,
signed in to clasp as that account, with `--registry C:\installs\pilot-8110`
on every run.

## Make the projects: `--bind`

```
node run.js --registry C:\installs\pilot-8110 --bind
```

Run it twice. The first, before the setup wizard (setup guide step 2), makes
the Unified Manual (a new Doc and its project), the master student template
(the same) and the two dashboards (standalone). The second, after the wizard
(step 3), binds a project to each file the wizard made. It finds them itself:
[`install-files.js`](./install-files.js) reads the IDs the wizard wrote into
the Manual's Doc, with clasp's own sign-in, and checks that each is this
account's own spreadsheet and not in the trash. If the Doc can't be read, it
looks for the files by name and takes a name only one file has. When it
can't be sure it says why and binds nothing; the link can then be given by
hand: `--bind central-ledger=<link> rubric-response-sheet=<link>` (or the
bare file ID).

Each project is made with `clasp create` in a scratch folder, as the
install's account (the same check as a push), and its script ID, with the
file's ID when it has one, goes in the project's `.clasp.json` in the
registry. A project already there is never made or bound again. A link given
for one bound by hand (`clasp clone` records no file) adds its file's ID,
which the builds need; another file's link is refused. Nothing is pushed.
It ends with what to do next.

With the account's Apps Script API off, the first project fails, nothing is
made, and the run says which switch to turn on and exits 3. The dashboards
are made first for that: a project with a new Doc would leave the Doc behind.

## What an install changes in a run

- **The account.** Before anything is read or pushed, `run.js` asks
  `clasp show-authorized-user` and stops unless clasp is signed in as the
  install's account ("Nothing was pushed. Run clasp logout, then clasp
  login as …"). This is the guard against pushing one teacher's build into
  another's projects.
- **The projects.** A run without `--only` runs the install's projects
  only; `--only` naming another one is refused.
- **The settings it already knows.** Four projects' builds get
  `zz_InstallValues.js` (`INSTALL_VALUES_FOR` in `run.js`), so nobody types
  them. The Ledger's ID and the student template's come from what `--bind`
  recorded (each `parentId`), `TEACHER_EMAIL` from `install.json`, and the
  dashboards' addresses from their `deployments.txt`. `KOS_RELEASE` is the
  checkout's release, `KOS_PROMPT_VERSIONS` its prompts' versions, and
  `KOS_LIBRARY_ID` the [central library](../kos-library/README.md)'s sheet,
  looked up in Drive by its fingerprint and kept in the registry's
  `library.json`:

  | Build | Gets |
  |---|---|
  | `teacher-dashboard`, `student-dashboard` | `CENTRAL_LEDGER_SS_ID`, `ADMIN_SS_ID`, `TEACHER_EMAIL`, `STUDENT_DASHBOARD_URL`, `TEACHER_DASHBOARD_URL`; the Teacher Dashboard `KOS_RELEASE` too |
  | `central-ledger` | `CENTRAL_LEDGER_SS_ID`, `MASTER_STUDENT_TEMPLATE_ID`, `STUDENT_DASHBOARD_URL`, `TEACHER_DASHBOARD_URL`, `KOS_LIBRARY_ID`, `KOS_RELEASE`, `KOS_PROMPT_VERSIONS` |
  | `unified-manual` | `TEACHER_DASHBOARD_URL` |

  A Script Property wins over them, and so does a `_CONFIG` row for a shared
  setting. The student template gets none: a student can open its code, and
  each student's doc carries the link KOS puts in it. Each run says which
  names it built in and which it doesn't know yet, never a value. Before the
  Ledger is bound the dashboards get none. A library the account can't see
  is said, and the push goes on without it.
- **A new permission** is also written to `approvals.json` in the registry,
  for **Update KOS** to ask for ([`tools/installer/`](../installer/README.md)).
- **The first deployment.** A dashboard with no `deployments.txt` gets one:
  push, a version, `clasp deploy`, and its ID written to `deployments.txt`.
  Until both have one, the dashboards are pushed first, so the other builds
  in the same run carry their addresses, and both go once more at the end of
  that run, so each carries both. After that the Teacher Dashboard goes last,
  and carries the release before when another project failed, so its update
  notice stays. The Central Ledger's build has the release too: when it
  changes, the Ledger does the steps after an update by itself (35d). An address is written in the school-account form
  (`…/a/macros/<domain>/s/<id>/exec`): a student's doc uses no other.

A registry without `install.json` (the operator's, older than this) runs as
before: every project, no account check (`run.js` says so), and no install
values or first deployments.

## Still open for packaging

- **The order of the first install** (setup guide gap 2) is checked by
  running it: packaging step 4, a sandbox install from the guide alone. A
  sandbox rehearsal (2026-12-13) found one question for it: the review
  form's dropdowns, built before the course data is imported.
- The Canvas cartridges (gap 4) closed 2026-12-13: `build-canvas-cartridge.js
  --student-url <url> --out <folder>` builds an install's own.

Tests: `tests/tools/clasp-run.test.js` (`--init`, `--bind`, the account
check, the project list, the settings built in, the library and the first deployment), `tests/tools/install-files.test.js` (finding the
wizard's files).
