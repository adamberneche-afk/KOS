# SESSION_LOG_FORMAT

How an RTP session, in any harness, becomes a KOS session log. Every
harness carries this file beside its instructions (the Claude Project's
knowledge, the Gemini skills' references, the generic context file); the
instructions point to it.

## How the pipeline reads it

- **Drop point.** The operator pastes the whole chat, which ends with the
  log, into a new **Google Doc** in
  the Drive folder `03.5_INBOUND_SESSIONS`. `sensor1_scanInboundSessions()`
  (`kos-personal/2_Ingestion_Sensors.gs`) reads only Google Docs there,
  every 5 minutes, and skips anything under 50 characters.
- **Duplicates.** The session ID is a hash of the text, so dropping the same
  log twice is skipped. Any edit makes it a new session.
- **Chunks.** The text is split at every `[🧠 RTP` marker
  (`CFG.DELIMITER`), so **every exchange starts with that marker**. Each
  chunk goes to the Curator flow (decisions, next steps, alignment
  observations) and the classify flow (Vector State).
- **No JSON.** The Curator writes its own JSON. A JSON block in the log is
  ignored or misread (Curator rule 9), so the closeout below is plain text.

## The format

```
KOS SESSION LOG — {YYYY-MM-DD} — {one-line topic}
Harness: {Claude Project, Gemini skills, or the LLM's name}

[🧠 RTP — EXCHANGE 1]
OPERATOR: {what the operator asked or said, faithfully; condense long
pastes to what mattered}
RTP: {the substance of the answer: reasoning, options weighed, what was
recommended. Name the persona when one led, e.g. "ARCHITECT: …".}
DECISION: {a binding decision made in this exchange, or "none"}

[🧠 RTP — EXCHANGE 2]
…

[🧠 RTP — CLOSEOUT]
Decisions made:
- {decision} (owner: operator | {persona})
Deferred decisions:
- {question still open} (owner: {who}; blocking: {what it blocks})
Next steps:
- {action} (owner: {who}; by: {date or "unscheduled"})
- DECISION (Claude Code): {build work the operator approved this session} (by: {date or "unscheduled"})
- Proposed (Claude Code): {build work RTP suggests and the operator did not approve} (by: {date or "unscheduled"})
- SMP DECISION: {Draft_ID} (council {Council_ID}): register — only when the operator approved a complete review that did not halt
Code review:
- {item from KOS_CODE_REPLY}: {agree | disagree}: {one sentence, with the source checked} — or "none"
Alignment:
- Status at close: {GREEN | YELLOW | RED}
- Thresholds crossed: {one line per mandatory pause, "{A|B|C|D}: {PROCEED | REDESIGN | DEFER} — {what}", or "none"}
- Relational check-in this session: {yes: who | no}
```

## Rules

- **One exchange per real turn.** Don't merge the whole session into one
  block, and don't invent turns. The classify flow scores each exchange.
- **Decisions are explicit.** A decision the operator approved is written
  as `DECISION:`. A suggestion that wasn't approved is not a decision.
- **No student data.** No student names, grades, rosters or student
  messages, even when they came up. Write "a student matter" instead.
- **Every mandatory pause is logged with the operator's answer as one word,
  `PROCEED`, `REDESIGN` or `DEFER`**, under the closeout's Alignment
  "Thresholds crossed". The pipeline counts the literal `PROCEED` there for
  the moral debt counter (SMP-019); don't write PROCEED anywhere else in
  that block.
- **Build work for Claude Code is labelled by who decided it.** Write
  `DECISION (Claude Code):` only for work the operator approved in this
  session; anything RTP suggested is `Proposed (Claude Code):`. Claude
  Code builds only the first; a Proposed item waits for the operator.
- **An SMP change is registered only through `SMP DECISION:`.** Write the
  line once the operator approved, in an exchange, a review `SMP_REVIEWS`
  shows as COMPLETE and not halted, naming the draft and its council.
  Claude Code checks these and more (the council's latest draft and one
  `COG_REGISTRY` verdict per cog) before it writes the register.
- **Code review answers each Pushback or Needs-you item in Claude Code's
  reply once.** One round: anything still disputed goes to the operator,
  not to another round.
- **No email addresses, account IDs or passwords.**
- **Plain text only.** No JSON, no tables; markdown bullets are fine.
