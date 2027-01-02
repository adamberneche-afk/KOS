# Deployment runbook: the push by hand, when run.js can't run

**The push is `node run.js --latest`** (`kos push` in an install made with
the installer): see [`README.md`](./README.md#runjs--the-whole-push-from-cmdexe).
**A new install is [`cas-ccps/docs/SETUP_GUIDE.md`](../../cas-ccps/docs/SETUP_GUIDE.md)**
(`run.js --bind`, the install values, Finish Setup). This page is the
fallback: the clasp steps `run.js` automates, for the day it can't run. The
longer runbook this replaced (per-project `clasp create`, the sandbox
walkthrough, `studio-steps`) is archived:
[`archive/2026-27-Q2/tools/clasp-sync/DEPLOYMENT_RUNBOOK.md`](../../archive/2026-27-Q2/tools/clasp-sync/DEPLOYMENT_RUNBOOK.md).

## Option 2: who pushes to production

A GitHub Actions job may push to sandbox copies as often as it likes
(3.5). Only the operator, at their own keyboard and already signed in to
clasp, pushes to the real account where students are. No production
credential lives anywhere but that machine. This is SMP-004's air gap as
the repo applies it (`KILL_SWITCH_PROTOCOL.md`): a person deciding in the
moment, nothing automatable.

## Part 0: check clasp's account

```
clasp show-authorized-user
```

Check the address against the account that owns the project. `run.js`
does this itself for an install (`install.json`'s account).

## 3.5 The sandbox CI

`.github/workflows/gas-lint.yml`'s `sandbox-deploy` job pushes sandbox
copies of the trigger-driven projects and the dashboards after the checks
pass; it never reaches production. Setting it up:
[`SANDBOX_CI_SETUP.md`](./SANDBOX_CI_SETUP.md).

## 3.6 Promotion by hand

The projects and their files are `tools/gas-lint/project-map.json`; the
build for one project is `node tools/clasp-sync/sync.js <project>`, into
`cas-ccps/.clasp-build/<project>/` (kos-personal and leader-hub push from
their own folders). Put the project's `.clasp.json` (its real Script ID)
in that folder first.

**A project run by triggers or menus** (the Central Ledger, the Unified
Manual, the master student template, the two cloned sheets, the Family
Mail Sentinel): `clasp push` is the release. There is no version buffer,
so look at the diff first.

```
node tools/clasp-sync/sync.js central-ledger
cd cas-ccps\.clasp-build\central-ledger
clasp push
```

**A web app** (both dashboards, kos-personal, leader-hub): `clasp push`
updates only HEAD (the `/dev` URL). The `/exec` URL moves when a version is
cut and the existing deployment is pointed at it:

```
clasp push
clasp version "what changed"
clasp list-deployments
clasp update-deployment <the existing deployment ID> --versionNumber <the number clasp version printed> --description "what changed"
```

Never `clasp create-deployment` to promote: it makes a new `/exec` URL, and
everything holding the old one keeps the old version. Rolling back is the
same `update-deployment` with the previous version number (`run.js
--rollback-to <n>` does it for you).

Each deployed project stamps the commit it was built from (its
`DeployVersionMarker` file); `reportDeployVersion()` logs it, and
`tools/deploy-drift/` compares it with `main`.
