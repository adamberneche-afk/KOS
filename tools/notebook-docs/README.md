# notebook-docs

Overwrites a standing Google Doc for each notebook source, in place, so a
NotebookLM notebook that has those Docs as sources refreshes by itself. A
Doc's ID never changes: a new Doc is a new source and has to be added again.

NotebookLM syncs Docs, Sheets and Slides from Drive; it does not sync an
uploaded `.md`. So the notebooks' sources have to be Docs, and this puts the
builders' output into them.

```
builder --out <Drive folder>  ->  Drive for desktop  ->  Publish.gs  ->  standing Docs  ->  NotebookLM
```

## One-time setup

1. **A Drive folder for the sources** (say `KOS notebook sources`), and a
   second for the Docs if you want them apart. Put them in the account the
   notebook belongs to. Drive for desktop should sync the first to your
   machine.
2. **Write the sources there:**
   `node tools/notebook-context/build.js --out "<path to that folder>"`
   (the same `--out` works on `notebook-codebase`, and `--check` with `--out`
   checks that folder).
3. **Make the Apps Script project.** Standalone, in the same account. Paste
   `Publish.gs`, and set the manifest to `appsscript.json` (scopes: Docs and
   Drive). With clasp: `clasp create --type standalone`, then `clasp push`
   from this folder. It is not part of `tools/clasp-sync`.
4. In the editor run `configure('<source folder id>', '<docs folder id>')`,
   approve the scopes, then `publishAll()`.
5. **Add the new Docs to the notebook once**, from Drive, and remove the old
   uploaded `.md` sources. A source added before Google's May 2026 rollout can
   still show a manual sync button; adding the Doc fresh avoids that.

## Every refresh

```
node tools/notebook-context/build.js --out "<the folder>"
```

wait for Drive for desktop to upload, then run `publishAll()` in the editor
(or `publishOne('KOS_CONTEXT_00_GUIDE')`). `status()` says what is current,
stale, near the cap, or missing its source. Unchanged sources are skipped by
hash, so a refresh rewrites only what changed.

## What it will not do

- Write a source over 1,000,000 characters. A Doc holds about 1.02 million;
  the source is reported `too-large` and left alone. Most of the code
  notebook's sources are over it (the builder prints each source's size, and
  `status()` marks them), so the code notebook needs its builder to split by
  size before it can use this; the context sources fit.
- Delete or trash anything. A Doc whose source has gone stays, and `status()`
  names it.
- Write into a Doc that was trashed or deleted. It finds or makes another
  (which has to be added to the notebook) and logs that it did.
- Treat a Drive for desktop conflict copy (`KOS_CONTEXT_X (1).md`) as a
  source: only a builder's own file names count.
- Start a large source (over 300 KB) late in a run (after 3 minutes), where
  its write could outlast Apps Script's 6-minute limit and leave its Doc cut
  short. It waits for the next run.
- Create a second Doc for a name it already has. A Doc with the name in the
  Docs folder is adopted; two with the name stop the run.
- Count a write that fails its check. After writing, it reads the Doc back
  (length, start and end); on a mismatch it records nothing, so the next run
  tries again.
- Run on a trigger. There is none. Add one only if you want it; a trigger
  counts against that account's daily trigger time.

## Upkeep

- Nothing expires: Apps Script keeps its authorization once approved.
- Watch `status()` for sources marked near the cap (above 800,000 characters).
- If a source grows past the cap, split it in its builder; the new part is a
  new Doc, and it has to be added to the notebook.
- If Google changes Docs' limit or NotebookLM's sync, change `ND.DOC_CAP` in
  `Publish.gs`, the test's copy of it, and this README.
- A Doc edited by hand is not noticed: its source is unchanged, so it is
  skipped and `status()` still says current. Change the source instead.

## Who can read the Docs

The Docs hold what the builders write: the repo's code and documents, which
hold no student data, and the white papers. Keep both folders, and the
notebook, shared no wider than the repo itself. Use the account the notebooks
belong to; the script reads only its two folders and never opens a CAS or
LeaderHub file. Folder IDs and each Doc's ID are kept in the project's Script
Properties, never in the repo.

## Why it isn't in gas-lint's project map

It is a standalone helper the operator pastes or `clasp push`es by hand, like
`meta/drive-steward-deploy/`, outside `tools/clasp-sync`: it touches no CAS,
kos-personal or LeaderHub data and shares no code with them. Its own test
(`tests/tools/notebook-docs.test.js`) loads it whole.

## To check on the first run (the spike)

These are the things the code assumes and the stubbed test cannot show:

1. After `publishAll()`, the Doc's ID is the same on the second run.
2. NotebookLM shows the new text after an overwrite, without a manual sync.
3. `appendText` with embedded newlines gives line breaks that NotebookLM reads
   as separate lines (if not, the writer changes to a paragraph per line).
4. A source near 300,000 characters finishes inside one run; time it.
5. NotebookLM ingests a Doc of that size without trouble.

Tests: `tests/tools/notebook-docs.test.js` (stubbed Drive, Docs and
Properties; the builders' `--out`).
