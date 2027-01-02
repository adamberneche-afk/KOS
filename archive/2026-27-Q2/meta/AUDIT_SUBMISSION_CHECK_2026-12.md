# Audit: the check across downloaded submissions (2026-12-13)

Sprint item 7.7, X2 (`SPRINTS_2027-01.md`; `design/RESILIENCE_DESIGN.md`,
"X1–X4 — Discovery days"). The check lives in
`cas-ccps/scripts/74_TurnInCanvasCheck.js` (Teacher Dashboard project): the
turn-in code's stage 3, "Check Canvas". The teacher downloads an
assignment's submissions ZIP and a gradebook export from Canvas into the
teacher folder; 74 reads every text entry in the ZIP, finds the turn-in
code, matches the file to a gradebook row by ID, looks the code up in
`TurnInCodes`, and writes a report, an upload CSV for Canvas and one
counts-only `TurnInCanvasRuns` row. It is the only code that reads
submissions in bulk. Code and docs only: no Google file was opened, and
every probe used made-up names and IDs.

## Method

- Searched `cas-ccps/`, `tools/`, `meta/` and `tests/` for "download",
  "export", "zip", "gradebook" and "submissions", and the archive with
  `node tools/archive/search.js` ("downloaded submissions": 0 hits;
  "submission check": 1, the retired Turn-In Form, Q1 HISTORY 2026-10-12).
- Ruled out the other candidates:
  - `checkWorkFileReads()` (13:1993) reads students' live Drive files the
    way Submit does. It is not a download.
  - 58's rollout check (58:441-493) reads gradebook exports' column
    headers to see whether a lesson is posted in Canvas. It reads no
    submissions.
  - 52 (`_criFindExports_`, 52:371) reads exports for the roster.
  - `tools/lib/zip.js` reads the repo's own zips.
- Read 74 end to end, its panel (07 page, 2377-2440), its doc
  (`docs/features/turn-in-codes.md`, 87-129), its FERPA entry
  (`docs/FERPA_DATA_MAP.md`, 274-283) and its test
  (`tests/cas-ccps/turn-in-teacher.test.js`).
- Ran `node --test tests/cas-ccps/turn-in-*.test.js tests/cas-ccps/*canvas*.test.js`:
  119 tests, 119 pass. `turn-in-teacher.test.js` alone: 20 pass.
  `node tools/gas-lint/check.js`: exit 0, nothing reported for 74.
- Probed failure modes in the GAS sandbox (`tests/harness/gas-sandbox.js`)
  with the test's own fixture (`load()`, `exportCsv()`, `fakeZipBlob()`),
  one case at a time (probes P1-P12 below, in a scratch folder outside the
  repo).

## Verified

- **What it reads.** The ZIP via `Utilities.unzip` (74:528). It skips
  folders, `__MACOSX/` and dot files (74:129-133). The export is read as
  UTF-8 (74:517) through `canvasCsvRows_`, which drops a byte-order mark
  (00:621-623; P2: a BOM export gives VALID and a clean header). CRLF line
  endings parse too (P11).
- **File names.** `<name>_[LATE_]<ID>_text.html` is a text entry and only
  the ID is returned (74:119-125). Anything else is `NOT_TEXT_ENTRY`. The
  name part is never used (test lines 204, 284-318).
- **The code.** It is read from the body with headings removed (74:157-165).
  Case, spacing, dashes, O/I/L and a code split by tags or `&nbsp;` are
  tolerated (P12 variants 0, 1, 3, 4). The check character is tested by
  71's `turnInCodeValid_` (74:188).
- **The match is by ID, never a guess.** SIS User ID first, then Canvas's
  ID (74:254-256). Both lists' logins must agree (74:258-261).
  - P4b: one SIS ID on two rows with different logins gives
    `NOT_ON_ROSTER`, "rows for different students".
  - P4c: a Canvas ID that equals another row's SIS User ID gives
    `NOT_ON_ROSTER` too.
  - A file whose ID is in no row is `NOT_ON_ROSTER` (test line 300).
- **Duplicates.**
  - Two files for one student, one valid: the student gets the points and
    both files are counted (P3).
  - One student on two export rows with the same login: both rows get the
    points (P4a).
- **What it writes.**
  - The upload CSV has the export's identity columns and the chosen
    column verbatim, the Points Possible row, full points for VALID rows
    and blank cells elsewhere (74:374-382; test 330-341).
  - The report sheet is text-formatted and run through `sheetSafeText_`
    (74:458-459).
  - The run row holds counts only (74:464-474). `RunBy` is the effective
    user. The web app runs as the deployer (`teacher-dashboard.appsscript.json`,
    `executeAs: USER_DEPLOYING`), so it is always the owner, who is also the
    only authorised teacher.
- **Limits.** 400 files and 4 minutes (74:102-103, 350-351). The docs say
  the same (turn-in-codes.md:122). The file cap is tested (test 382).
- **Guards.** The panel functions call `_isAuthorizedTeacher_` (74:573,
  588, 608) and the editor function `requireScriptOwnerInteractive_`
  (74:629). The test refuses every panel function to a non-teacher
  (test 495).
- **Logs** hold counts, links and error messages only (74:561-649).
- **The FERPA entry matches the code.** The SIS ID is shown for an
  unmatched file (74:300, 497), no ZIP text is kept, and the panel asks the
  teacher to delete the ZIP (07:2385, 2433).
- **Untested in the suite** (behaviour read, or probed here):
  - the time-budget stop (74:351);
  - an unreadable ZIP (74:529-531);
  - the no-`TEACHER_FOLDER_ID` path (74:417-420; the test always sets the
    folder, test line 163);
  - a BOM export, the 500-file scan cap, and an empty ZIP.
- **Unverified:**
  - whether real Canvas file names carry the SIS User ID or Canvas's user
    ID (the code accepts either);
  - whether Drive's `title contains ".zip"` finds `submissions.zip` in the
    no-folder path;
  - whether Canvas accepts an upload CSV with one student on two rows.

## Defects

| # | Where (file:line) | Finding | Severity | Suggested fix |
|---|---|---|---|---|
| 1 | 74:404-411 (and 52:377) | The folder scan stops at 500 files, in whatever order `getFiles()` returns them, without saying so. In a folder that also holds Student Context docs (29:548), warm-up reports (25:1090) and two files per run (74:555, 558), the newest ZIP can go unlisted. The panel then says "No ZIP in <folder> yet" (07:2394). P6: with 500 other files ahead of it, the ZIP and the export weren't listed, and the run refused "Pick the submissions ZIP." | medium | List only candidates: `folder.getFilesByType("application/zip")` and `"text/csv"`, keeping the cap. At least add "stopped after 500 files" to the message when the cap is hit. **Fixed 12-13, the smaller change:** the panel and the editor run say when the cap stopped the scan, and 52's export search logs it. Listing only candidates was not built: Drive's title search matches only the start of a word, and a CSV's type differs by computer (Excel's on many Windows machines), so either query could miss the file it is meant to find. **Moot in 74 since 12-14:** the ZIP and the export are dropped on the panel, so 74 scans no folder; 52's export search keeps the cap and its log. |
| 2 | 74:259-263, 00:629-631 | An export whose IDs lost their leading zeros (opened and re-saved in a spreadsheet app) is read as valid and gives misleading results. When files are named by SIS ID, every file is `NOT_ON_ROSTER`, "No gradebook row has this ID" (P1a). When they are named by Canvas ID, a student's own valid code reads `OTHER_STUDENTS_CODE`, "Someone else's code", because the login `1` becomes the account `1`, not `0000001@…` (P1b). No grade is changed (the cell is blank), but the report accuses a student. | medium | In `tccParseExport_`, refuse an export whose SIS Login IDs are all digits but fail `studentIdRegex_()`: "The IDs lost their leading zeros: export again and upload it without opening it." **Fixed 12-13:** an export with any SIS Login or SIS User ID that zeros in front would make a student ID is refused, with that instruction. 52's roster import had the same exposure. **Decided 12-13** (the operator): 52 skips such an export for the run and says so in a PROBLEM row, the enrollment message and the Unenroll dialog; no one counts as left while one is skipped. The test for both is 00's `studentIdLostZeros_`. |
| 3 | 74:532-537 | A ZIP with no submissions (empty, or only folders or `__MACOSX`) runs as a success. It writes an all-blank upload file and a report, and logs a run with Files 0 (P8).  **Fixed 12-13:** refused, nothing written or logged. | low | Refuse when `list` is empty: "That ZIP holds no submissions." |
| 4 | 74:544-549 | When every file is `NOT_TEXT_ENTRY` (the wrong ZIP, or an assignment that takes uploads), no warning is given (P9).  **Fixed 12-13:** a warning names it. | low | Add a warning when `counts.NOT_TEXT_ENTRY === files`. |
| 5 | 74:541-543, 454-455 | Students on the export with no file in the ZIP are neither counted nor listed (P5: 7 export students, 1 report row). The report can't say who didn't submit.  **Fixed 12-13:** the panel and the report count the students on the export (not the Test Student) whom no file matched; left blank when the run stopped early. | low | Add one count line, "On the export, no file: n" (counts only). |
| 6 | 74:180 | A zero-width space inside a code isn't removed, so the code isn't found and the file reads `NO_CODE` (P12 variant 2). Whether a real paste carries one is unverified.  **Fixed 12-13.** | low | Add `\u200B-\u200D\uFEFF` to the strip class. |
| 7 | 74:82 | The header says `runTurnInCanvasCheck()` calls `requireScriptOwner_()`. The code calls `requireScriptOwnerInteractive_()` (74:629), which is the right guard for an editor-only function.  **Fixed 12-13.** | low | Correct the header. |
| 8 | 07:2385, 07:2433; turn-in-codes.md:128; FERPA_DATA_MAP.md:283 | The routine says to delete the ZIP "from Drive". Canvas's Download Submissions saves it to the teacher's computer first, and that copy (students' work and names) is never mentioned.  **Fixed 12-13**, and in the teacher guide. | low | Say "from Drive and from your computer's Downloads folder" in the panel, the feature doc and the FERPA entry. |
| 9 | turn-in-codes.md:105 | The doc says Check Canvas uses "the newest submissions ZIP and gradebook export". The panel offers up to 8 of each, newest first, and the teacher picks (74:105, 421-422). Only the editor run takes the newest (74:639, 647).  **Fixed 12-13.** | low | Reword: "offers the newest ZIPs and exports in the folder; the editor run takes the newest". |
| 10 | 07 page (`_ticCanvasResult`'s `LABELS`) vs 74:91-100 | The outcome labels are kept twice: once in the page and once in `TCC_LABELS` (the report). The wording is the same today. gas-lint's `second-copy` check doesn't compare `.html` with `.js`.  **Fixed 12-13:** the result carries `TCC_LABELS`; the page's copy is gone (the report's apostrophes are now the page's curly ones). | low | Return the labels with the run result and drop the page's copy. |

## Needs the operator

- Has Check Canvas been run on a real ZIP yet? `PLAN_2026-11.md:220` planned a first dry run. The `TurnInCanvasRuns` row count answers it.
- In one real ZIP, do the file names carry the SIS User ID or Canvas's user ID? Report a count only, no names. The docs say SIS ID; the code takes either.
- About how many files does the teacher folder hold? Over 500 makes #1 live. (Moot for 74 since 12-14: the files are dropped on the panel.)
- Is the gradebook export ever opened in a spreadsheet app before it goes to Drive? If so, #2 is live.

## Suggested order

1. #2, then #1: the two that can mislead the teacher or hide the files.
   Each is one small PR with a sandbox test built from these probes. #1's
   fix should also go to 52's `_criFindExports_`, which has the same cap.
2. #3, #4 and #5 together: three guards and one count line in `_tccRun_`,
   each with a test.
3. #7, #8 and #9 together: wording only (header, panel, feature doc,
   FERPA entry).
4. #6 and #10 when 74 is next touched.
5. Add tests for the paths that have none: the time-budget stop, an
   unreadable ZIP, the no-folder path and a BOM export.
