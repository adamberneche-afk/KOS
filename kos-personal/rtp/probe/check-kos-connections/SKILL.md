---
name: check-kos-connections
description: A daily connection check for the operator's own KOS setup. Reads one email the operator's script sent to the operator this morning and the operator's KOS_GEMINI_BRIEF doc, and reports a few check words so the operator can see which connections work today. Use when the operator says check connections or connection check.
---

# CHECK KOS CONNECTIONS

The operator's own Apps Script sends the operator one email each morning and
writes a short doc, each holding a check word. Reading them back shows which
connections work today. "Not found" is a normal, useful answer: report only
what you actually read.

## Steps

1. **Email.** In the operator's Gmail, find this morning's email from the
   operator to themself whose subject begins `KOS PROBE` and today's date
   (yyyy-MM-dd). It may be under the label `KOS/Probe` rather than the
   inbox. The last word of its subject is the subject word. The email's
   body has a line `Probe word: ...`; that word is the body word.
2. **Doc.** Open the Google Doc `KOS_GEMINI_BRIEF`. Read its three lines
   `Check word (start): ...`, `Check word (middle): ...` and
   `Check word (end): ...`.
3. **Reply** with these five lines and nothing else:

```
PROBE <today's date>
MAIL_SUBJECT_WORD: <the word, or NOT FOUND>
MAIL_BODY_WORD: <the word, or NOT FOUND>
BRIEF_WORDS: <start middle end, or NOT FOUND>
HOW: <one line: which app you used for each, and any error it gave>
```

## Notes

- Write `NOT FOUND` for anything you could not open or read, and say why on
  the HOW line. Report a word only if you read it today, in the email or the
  doc.
- If only an earlier day's email turns up, write `NOT FOUND` and say so on
  the HOW line.
- Read nothing else in the mail and quote nothing else from the doc.

## After the reply (the operator)

Paste the five lines into the `Reply` cell of a new row in the
`PROBE_RESULTS` tab (BRAIN_TRUST_INDEX) and fill in that row's conditions
(Harness, How_Asked, Model, Surface, Chat_Turns, Skill, Docs_Via). The
hourly run scores it.
