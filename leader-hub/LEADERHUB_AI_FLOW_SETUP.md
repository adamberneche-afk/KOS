# LeaderHub AI Drafting — Setup Guide

This document defines the complete contract for LeaderHub's optional AI
features — currently six: the Brag Board's "✨ Generate" button
(`BRAG_EMAIL`), the Trip Archive's "✨ Generate Insights from Archive"
narrative (`ARCHIVE_INSIGHTS`), the WBL Program Summary's "✨ Generate AI
Summary" button (`WBL_INSIGHTS`), the Lesson Plan Helper's free-form
prompt box (`LP_ASSIST`), the Email Composer's "✨ Generate with AI"
button (`EMAIL_COMPOSE`), and the Financial Dashboard's "Student Analysis
Mode" panel's optional AI summary (`FIN_ANALYSIS`). It is written for
setting up the Google
Workspace Flow side of the integration — the GAS side (`EmailBridge.gs`)
is already built, generic to any job `type`, and needs no changes to add
a new one.

## Why this exists

LeaderHub was originally built with a direct Gemini API integration
(`getAPIKey`/`setAPIKey`/`callAI`), later fully removed — see
`student-leader-hub.html`'s "Removed: Gemini AI infrastructure" comment.
Getting a standalone Gemini API key (Google AI Studio, billing-enabled)
wasn't available, so every "AI"-branded feature in the app today is
actually deterministic local logic with no model behind it at all.

This restores real AI drafting **without a developer API key**, using the
same architecture `kos-personal` and `cas-ccps` already use for their own
AI integrations: a **Google Workspace Flow** — a no-code automation built
in the Workspace UI — with a **"Gemini — Generate content"** connector
step. That connector runs on your Workspace account's own built-in Gemini
access, not a separate paid API key. See `kos-personal/STUDIO_INTEGRATION_SPEC.md`
for the fullest existing description of this same pattern in this repo
("Studio" there means exactly this).

## The Bifurcation Boundary

Same principle as kos-personal's Vector Router: GAS does 100% of the
deterministic work (assembling the wins list, queuing the job, returning
the jobId, polling for the result, cleaning up old rows) and is never
trusted with generation. The Flow does 100% of the generation (writing the
actual email) and never touches app state directly — it only ever reads
one job row and writes one result back. If either side tried to do the
other's job, this breaks the same way the Bifurcation Boundary document in
kos-personal warns about.

## The handshake

```
Browser              callGAS('aiDraft', {type, payload})   → EmailBridge.gs
                      (google.script.run → lhApiCall → _lhDispatchAction_)
EmailBridge.gs        Appends a PENDING row to AI_Queue sheet, returns jobId
Browser               Polls callGAS('checkAiJob', {jobId}) every ~3s
Workspace Flow        Polls AI_Queue sheet for Status=PENDING rows
Workspace Flow        Reads Payload, calls Gemini, writes Result
Workspace Flow        Sets Status=COMPLETE (or ERROR)
EmailBridge.gs        checkAiJob_ checks Result against Payload (plausibility
                      gate, below) before handing anything back
Browser               Next poll sees COMPLETE, shows the draft, stops polling
EmailBridge.gs        Deletes the row once handed back — nothing to clean up later
```

**Nothing else in the app changes if you never build the Flow.** Jobs sit
`PENDING` until the 2-hour sweep in `checkAiJob_` deletes them; the client
times out after ~90 seconds of polling (see `pollAiJob_` in
`student-leader-hub.html`) and falls back to the same local, deterministic
draft the app has always produced. AI drafting is additive, not a
replacement for anything that already worked.

> **The plausibility gate.** Same defense cas-ccps's `_fiCheckPlausibility_`
> and kos-personal's `_srCheckGroundedness_` each added after a real
> incident of a model returning well-formed text without engaging with
> what it was actually given: `checkAiJob_`'s `_checkAiResultPlausible_`
> checks a COMPLETE row's `Result` for the model saying it couldn't read or
> wasn't given what it needed ("I don't have enough context to answer"), and for whether it shares
> any of the job's own `Payload` content — the full payload, not a
> narrowed subset, since (unlike cas-ccps's Flow 2 and its FERPA-protected
> student text) this file already wrote that column itself, so reading it
> back crosses no new boundary. A failure is handed back as `ERROR`
> rather than `COMPLETE` — `pollAiJob_` already treats `ERROR` exactly
> like a timeout, falling through to the same local deterministic draft,
> so no client-side change was needed. Tracked per job type in the same
> lifetime counters the **AI Flow Health** settings panel (labelled "AI Drafting Status" on screen) already reads —
> a `suspectFabrication` count there means a Flow is connected and
> responding, just not engaging with its own input, which reads
> differently from "Flow may not be built yet." `FIN_ANALYSIS`'s payload
> is pure numbers with nothing distinctive to check against, so it's
> never gated by design — its own prompt explicitly instructs summarizing
> a pattern rather than restating numbers, which a numeric-overlap check
> would have flagged as suspect for doing correctly. This whole pattern —
> independently required by every flow surface in the repo — is
> `meta/FLOW_DOCTRINE.md` rule 15.

> **Not deployed yet?** This document assumes `leader-hub:app` is already a
> live Apps Script Web App. If it isn't, start with
> [`DEPLOYMENT_GUIDE.md`](DEPLOYMENT_GUIDE.md) and come back at its Phase 6.

## Step 1 — Locate the queue sheet

The first `aiDraft` call creates a spreadsheet named **"LeaderHub AI
Queue"** in your Drive root (via `SpreadsheetApp.create()` in
`_getAiQueueSheet_()`) and stores its ID in Script Properties under
`AI_QUEUE_SHEET_ID`. You don't need to create anything by hand — just
trigger one `aiDraft` call first (e.g. click "✨ Generate" once on the
Brag Board in the web app; there is no bridge URL to configure), then look
for that sheet in your Drive.

**Sheet tab:** `AI_Queue`

**Column map (0-indexed):**

| Index | Column    | Description |
|---|---|---|
| 0 | Timestamp | When the job was queued |
| 1 | JobId     | UUID, generated by `queueAiJob_` |
| 2 | Type      | Job type — `BRAG_EMAIL`, `ARCHIVE_INSIGHTS`, `WBL_INSIGHTS`, `LP_ASSIST`, `EMAIL_COMPOSE`, or `FIN_ANALYSIS` |
| 3 | Payload   | JSON string — see Step 3 below for shape |
| 4 | Status    | `PENDING` → `COMPLETE` or `ERROR` |
| 5 | Result    | The Flow's generated text (empty until done) |
| 6 | Error     | Error message, only set on `ERROR` |

## Step 2 — Build the Flow

Because every job type shares one queue sheet and one generic GAS
dispatch, the simplest setup is **one Flow per job type**, each watching
the same sheet but filtered to its own `Type` value. In Google Workspace,
create a new Flow (or AppSheet Automation / whichever Gemini-connected
no-code automation product your Workspace edition exposes — the connector
names below are what to look for regardless of the exact product name)
for each row of the table below:

| # | Connector | Configuration |
|---|---|---|
| T | Google Sheets — Row updated | Spreadsheet: the "LeaderHub AI Queue" file from Step 1 · Tab: `AI_Queue` · Condition: `Status = PENDING` AND `Type = <job type>` |
| 1 | Gemini — Generate content | System prompt: **either** the full text of the job type's prompt file pasted verbatim, **or** the `prompt_text` chip from the optional step below — see "Reading the prompt from a chip instead" · Input: `@trigger.Payload` (the JSON string in column 3) · Output format: per that prompt file's own rules — plain text for most job types, `LP_ASSIST` explicitly allows Markdown (see its prompt file's rule 5) |
| 2 | Google Sheets — Update row | Row: `@trigger.row` · Result column (6): `@step1.geminiOutput` · Status column (5): `COMPLETE` |

| Job type | Prompt file | Trigger `<job type>` |
|---|---|---|
| Brag Board email | `BRAG_EMAIL_FLOW_PROMPT.md` | `BRAG_EMAIL` |
| Archive Insights narrative | `ARCHIVE_INSIGHTS_FLOW_PROMPT.md` | `ARCHIVE_INSIGHTS` |
| WBL Program Summary | `WBL_INSIGHTS_FLOW_PROMPT.md` | `WBL_INSIGHTS` |
| Lesson Plan Helper | `LP_ASSIST_FLOW_PROMPT.md` | `LP_ASSIST` |
| Email Composer | `EMAIL_COMPOSE_FLOW_PROMPT.md` | `EMAIL_COMPOSE` |
| Financial Analysis summary | `FIN_ANALYSIS_FLOW_PROMPT.md` | `FIN_ANALYSIS` |

> **Build row T's `Status = PENDING` condition alone first, before adding
> `Type = <job type>`.** Wire the trigger with only `Status = PENDING`, run
> it, and confirm the matched-row count equals every row genuinely at
> `PENDING` — not the count once both conditions are combined. This is
> `meta/FLOW_DOCTRINE.md` rule 14, written after kos-personal's Curator flow
> build hit exactly this shape: a compound `AND` condition where a test run
> reported far more matches than should have qualified, because the second
> (`Payload_Type`) condition was doing all the filtering while `Status`
> either wasn't wired or wasn't taking effect — invisible until the
> matched-row count is actually checked. Same risk here, six times over: one
> per job type in the table above, each a fresh `Status = PENDING AND Type =
> <job type>` condition to build and verify the same way.

### Reading the prompt from a chip instead of pasting it

Pasting works and nothing below is required. But a pasted prompt has no
version history, and there's no way to tell whether what a Flow is running
still matches the `.md` file — so a prompt edit means re-pasting into every
Flow that uses it, and forgetting one is invisible.

`leader-hub/AiPrompts.gs` holds all six prompts as deployable constants
(extracted from these same `.md` files; a test fails if the two ever
disagree). Run **`syncAiPromptsToSheet()`** once from the Apps Script editor
and it writes them to an `AI_Prompts` tab in the *same* "LeaderHub AI Queue"
spreadsheet these Flows already trigger on — so the Sheets connector's fixed
picker can reach it with no second file to authorize.

Then in each Flow, insert one step before the Gemini step:

| # | Connector | Configuration |
|---|---|---|
| 0 | Google Sheets — Get row | Spreadsheet: the same "LeaderHub AI Queue" file · Tab: `AI_Prompts` · Find: `job_type` = this Flow's own type |

…and in the Gemini step, bind `@step0.prompt_text` into the system-prompt
field instead of pasting the text.

After that, changing a prompt is: edit the `.md` file and its constant, `clasp
push`, run `syncAiPromptsToSheet()`. Every Flow picks it up with no UI work.
**`checkAiPrompts()`** reports whether the sheet still matches the code — the
thing worth checking after a push, since a push alone doesn't update the tab.

Two notes. The `AI_Prompts` tab is not touched by the 2-hour sweep in
`checkAiJob_`; that walks `AI_Queue` rows only. And if a job type is ever
added to `AI_FLOW_TYPES` without a prompt constant, `checkAiPrompts()` names
it rather than leaving you to find out when that Flow returns nothing.

Each Flow is independent — build one, test it, then build the other
whenever you're ready. Neither blocks the other: a row with a `Type` no
Flow is watching for just sits `PENDING` until the 2-hour sweep in
`checkAiJob_` removes it, and the client falls back to whatever
deterministic result that feature already produces on its own.

**On failure** (step 1 errors, or produces something clearly wrong):
update the row's Status to `ERROR` and Error column with a short message
instead. Do not leave the row at `PENDING` forever — the client is
actively polling and will otherwise wait out its own timeout with nothing
to show for it.

**Polling interval:** every 1 minute is plenty — this is a single-user,
on-demand feature, not a high-volume pipeline. The client polls every ~3
seconds for up to ~90 seconds waiting for the Flow to notice and finish,
so a 1-minute Flow poll interval means most requests land in one or two
client poll cycles after the Flow actually picks the row up.

## Step 3 — Payload shape (what the Flow reads)

`queueAiJob_`'s Payload column contains a different JSON shape depending
on `Type`.

**`BRAG_EMAIL`:**

```json
{
  "audience": "green",
  "audienceLabel": "Supervisor",
  "tone": "professional supervisor update with DSP evidence framing — reference Standard 1 (Instructional Planning) and Standard 2 (Professionalism/CTSO) where applicable. Be specific and evidence-oriented.",
  "weekLabel": "August 11",
  "sections": [
    "DECA results:\n• Jane Doe — International Business: 1st place",
    "Field trips:\n• Fall DECA Conference"
  ]
}
```

`sections` is the same bulleted-section text the deterministic fallback
draft already assembles (see `_generateBragEmailInner()` in
`student-leader-hub.html`) — the Flow's only job is turning that raw list
into a well-written email in the given `tone`, not re-deriving what
happened this week. `tone` comes straight from `BRAG_AUDIENCE[audience].tone`
in the client — four audience presets (Supervisor, Admin, DECA Parents,
Personal Log) each with their own tone description.

**`ARCHIVE_INSIGHTS`:**

```json
{
  "totalTrips": 6,
  "totalStudents": 214,
  "avgCostPerStudent": 38,
  "tripTypes": [
    { "type": "overnight", "count": 2 },
    { "type": "same-day", "count": 4 }
  ],
  "glows": [
    "Fall DECA Conference: Students self-organized the vendor floor visit schedule with no adult prompting."
  ],
  "grows": [
    "Spring Career Fair: Bus arrival timing needs a 15-minute buffer next time."
  ]
}
```

The `totalTrips`/`totalStudents`/`avgCostPerStudent`/`tripTypes` fields
are the exact same numbers already rendered as a stats grid on-screen
(see `generateAIInsights()` in `student-leader-hub.html`) — that
arithmetic is computed locally and never re-derived by the Flow. The
Flow's only job is finding a real pattern across `glows`/`grows` and
writing 2–4 sentences of prose about it, using the stats only as
supporting context — see `ARCHIVE_INSIGHTS_FLOW_PROMPT.md`'s rules against
just restating the numbers or inventing a pattern that isn't there.
Queued only when the archive has at least one glow or grow recorded —
see `generateAIInsights()`'s guard before it calls `aiDraft`.

**`WBL_INSIGHTS`:**

```json
{
  "totalStudents": 12,
  "onTrack": 8,
  "notStarted": 1,
  "sbeDone": 6,
  "sbeTotal": 10,
  "avgHours": "22.4",
  "totalHours": "269.0",
  "attentionDetails": [
    "1234567@ccpsnet.net: 18 of 30 required hours logged; no reflections logged yet"
  ],
  "sbeNotes": [
    "Location for SBE Operation: Waiting on facilities for a confirmed cart storage spot."
  ]
}
```

Same split as `ARCHIVE_INSIGHTS`: the summary numbers are the exact
numbers already rendered in the WBL Program Summary modal (see
`wblAIInsights()` in `student-leader-hub.html`), computed locally and
never re-derived by the Flow. `attentionDetails` is built by
`_wblAttentionReason()` — one line per student flagged `needs-attention`
or `not-started`, with the specific reason(s) (missing agreement, hours
short of the 30 required, no reflections logged), not just a pass/fail
badge. `sbeNotes` is the free-text notes field on any incomplete SBE
checklist item that has one. The Flow's only job is finding a real
pattern across those two lists and writing 2–4 sentences about it — see
`WBL_INSIGHTS_FLOW_PROMPT.md`'s rules against restating the numbers or
inventing a pattern that isn't there. Queued only when there's at least
one attention item or SBE note to summarize — see the guard at the top of
`_wblGenerateNarrative()`.

**`LP_ASSIST`:**

```json
{
  "prompt": "Create a detailed warm-up activity (10 minutes) that activates prior knowledge for this lesson.",
  "lessonTitle": "Lesson 12: Break-Even Analysis",
  "course": "Sports Mktg",
  "quarter": 2,
  "competencies": [58, 60, 62],
  "planBody": "## Objective\nStudents will calculate break-even point...\n\n## Materials\n..."
}
```

Unlike the other three job types, `LP_ASSIST` has no arithmetic half to
keep local — the Lesson Plan Helper panel's whole point is a real,
specific answer to `prompt` (a warm-up, an exit ticket, a full
differentiation section satisfying DSP Standard 2.2/2.5/2.6, or a typed
custom question), so it follows the same shape as `BRAG_EMAIL`: the Flow's
output *is* the result shown, not a narrative layered on top of local
stats. `prompt` is the actual free-form instruction text — see the eight
quick-prompt buttons and the custom-question input in `lpAIPrompt()`/
`lpAIDiff()`/`lpAICustom()` in `student-leader-hub.html`. `planBody` is
the lesson's saved content if the teacher has edited/saved it locally
(`LP_EDITS[docId]`) — **often empty**, since this app can only see a
lesson's full Google Doc content once it's been fetched and edited once;
real Drive access requires auth Gemini can't do. `LP_ASSIST_FLOW_PROMPT.md`
explicitly handles the empty-`planBody` case as normal, not an error. If
the server can't be reached or no Flow answers in time, this box falls back to a small set
of keyword-matched tip lists (see `lpRunAI()`) — the same fallback this
feature always had before any backend existed.

**`EMAIL_COMPOSE`:**

```json
{
  "prompt": "Remind students that ICDC permission slips are due Friday and that the $155 registration fee closes March 13.",
  "audience": "students",
  "audienceLabel": "Students",
  "trip": {
    "name": "DECA ICDC",
    "date": "April 25, 2026",
    "returnDate": "April 29, 2026",
    "destination": "Atlanta, GA",
    "costPerStudent": 1000,
    "transportation": "Airline",
    "chaperones": "Adam Berneche"
  }
}
```

Same shape as `BRAG_EMAIL`/`LP_ASSIST` — no arithmetic half, the Flow's
output *is* the email body shown in the composer (the subject line stays
a separate, teacher-typed field, unchanged). `audience`/`audienceLabel`
come from whichever of the four tabs (Students/Parents/School/Faculty)
is active — `EMAIL_COMPOSE_FLOW_PROMPT.md`'s rules require visibly
different tone/formality per audience, not just different content.
`trip` is `null` when no trip context is selected in the composer's
context dropdown; when present, its fields are the same real data
(`name`/`date`/`destination`/`costPerStudent`/etc.) already used
throughout this app's other trip-aware templates — not invented per
request. Queued only when the teacher actually typed something into the
"AI Compose" box (see the guard at the top of `aiComposeEmail()`) — an
empty prompt goes straight to the local template, since there's nothing
for a model to work from.

**Note:** wiring this job type up surfaced a real, pre-existing bug —
`aiComposeEmail()` was writing its result to a `document.getElementById`
call for an element (`#email-output`) that doesn't exist anywhere in this
file; the real compose textarea is `#email-body`. That id mismatch meant
the button silently did nothing at all, every time, since before this
feature existed — fixed as part of this change, independent of whether
AI drafting is ever configured.

**`FIN_ANALYSIS`:**

```json
{
  "reportType": "roi",
  "totalRev": 4820.50,
  "totalCOGS": 2910.15,
  "profit": 1910.35,
  "margin": 40,
  "shifts": 22,
  "totalInv": 1340.00,
  "totalOrderedCost": 3600.00,
  "lowStockCount": 3
}
```

Same split as `ARCHIVE_INSIGHTS`/`WBL_INSIGHTS`: every number here is
already rendered on-screen in whichever of the four Financial Dashboard
report tables (`profitloss`/`roi`/`decisions`/`inventory`, per
`reportType`) is currently open — see `finAnalysis()` in
`student-leader-hub.html` — computed entirely locally from `SALES_LOG`/
`INVENTORY`/`PURCHASE_ORDERS` and never re-derived by the Flow. The
Flow's only job is finding a real pattern worth calling out (margin
health, inventory levels relative to revenue, reorder pressure) and
writing 2–4 sentences of prose about it, not restating the numbers — see
`FIN_ANALYSIS_FLOW_PROMPT.md`'s rules. Queued every time any of the four
report buttons is clicked (no guard/threshold — unlike its siblings,
there's no "nothing to summarize yet" empty state for this one, since the
underlying sales/inventory data always has at least a P&L figure to
comment on, even at $0).

## What data this sends through Gemini

By default, five of these six features send free-text content **as-is**,
which may include real student names (e.g. a DECA placement in a Brag
Board win, a student named in a trip's glow/grow reflection, a student
named in a WBL attention item, a student named in a typed Lesson Plan
Helper question, or a student named in an Email Composer instruction).
`FIN_ANALYSIS` is the one exception — its payload (see Step 3 above) is
pure financial/inventory aggregate numbers with no free text and no
student names anywhere in it, so there's nothing in it for the
substitution mechanism below to protect. That's a deliberate choice, not
an oversight: LeaderHub is Adam's personal professional-communications
tool, not a student-education-record system.

**Optional roster-based substitution.** Settings → "Student ID Lookup —
AI Privacy" lets you upload a CSV roster (any header naming a name column
— `Name`, `Student`, or `First`/`Last` — and an ID/email/login column).
When a roster is uploaded, **all five** of the name-bearing AI features
swap every matched student's name for their CCPS ID in the form
`{7-digit ID}@ccpsnet.net` **before that content ever leaves the
browser** — the request Gemini actually sees never contains the real
name. The response comes back with those same ID strings, which the
browser then swaps back to the real name before showing you the result —
so what you read still reads naturally, only the network payload in
between was substituted. This is client-side text substitution
(`_substituteNamesForIds`/`_restoreNamesFromIds` in
`student-leader-hub.html`, called from `_generateBragEmailInner()`,
`generateAIInsights()`, `_wblGenerateNarrative()`, `lpRunAI()`, and
`aiComposeEmail()` — `finAnalysis()` deliberately isn't on this list, per
the `FIN_ANALYSIS` note above), not a schema field or a server-side
feature. The uploaded roster (`lh_student_id_map`) is saved like every
other LeaderHub setting: as a Script Property on your own deployment
(`Config.gs`), never in the browser and never in the AI queue.

Substitution is **fail-open**, not fail-closed: any name not found in the
uploaded roster (typos, students not yet added, non-student names) is
sent through unchanged. There's no attempt to heuristically detect and
redact unrecognized names — a general-purpose name detector on free text
would be unreliable and could just as easily mangle a legitimate sentence
as protect a real one. The Settings panel says this plainly so it's never
an assumed guarantee. If a specific audience shouldn't see a real name at
all — mapped or not — edit the generated draft before sending; nothing
here auto-sends anything, every path ends in an editable textarea.

See each name-bearing job type's prompt file "Placeholder rule"
(`BRAG_EMAIL_FLOW_PROMPT.md`, `ARCHIVE_INSIGHTS_FLOW_PROMPT.md`,
`WBL_INSIGHTS_FLOW_PROMPT.md`, `LP_ASSIST_FLOW_PROMPT.md`,
`EMAIL_COMPOSE_FLOW_PROMPT.md`) for the corresponding instruction that
keeps that Flow's Gemini step from reformatting those `{id}@ccpsnet.net`
strings — the reverse-substitution above only works if the exact string
comes back unchanged. `FIN_ANALYSIS_FLOW_PROMPT.md` has no placeholder
rule, by design — its payload never contains a name or an ID string to
protect in the first place.

## Testing the integration

### Fastest path — verify from the script editor, before touching the UI

`FlowOps.gs` does most of what the manual walkthrough below does, without
driving the app, and it answers one question the walkthrough can't: **is a
given Flow actually live?** A Workspace Flow whose trigger matched zero rows
reports a green "Run Completed", which is indistinguishable from working — so
"the Flow ran" is not evidence, and this is where a lot of time went on the
cas-ccps side of this repo before fixtures existed.

Run these from the Apps Script editor's **Run** dropdown, in order:

| # | Function | What it tells you |
|---|---|---|
| 1 | `runLeaderHubPreflight()` | One read-only report: queue spreadsheet reachable, both tab header rows matching the code, prompts synced, every job type carrying a prompt. Makes no writes, so it is safe against a live deployment at any time. |
| 2 | `checkAiQueueSchema()` | Just the header check, with the diff. Worth knowing on its own because `AIQ_COL` reads `AI_Queue` **by column position** and the Flow writes `Status`/`Result` back by position too — so a reordered column breaks both directions with no error on either side. `repairAiQueueSchema()` fixes it, and deliberately refuses while data rows are present. |
| 3 | `runAiFlowCanary()` | Exercises the whole Apps Script half — queue, poll, hand back once, delete the row, bump the stats — with the Flow **stubbed on purpose**. A pass means any remaining failure is in the Flow, not in this code. It does not mean the Flows work; nothing about a Flow is touched. |
| 4 | `installAiFlowFixtures()` | Plants one `PENDING` row per job type, so all six Flows have something to match at once. |
| 5 | `checkAiFlowFixtures()` | **The real test.** Run it after the Flows have had a chance to fire. A fixture whose `Status` moved off `PENDING` is proof that that specific Flow is live; one still `PENDING` means no Flow has ever touched that type. |
| 6 | `checkAiFlowBinding()` | **Run this while wiring the write-back step, not after.** It logs the exact binding to copy — column, header, and which columns `queueAiJob_` owns and the Flow must not touch — generated from `AI_QUEUE_HEADERS` rather than transcribed. Once a Flow has touched a row it diagnoses what it did: the two it catches that nothing else can are a Result written without Status flipped (the job stays `PENDING` forever, then gets swept) and a Status that isn't exactly `PENDING` — that comparison is case-sensitive, so a Flow writing `"pending"` mid-generation gets the row **deleted** and an empty result handed back as complete. |
| 7 | `removeAiFlowFixtures()` | Takes them back out. Optional — the existing two-hour sweep in `checkAiJob_` clears them anyway, so forgetting this leaks nothing. |

Two things worth knowing before you run 4:

- **A fixture row cannot send anything.** A queue row makes a Flow generate
  text and write it back into that row; it does not make Apps Script act. The
  only outbound side effect in this project, `createBragDraft_()`'s
  `MailApp.sendEmail()` call, is reachable only from an explicit `bragEmail`
  client action and never from a queue row.
- **Fixtures don't show up as usage.** They're written straight to the sheet
  rather than through `queueAiJob_()`, so they never touch the per-type
  counters behind Settings → AI Drafting Status (the AI Flow Health panel). The canary is the opposite: it
  goes through the real queue path on purpose, so it uses the job type
  `CANARY`, which is deliberately absent from `AI_FLOW_TYPES` and therefore
  invisible in that panel. `cleanUpAiFlowCanary()` drops even the counter.

### Full manual walkthrough (drives the real UI end to end)

All six job types follow the same handshake, so the same test procedure
applies to each — just swap the feature and status element referenced.

1. Open LeaderHub from its web app `/exec` (or `/dev`) link. There is no
   bridge URL to configure: the page calls the server directly
   (`callGAS()` over `google.script.run`).
2. **Brag Board:** open Brag Board, pick a week with at least one win,
   click "✨ Generate". **Archive Insights:** open Trip Archive → "📊
   Archive Insights" → "✨ Generate Insights from Archive" on an archive
   with at least one glow or grow recorded. **WBL Program Summary:** open
   WBL Tracker → "📊 Program Summary" → "✨ Generate AI Summary" on a
   program with at least one student flagged or one SBE note recorded.
   **Lesson Plan Helper:** open a lesson plan → "✨ Lesson Helper" tab →
   click any quick-prompt button, the DSP compliance button, or type a
   custom question and hit "Ask →". **Email Composer:** open the Email
   Composer, type something into the "AI Compose" box, and click "✨
   Generate with AI". **Financial Analysis:** open the sidebar's 💰
   Financials view → Student Analysis Mode, click any of the four report
   buttons (P&L/ROI/Operational Decisions/Inventory).
3. The feature's status line should show a polling message
   (`brag-ai-status`: "⏳ Drafting with AI…" / `archive-ai-status` /
   `wbl-ai-status`: "⏳ Drafting narrative/summary with AI…" /
   `lp-ai-status`: "⏳ Thinking…" / `email-ai-status`: "⏳ Drafting with
   AI…" / `fin-ai-status`: "⏳ Drafting summary with AI…"). Confirm a new
   row appears in the "LeaderHub AI Queue" sheet's `AI_Queue` tab with
   `Status = PENDING` and the expected `Type` (`BRAG_EMAIL`,
   `ARCHIVE_INSIGHTS`, `WBL_INSIGHTS`, `LP_ASSIST`, `EMAIL_COMPOSE`, or
   `FIN_ANALYSIS`).
4. Manually set that row's Status to `COMPLETE` and Result to any test
   string, to confirm the client picks it up correctly without waiting on
   a real Flow build.
5. Once the real Flow is built (one Flow per job type, per Step 2 above),
   repeat step 2 and confirm the Flow claims the row, writes real output,
   and the client shows it within the polling window.

**Minimum valid test row (columns 5–6 for a manual COMPLETE test):**
`COMPLETE` | `Test draft — everything is wired correctly.`
