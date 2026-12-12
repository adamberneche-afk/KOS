# Technical Design: The Notebook Pipeline

> **Status: planned.** Each new function, file and tool this document names as new does not exist yet; it is a proposal until its item is built, and the item's PR removes it from this note.

> **Filed 2026-12-09** for [`SPRINTS_2027-03.md`](../SPRINTS_2027-03.md) (items Q2 and Q4). It builds on `tools/notebook-docs/` (the publisher that overwrites standing Google Docs) and on the two notebook builders. Re-verify file and line references at pickup.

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

**Acceptance.**

- With a fixture `meta/` holding two handoffs, the newer is in the output and the older is not.
- With none, the build fails and names the pattern.
- The guide's date equals the newest handoff's date.
- The current repo's output is unchanged except for the three sprint files and the guide's date line.

## Not in this design

- Splitting the context sources (all six fit).
- Any trigger for the publisher.
- Changing what the notebooks contain.
