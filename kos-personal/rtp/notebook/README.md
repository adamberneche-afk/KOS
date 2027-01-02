# The RTP as a NotebookLM notebook (generated)

Built from `kos-personal/rtp/core/` and the `notebook` adapter by
`node tools/rtp-harness/build.js`. Edit `kos-personal/rtp/`, never these files.

| File | What it is |
|---|---|
| `CHAT_SETTINGS.md` | Paste it into the notebook's chat settings (Configure notebook, custom): about 1,000 characters, under NotebookLM's 10,000. It tells the notebook to follow the source `RTP_INSTRUCTIONS`. |
| `RTP_INSTRUCTIONS.md` | The full instructions (about 16,000 characters, too long for the chat settings), as a notebook source |

**Its sources stay current by themselves.** `tools/notebook-publish` writes
the `rtp` notebook after every full push: `RTP_INSTRUCTIONS`, the six
persona docs (their notebook editions), `TURN_LOOP_REFERENCE`, the three
protocols, `SESSION_LOG_FORMAT` and `FLOWS_BRIEFING`, one Google Doc each,
in My Drive's `KOS RTP (notebook sources)`. The operator's live state is
the six Docs Apps Script already rewrites: `KOS_GEMINI_BRIEF`,
`KOS_LATEST_PRIMER`, `KOS_OPEN_DECISIONS`, `KOS_CORE_FACTS`,
`KOS_FAMILY_SIGNAL` and `KOS_SMP_REGISTER`.

## Setting it up (once)

1. Run `node run.js --latest --notebooks`. An existing `notebooks.txt`
   gains the line `rtp` once, by itself; a new one starts with it. It lists the 13 new Docs with their links.
2. Make a notebook. Add source, Drive: the 13 Docs, then the six live Docs,
   then `KOS_CAS_SIGNAL` and `KOS_CODE_REPLY`, which `start` also reads.
3. Paste `CHAT_SETTINGS.md` into its chat settings.
4. Try it: `start` (it repeats the brief's three check words), a short
   exchange, then `log this`. Paste the chat into `03.5_INBOUND_SESSIONS`
   as usual; the log carries `Harness: NotebookLM`.

**A teacher's install never gets this notebook.** It gets its own RTP,
`rtp-teacher` (`cas-ccps/teacher-rtp/`), which reads only the teacher's state.

It has no tools: no mail, calendar or writes. It shows a row for the
operator to paste, and mail reaches it only when pasted.
