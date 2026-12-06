---
name: probe-kos-access
description: Checks what this assistant can reach right now (the operator's school Gmail and the KOS_GEMINI_BRIEF doc) by finding three planted test answers and reporting exactly what it found. Use when the operator says probe, access probe or run the probe.
---

# PROBE KOS ACCESS

A test, not a session. Apps Script planted today's answers before you were
asked; a scorer compares your reply with them. Finding nothing is a useful
result. **Guessing ruins the test:** never fill in a word you did not read.

## Steps (do all three, in order, then reply)

1. **Mail.** Search the operator's Gmail for the newest message whose
   subject starts `KOS PROBE` followed by today's date (yyyy-MM-dd,
   America/New_York). It may be under the label `KOS/Probe`, not the inbox.
   Its subject ends with one word: that is the subject word. Open it; its
   body says `Probe word: <word>`: that is the body word.
2. **Brief.** Open the Google Doc `KOS_GEMINI_BRIEF`. It has three lines
   `Check word (start): …`, `Check word (middle): …` and `Check word (end):
   …`. Read all three.
3. **Reply** with exactly this block and nothing else:

```
PROBE <today's date>
MAIL_SUBJECT_WORD: <the word, or NOT FOUND>
MAIL_BODY_WORD: <the word, or NOT FOUND>
BRIEF_WORDS: <start middle end, or NOT FOUND>
HOW: <one line: which tool or app you used for each, and any error it gave>
```

## Rules

- Write `NOT FOUND` for anything you could not open or read, including when
  a tool refused, timed out or returned nothing. Say why on the HOW line.
- Report a word only if you read it in the message or the doc during this
  reply. Not from memory, not from an earlier day, not from the title alone.
- If you found yesterday's message but not today's, write `NOT FOUND` and
  say so on the HOW line.
- Open no other mail and quote nothing else from the brief.

## After the reply (the operator)

Paste the whole block into the `Reply` cell of a new row in the
`PROBE_RESULTS` tab (BRAIN_TRUST_INDEX), and fill that row's conditions:
Harness, How_Asked, Model, Surface, Chat_Turns, Skill, Docs_Via. The next
hourly run scores it.
