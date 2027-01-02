# LeaderHub's permissions (S4)

Sprint 8.9 (`archive/2026-27-Q2/meta/design/RESILIENCE_DESIGN.md`, S4): each scope in
[`appsscript.json`](../appsscript.json) beside the calls that need it, and
whether it can be narrowed. Measured from the code on 2026-12-07. Decision
D5 keeps LeaderHub owner-only; it runs as the deploying user
(`USER_DEPLOYING`), so these are the owner's permissions.

| Scope | What needs it | Narrower? |
|---|---|---|
| `spreadsheets` | `SpreadsheetApp.create` and `openById` for the three sheets the app makes itself: LeaderHub Data (`Data.gs`), the AI Queue with its prompt tab (`EmailBridge.gs`, `AiPrompts.gs`, `FlowOps.gs`), Org Sync (`EmailBridge.gs`) | No: `SpreadsheetApp` takes only `spreadsheets` or `spreadsheets.currentonly`, and the project is not bound to a sheet. |
| `documents` | `DocumentApp.create` and the body edits for a sub plan (`EmailBridge.gs`, `createSubPlanDoc_`); the month's run-results Doc (`RunRecord.gs`) | No: `DocumentApp` takes only `documents` or `documents.currentonly`, and the project is not bound to a doc. |
| `drive` | `DriveApp.getFileById(id).isTrashed()` on the app's own data sheet, to say "it's in the trash" rather than "not found" (`Data.gs`); moving a new sub plan into `CONFIG.subPlanFolderId` (`EmailBridge.gs`), which is blank, so that branch never runs; the 6-hourly permission probe (`DeployVersionReport.gs`); finding or making the *KOS run results* folder and the month's Doc in it (`RunRecord.gs`) | **Not yet, because three things can't be checked from the repo.** The app's own files are ones it created, so `drive.file` would cover them if `DriveApp` accepts that scope. The *KOS run results* folder is shared by name with the other KOS projects, so one of them may have made it, and `drive.file` might not reach it. Google's reference couldn't be read from this session to confirm it. And the Org Sync relay sends the signed-in user's own token to the owner's web app (`lhOrgSyncCall_`); whether a `drive.file` token is accepted there is unknown. See "Settling it" below. |
| `script.send_mail` | `MailApp.sendEmail`: the brag email (`EmailBridge.gs`, `FlowOps.gs`), the Org Sync notice | No: sending is the feature. `GmailApp` is not used, and no Gmail scope is listed. |
| `userinfo.email` | `Session.getActiveUser()` and `getEffectiveUser()`: the owner check on every request (`Code.gs`, `Diagnostics.gs`), same-domain co-advisors (`EmailBridge.gs`) | No: the owner gate (D5) needs the address. |
| `openid` | `ScriptApp.getIdentityToken()` in the CAS identity probe (`Diagnostics.gs`) | Could go if the probe is retired. It is the planned server-to-server path to CAS, so it stays for now. |
| `script.external_request` | `UrlFetchApp.fetch`: the Org Sync relay, the CAS API and Google's token check (`Diagnostics.gs`), the deploy report to GitHub (`DeployVersionReport.gs`) | No. |
| `script.scriptapp` | `ScriptApp.newTrigger` and `getProjectTriggers` for the 6-hourly deploy report (`DeployVersionReport.gs`); `getOAuthToken` and `getService` need no scope of their own | No. |

## Why narrowing Drive is worth settling

The Org Sync relay sends the user's own OAuth token to another LeaderHub
web app, and that token carries every scope above. With `drive`, a token
that leaked there could read and change the user's whole Drive; with
`drive.file`, only the files LeaderHub made.

## Settling it (the operator, on a test copy)

1. Copy the LeaderHub project. In the copy's manifest, replace
   `https://www.googleapis.com/auth/drive` with
   `https://www.googleapis.com/auth/drive.file`.
2. Run `reportDeployVersion` and approve. Its permission probe calls
   `DriveApp.getFileById`; a "You do not have permission" line means
   `DriveApp` needs full Drive, and the answer is "cannot narrow".
3. If it passes, open the copy's web app. Load the data, make a sub plan,
   run one `check…` function from the editor (it writes the run-results Doc),
   and run one Org Sync push to the owner's bridge.
4. If all three work, the manifest change is one line, and this table's
   Drive row becomes "narrowed to `drive.file`". The permission probe's list
   in `DeployVersionReport.gs` is regenerated from the manifest by the sync.
