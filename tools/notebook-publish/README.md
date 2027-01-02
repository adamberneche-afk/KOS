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
| KOS Codebase | `code` | `tools/notebook-codebase/build.js` (an index and its parts, each under a Doc's size) |
| KOS RTP (the operator's thinking partner) | `rtp` | `notebookSources()` in `tools/rtp-harness/build.js` (13: its instructions and knowledge; setup in `kos-personal/rtp/notebook/README.md`) |
| CAS teacher RTP (a teacher's own) | `rtp-teacher` | `teacherRtpSources()` in `publish.js` (4: `cas-ccps/teacher-rtp/RTP_INSTRUCTIONS.md`, the log format, the two teacher guides; setup in `cas-ccps/teacher-rtp/README.md`) |
| A course, for its teacher (one per course: 8110, 8175, 8177) | `course-<code>` | `cas-ccps/curriculum/lessons/<code>/`: `COURSE_<code>_LESSONS` (the lesson plans), `_PROMPTS` (what each assignment shows the student), `_PLAN` (pacing guide, competency tracker, the course's unit rubrics) |

A new course folder in `cas-ccps/curriculum/lessons/` is a new `course-<code>`
notebook; add its line to `notebooks.txt`.

**Who each course notebook is for.**
- **The teacher:** the whole course, every lesson ahead of where the class is,
  plus the "Covered So Far — <course>" doc so it knows where the class is.
- **Students: never these Docs.** A students' notebook goes only as deep as what
  has been taught; its source is the Ledger's "Covered So Far — <course>" doc
  (`76_CoveredSoFar.js`), which the nightly rollout rewrites in place. Add that
  Doc to the students' notebook once; it follows the lessons by itself.
- **Other teachers:** share the teacher notebook only once it is confirmed that a
  teacher has the rights to the lessons they share; until then the lessons stay
  with you.

## Setting it up (once)

1. **Turn them on and write them:** `node run.js --latest --notebooks`
   (`kos notebooks` from the installer), which pushes nothing. With no
   `notebooks.txt` in the registry folder yet, it starts one naming each of
   the operator's notebooks (`guides`, `context`, `code`, `rtp` and a
   `course-<code>` for each course, one a line; delete a line to drop one),
   then writes them. A teacher's install (a registry with `install.json`)
   gets its `notebooks.txt` from `run.js --init`, naming the teacher's
   (`guides` and `rtp-teacher`), so its full pushes write them from the
   start. Each notebook's `audience` (operator, teacher or both) decides
   which list it is on; the context, code and course notebooks are the
   operator's until lesson rights are confirmed. **A new notebook reaches an
   existing file once:** run.js adds it with a note and records it on the
   file's `# Offered` line, so a line you delete stays deleted. Each
   notebook gets a folder in My Drive, `KOS user guides (notebook sources)`
   and so on, and a Doc per source. A push never makes the file: an install
   made before `--init` wrote it has no notebooks until someone runs this there.
2. **Add the Docs to each notebook once.** The run lists every new Doc with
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
and tables come through the import; a code source of up to a million characters loads.

## Who can read the Docs

They hold the repo's code and documents, which hold no student data
(`cas-ccps/docs/FERPA_DATA_MAP.md`). Share the folders, and the notebooks,
no wider than the repo itself; the user-guide notebook is the one teachers
see. The script never opens a CAS or LeaderHub file.

Tests: `tests/tools/notebook-publish.test.js` (an in-memory Drive behind
`fetch`) and `tests/tools/clasp-run.test.js` (when `run.js` runs it).
