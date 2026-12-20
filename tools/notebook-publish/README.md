# notebook-publish

Writes the KOS notebooks' sources into standing Google Docs after every full
push, so a NotebookLM notebook with those Docs as its sources is as current
as the code that is live, with nothing to upload by hand.

```
run.js (a full push succeeds)  ->  publish.js  ->  one Google Doc per source  ->  NotebookLM
```

| Notebook | Key | Its sources |
|---|---|---|
| The user guides (shared with teachers) | `guides` | the four Markdown copies in `cas-ccps/docs/notebooklm-sources/` |
| KOS Context | `context` | `tools/notebook-context/build.js` (six) |
| KOS Codebase | `code` | `tools/notebook-codebase/build.js` (28, each under a Doc's size) |

## Setting it up (once)

1. **Name the notebooks.** In the registry folder (beside `install.json`,
   or the `clasp-registry` you push from), make `notebooks.txt`:

   ```
   # the notebooks run.js writes after a full push
   guides
   context
   code
   ```

   No file, nothing is written: a teacher's install writes none.
2. **Write them:** the next full push does it, or `node run.js --latest
   --notebooks` (`kos notebooks` from the installer) now, pushing nothing.
   Each notebook gets a folder in My Drive, `KOS user guides (notebook
   sources)` and so on, and a Doc per source.
3. **Add the Docs to each notebook once.** The run lists every new Doc with
   its link. In NotebookLM: Add source, Drive, pick them. For the user-guide
   notebook, then remove its old uploaded `.md` sources.

After that, nothing: every full push rewrites the Docs whose source changed.
A new source (the code builder adding a part) is listed with its link, to add
once.

## What a run does

- **Signs in as clasp.** It uses clasp's stored sign-in (`~/.clasprc.json`),
  the account `run.js` already checked against the install. clasp's login
  carries Drive's `drive.file` scope: it can make Docs and rewrite the ones
  it made, and can't see or change anything else in Drive. The access token
  is never printed.
- **Finds its Docs by their own properties.** Each folder and Doc carries
  `appProperties` (the notebook, the source's name, the source's hash), so a
  second machine, or a lost registry, finds the same Docs. No Drive ID is kept
  in the repo or the registry.
- **Skips what hasn't changed**, by the source's hash.
- **Reads back what it writes.** A written Doc is exported as text and must
  show its `Notebook source:` line and its stamp before its hash is recorded;
  if not, the run says so and the next run writes it again.
- **Stamps each Doc's end** with when it was written and the commit. The stamp
  isn't part of the hash, so it never forces a rewrite.
- **Imports the guides and context as Markdown** (headings and tables become
  a Doc's own), and the code as plain text, so nothing in it reflows.
- **Never deletes.** A Doc whose source has gone is named in the output; take
  it out of the notebook by hand.
- **Never fails a push.** After a push its failure is reported and the push's
  exit code stands; `--only`, `--head-only` and `--rollback-to` don't run it,
  and say so. `run.js --notebooks` alone exits 1 when anything failed.
- **Records each run** in the registry's `notebooks-last.json`;
  `run.js --verify` says when the notebooks were last written and whether
  that is behind the code unpacked.

## Checks only a real notebook can show

Queue row `notebooks-refresh-check`: after a push that changes a guide, the
notebook answers from the new text with nothing synced by hand; line breaks
and tables come through the import; a 900,000-character code source loads.

## Who can read the Docs

They hold the repo's code and documents, which hold no student data
(`cas-ccps/docs/FERPA_DATA_MAP.md`). Share the folders, and the notebooks,
no wider than the repo itself; the user-guide notebook is the one teachers
see. The script never opens a CAS or LeaderHub file.

Tests: `tests/tools/notebook-publish.test.js` (an in-memory Drive behind
`fetch`) and `tests/tools/clasp-run.test.js` (when `run.js` runs it).
