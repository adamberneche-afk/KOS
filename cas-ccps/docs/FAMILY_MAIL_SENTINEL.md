# Family Mail Sentinel

Student and parent mail is the most urgent mail the teacher gets, and the one
kind Claude must not read. The sentinel lets the KOS Claude Project's
`start` brief say how urgent that mail is, without names or wording.

- **Code:** `cas-ccps/scripts/60_FamilyMailSentinel.js` (Apps Script project
  `cas-ccps:family-sentinel`). Its file header is the full design.
- **Prompt:** [`FAMILY_MAIL_TRIAGE_PROMPT.md`](../prompts/FAMILY_MAIL_TRIAGE_PROMPT.md),
  generated into `61_FamilyMailPrompt.js`.
- **Tests:** `tests/cas-ccps/family-mail-sentinel.test.js`.
- **Status:** live since 2026-10-12. The Flow answered its fixture on the
  first run and the safety alert was tested end to end (an ntfy push
  then; email only since 2026-12-19).

## How it works

```
 Gmail (school account)          Apps Script, every 15 min        Workspace Flow
 ─────────────────────           ─────────────────────────        ──────────────
 new mail ──────────────────▶  is it family mail?
                                 yes → label KOS/Family
                                       safety words? → KOS/Family/Now
                                       redact names, numbers ──────▶ Gemini: category,
                                                                     urgency, safety,
                                 harvest ◀────────────────────────── one-line ask
                                 check the ask names nobody
                                 delete the mail text
                                 rewrite KOS_FAMILY_SIGNAL ──▶ read by the KOS Claude Project
```

**Family mail** is mail from a student (their account, seven digits at
`ccpsnet.net`, or the student mail domain if one is set), from an
address in the sheet's `FamilyContacts` tab or the Central Ledger's
`ParentReportLog`, a colleague's or Canvas's mail that names a rostered
student, an outside sender naming a rostered student, or any reply in a
thread that is already family mail. In a forwarded message, or the first
message of a thread (a colleague adds you to an exchange), a student named
anywhere below counts too (`60f`). So does one named only in the history under
a reply, when the reply comes from outside the school or its own words may mean
danger. The roster is the Central Ledger's
`Ledger` tab; a full name matches with a hyphenated or several-word surname
too ("Smith-Jones", "De La Cruz"), in either order. **Never family mail:**
Google's system notices (`FMS_SYSTEM_SENDERS`: Drive shares, Docs
comments, Classroom), even when they name a student. When Gemini says an
outside sender's message is not family mail, `KOS/Family` comes off its
thread only if no other message in the thread is family mail, flagged, or
still waiting on Gemini.

**The signal doc** (`KOS_FAMILY_SIGNAL`, the same file every run) looks like:

```
KOS_FAMILY_SIGNAL
Generated at: 2026-10-14 06:45 (America/New_York)
...
NEEDS YOU NOW: 1 message, not summarized.
Needs you now · waiting 2 h · open

WAITING ON YOU: 3, oldest 26 h.
#1 · 8175 P4 · from a parent · grade question · The parent asks to explain the rubric score · waiting 26 h · 2nd contact this week · urgent · open
#2 · sensitive · waiting 30 h · open

FOR YOUR EYES: 2, oldest 9 h.
#3 · 8177 P6 · thanks · The parent thanks the class for the event · waiting 9 h · open
#4 · 8175 P3 · other · The student shares a link to the finished poster · waiting 4 h · open

ANSWERED IN THE LAST 7 DAYS: 9, median reply 6 h.
FILED WITHOUT A REPLY IN THE LAST 7 DAYS: 3 (archived in Gmail: counted as handled, in neither list).
CLOSED BY A LOGGED CONTACT: 1 (Family contacts on the Teacher Dashboard; in neither list).
Threads stay listed up to 30 days, the log's limit; older mail is under KOS/Family in Gmail.
```

Each "open" links to the Gmail thread. Numbers are reassigned every run, so
`#1` never follows a family from one day to the next.

**Two tiers.** WAITING ON YOU (with NEEDS YOU NOW, counted in it) is the
mail that needs a reply; FOR YOUR EYES is the rest, with course, category,
ask and wait, never "urgent". Gemini says `needs_reply`; a missing or
unreadable answer counts as true, and it is forced true by any of:

- a safety flag (the tripwire or Gemini's);
- a sensitive category;
- urgency 4 or more;
- a due date;
- the family's 2nd or later contact this week;
- no classification (the Flow down, or an unusable answer).

A thread is WAITING when any message since the teacher's last reply needs
one, so a needs-reply message in a FOR YOUR EYES thread moves it up.
**Archived means handled:** a thread with no message left in the inbox is
in neither list, whether it was WAITING or FOR YOUR EYES (it still counts
toward the reply times). This is the "handled elsewhere" state for a
thread answered by phone or at a conference: archive it, and leave the
KOS/Family label on (it keeps the thread out of the KOS Project's mail
searches). The FILED WITHOUT A REPLY line counts those threads, so an
archive shows up at the next run, within 15 minutes (2026-11-08, L4).

**A logged contact closes a thread too** (since 2026-11-28). A contact the
teacher logs with that student's family on the Teacher Dashboard (Family
contacts, the Ledger's `FamilyContactLog`) after the thread's waiting mail
came closes it; the CLOSED BY A LOGGED CONTACT line counts those. Only the
teacher's own logged contacts count, matched by the student the mail was
attributed to.

**How long a thread stays listed.** Up to 30 days (the operator,
2026-11-28), the same 30 days `FamilyMailLog` keeps its rows; older mail
is still under `KOS/Family` in Gmail. The week's figures (repeat contact,
ANSWERED, FILED) stay on the last 7 days.

## What reaches whom

| | Sees |
|---|---|
| Gmail, the sentinel sheet, Gemini (all inside the school's Google account) | The mail, as today. Gemini gets it with rostered names (two letters or more, in quotes or with a possessive too), nicknames from the `Nicknames` tab, the sender's name, the people a forwarded message's headers name, addresses, phone numbers and long numbers redacted. Older messages quoted under a reply are left out; a forwarded message, or history that is new to you, is included. |
| `FamilyMailInput` tab | The redacted text, only until Gemini answers (or 48 hours from when it was first queued), then deleted. A row Studio drops is written again after 30 minutes, at most twice; the old row is marked `RETRIED`. |
| `FamilyMailLog` tab | Message and thread IDs, course, period, category, urgency, the one-line ask, whether it needs a reply. No names, no text. Kept 30 days. |
| `KOS_FAMILY_SIGNAL` doc, and so Claude | Course, period, source, category, ask, hours waiting, repeat-contact count. Sensitive categories (accommodation, health, discipline, family situation, safety) show none of those, only "sensitive" and the wait. |
| The KOS Project's own mail search | Nothing labeled `KOS/Family`, nothing from `student.ccpsnet.net` or Canvas; a student account's mail skipped unopened. |
| Your own inbox (the safety email) | "A family message needs you now. Open Gmail, label KOS/Family/Now." with a count, and a line saying it carries no student or message detail. Sent through Gmail, inside Google. |

The ask is withheld when it names a rostered student or the sender, uses a
title or a capitalized name the roster doesn't hold, or shares no content
word with the message (it was made up).

**What's left:** mail that arrives between two scans (up to 15 minutes) isn't
labeled yet. After an outage a scan goes back to the last time all the mail
was read, up to 7 days; the first scan of all goes back 48 hours. One scan reads at most
300 messages (5 list pages, 2 minutes); it then leaves the scan mark
(`FAMILY_SENTINEL_LAST_SCAN_AT`) where it was and records
`FAMILY_SENTINEL_SCAN_PENDING` (two timestamps), and the next runs read new
mail first, then the rest. The KOS Project still excludes Canvas by sender,
skips a student account's mail (seven digits at `ccpsnet.net`) unopened,
and is told to count, not read, anything else about a student. Gmail's
search and filters can't match a seven-digit sender, so no filter closes
that gap for student accounts.

## Safety

A message with any sign that a student may be unsafe is never summarized.
Two checks set it independently: a word check that runs before Gemini
(`00s`; a Flow that is down can't hide one), and Gemini's own safety flag.
Either one adds `KOS/Family/Now` and puts the thread first in the signal doc
as "needs you now".

**The word check** reads English and Spanish, and what is said about someone
else ("she is cutting herself", "se quiere matar") as well as "I". It is
broad on purpose: a false alarm costs one look. The lists are
`FMS_SAFETY_TERMS`, `FMS_SAFETY_TERMS_ES`, `FMS_CRISIS_PATTERNS` and
`FMS_SAFETY_PATTERNS`, in `00s_SafetyWords.js`; the tests hold sentences that
must match and ordinary ones that must not. A missing apostrophe, a curly
one, invisible characters and "my self" don't hide a phrase. Add a phrase there
when a message is missed. The check on student writing (`96`, switched off) reads the same
lists, so a change there changes both.

**The message's format** (`60f_FamilyMailText.js`). Both checks read the
words a person would see, whether the sender's app wrote plain text, a web
page, or several pieces with a photo between them. An attached message is read
as a forward, but not one inside a delivery report (the teacher's own message,
sent back); other attachments are not read, except a text file when the message
has no plain text of its own, as some phones send.

**Gemini's flag** counts even when Gemini says the message isn't from a
family, or its answer is cut short or names a category that isn't on the list,
or it comes in a second answer to a message that was sent again.

**When the roster can't be read** no name can be found or redacted, so nothing
goes to Gemini. A message whose words mean danger still alerts; the rest waits
for a run that can read it, and the overnight email's line says so after 3 hours.
Until then the danger check keeps its own mark (`FAMILY_SENTINEL_OUTAGE_SCAN`).

**Mail that isn't recognized as family mail** (an address that isn't listed
and no student named, or a colleague's "one of your students") is checked
for the crisis words only: someone hurting or killing themselves or others,
or an overdose. A match is labeled, logged as `unlisted` (IDs and a time, no
sender and no words) and alerted, and is never sent to Gemini. Newsletters
and lists are skipped, and so are Google's own notices: a student's comment
on a Doc is not checked here.

**An email to your own address** (`60d_SafetyAlert.js`).
`sendFamilySafetyAlerts()` runs right after the scan (so the tripwire alone
is enough) and again after the harvest (for Gemini's flag), and sends
through the Gmail scope the project already has. The whole email is:

```
Subject: KOS: a family message needs you now
A family message needs you now. Open Gmail, label KOS/Family/Now.
```

or "2 family messages need you now", and a line saying it carries no
student or message detail. One email per run however many messages; each
message once, a later one in the same thread included; at any hour, since
only safety messages alert; up to 14 days after the message arrived, so one
Gemini flags late still alerts. A reply that only quotes words already in the
thread doesn't alert again unless Gemini flags what it adds; quoted words no
earlier message in the thread holds (a text a parent pasted in) do. After 10 emails in a day a thread already alerted waits, and
after 30 every thread does; what waits goes out when the next day starts,
and the overnight email says the cap was reached. A message is marked
alerted only when its email goes, so a failed send is tried again every run. The sentinel skips
mail from your own address, so it never triages its own alert.
`familyAlertStatus()` says how the last alert went. Each run also copies
that result to the Central Ledger's `SafetyAlertRecord` tab (no address),
with the last time a scan read all the new mail, and the CAS overnight email
and the CAS signal (`KOS_CAS_SIGNAL`, LAST NIGHT) say both. A failed alert, a sentinel that hasn't reported for 3 hours, or one
that runs but hasn't read all the mail for 3 hours, is a problem line there.
**While that line is there, read your family mail yourself.** Nothing goes to a
service outside Google: the phone push through ntfy.sh was removed when the
operator chose email only (HISTORY.md).

## Setting it up (operator, once)

1. **Make the sheet.** In Drive, create a Google Sheet named *Family Mail
   Sentinel*. Keep it private. Open Extensions → Apps Script.
2. **Push the code.** With `run.js` (`tools/clasp-sync/run.js`, which
   replaced `run.ps1` on 2026-10-17; the first push was done with
   `run.ps1`): bind the project once with
   `node run.js --registry <your registry> --bind family-sentinel=<the sheet's link>`
   (`SETUP_GUIDE.md`, step 3), then
   `node run.js --latest --only family-sentinel`. By hand instead: `node
   tools/clasp-sync/sync.js family-sentinel`, copy
   `cas-ccps/clasp/templates/family-sentinel.clasp.json.template` to
   `cas-ccps/clasp/local/family-sentinel.clasp.json` with the Script ID, and
   `clasp push` from `cas-ccps/.clasp-build/family-sentinel/`. Push the repo's
   manifest, not one the editor wrote: it turns on the advanced Gmail service
   and limits Gmail to `gmail.modify`. Without its scope list Apps Script asks
   for full mailbox access.
3. **Script Properties:** `CENTRAL_LEDGER_SS_ID` (the Central Ledger's ID,
   for the roster). Optional: `DEPLOY_DRIFT_GITHUB_TOKEN`. The signal doc
   is made in My Drive; move it to a folder by hand if you like (it keeps
   its ID). Since 2026-10-31 the script has no Drive scope, so it can't
   move it, and `FAMILY_SIGNAL_FOLDER_ID` is no longer read.
4. **Run `setupFamilySentinel()`** and approve the scopes (Gmail modify,
   Sheets, Docs, external requests for the deploy report; no Drive since 2026-10-31). It makes the tabs, both labels,
   the signal doc and the `FamilyMailBuildSpec` tab.
4a. **The alert tests itself:** the first run after setup sends a synthetic
   safety row through the real alert path, once, and your inbox gets
   "TEST: KOS: a family message needs you now"; the row is removed
   afterwards. `runFamilySafetyAlertFixture()` does it again. For a phone notification, let Gmail notify you for that
   subject (a Gmail filter that stars it, with the Gmail app set to notify
   for starred or important mail).
5. **Optional:** add parent addresses to `FamilyContacts` (parent email,
   student email), and the names students go by to `Nicknames` (student
   email, nicknames comma-separated: "Bobby, Rob"). A nickname is redacted
   before Gemini sees the mail, checked for in Gemini's answer, and matched
   like a first name. Nothing makes nicknames automatically: a rule that
   guesses them (Andrew → "and") redacts ordinary words.
6. **Build the Flow** in Workspace Studio from the `FamilyMailBuildSpec` tab:
   starter = a row in `FamilyMailInput` with `Status` = `READY`; Ask Gemini
   with instructions `@trigger.PromptText`; add a row to `FamilyMailReturn`
   (`Returned_At` = now, `Item_ID` = `@trigger.Item_ID`, `Primary_JSON` =
   Gemini's output). Run `installFamilyMailFixture()` so it has a row to
   match.
7. **Check it**, in order: `runFamilySentinelPreflight()`,
   `runFamilyMailCanary()`, `checkFamilyMailFlowBinding()`, then, after the
   Flow has answered the fixture, `runFamilySentinel()` once and
   `checkFamilyMailFlowLiveness()`.
8. **Run `installFamilySentinelTrigger()`** (every 15 minutes).
   `removeFamilySentinelTrigger()` takes it off again (the Sentinel stops
   labelling and triaging until it is reinstalled).
9. **Give the KOS Project the doc:** paste the `KOS_FAMILY_SIGNAL` link into
   the Project instructions (`kos-personal/claude-project/README.md`).

To pause it: Script Property `FAMILY_SENTINEL_ENABLED` = `false`.

**Once, after the 2026-10-20 push (the two tiers):** the scan stops logging
system notices, but ones logged before it are still listed. Run
`reclassifySystemSenderThreads()` (a dry run: counts only, nothing changes),
read its log, then `reclassifySystemSenderThreadsNow()`. It marks those
messages `NOT_FAMILY` and takes `KOS/Family` off their threads. It leaves
alone, and counts, a thread with a safety flag (look at it yourself) and a
thread that also holds a real family message (the label stays). The log
tab gains its `Needs_Reply` column by itself on the first run.

## Checks

| Question (`meta/FLOW_DOCTRINE.md` rule 9) | Function |
|---|---|
| Is the structure sound? | `runFamilySentinelPreflight()` |
| Does the script half work? | `runFamilyMailCanary()` (Flow and Gmail stubbed) |
| Are the columns bound right? | `checkFamilyMailFlowBinding()` |
| Has the Flow ever answered? | `checkFamilyMailFlowLiveness()` |
| Does a flagged message reach the inbox? | `runFamilySafetyAlertFixture()` (a real email, marked TEST) |
