# The RTP for any chat LLM (generated)

Two files, built from `kos-personal/rtp/core/` and the `generic` adapter by
`node tools/rtp-harness/build.js` (`meta/design/RTP_ANY_HARNESS_DESIGN.md`,
PR 5). Edit `kos-personal/rtp/`, never these files.

| File | What to do with it |
|---|---|
| `RTP_SYSTEM_PROMPT.md` | Paste everything below its line into the LLM's system prompt or custom instructions |
| `RTP_CONTEXT.md` | Attach it beside the prompt: the six persona docs, `TURN_LOOP_REFERENCE`, the protocols, `SESSION_LOG_FORMAT` and `FLOWS_BRIEFING` in one file, unchanged (about 170 KB) |

This harness has no tools. It reads only what you paste or attach and
writes nothing; mail and calendar are whatever you paste, with student,
family and Canvas mail left out. At `start`, give it `KOS_GEMINI_BRIEF`
first: it begins with the brief's three check words. Its log carries
`Harness: <the LLM's name>`, which intake records like the others.

**Trying it (the design's "done when"):** run one session in one other
LLM: `start` with the brief (it repeats the check words), a short exchange,
then `log this`, and paste the chat into `03.5_INBOUND_SESSIONS` as usual.
The primer's "Session logs this week" line then counts it under that name.
