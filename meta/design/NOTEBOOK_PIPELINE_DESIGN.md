# Technical Design: The Notebook Pipeline

> **Status: Q4 built 2026-12-12** (see "Q4 as built"); Q2 and Q12 planned. Each new function, file and tool those two name as new does not exist yet (Q12's `installDailyPublish()`, `removeDailyPublish()` and `notebook-out.txt` included); it is a proposal until its item is built, and the item's PR removes it from this note.

> **Filed 2026-12-09** for [`SPRINTS_2027-03.md`](../SPRINTS_2027-03.md) (items Q2 and Q4; Q12 added 2026-12-12). It builds on `tools/notebook-docs/` (the publisher that overwrites standing Google Docs) and on the two notebook builders. Re-verify file and line references at pickup.

> **Reviewed 2026-12-12 against the code** (four reviewers, the operator's request). Verdicts: **Q2 adopt with changes, Q4 adopt with changes.**
> - **Q2:** the proposed `MAX_CHARS = 900000` would split `KOS_CODE_META` (959,789 characters), against "the eight that fit keep their names". First exclude the generated data files, as `79b` already is (`55b_LessonAssignmentData.js` alone is about 3 MB), re-measure, then split at file boundaries only, with a cap at the Doc limit the publisher uses (1,000,000).
> - **Q4:** "newest plan only" drops `PLAN_2026-10.md`, which the context build lists today; either keep it or state the drop in the acceptance. The guide names the handoff in prose too, so a derived date doesn't fix those lines.
> - The `--out` option and `tools/notebook-docs/` come in the publisher's own PR.

NotebookLM syncs Google Docs from Drive, so the notebooks' sources become standing Docs that a script overwrites. Two things stand in the way: nine of the 17 code sources are larger than a Doc can hold, and the context builder names its handoff by hand.

## Principles that shape both items

- **A source's name is its identity.** A Doc's ID, and so its place in a notebook, follows the name. Names are stable; boundaries may move.
- **Never split mid-file.** A part ends at a file boundary. The one exception is a single file larger than the cap, which splits at a line boundary and says so at the top of each part.
- **Headroom, not the edge.** Parts are filled to 900,000 characters, not 1,000,000, so ordinary growth does not force a new part.
- **The check is the guard.** `--check` fails when any source is over the Docs cap or the word cap.
- **Nothing is deleted.** If a part disappears, its Doc stays and `status()` names it.

## Q2: A size-based split

**Problem.** A Doc holds about 1.02 million characters. Nine code sources are over (the largest is 3.1 million: the generated lesson data), and the publisher refuses them. Splitting by size makes all of them publishable.

**Design.**

- `tools/notebook-codebase/build.js` gets `MAX_CHARS = 900000` (a named constant beside the word cap). After a source's files are collected in their fixed order, they are packed greedily into parts: `KOS_CODE_CAS_CCPS_SOURCE_D_P01`, `_P02` and so on. A source that fits keeps its present name with no suffix, so the eight that already fit do not change.
- A single file over the cap is cut at a line boundary into consecutive pieces; each part starts with a line naming the file and "continued, part n of m".
- The index (`KOS_CODE_00_INDEX`) lists each part with its first and last file, its characters and its words, and its fingerprint, so a changed part is visible without opening it.
- The builder's `--out` option (already added) is what the publisher's folder receives.
- Boundaries move when files grow. A part that gains a file near its edge pushes the last file into the next part, and that changes both parts' fingerprints; the publisher rewrites both. A new final part is a new Doc, and the README says it must be added to the notebook once. A part that disappears leaves its Doc in place.
- The count is checked against NotebookLM's per-notebook source limit (50 on the plans seen so far; confirm at pickup). The builder prints the total and fails above 45.

**Acceptance.**

- Every output is at most `MAX_CHARS` characters.
- The eight sources that fit keep their names and bytes exactly (a snapshot test).
- Concatenating a source's parts in order, minus the continuation lines, gives the original text.
- Adding a file to a fixture repo changes only the parts at and after the file's position.
- A fixture with a single 2.5-million-character file gives three parts, each starting with its continuation line.
- The total number of sources is printed and a fixture over 45 fails.

## Q4: The newest handoff, automatically

**Problem.** `tools/notebook-context/build.js` lists `meta/HANDOFF_2026-12-12.md` by name. Each new handoff means editing the builder, and the README still names the Nov 19 one.

**Design.**

- The builder lists `meta/` for `HANDOFF_*.md`, `PLAN_*.md` and `SPRINTS_*.md` by name. The newest handoff and the newest plan by the date in the name are included; every `SPRINTS_*.md` is included, oldest first.
- The guide's "as of" line is derived from the newest handoff's date, not typed.
- If no handoff or plan is found, the builder fails with a clear message, never writes a source without one.
- The README's stale sentence is replaced with "the newest `HANDOFF_*.md`".

**Q4 as built (2026-12-12).** Every `PLAN_<month>.md` is kept, newest first, not only the newest: the 12-12 review's point, since the context build listed October's plan and dropping it would drop its still-current design and decision record. The guide names the handoff as `meta/HANDOFF_<date>.md` in both places, and the builder writes the newest name there, so `GUIDE.md` never names a dated handoff (a test holds that). The output against `main` was compared before merging: the same eight `DIRECTION` sections in the same order, the four sprint plans added after the handoff, the guide one row longer (the sprint plans), nothing else changed.

**Acceptance.**

- With a fixture `meta/` holding two handoffs, the newer is in the output and the older is not.
- With none, the build fails and names the pattern.
- The guide's date equals the newest handoff's date.
- The current repo's output is unchanged except for the three sprint files and the guide's date line.

## Q12: The notebooks refresh with the push

**Problem.** A refresh is three steps by hand: run the builders with `--out` to a Drive-synced folder, wait for Drive for desktop to upload, run `publishAll()` in the editor. About five minutes, after each handoff or plan change. Skipped, nothing breaks: the notebook keeps answering from the old Docs and doesn't say so.

**Order, each step gated on the one before** (the operator, 12-12):

1. **The spike** (Sprint 5, the operator): the first manual run and the five checks in `tools/notebook-docs/README.md`, above all that NotebookLM shows an overwritten Doc's new text without a manual sync. If a check fails, Q12 waits; automating an unverified path is out.
2. **Q12a, the push writes the sources.** The operator already runs `node run.js --latest`, which unpacks `main` into the local copy. After a run that pushed (not `--rollback-to`, `--verify` or `--instructions`), `run.js` runs `tools/notebook-context/build.js` and `tools/notebook-codebase/build.js` in that copy with `--out <folder>`, the folder named on the one line of `notebook-out.txt` in the registry (`#` comments allowed). No file: one line says the sources weren't written, and nothing else changes, so a pilot install, which has no notebooks, never builds them. A builder that fails is reported with its message and never fails the run: the push is already done. The one-way rule holds: nothing in Google pulls from GitHub; the files reach Drive from the operator's machine, as today.
3. **Q12b, the publisher runs daily.** `installDailyPublish()` in `Publish.gs` installs one time trigger for `publishAll()` (early morning, before the school day), and never a second; `removeDailyPublish()` takes it off. Each run records `{ at, written, skipped, failed }` in the project's properties, and `status()` shows the last scheduled run. Apps Script's own trigger-failure email reports a failed run; no new scope.

**Cost after Q12.** The operator: nothing beyond the push, and adding a Doc to the notebook in the rare case a source is split or added. The publisher's account: a few seconds of trigger time a day when nothing changed (unchanged sources are skipped by hash). Freshness: as current as the last push.

**Acceptance.**

- Q12a: with `notebook-out.txt`, a pushing run calls both builders with `--out` and that folder, in the unpacked copy; without it, neither is called and one line says so; `--rollback-to`, `--verify` and `--instructions` never call them; a builder's failure is reported and the run's exit code is the push's.
- Q12b: the installer run twice leaves one trigger; the removal leaves none; a scheduled run's record appears in `status()`; a run with every source unchanged writes nothing.

## Not in this design

- Splitting the context sources (all six fit).
- A trigger that builds the sources inside Google: Apps Script can't read the repo (the one-way rule), so the build stays on the operator's machine, at the push.
- Changing what the notebooks contain.
