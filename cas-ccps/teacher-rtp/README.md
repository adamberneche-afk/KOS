# A teacher's RTP (NotebookLM)

The thinking partner for a teacher's CAS install: their classes, CAS and
their students' progress, in counts. It is not the operator's RTP
(`kos-personal/rtp/`), which builds KOS and reads the operator's own state;
this one reads only the teacher's.

| File | What it is |
|---|---|
| `RTP_INSTRUCTIONS.md` | Its instructions, a notebook source. Edit it here. |
| `CHAT_SETTINGS.md` | Pasted into the notebook's chat settings (under NotebookLM's 10,000 characters); points to `RTP_INSTRUCTIONS` |

**Its sources stay current by themselves.** `tools/notebook-publish`'s
`rtp-teacher` notebook writes four Docs after every full push of the
install: `RTP_INSTRUCTIONS`, `SESSION_LOG_FORMAT`
(`kos-personal/claude-project/`, the operator's format, which the
instructions adapt), `TEACHER_REFERENCE_GUIDE` and
`12_TeacherQuickStartGuide` (`cas-ccps/docs/notebooklm-sources/`).
`run.js --init` names it in the install's `notebooks.txt`. The live state
is the teacher's own Ledger's Docs: `KOS_CAS_SIGNAL` and each course's
`Covered So Far — <course>`, added once.

## Setting it up (the teacher, once)

1. A full push (`kos push`) writes the four Docs and lists their links.
2. Make a notebook. Add source, Drive: the four Docs, `KOS_CAS_SIGNAL`
   and each `Covered So Far` Doc.
3. Paste `CHAT_SETTINGS.md` into its chat settings.
4. `start`, a short exchange, `log this`; save the chat in a Doc in their
   own Drive and add it to the notebook, so the next `start` sees it.

Its logs stay in the teacher's Drive; nothing reaches the operator's
pipeline.
