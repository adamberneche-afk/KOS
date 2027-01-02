# Connecting leader-hub to a cas-ccps Teacher Dashboard

**What this is:** a one-time setup, done once per teacher deployment, that
lets leader-hub become a live client of that teacher's cas-ccps pacing
guide and competency registry instead of leader-hub keeping its own frozen
local copy (Say/Do Ledger D1, Addendum 24, "Option D" from the plan's own
merge-feasibility analysis).

**Why this needs its own deployment, separate from the existing Teacher
Dashboard URL:** the human-facing dashboard is deployed `access: DOMAIN` —
Google's own edge-level sign-in check enforces that before any of this
project's code runs, and that edge check is built around interactive
browser navigation, not a background `fetch()` call from a different page.
leader-hub's request instead carries its own proof of identity — a Google
ID token, verified inside this project's `doPost()` (see
`07_TeacherDashboard.js`'s "LEADER-HUB JSON API" section) — so this second
deployment needs Google's edge check *out of the way* entirely, not
replaced by a laxer one: a `DOMAIN`-restricted edge is built to answer with
an interactive sign-in redirect when it can't cleanly authenticate a
request, and a machine caller expecting a JSON response has no way to
complete that redirect — it would just receive an HTML login page instead
of data. That means: same project, same code, a **second** web-app
deployment with `access: ANYONE_ANONYMOUS`, so nothing at Google's edge
ever stands between the request and `doPost()`'s own real check.
(**Correction**: an earlier version of this doc justified this by claiming
`EmailBridge.gs` uses the same `ANYONE_ANONYMOUS` setting — checked
directly against `EmailBridge.gs`'s own header comment, `leader-hub`'s
`appsscript.json` [`"access": "DOMAIN"`], and `leader-hub/README.md`: it
doesn't. `EmailBridge.gs` is actually deployed `access: DOMAIN`. leader-hub's
`callGAS()` used to reach it with a plain, credential-less cross-origin
`fetch()`; since 2026-10-22 leader-hub is served by that project and
`callGAS()` uses `google.script.run`, so the comparison no longer applies.
The connection to cas-ccps is still a browser `fetch()` with an ID token.
None of this changes the recommendation below: `ANYONE_ANONYMOUS` is still the right setting for this specific
deployment, justified on its own merits above, independent of what
`EmailBridge.gs` happens to use.)

This does **not** weaken the human-facing dashboard's own security model —
that deployment (and its `access: DOMAIN` setting) is untouched. The new
deployment is a second, independent front door onto the same code, and
`doPost()`'s own token check decides whether a request to its JSON API gets
anything back. `doGet()` answers there too, with the small page anyone but the
teacher sees; "Before the second deployment" below says what that means.

## Blocked today: this needs a Cloud project the district account can't create

**Read this before starting.** Step 1 below needs a standard Google Cloud
project, because an OAuth Client ID can only be created inside one. GCP
access is **disabled for the ccpsnet.net organization**. That was confirmed
directly when cas-ccps's custom Studio steps hit the same wall (see
`tools/gas-lint/gcp-map.json`). On the live teacher-dashboard,
`runLeaderHubConnectionCheck` reports `LEADER_HUB_OAUTH_CLIENT_ID` unset
(checked 2026-09-26), so this setup has never been completed.

What that leaves:

- **Confirm the block**: open console.cloud.google.com with the ccpsnet.net
  account. If the organization block appears, nothing below can be done
  from that account.
- **Ask a Workspace admin** to enable GCP for the account, or to create the
  client for you. One client serves every teacher, so this is a single
  request.
- **A client from a project outside the organization** is untested. It
  can't use the **Internal** user type in step 2, which only works inside
  the organization, and the district would have to allow that third-party
  app to sign in ccpsnet.net users.

- **No Cloud client at all, server to server (being tested, 2026-10-23).**
  Since leader-hub runs on the server, it could send CAS Apps Script's own
  OpenID token (`ScriptApp.getIdentityToken()`) instead of a browser
  sign-in. That needs no client to register and no page origin. Whether
  this account issues that token is unknown. To find out: push leader-hub
  (its manifest now asks for the `openid` scope), run
  `checkCasServerSignIn()` from leader-hub's Apps Script editor, approve
  the prompt once, and read its log. It reports the token's `aud` and
  email and whether Google verifies it; if leader-hub's Settings has the
  CAS API URL, it also sends CAS one read-only `getPacingGuide`. If that
  works, CAS's `LEADER_HUB_OAUTH_CLIENT_ID` is set to that `aud`, and the
  page would call CAS through the server instead of signing in. That
  change isn't made yet.

Until one of those happens, leader-hub keeps working from its own local
pacing data and the connection stays off. Both halves of this dependency
are declared in `tools/gas-lint/gcp-map.json` (`google-oauth-client`), and
that is where the status changes once a client exists.

## Before the second deployment

A web app serves the whole project, so a visitor to the second URL is a caller
of every public function in the Teacher Dashboard, and one with no account is
a **blank** caller. Each function must therefore do one of two things:

- **Refuse a blank caller** (`_isAuthorizedTeacher_()`,
  `requireScriptOwnerInteractive_()`). Every function that returns student
  data does, or ends in `_`, which no page can call.
- **Let one through** (`requireScriptOwner_()`), because a trigger can be
  blank as well. Only four do: `runWeeklyParentReportPrep()`,
  `unlockReadyParts()`, `updateAllStudentProfiles()` and
  `reportDeployVersion()`. They return counts or nothing, never a student's
  record.

`tests/cas-ccps/script-owner-guard.test.js` holds that list; read a new name on
it before you add it. The four can still be *started* by a stranger once the
second deployment exists. **Before you make it, give them a check that tells a
trigger from a visitor**, or serve the JSON API from a project of its own.

## One-time: register the OAuth Client ID (do this once, not per teacher)

leader-hub is one app — every teacher's Teacher Dashboard checks incoming
requests against the *same* registered Client ID, the same way every
teacher's dashboard already checks incoming requests against their own
`TEACHER_EMAIL`.

1. In [Google Cloud Console](https://console.cloud.google.com), create or
   select a project.
2. **APIs & Services → OAuth consent screen** → User Type: **Internal**
   (this app is only ever used by accounts in this Workspace domain —
   Internal apps skip Google's external-app verification review entirely).
3. **APIs & Services → Credentials → Create Credentials → OAuth Client ID**
   → Application type: **Web application**.
4. **Authorized JavaScript origins**: add the origin leader-hub's page runs
   on. Since 2026-10-22 leader-hub runs only as its own Apps Script web app
   (the standalone `student-leader-hub.html` file is retired). Apps Script
   serves a web app's page from its own `https://…-script.googleusercontent.com`
   address, not from `script.google.com`, so read the exact value from the
   app itself: open leader-hub's web app URL with `?diag=1` added and copy
   the **Page origin** row (the row below it says whether Google's sign-in
   library loads there). Google doesn't document that address as fixed, so
   if sign-in stops working after a new deployment, check the row again.
5. Save. Copy the generated Client ID — this is a public value, safe to
   paste into leader-hub's Settings (see below) and safe to set as a
   Script Property; it is not a secret.

## Per teacher: two Script Properties + one extra deployment

For each teacher's Teacher Dashboard project:

1. **Script Properties** (Project Settings → Script Properties; in an
   install `TEACHER_EMAIL` comes from the build's install values instead,
   and a Script Property set here still wins):
   - `LEADER_HUB_OAUTH_CLIENT_ID` — the Client ID from the step above (same
     value for every teacher).
2. Read "Before the second deployment" above. Then **Deploy → New deployment →
   Web app**:
   - Execute as: **Me**
   - Who has access: **Anyone** — Apps Script's UI usually labels this
     "Anyone" without further qualification; confirm it does *not* require
     the caller to be signed in (this is the `ANYONE_ANONYMOUS` API value —
     the point is no sign-in challenge at Google's edge at all, so
     `doPost()`'s own OAuth-token check is the only real gate a request
     passes through).
   - This creates a **second** `/exec` URL, distinct from the existing
     Teacher Dashboard URL used for the human-facing UI. Copy it.
3. Paste that second URL into leader-hub → Settings → "Connect to CAS"
   → cas-ccps API URL, along with the same OAuth Client ID from
   the registration step above.
4. Add that second deployment's ID to
   `clasp-registry\cas-ccps\teacher-dashboard\deployments.txt`, next to the
   human-facing one. `tools/clasp-sync/run.js` only promotes the deployments
   listed there. An unlisted one stays on its old version, and leader-hub
   keeps calling old code after every push.

## What this actually exposes

`doPost()`'s three actions today are `getPacingGuide` (every pacing
unit — dates, objectives, competency IDs, vocabulary), `getCompetencyRegistry`
(this teacher's visible competency rows), and `getRoster` (this teacher's
student **name + email + period** — see below) — all read-only, all require
a verified ID token whose email matches this deployment's own `TEACHER_EMAIL`
before anything is returned. SCR read/write is deliberately not implemented
yet — see `07_TeacherDashboard.js`'s own comment on why, and the plan file's
Addendum 24 for the tracked follow-up.

`getRoster` is the **first** of these three actions to return student PII
(name, email, and a free-text period field) rather than curriculum data —
see `FERPA_DATA_MAP.md` for how this trust surface is tracked. It exists to
fix a real gap (Addendum 26): leader-hub's own SCR grading grid had no
student-email field at all and no way to link its roster to cas-ccps's
email-keyed records. leader-hub links its own roster to this data by
name-matching, entirely client-side — nothing about how leader-hub stores
or uses this data is controlled from this end beyond the OAuth-token gate
already described above.

## Re-consent note

Adding `https://www.googleapis.com/auth/script.external_request` to this
project's OAuth scopes (needed for `UrlFetchApp` to reach
`oauth2.googleapis.com`) means an existing deployment will prompt for
re-authorization the next time it's redeployed — expected, not a bug.
