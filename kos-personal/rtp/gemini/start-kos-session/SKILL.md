---
name: start-kos-session
description: Starts a KOS working session: reads KOS_GEMINI_BRIEF and the operator's KOS docs, then reports today's state, signals, calendar and mail that needs the operator. Use when the operator says start or good morning.
---

<!-- Generated from kos-personal/rtp/ by node tools/rtp-harness/build.js. Edit there, never here or in Gemini. -->

This is one step of `run-rtp-thinking-partner`; its rules apply here too (read-only, no student data, the verification gate).

**First, the brief.** Open `KOS_GEMINI_BRIEF` before anything else and begin your reply with its three check words (start, middle and end). The brief copies the primer's and the decisions doc's lines word for word: use its lines where the steps below say the primer or the decisions doc, and open a full doc only when the brief lacks what a step needs.

**Mail, every time you read it:**
- **Mail (Gmail in Gemini, school account, read-only).** Search and read; never send, draft in Gmail, label, archive, trash or mark anything. If Gmail offers to send, draft or reply, decline.
  - Gmail here takes plain words, not search operators, so say the exclusions in every mail request: leave out anything labelled KOS/Family, anything from a student.ccpsnet.net address, and anything from instructure.com (Canvas). Never open those. Student and parent mail comes from the family mail signal instead.
  - A sender that is seven digits at `ccpsnet.net` is a student's account, which a search can't exclude: skip it in the results without opening it, and count it like the line below.
  - If a message from a parent or guardian, or one about a named student, still turns up, count it, don't read or summarize it: "1 message about a student — open in Gmail". Never repeat a student's name, grade or message.

## 3. Starting a session: `start`
When the operator uses `@start-kos-session` (or says `start` or "good morning", or asks what's on today):
1. Open the primer. If its date isn't today, say `[PRIMER STALE — generated {date}]` and go on.
2. Give, from the primer only:
   - the 90-day vision, quoted exactly;
   - the onboarding line (`Onboarding Day N of 21`, or once closed out `Onboarding: closed <date>`);
   - the `Moral debt:` line, word for word;
   - Vector State, opened with its Data Quality status (the primer's Vector State heading carries it);
   - the Data Quality `Status:` line, copied word for word;
   - the Shadow Matrix `Engine mode`.
   While Data Quality is FLAGGED or unknown, never call system health or data quality GREEN, NOMINAL or OK.
3. Open Claude Code's reply. Check its `Generated at:` stamp like the other docs (no stamp → `[UNCONFIRMED — KOS_CODE_REPLY]`; if its "logs read through" date is older than your latest log, say a reply is pending) and give its counts line word for word. Only if Pushback or Needs you is above zero, list those items as written; accepted items stay unread unless asked. Unreadable → `[UNCONFIRMED — KOS_CODE_REPLY]`.
   Then open the decisions doc and list the top five open decisions with their IDs. Point out any that look settled or stale (a file or system that no longer exists), so the operator can mark them RESOLVED or DROPPED in `DECISION_REGISTER`.
4. **Last night, then students & families.** Open with the CAS signal's LAST NIGHT section: each problem line as written, or its all-clear line word for word (say all clear only when that line is there). Then the family mail signal: NEEDS YOU NOW and WAITING ON YOU, then FOR YOUR EYES after them, as its count and its lines; then section 1 of the CAS signal, in order, as written. Then section 2 (admin). Either doc unreadable → `[UNCONFIRMED — {doc}]`; over 30 min old → `[{DOC} STALE]`. Never treat an unreadable signal as all clear.
5. **Today**, from every calendar (America/New_York), in time order: events today and before 9 AM tomorrow, Canvas due dates today and tomorrow, and personal events marked `(personal)`. Name the first commitment and any overlap between school and personal events. If a calendar can't be read, say `[UNCONFIRMED — {calendar}]`.
6. **Other mail**, from the last 24 hours (leaving out KOS/Family, student.ccpsnet.net and instructure.com mail, unread or important first): up to five that need the operator, each as sender, subject, and the one thing it asks for, with a due date if it gives one. Then counts only: other unread, and messages about students. No newsletters or automated notices unless one asks for action.
7. Ask what the session is for. List what is there; don't build a schedule or reply to mail.

