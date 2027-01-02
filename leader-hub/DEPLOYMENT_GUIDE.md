# leader-hub Deployment Guide

> ## ✅ STATUS (2026-09-05): DEPLOYED AND LIVE — all 6 AI Flows verified
>
> leader-hub is fully deployed on the `ccpsnet.net` account: code pushed
> (9 files, matches `tools/gas-lint/project-map.json`'s `leader-hub:app`
> list exactly), two Web App deployments live, OAuth already authorized
> from an earlier partial attempt, and all six AI Flows
> (`EMAIL_COMPOSE`, `ARCHIVE_INSIGHTS`, `WBL_INSIGHTS`, `LP_ASSIST`,
> `FIN_ANALYSIS`, `BRAG_EMAIL`) built in Studio and confirmed live —
> `checkAiFlowFixtures()` showed all six moved from `PENDING` to
> `COMPLETE`, and `checkAiFlowBinding()` reported 6/6 rows in a state the
> code can act on. Nothing further needed here; see `HISTORY.md`'s
> 2026-09-05 entry for the full build process and what to reuse building
> the next Studio integration in this repo (cas-ccps's and kos-personal's
> included).
>
> *(The banner above is the 2026-09-05 first-deploy record. Since then
> the project has grown to the file list in `tools/gas-lint/project-map.json`,
> and since 2026-10-22 LeaderHub runs only as this web app: the page loads
> its data from the server and keeps nothing in browser storage. The steps
> below are current.)*
>
> **A pre-existing project shell, same pattern as kos-personal.** Before
> pushing, `leader-hub/.clasp.json` already held a real script ID and
> `clasp deployments` already listed an unlabelled `@1` deployment and a
> dev `@HEAD` one — meaning a prior session had gotten partway through
> this exact guide (project created, OAuth granted) and stopped before
> finishing. Skipped `clasp create` entirely (it would have made a
> duplicate project) and pushed straight into the existing one. Check
> `.clasp.json` for a real (non-placeholder) `scriptId` before running
> Phase 1 of this guide from scratch — it may already be done.

First deploy of `leader-hub:app` — from this repo to a live Apps Script Web
App. leader-hub had never been pushed *with real content* before 2026-09-05
(see the status banner above), so this document is written as a
from-scratch deployment, not a catch-up — but check for a pre-existing
project shell first, per that banner.

Peer documents: `cas-ccps/DEPLOYMENT_HANDOFF.md` and
`kos-personal/DEPLOYMENT_GUIDE.md`. This one existed only as a description
inside `README.md`'s clasp section plus a Flow-building doc that assumes the
script is already deployed, which meant the actual sequence lived nowhere and
got dictated from memory each time. That is the gap this closes.

**Who runs this.** Every command here runs at the operator's own keyboard,
against their own already-authenticated Google account. Per SMP-004 an agent
session must never `clasp push` or `clasp deploy` to production — it can
prepare the code and hand over the exact commands, which is all this document
is.

---

## What you do NOT need: a Cloud project

Unlike `kos-personal/DEPLOYMENT_GUIDE.md`, there is **no Phase 1 here**.
leader-hub needs no Google Cloud project, no API key, and no add-on
publication. Its AI work crosses the Bifurcation Boundary
(`EmailBridge.gs`, the AI queue section): Apps Script writes a job row, a hand-built
Workspace Flow generates the text with the Workspace account's own built-in
Gemini access, and writes the result back. Nothing in this system calls a
model or holds a key.

That is worth stating rather than leaving implicit, because the repo has been
bitten from both directions:

- **cas-ccps** built 8 custom Workspace Studio steps (2,113 lines) that need
  a standard Cloud project, and the district has GCP switched off. They
  pushed successfully and never appeared in Studio's step picker. leader-hub
  has no custom steps, so that wall cannot reach it.
- **The opposite mistake**, also already made here: reading a deployment
  doc's "every future deploy uses the same GCP project" as evidence a
  *standard* project exists. It isn't — configuring an OAuth consent screen
  and enabling an API both happen in the default project Apps Script creates
  on its own, and no project in this repo has ever had a standard one linked.

If you ever find yourself wanting a key for leader-hub, that is a signal the
design has drifted. See `tools/gas-lint/gcp-map.json`, which leader-hub is
deliberately absent from, and gas-lint's Check G, which will error if a live
GCP dependency appears here undeclared.

---

## Phase 1 — Connect clasp

```bash
cd leader-hub
clasp login                      # once per machine, against the real account
clasp create-script --type webapp --title "LeaderHub"   # no live project exists yet
# — or, if one already exists —
clasp clone <scriptId>
```

> **clasp v3 renamed most of these verbs**, and the old names fail with
> unhelpful errors rather than a "renamed" hint. The ones this guide
> uses: `create-script` (was `create`), `create-deployment` (was
> `deploy`), `open-web-app` (was `open`). Confirmed against a live v3
> install; if a command here errors out, check `clasp --help` before
> assuming the project is misconfigured.

Then copy the template and fill in the real ID:

```bash
cp .clasp.json.template .clasp.json    # drop the _comment key
# set "scriptId" to the real value; leave "rootDir": "."
```

`.clasp.json` is gitignored on purpose — real script IDs are never committed,
the same convention this repo uses for Sheet and Doc IDs living in Script
Properties rather than source.

**This bites every fresh checkout.** A ZIP download or new clone has no
`.clasp.json`, and `clasp push` then fails with exactly
`Project settings not found.` — which reads like a clasp installation
problem rather than a missing file. Recreate it before pushing; a
one-liner works if you don't want the template:

```powershell
'{"scriptId":"<YOUR_SCRIPT_ID>","rootDir":"."}' | Out-File -Encoding utf8 .clasp.json
```

## Phase 2 — Regenerate the front end, then push

`student-leader-hub.html` is **generated**. Never hand-edit it; edit the
fragments under `src/` and reassemble:

```bash
node tools/leaderhub-build/build.js          # from the repo root
node tools/leaderhub-build/build.js --check  # verifies it is in sync
```

Then, from `leader-hub/`:

```bash
clasp push --force
```

`--force` is not optional in practice: without it clasp prompts before
overwriting the manifest, and in a non-interactive shell that means
`appsscript.json` — the file carrying `oauthScopes` and the webapp
settings — quietly does not go up while every other file does. A push
that reports success while leaving stale scopes live is exactly the kind
of failure this guide exists to prevent.

> **The one gotcha that fails silently.** `.claspignore` here is an
> **allowlist** — `**/**` followed by explicit `!` un-ignores. A file that
> isn't listed is skipped by `clasp push` with no warning: it appears to
> deploy and simply does not exist in the project. If you add a `.gs` file,
> add it to `.claspignore` *and* to `leader-hub:app` in
> `tools/gas-lint/project-map.json`. The project-map entry is the
> authoritative file list; prose lists elsewhere point at it rather than
> re-enumerating, because that duplication has drifted twice already.

Verify the push landed by opening the editor (`clasp open-script`, or the
project's URL directly) and confirming every file in the project-map entry
is present. `clasp push --force` also prints the file list it pushed —
check `appsscript.json` and `student-leader-hub.html` are both in it.

## Phase 3 — Deploy as a Web App and authorize

The manifest already carries the deployment settings, so don't set these by
hand in the UI — `appsscript.json` declares `"executeAs": "USER_DEPLOYING"`
and `"access": "DOMAIN"` ("Execute as: Me · Access: Anyone in your domain").
Execute-as-Me is load-bearing for the Organizations feature: whoever deploys
owns the backing spreadsheets, so a co-advisor never needs Drive sharing of
their own. They join with a share code (`<orgId>@<this /exec URL>`, from
**📋 Copy share code** in Settings → Organizations), and their own LeaderHub
relays to this deployment server-side (`lhOrgSyncCall`).

```bash
clasp create-deployment --description "v1"
clasp list-deployments                   # lists IDs; the newest is yours
clasp open-web-app --deploymentId <id>   # or open https://script.google.com/macros/s/<id>/exec
```

That `create-deployment` is for the **first** deployment only. Every later
release updates the same deployment in place, so the `/exec` URL never
changes. Use `tools/clasp-sync/run.js`: `node tools/clasp-sync/run.js --latest --head-only --only leader-hub`
pushes to HEAD for testing at `/dev`;
`node tools/clasp-sync/run.js --latest --only leader-hub` releases. See
`tools/clasp-sync/README.md`. Put the new deployment's ID in the
registry's `leader-hub\deployments.txt` so `run.js` keeps it live.

Then in the editor: **Deploy → Test deployments** (or Run any function once)
and complete the OAuth consent prompt. The manifest declares its scopes
explicitly — `script.send_mail`, Drive, Docs, Sheets, `userinfo.email`,
`openid`, `script.external_request` and `script.scriptapp` — and **no Gmail scope at
all**. Gmail was removed while chasing the consent-dialog crash, which
turned out to have other causes (see `docs/oauth-crash-and-diagnostics.md`'s "Fixed — the
OAuth-consent-dialog crash"), so adding it back is a separate decision. Once a manifest lists `oauthScopes` explicitly, GAS stops
auto-detecting: a scope that isn't listed fails at the call site, often
silently inside a `try/catch`. gas-lint's Check E validates that list
against actual service usage, so run `node tools/gas-lint/check.js` before
pushing if you added any service call.

> **Changing `oauthScopes` forces a re-authorization on next load.** That
> was once suspected of causing the consent-dialog crash; it wasn't. The
> crash is fixed (see `docs/oauth-crash-and-diagnostics.md`).

## Phase 4 — One Script Property, then nothing else by hand

Set **`OWNER_EMAIL`** once (Project Settings → Script Properties) to the
Google account this deployment belongs to. `doGet()` (`Code.gs`) serves the
app only to that account, and every function the page calls checks it
(`_lhRequireOwner_`). Until it is set, the page shows "Not authorized" to
everyone, including you. That is by design.

Nothing else needs setting. All three backing spreadsheets
self-provision on first use — `_getAiQueueSheet_()` ("LeaderHub AI Queue"),
`_getLhDataSpreadsheet_()` ("LeaderHub Data") and `_getOrgSyncSpreadsheet_()`
("LeaderHub Org Sync") each create their file and record its ID in a Script
Property if the property is unset.

One consequence worth knowing, because it is a silent failure: if one of
those spreadsheets is later **deleted or moved somewhere the script cannot
read**, the getter creates a *new* file and stores the new ID — while every
Workspace Flow trigger stays pointed at the old one. `runLeaderHubPreflight()`
checks exactly this.

Serving the front end from this deployment also means no Email Bridge URL
needs configuring: the page is same-origin with the script, so `callGAS()`
goes over `google.script.run`. (The Settings bridge-URL field for the
standalone file went with that file, 2026-10-22: LeaderHub runs only as
this web app.)

**Where your data lives.** `doGet()` reads everything once
(`lhBootData_`, `Data.gs`) and writes it into the page as
`window.__LH_BOOT__` before the app's scripts run. Every change is saved
straight back: settings-shaped keys as Script Properties named
`LH_CONFIG__<key>` (`LH_CONFIG_KEYS`, `Config.gs`), records as tabs in the
"LeaderHub Data" spreadsheet (`LH_DATA_TABS`, `Data.gs`), SCR scores per
cell in its `scr_scores` tab (`SCR.gs`). Nothing is kept in browser storage. If a save fails, a red
"N changes not saved yet — retrying" bar appears with **Retry now**; if the
server's data can't be read at load, the page says so and refuses to save
rather than start empty.

**Moving data from the old standalone file.** Open the old
`student-leader-hub.html` from disk in the browser that holds the data: it
shows "LeaderHub now runs as a web app" with **Export everything**. In the
web app, open Settings → Your Data → **⬆️ Import Backup** (the old page calls
it "Settings → Import") and choose that file; it merges into the server copy
(`lhImportIntoServer_`) and replaces nothing. Then use **Clear this browser's copy** on the old
page. Data an earlier *web app* version left in its own browser storage
moves automatically on the first load (`lhMigrateFromBrowser_`).

## Phase 5 — Verify, from the Run dropdown

In order. Full detail in `LEADERHUB_AI_FLOW_SETUP.md`'s "Fastest path"
section.

| # | Function | What a pass means |
|---|---|---|
| 1 | `syncAiPromptsToSheet()` | Writes the `AI_Prompts` tab, so a Flow can read its system prompt from a chip instead of carrying a pasted copy. First because the preflight below checks for it — re-run it after any prompt edit, and `checkAiPrompts()` reports drift. |
| 2 | `runLeaderHubPreflight()` | Queue spreadsheet reachable, both tab header rows matching the code, prompts synced, every job type carrying a prompt. Read-only — safe to run any time, against anything. |
| 3 | `checkAiQueueSchema()` | The header rows match the constants the code indexes **by position**. Worth running on its own whenever something behaves oddly: the Flow writes `Status`/`Result` back by position too, so drift breaks both directions with no error on either side. `repairAiQueueSchema()` fixes it, and refuses while data rows are present. |
| 4 | `runAiFlowCanary()` | The whole Apps Script half works — queue, poll, hand back once, delete, count. The Flow is **stubbed deliberately**, so this says nothing about whether any Flow exists. Its value is localisation: after a pass, a remaining failure is in the Flow. |
| 5 | `installAiFlowFixtures()` | Plants one `PENDING` row per job type, so all six Flows have something to match. |
| 6 | `checkAiFlowFixtures()` | **The real test, and the only honest one.** Run it after the Flows have had a chance to fire. A fixture whose `Status` moved off `PENDING` proves that Flow is live. One still `PENDING` means nothing has ever touched that type — regardless of what the Flow UI says, because a Flow that matched zero rows reports a green "Run Completed" too. |

Steps 1-4 are worth running before the Flows exist: they establish that
everything on this side of the boundary is sound, so anything that fails
afterwards is the Flow. Steps 5-6 only mean something once Phase 6 is done.

## Phase 6 — Build the six Flows

`LEADERHUB_AI_FLOW_SETUP.md`, Step 2 onward. One Flow per job type (or one
branching on `Type`). Point each at the `AI_Prompts` tab for its prompt text
rather than pasting it, so a prompt change is a `clasp push` plus
`syncAiPromptsToSheet()` instead of six hand-edits in the Workspace UI.

Every AI feature degrades gracefully to a local/template draft when no Flow
is connected, so the app is usable before this phase — the Flows add the
drafting, they are not a hard dependency.

---

## Troubleshooting: the failure modes that don't announce themselves

**A red "Something went wrong" banner, or a blank page.** The banner is
this app's own `window.onerror` handler showing an error; the URL it cites
(`userCodeAppPanel?createOAuthDialog=true`) is just where Apps Script
serves the page, not where the fault is. Don't guess. Open the same
deployment with `?diag=1`, then `?diag=probe` (see `docs/oauth-crash-and-diagnostics.md`'s
"Diagnosing a broken page without DevTools"):

- `?diag=1` shows the page as Apps Script holds it. A healthy page has
  every block named, none over 70,000 characters, and 0 `sourceURL`
  comments.
- `?diag=probe` lists which blocks ran and every error with its block and
  line.

The `Unexpected identifier 'style'` banner of September 2026 was fixed
this way (`docs/oauth-crash-and-diagnostics.md`'s "Fixed" section).

**Settings, data or SCR scores not reaching the server.** `?diag=1`'s
"Settings sync call" should read OK. The browser can only call public,
owner-checked functions (`lhGetAllConfig` and the rest in `Code.gs`); a
call to a name ending in `_` fails before it reaches the server, and
gas-lint rejects one.

**`Project settings not found.` on `clasp push`.** No `.clasp.json` in
this directory — it is gitignored, so every fresh checkout needs it
recreated. Phase 1.

**A Flow reports "Run Completed" and nothing happened.** It matched zero
rows. That is reported identically to success. `checkAiFlowFixtures()` is the
distinguishing test — never the Flow's own run log.

**A file you added isn't in the deployed project.** `.claspignore` is an
allowlist; see Phase 2.

**A Flow writes results into the wrong cell, or jobs sit `PENDING` forever.**
Header drift on `AI_Queue`. `checkAiQueueSchema()`.

**Everything works, then stops after a Drive cleanup.** A backing spreadsheet
was deleted or moved; the getter silently made a new one and the Flow
triggers still point at the old. Phase 4, and `runLeaderHubPreflight()`.

**An `UrlFetchApp`/service call fails inside a `try/catch` with no message.**
A missing OAuth scope. The manifest lists them explicitly, so nothing is
auto-detected. `node tools/gas-lint/check.js`.

**Fixture rows you forgot to remove.** They leak nothing —
`checkAiJob_`'s sweep clears anything older than two hours, whatever its
status — but `removeAiFlowFixtures()` takes them out immediately.
