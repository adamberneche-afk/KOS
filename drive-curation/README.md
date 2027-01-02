# Drive curation

**Reference only.** Automated Drive upkeep is no longer on hold (the operator, 2027-01-02): it follows the filing map, D39 in [`PLAN_2027-01.md`](../meta/PLAN_2027-01.md), not the documents here.

Filed here for reference during Round 3 reconciliation, at the user's
explicit request — **this is not part of either software system in this
repo.** It is included so nothing is lost, not because it integrates with
`kos-personal/`, `cas-ccps/`, or `leader-hub/`.

## What this actually is

Personal Google Drive housekeeping/audit work: duplicate detection,
deletion candidates, and an organizational tier model for Adam Berneche's
entire personal Drive. Its master index (archived, `archive/summer-2026/drive-curation/`)
treated both `kos-personal` and `cas-ccps` as "side projects" it left
alone — this material is *about* Drive organization, not about either
system's code.

## The `curriculum/` subfolder is 8110's source

The nine `Unit_*.md` files are the operator's own **"Principles of
Business & Marketing" / "Marketing Exploration"** course, the source CAS's
third course, 8110 Marketing Explorations, was rebuilt from (D20,
`archive/2026-27-Q2/meta/D20_8110_SCOPE_2026-11.md`). CAS's lessons are in
`cas-ccps/curriculum/lessons/8110/`; these files are the outlines behind
them, kept as written. They are not the 8175/8177 courses.

## Contents

| Path | Contents |
|---|---|
| `Drive_Organizational_Patterns.md`, `Recurring_Drive_Curation_Workflow.md` | Methodology docs |
| `Assumptions_Deep_Dive_v2.md` | Working notes |
| `Economics_of_Depth_White_Paper.md` | Standalone write-up |
| `Watch_List.md` | Items flagged for review — **nothing has been deleted or acted on**; it is a proposal awaiting the user's own review, per this project's own stated principle that all changes be discussed first |
| (moved to Drive 2026-11-20) `Drive_Curriculum_Catalog.xlsx` (v1), `Curriculum_Cross_Year_Index.xlsx` | Drive-wide curriculum inventory spreadsheets, now in the operator's Drive folder "drive-curation (moved from the KOS repo, 2026-11-20)" (they held Drive links; the release gate, on since then, allows none). **v2 to v6 were removed from the repo and from its whole git history on 2026-10-31:** each carried a "Sensitive Items" sheet naming student records (KOS Audit Docket IV, Critical). Keep catalogs of the Drive out of the repo; a catalog that lists student files is student data |
| `curriculum/Unit_1..9_*.md`, `Unit_Cross_Reference_Links.md` | The Marketing Exploration course outlines 8110 was built from |

`00_MASTER_INDEX.md`, `GEMINI_HANDOFF_INSTRUCTIONS.md`, the first `Assumptions_Deep_Dive.md` and `DELETION_MANIFEST.md` are archived in `archive/summer-2026/drive-curation/`.

The Drive links and file IDs these lists carried (`DELETION_MANIFEST.md`, `GEMINI_HANDOFF_INSTRUCTIONS.md`, `Unit_Cross_Reference_Links.md`) were removed on 2026-11-15: each item is found by its name and the folder it sits in. doc-currency's Check 6 now fails on a Drive link or ID in any Markdown doc. The two `.xlsx` catalogs, which still held Drive links, moved to the operator's Drive on 2026-11-20 at the operator's word, and the release gate went on. This repo's history starts on 2027-01-02, after all of that, so it holds none of the removed links.
