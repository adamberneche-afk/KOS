# `leader-hub/HISTORY.md`: 2026-27, 2nd quarter (archived)

The entries of `leader-hub/HISTORY.md` from this school quarter, moved word for
word out of the live log when a plan of record was replaced, oldest first; an
undated entry stands where it stood. Links inside are relative to the
live file's folder. The live log: [`leader-hub/HISTORY.md`](../../../leader-hub/HISTORY.md).

## Organization Sync lets in only the owner and listed co-advisors (2026-12-27)

Audit finding 39. Until `ORG_SYNC_CO_ADVISORS` was set, any account in the
domain could still push or pull an organization, counted but not refused, so
that turning the list on wouldn't lock out a co-advisor already syncing. The
operator set it on 11-20, so only a new copy was still open. Unset now means
the owner alone, and the count (`ORG_SYNC_UNLISTED_CALLS`) is gone. The share
prompt says to list a co-advisor's email first.

## Two security items: the horizon GET route and Organization Sync, 2026-11-15

- **`?api=horizon`.** `doGet()` answered it before the owner check, so any
  account in the domain got JSON (from `scanHorizonLabel_()`, a stub
  returning `[]`). Nothing called it: the page uses `lhGetHorizonItems()`,
  owner-gated. The route and `emailBridgeGetHorizonItems_()` are removed;
  the request now meets the owner check.
- **Organization Sync.** Push and pull checked only the caller's domain, the
  org id is a guessable slug, and students share the domain: a student
  could read a roster (members' and parents' contact details) or overwrite
  it. Callers traced: the owner's own page (local, never through
  `doPost()`) and co-advisors relaying from their own deployments
  (`lhOrgSyncCall_`); no student-facing page. Fix: an allowlist, the owner
  plus `ORG_SYNC_CO_ADVISORS`. It is warn-and-count until the operator sets
  that property, because enforcing at once would lock out a co-advisor
  already syncing. A per-org secret was the alternative; it would have
  needed every co-advisor to re-join with a new share code.
- **Escaping.** Traced every place org-sync or mail-derived values reach
  the page. Most were already escaped or written as text. Four were not, and
  now are: a horizon item's id (attribute and three handlers) and its
  aria-label, a deadline's role in `onclick` (a mail item sets the role),
  a deadline's id in an `id`, and an org id in the org tabs and the
  Add-result button.
- **Tests:** `org-sync-relay.test.js` (warn-only and enforced, the owner
  always allowed, a student refused with nothing read or written, `none`),
  `horizon-route-and-sync-escaping.test.js`; `plain-words.test.js`'s
  pattern follows the escaped call.

## Drive IDs out of the LeaderHub docs, 2026-11-15

- **Now:** `LEADERHUB_EMAIL_SETUP.md`, `LEADERHUB_GEM_PROMPT.md`,
  `LEADERHUB_README.md`, `LEADERHUB_WIP.md`, `LEADERHUB_HANDOFF.md`,
  `LH_02_INTEGRATION_GUIDE.md`, `LH_04_EMAIL_AUDIT.md` and
  `drive-tools/LH_Drive_README.md` show `<sheet ID>`, `<deployment ID>`,
  `<folder ID>` or "(ID removed)" where a real Sheet, doc or web app ID
  was. The app's own lesson-plan table (`LESSON_PLANS` docIds, src/09) and
  the blackout-dates link (src/06) are code and stay, for the operator's
  release decision. doc-currency Check 6 now fails on a Drive ID in a doc.

## Drive IDs out of the code: the release gate, 2026-11-20

- **Now:** the lesson-plan table (`LESSON_PLANS`, src/09) holds no doc ID.
  Each plan's Google Doc comes from the LeaderHub Data spreadsheet's new
  `doc_ids` tab (key, docId), which `lhBootData_` (Data.gs, `lhDocIds_`)
  sends with the page; the page fills `lp.docId` from it at load, so
  `LP_EDITS` (keyed by doc ID) keeps every saved edit. A plan with no row
  gets a key of its own (`missing_<id>`). The blackout-dates link (src/06)
  is `lhDocLink('blackout_dates', …)` (src/05), the label alone without a
  row. The 119 IDs and the blackout doc were written to the tab before the
  code changed. A LICENSE (the cas-ccps license) is new here.
- **Why:** the release gate (L1) went on at the operator's word; Drive IDs
  are never allowed in the repo.
- **Tests:** `finance-sales-log-escaping.test.js`'s line numbers moved with
  src/09.

## The deploy-version report checks its permissions, 2026-11-21

- **Now:** `DeployVersionReport.gs` holds the one deploy-version report
  block kos-personal and cas-ccps also carry, copied from
  `shared/deploy-report/deploy-version-report.js` by
  `tools/flow-harness-sync/sync-deploy-report.js` (structure audit 3.8).
  `reportDeployVersion()` keeps its owner guard and calls
  `_reportDeployVersion_('leader-hub:app', LH_DEPLOY_VERSION_SHA)`; the
  installer keeps `_lhRequireOwner_` and calls the block's
  `_installDeployVersionReportTrigger_`.
- **New:** before reporting it tries each scope the manifest lists, and
  after reporting it throws when one isn't granted, so the trigger's
  failure email names it. Before this only cas-ccps checked.
- **Why:** three hand copies had drifted; one block means a fix lands in
  every system. Takes effect at the next push.

## The "5 Ideas per Work Area" modal retired, 2026-11-22

Settings' Quick Links opened 25 feature ideas as cards that nothing
tracked, some since built (sub plans, the DECA season timeline), with an
unused `surveyAnswers` beside them (11-22 dead-ends audit, item 2.13).
Retired; the backlog in `meta/BACKLOG.md` is where ideas live.

## Key contacts editable, the Gmail horizon source retired, last season's data gone, 2026-11-23

The operator's decisions on the 11-22 dead-ends audit (2.11, 2.12, 2.14).

- **Key contacts and the chapter reference** are edited on the DECA hub
  (✏️ Edit: one line each, fields split on `|`) and saved to the server's
  copy like every setting (`lh_keyContacts`, new `lh_chapter_reference`).
  Key contacts could only be filled from the browser console before.
- **The Gmail horizon source is retired.** `scanHorizonLabel_()` had
  returned `[]` since September, behind a "temporarily off" banner,
  though the crash it was switched off for was traced elsewhere on 09-28.
  Turning it on would have meant a Gmail read permission for a web app;
  manual horizon entries and Org Sync cover the need. Gone: the scanner,
  `lhGetHorizonItems`, the `markConsumed` action and its stored list, the
  page's 10-minute poll and its toast, and the Email Bridge modal's banner
  and Poll Now button.
- **Last season's typed-in data is gone** from the DECA hub: the 25–26
  trip cards ("RESULTS PENDING" for a conference long over), the fee and
  deadline lists, and an ICDC 2026 alert whose dates had passed. The
  timeline card is titled from `DECA_SEASON`, which the season editor
  already keeps current. The results board and the approval checklist
  followed the same day (the entry above).

## DECA conferences come from the season, one set per school year, 2026-11-23

The operator: "Each school year should have a new batch of DECA
conferences." The Competitive Results board and the Admin Approval
Checklist had fixed lists of the 25–26 conferences (`DECA_RESULT_EVENTS`,
`DECA_APPROVAL_EVENTS`), and the checklist found its trip by sample-data
trip numbers. Now both read `decaSeasonConferences_()`: the `DECA_SEASON`
stages with a `conference` name (the built-in 26–27 season tags Power
Trip, DLC, SLC and ICDC; DLC, SLC and ICDC are `competitive`, so on the
results board), keyed `<year>:<name>` from the season's new `year`. Results
and ticks are saved under that key, so loading next year's season starts a
new set; results under other keys (last season's `dlc25`, `slc26`,
`icdc26`) stay, under "Earlier seasons", and the Brag Board still reads
them. A conference's trip is the one departing from two days before it
through its last day. A saved season with no year or tags shows how to fix
it (Edit Season, the built-in season) instead of empty cards.

## A passing error never replaces LeaderHub's own spreadsheets, 2026-11-23

`_getLhDataSpreadsheet_` (Data.gs), the AI queue's and Org Sync's sheets
(EmailBridge.gs) took any failure to open their sheet as "deleted", made a
new empty one and repointed the Script Property: one passing Google error
would leave every synced record (or the shared organizations) behind and the
page empty. `_lhOpenOwnSheet_` now returns null only when Drive says the sheet
is gone or in the trash; anything else throws ("Nothing was replaced; try
again"). From the count of silent catches (cas-ccps HISTORY, same date).

## The DECA hub's title and registration email name the season's year, 2026-11-23

The hub's subtitle said "25–26 Season", typed into both the page markup and
`_applyProfileToStaticDOM()`, and the members' registration email asked for
registration "for the 25-26 season". Both now read the season's year
(`DECA_SEASON.year`, else `DECA_SEASON_YEAR`), and saving or loading a season
retitles the hub at once.

## The AI queue sweeps a row whose time can't be read, 2026-12-05

CAS SPRINTS_2027-01's 5.12. `checkAiJob_`'s sweep read each row's age with a
raw `new Date()`; a blank or garbled timestamp became NaN, so that row never
aged out and stayed in AI_Queue for good. Such a row is swept now, and the
log says so with its row number.

## LeaderHub's permissions tabled (S4), 2026-12-07

Sprint 8.9: every scope beside the calls that need it, in
[`docs/scopes.md`](docs/scopes.md). Seven can't narrow. Full Drive is used
only on files the app made, so `drive.file` should do, but whether
`DriveApp` and the Org Sync relay (which forwards the user's token) accept
it can't be checked from the repo, so the manifest is unchanged until the
operator's test on a copy.

## The run record, 2026-12-21

LeaderHub's five checks (`checkAiPrompts`, `checkAiQueueSchema`,
`checkAiFlowFixtures`, `checkAiFlowBinding`, `checkCasServerSignIn`) now also
write what they logged to the month's "KOS run results" Doc in My Drive
(`RunRecord.gs`, from `shared/run-record`). The hub keeps its students inside
JSON data tabs rather than a roster column, so its screen is kos-personal's:
a line with a capitalized word the code never uses (`RunRecordWordsData.gs`,
generated) is left out and counted.

## Drafts that mention an access problem, 2026-12-23

The draft check (`EmailBridge.gs`) refused an email for a phrase such as "I do
not have a signed permission slip" or "couldn't open the form". It now refuses
only the model saying it couldn't read or wasn't given what it needed. The
patterns are shared with cas-ccps; its HISTORY.md has the measurements.

## The Sub Plan prints what the teacher typed, 2026-12-24

The December audit (finding 37) read a generated plan against the form. The
generator asked each block for `p.id` and `p.activity`; the blocks have
neither, so nothing failed and nothing showed:

- **Dropped:** the instructions, the Canvas links and the four "Where Things
  Are" boxes never printed. Invented placeholders did.
- **Wrong:** every schedule printed as "2-Hour Delay" (the code compared with
  keys that don't exist), and every student note printed under every period
  (`undefined === undefined`), without the student's name.
- **Guessed:** the nurse, AED, folder and seating boxes came filled in with
  sample rooms, saved as if typed; the default instructions named a lesson
  found by counting class meetings.
- **Carried over:** instructions were saved by block number, so one absence's
  words showed for another day's class. Changing the schedule or the day by
  hand didn't redraw the classes.

Now one function, `composeSubPlan()`, makes the words for the page, the Google
Doc, the copy, the print and the email. A fact nobody typed prints as a
`[blank]`, and the status names what's missing; the four sample answers count
as blank wherever they were saved. Instructions are saved by date and class;
what was saved by block number is left alone and not used. Student notes print
once, by name, on their own last page, and the emailed copy and the 30-plan
log leave them out. The log's older entries keep what they had.

The code moved out of `src/10` and `src/12` (both at their size budget) into
`src/11b-sub-plan.html`, and both budgets came down. `tests/leaderhub/sub-plan.test.js`
runs the whole generator against the real bell schedules and calendar: 12 of
its 13 tests fail on the old code.

## LeaderHub opens as its own page, 2026-12-27

The app and its diagnostic page (`Code.gs`, `Diagnostics.gs`) keep Google's default
framing setting. `web-page-framing.test.js` holds this for every deployed file.

## The member form stops asking for allergies and home address, 2026-12-27

The form told the advisor not to store medical information, then had boxes for
allergies and a home address (audit finding 38). Both were saved with the member,
listed in the CSV and copied to a co-advisor by Organization Sync.

- **Neither is asked for now**, on the form or in the registration emails. The
  address filled in one email and no form, though its label said permission forms.
  Allergies are already on the CCPS permission form, which a parent fills in.
- **What was saved stays until the advisor deletes it.** An allergy note can matter,
  so Members shows what is there with one button to delete it all.
- **Organization Sync sends both columns blank** and never reads them. The columns
  stay because an older copy reads a row by position.
- **The substitute note** suggested an accommodation as its example. It now says to
  leave out IEP, 504 and medical details.

## Ordinary sentences no longer read as "couldn't read it", 2026-12-27

`EmailBridge.gs`'s copy of the shared patterns took sentences such as "you do not have
a price yet" for the AI saying it couldn't read what it was given. They now leave out
"you do not have" a price, a reason and other things an assignment asks for. cas-ccps/HISTORY.md has the entry.
