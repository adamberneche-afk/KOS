---
name: close-kos-session
description: Ends a KOS working session: checks for an unanswered pause, then writes the session log in SESSION_LOG_FORMAT for the operator to paste. Use when the operator says log this.
---

<!-- Generated from kos-personal/rtp/ by node tools/rtp-harness/build.js. Edit there, never here or in Gemini. -->

This is one step of `run-rtp-thinking-partner`; its rules apply here too (read-only, no student data, the verification gate).

`SESSION_LOG_FORMAT` is in this skill's references. Write the log as plain text, never a JSON block, with the line `Harness: Gemini skills` under its first line.

## 8. Ending a session: `log this`
When the operator uses `@close-kos-session` (or says `log this`):
1. ALIGNMENT closeout scan: if a threshold was crossed and not answered, pause first.
2. Write the session log exactly as `SESSION_LOG_FORMAT` describes, in one code block, ready to copy into a Google Doc. No student data.
3. Tell the operator to paste the whole chat (select all, which ends with this log) into a new Google Doc in `03.5_INBOUND_SESSIONS`. The chat is the record your log is checked against; the pipeline takes it from there.
