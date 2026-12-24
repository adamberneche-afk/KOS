# CAS — known gaps

Moved word for word from `cas-ccps/README.md` on 2026-12-05 (SPRINTS_2027-01
B.8, Resilience H2). The open items carried forward so a future session
doesn't re-derive them; closed ones are archived where each says.

## The gaps

Closed items 1–4 (Flows 2–5 not live, `lesson_unit_id`, the registry and seed uploads) are archived (`archive/2026-27-Q2/cas-ccps/README.md`, "Known gaps").

5. **A v3/v4 of the 16 M5 addendum** (folded into `16_UnifiedManualSetup.js` 2026-11-20) exists
   (referenced by the merged Module 5 doc's Repair Note 4, a Rubric Upload
   Form fix) but hasn't been uploaded. Still open — the Round 3 batch did
   not contain it.
6. Retry thresholds (5 pieces MET across a competency and its linked ones,
   2 linked pieces MET per primary piece NOT_MET; `SCR_RETRY_MIN_MET` and
   `scrRetryStatus_` in `00_SharedConfig.js` since 2026-11-01) remain
   provisional, unvalidated defaults. Since 2026-11-01 both are settings
   (`SCR_RETRY_MIN_MET`, `SCR_RETRY_LINKED_PER_MISS` in the Ledger's
   `_CONFIG` tab; `scrRetryThresholds_`), the Teacher Dashboard's
   explanation shows the values in force, and `previewScrRetryThresholds()`
   (30b; the Ledger's Admin Controls › 🎯 Preview Re-Rating Thresholds) counts how many ratings of 3 or 4 would be ready
   at the current values and one step either side, counts only. Since D15 the retry is live: the
   Teacher Dashboard's student page re-rates, 🎓 Competency ratings lists the ready
   ones, and the student's Competencies tab says what unlocks one.

Closed items 7–10 are archived (`archive/2026-27-Q2/cas-ccps/README.md`, "Known gaps").

11. ~~`data/CompetencyRegistry.csv` not yet imported into any Sheet~~ —
    **closed for the registry, the pacing guide and the rubrics:**
    `importCourseData()` (script 51) runs all three importers and ran live
    on 2026-10-06 (`archive/2026-27-Q1/meta/HANDOFF_2026-10-06.md`); `checkCourseData()`
    reports what is live. The push carries the files (2026-12-24). Still open: `data/sol-correlations/` has no
    importer. `LessonPrimarySecondary_Seed.csv` is **superseded** (D15,
    2026-11-01): the SCR retry takes primary and secondary competencies
    from each assignment's milestones, so the seed is not imported.

Closed items 12–14 (duplicate declarations, the queue bridge's lock, the warm-up anchor cache) are archived (`archive/2026-27-Q2/cas-ccps/README.md`, "Known gaps").

15. **Setup wizard's three cross-project import calls, corrected fix
    (external product review, Finding 5)** — `28_Module2Setup.js` calls
    `importCompetencyRegistry()`/`importPacingGuide()`/
    `importCompetencyRubrics()` (Scripts 22b/31/32), all bound to the
    Central Ledger project, not `unified-manual` — genuinely separate
    Apps Script projects, confirmed via `tools/gas-lint/project-map.json`.
    **Real fix: an Apps Script Library**, the platform's own first-class
    mechanism for exactly this "share functions across bound projects"
    problem. `cas-ccps/clasp/manifests/unified-manual.appsscript.json` now
    declares a `dependencies.libraries` entry (`userSymbol: "CentralLedger"`),
    and all three call sites in `28_Module2Setup.js` now call
    `CentralLedger.importCompetencyRegistry()` etc. — resolved via
    `tools/gas-lint/check.js`'s own `checkUndefinedFunctionCalls`
    (the 3 warnings these calls used to produce are gone; `.`-prefixed
    calls are outside that check's scope by design, since it only flags
    bare identifier calls). Each call site keeps its existing
    `typeof ... !== "function"` guard (now checking `CentralLedger` itself)
    so a deployment that hasn't wired up the Library yet still gets the
    same graceful manual-fallback instructions instead of a bare
    ReferenceError. **Closed 2026-11-30 for every install:** the library's ID
    and version come from the install's registry, never the tracked
    manifest: publish the Ledger as a library and put the version in
    the registry's `cas-ccps\unified-manual\library-version.txt`, and `run.js` pins it in the
    build (`docs/SETUP_GUIDE.md` step 3,
    [`tools/clasp-sync/INSTALLS.md`](../../tools/clasp-sync/INSTALLS.md)). A new
    library version later is the same edit.
16. **Scaling fixes (external product review, Finding 6, "this quarter")**
    The review's count and the first two fixes (bounded Ledger reads, the CompetencyRegistry cache) are archived (`archive/2026-27-Q2/cas-ccps/README.md`, "Known gaps", item 16).
    - **Ledger retention, extending the `SCR_RETENTION_YEARS` pattern.**
      See `docs/FERPA_DATA_MAP.md`'s Retention section for the full
      writeup — `LEDGER_RETENTION_YEARS` (Script Property, default 5,
      explicitly unconfirmed against any real district retention
      schedule, same "correct the moment you know the real number"
      framing as `SCR_RETENTION_YEARS` itself) drives
      `_archiveExpiredLedgerRows_()` (`10_AdminRecoveryPanel.js`), run by
      the overnight check (`34c`, `overnightArchiveDaily_`) and on demand.

Closed items 17 (the Flow 2 escape hatch, external product review Finding 3) and 18 (the Studio Steps adoption) are archived (`archive/2026-27-Q2/cas-ccps/README.md`, "Known gaps").
