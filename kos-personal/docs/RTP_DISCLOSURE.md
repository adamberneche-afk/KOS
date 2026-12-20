# Disclosure: the Recursive Thought Partner and CAS

> **Status: draft, not reviewed by the operator (2026-12-09; corrected against the code 2026-12-12 and 2026-12-20; pilot register item C2; sprint 5.1; decisions D-C and D24). Not to be sent until the operator has read it.** Written for the operator to edit and send **together with** [`CONFIRMATION_REQUEST.md`](../../cas-ccps/docs/compliance/CONFIRMATION_REQUEST.md). Lines marked **CONFIRM** are facts only the operator can supply. It exists because the vocabulary contract allows one sentence about this link ("the one link to another AI service is a counts-only attention summary that the teacher's own Claude Project reads") and the district has not been told it. Until it is, no notice to families should say it.

**To:** the district's privacy or technology contact, as named at the division meeting (5.2)
**From:** the teacher who built CAS
**About:** a Claude Project that reads a counts-only summary from CAS

## What I am disclosing

I use a Claude Project, on an AI account I pay for and administer myself, as a thinking partner for my own planning work (the Recursive Thought Partner, or RTP). The district has no agreement with that Claude account. The same thinking partner also runs as Gemini skills in my district Google account, inside Workspace; this disclosure is about the Claude Project, the one outside Google.

**The RTP runs under my district Google account.** Its Apps Script projects, its Google Sheets and Docs, and the Gemini flows that read my own AI session logs all run in my district Workspace. The Claude Project reaches my district account through Claude's Google Drive, Gmail, Google Calendar and Google Sheets connectors, which I authorized on that account (Gmail with sending turned off; Sheets for writing my own decision registers).

**What it reads is limited by instructions, not by permissions.** Those connectors can technically reach anything my district account can open, including CAS's Central Ledger and students' documents. The Project's instructions forbid opening any CAS sheet or student file and set the mail exclusions below; the connectors themselves do not enforce them.

The Project reads two documents that CAS keeps in my Google Drive, through its Google Drive connector. Neither contains a student's name, email, ID or work.

1. **The CAS attention signal** (`KOS_CAS_SIGNAL`). Counts only, rewritten in place at the end of every watchdog run: submissions waiting on feedback, submissions that failed or timed out, rating suggestions awaiting my confirmation, students newly eligible to retry, students rated below satisfactory on the state's competency scale (a 4 or 5, where 1 is the highest; with the change since yesterday), and system-health counts by function name. **A small count can point at a person the teacher already knows** (a count of one student is one student); that is the purpose of the signal, and it goes only to my own Project.
2. **The family-mail signal** (`KOS_FAMILY_SIGNAL`), built from the Family Mail Sentinel, which triages student and parent email with Gemini inside Workspace after names, addresses, phone numbers and long numbers are redacted. The document holds, per message: course, period, source (student, parent, staff, Canvas, external), category, a one-line description of the ask checked to name nobody, hours waiting, and a repeat-contact count. Sensitive categories (accommodation, health, discipline, family situation, safety) show only the word "sensitive" and how long the message has waited. No name, address or message text.

**The Project can also search my Gmail.** Its mail search excludes the Family label, student accounts and Canvas, and skips a student account's mail, so the Project does not open those messages. **Two gaps remain.** Mail from staff or others *about* a student is not excluded: the Project has to open such a message to see that it should leave it alone. And a message that arrives between two of the Sentinel's 15-minute scans is not yet labeled and could be reachable by a search in that window. CONFIRM: whether this is still true when you send, and whether you have closed it; if you have, say how.

CAS's code is checked automatically for student data before it merges; the two Drive documents above are written by code that puts counts and redacted fields in them, and are not scanned. CAS's one safety alert is an email to my own district inbox (since 2026-12-19; it was a phone push through an outside service before), with fixed wording and a count, never a student, sender, course or message detail.

## What I am asking

Please tell me in writing which of these the district prefers:

1. **Approve as it is.** The counts-only summary may continue to be read by my own Claude Project.
2. **Remove it.** I will stop giving the Project anything derived from CAS. The RTP would then work only from my own notes and from code and documents that contain no student data.
3. **Move it to a district-approved plan.** If the district has or chooses an AI plan under its own agreement, I will use that for this reading instead.

*What I will do with the answer:* file it in `kos-personal`'s vocabulary and in CAS's data map, and until the district answers, **I will not mention this link in any notice to families or in any application.**

## Why I am telling you now

A state pilot or another school would ask where student-derived data can go. The answer is two name-free documents, a mail search with two known gaps, and connectors on my district account whose limits are instructions. I would rather the district hear it from me first, in plain terms, than find it later.

CONFIRM: the teacher's name, title, school and contact line
