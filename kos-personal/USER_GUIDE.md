# KOS v8.0 — User Guide

This guide explains how to use KOS once it has been deployed. It assumes the system is running and you can open the web app in a browser.

---

## What KOS Does for You

KOS processes your AI working sessions and extracts persistent value from them. Without KOS, a three-hour session where you made important decisions, learned things, and identified actions essentially disappears — you might save a few notes, but most of what was generated is gone by the next session.

KOS routes everything that matters from a session to the right place automatically:
- Decisions and next steps go to your CURRENT_STATE document
- Pivots and lessons go to your PIVOTS_AND_LESSONS document
- Action items go to your ACTION_REGISTER sheet
- Theme scores go to your VECTOR_MATRIX and build up a vector model of your expertise
- The system quietly learns your values from session patterns, building a model of what you protect and what you refuse to automate

Over time, KOS builds a calibrated picture of how you work that makes each new session more grounded than the last.

---

## Words in the app

The app uses plain words; the sheets, Drive docs and your Claude Project
still use the system's own names. Tap **Terms** at the top of the app for
the full list. The ones you'll meet most:

| In the app | In the sheets and docs |
|---|---|
| Add tab, System tab | Ingest, Diagnostics |
| AI session · Reference · Advisor verdict | Session log · Research / context · Cog verdict |
| Advisor · Advisor panel review · Review ID | Cog or persona · Seven Bridges council · Council ID |
| Getting to know you | Shadow matrix, ambient calibration |
| Topic focus · Emerging topics · Established topics | Vector weights · Incubating themes · Promoted themes |
| Make it a core fact | Pin to Core (KOS_CORE_FACTS) |
| Today's briefing | Daily primer / session starter |
| Hand-off check · Folder check · Link for other tools | Turnstile · Sensor 1 · Sensor 2 webhook |
| Curriculum checks | Registrar |

## The Three Tabs

**Needs you.** Above every tab, a short **Needs you** list shows what is waiting on you, wherever it lives: items that need your help, failed items to check or retry, rows with a status the system doesn't know, personalization not done, and the latest advisor panel review while advisors still haven't answered (for 14 days after it started) or once it has halted. Tap a line to go to it. The Queue and System tabs carry a red badge with the number of these items on that tab. When nothing is waiting, the list is hidden.

### Add (Ingest) — Where You Submit Sessions

This is where you paste session content. There are three types, picked with the buttons at the top:

**AI session** (a session log) — A transcript or summary of an AI working session. This is your primary input. The more complete and structured the session log, the better the extraction. A session log should typically be between 5,000 and 25,000 characters. Longer sessions are automatically split into multiple chunks.

**Reference** (research / context) — An article, document, report, or dataset you want the system to file for pattern matching. Give it a descriptive title. The system processes it differently from session logs — it extracts domain signals but doesn't look for action items or decisions.

**Advisor verdict** — One advisor's answer in an advisor panel review: the Review ID, the advisor, Approve / Flag a concern / Veto, and why. See "The Council Review" below.

What you type here is kept only in the page's memory: it survives switching tabs, but a reload or a closed tab loses an unsent paste. Nothing is stored in your browser.

After submitting, a hint card appears explaining what happens next. The card is not an error — it's confirmation that your session is in the queue and tells you where to check progress.

### Queue — Where You Monitor Progress

The four metric cards show the current state of your queue:

- **Pending** (waiting for the AI) — Sessions that have been submitted and are waiting for the AI to pick them up. This number goes up when you submit and down when the AI starts processing. If it sits unchanged for 15 minutes while above zero, the tab shows a notice saying so; that usually means Google's AI flow (Studio) isn't running.
- **Processing** (being read now) — Sessions the AI is working on. Under normal operation this is 0 or 1 — the system processes one at a time to avoid interference.
- **Needs your help** — Sessions where the AI's output couldn't be read automatically. They're listed under **Needs review** — see the "Needs your help" section below.
- **Processed** (complete) — Sessions fully processed and routed to your ledgers.

Three more cards appear only when their count is above zero:

- **Failed** — Items that stopped and won't be tried again on their own. They're listed below under **Failed items**; see that section further down.
- **Waiting on the AI flow** — Items the hand-off check keeps passing to the AI flow with nothing finishing them (`CFG.TURNSTILE_STUCK_THRESHOLD`, 3, or more stale resets). Not failed yet; usually a sign that no Studio flow is connected.
- **Unrecognized status** — A row whose status the system doesn't know. Fix it in the STAGING_PIPELINE sheet.

**What to do on the Queue tab most of the time: nothing.** Check it after submitting a session to confirm it was received. The tab refreshes itself every minute while it's open; **Refresh queue** checks now. If all numbers are 0 and you just submitted, wait 5 minutes.

### System (Diagnostics) — Where You See What the System Has Learned

This tab shows the system's internal state. You'll visit it most often to:
- See **Getting to know you** (ambient calibration, the shadow matrix)
- Check **Topic focus** and **Emerging topics** (the themes weighted in your work)
- Start an **advisor panel review** when you want structured advice on a decision, and follow it in the **Advisor panel review** section
- Make **today's briefing** when you want a session starter

---

## Submitting Your First Session Log

A session log is the primary content type. Here's what works well:

**Good session logs to submit:**
- A full AI session transcript where you made decisions, planned work, or processed a problem
- A debrief you wrote after a working session (even without AI involvement)
- A project retrospective
- A long planning session with an AI assistant

**Session log format:**
KOS works best with session logs that use the `[🧠 RTP` delimiter to mark section boundaries, but it handles plain text too. If your session logs don't use delimiters, KOS splits them at paragraph breaks. You don't need to reformat anything — paste as-is.

**What not to submit as a session log:**
- Single questions and answers ("What's the capital of France?")
- Raw data exports without context
- Code files (use Reference instead if you want to file them)

**Size guidance:**
- Under 150,000 characters: paste directly into the Add tab
- Over 150,000 characters: the app automatically shows the folder-drop path. Follow the instructions to create a Google Doc in your 03.5_INBOUND_SESSIONS folder instead.

---

## The Folder-Drop Path (Large Payloads)

If your session is too large to paste directly (over ~150,000 characters), the Add tab will detect this and show a yellow panel with instructions. The reason is technical — Google's web app infrastructure has a size limit for direct text transfers.

The folder-drop path:
1. Tap the **03.5_INBOUND_SESSIONS** link in the yellow panel — it opens your Drive folder
2. Create a new Google Doc inside that folder (any name works)
3. Paste your full session text into the doc
4. Close the tab
5. The system picks it up automatically within 5 minutes — no further action needed

The folder-drop path and the direct-paste path produce identical results. Use whichever is appropriate for your session size.

---

## When You See "Needs Your Help"

This appears when the AI's inference output couldn't be read automatically. It happens when:
- The AI produced output that wasn't valid structured JSON
- The session contained unusual formatting that confused the parser
- The AI session was too long and the output was truncated

**What to do:**

1. Tap **Open doc** next to the flagged item
2. The document contains either the original session text (if Studio never processed it) or a partial/malformed JSON response
3. If Studio hasn't processed it yet: leave it. The system will retry automatically. Wait 10 minutes and check the Queue tab again.
4. If Studio processed it but produced malformed output: you need to re-run the session manually and paste the correct JSON into the document body. The JSON schema is in the Studio Integration Spec — most users won't need to do this.
5. After fixing the document, the system retries within 10 minutes. You'll see the row move from "Needs your help" to "Processed" once complete.

If a row has retried 3 times and is still failing, it becomes permanently flagged as `FAILED_PARSE`. It then shows under **Queue → Failed items** ("Answer couldn't be read"), with a link to its doc. That status can't be retried from the app: resubmit the session as a fresh submission from the Add tab. Archiving no longer moves failed rows, so the row stays in the list until you deal with it.

### Failed items (Queue tab)

When anything has failed, the Queue tab shows a **Failed items** list below "Needs review", grouped by what went wrong: timed out, failed the quality check, answer couldn't be read, and so on. Items that **timed out** (`STUDIO_TIMEOUT`) or **failed the quality check** (`AUDIT_REJECTED`) have a **Retry…** button. The first tap only checks, and says what a retry will do (put it back in the queue with its retries reset, clear its earlier AI answers, and restore its doc to the original text if the AI's answer had replaced it), or why it can't be retried (its doc can't be opened, or no copy of the original was saved). **Retry now** then does it, using the same requeue path as `requeueStagingRows()` in the editor. If Google's AI flow is still failing, a retried item fails the same way again, so check the flow first.

---

## When a Row Shows "AUDIT_REJECTED"

This is a different problem from "Needs your help" above — the AI's
output was perfectly valid JSON, but (if your Studio Flow has the
optional Auditor step configured — see `CURATOR_PROMPT.md`) a second
verification pass checked the Curator's own claims against your actual
session transcript and found at least one that didn't hold up. In the
Queue tab it is listed under **Failed items → Failed the quality
check**, with a **Retry…** button (see "Failed items" above).

**Your rejected output isn't lost.** Every rejected attempt — the full
JSON the Curator produced, plus the Auditor's claim-by-claim trace log —
is preserved in the `AUDIT_LOG` sheet in BRAIN_TRUST_INDEX, even though
the Drive document itself gets overwritten on each retry attempt.

**What to do:**

1. Open `AUDIT_LOG` and find the row(s) for this session's `Payload_UID`.
2. Read the `Trace_Log` column — it names the specific claim the Auditor
   couldn't verify and the transcript evidence (or lack of it) behind
   that verdict.
3. Decide whether the Auditor was right. If it was a genuine hallucination
   in the Curator's output, there's nothing to fix on your end — the
   system already retried automatically (you'll see multiple `AUDIT_LOG`
   rows for the same `Payload_UID` if it failed more than once) and gave
   up only after `CFG.MAX_RETRIES` attempts, meaning the Curator kept
   producing the same kind of unverifiable claim. Manual intervention —
   reviewing the session and either resubmitting it or accepting the
   session should just be logged as-is without automated inference — is
   needed at that point, same as `FAILED_PARSE` above.
4. If you believe the Auditor itself was wrong (a false rejection), that's
   a signal to revisit the Auditor's own prompt instructions, not
   something to fix per-row.

---

## What the Shadow Matrix Means

The shadow matrix is the system's model of your values. It tracks five questions:

| Question | What it's learning |
|---|---|
| **Admin Ghost** | What administrative tasks steal your time regularly |
| **Relational Targets** | Who this system is protecting time for in your life |
| **Necessary Struggle** | What friction you deliberately refuse to automate |
| **Prime Directive** | The singular outcome your work is building toward |
| **Temporal Constraints** | When your time is protected and non-negotiable |

**UNKNOWN** — The system hasn't seen enough evidence yet. This is the starting state for all questions.

**HYPOTHESIZED** — The system has seen patterns suggesting an answer but isn't confident enough to act on it.

**VERIFIED** — The system has seen consistent evidence and has a working model of this value. At this point, it auto-populates the corresponding operator property if you haven't set it manually.

The confidence percentages show how close each question is to VERIFIED (75% = threshold). A new deployment will show 0% on all questions. After 10-15 well-structured sessions, you'll typically start seeing HYPOTHESIZED status on the questions most visible in your work.

**You don't have to wait for ambient calibration.** If you want to set your values explicitly and get the system calibrated immediately, go to System → Personalize your advisor. The 4-step form populates all five shadow questions at 100% confidence, generates your Identity Key, and calibrates the vector routing weights to your specific role.

---

## The Daily Primer

Every morning at 06:00, KOS generates a session starter document, `DAILY_PRIMER_[today's date]`, in your 03.1_CURRENT_STATE folder. It contains:
- Your onboarding line and the `Moral debt:` line
- Your 90-Day Vision (once set)
- Vector State: your current vector weights (what themes are most active in your work), headed with its Data Quality status
- The Data Quality block
- Your shadow matrix calibration status

To use it: the KOS Claude Project opens `KOS_LATEST_PRIMER` (below) by link when you say `start` (`claude-project/README.md`). For any other AI assistant, open the primer and paste its contents at the top of a new session. Either way your assistant gets context about who you are and what you're working on, without you having to re-explain it every session.

You can also generate a fresh primer on demand from the System tab: **Make today's briefing**.

The same content is kept in `KOS_LATEST_PRIMER`, one doc overwritten in place, so its link never changes (the Claude Project opens it by that link). It opens with a `Generated at:` stamp and a **Data Quality** block: OK, or FLAGGED with the reasons (for example a `VECTOR_MATRIX` repair still to finish). Three more docs are rewritten with it each morning: `KOS_OPEN_DECISIONS`, `KOS_CORE_FACTS` and `KOS_SMP_REGISTER`. To refresh them now, run `generateBriefingDocs()` in the Apps Script editor.

**Closing a deferred decision.** Each decision a session defers is recorded as OPEN in the `DECISION_REGISTER` sheet and listed in `KOS_OPEN_DECISIONS`. Set its Status to RESOLVED or DROPPED (or run `resolveDecision(id, note)`) and it leaves that doc on the next run. A decision that repeats one already in the register (same or reworded text, or a Blocking that cites its ID) is not recorded again: it goes to the `DECISION_ECHOES` tab, and the primer says how many are there. If one wasn't really a repeat, copy it into the register.

---

## The Council Review

The system ships six AI personas, called advisors in the app (`CFG.PERSONAS`). ALIGNMENT is always active rather than convened on demand:
- **ARCHITECT** — Systems thinking, structural decisions, long-term planning
- **AUDITOR** — Verification, consistency, risk identification
- **MUSE** — Creative connections, unexpected approaches
- **DEVELOPER** — Implementation, technical execution
- **CURATOR** — Organisation, synthesis, information retrieval
- **ALIGNMENT** — Always active, monitors for boundary drift (also the cog behind the `04.5_ALIGNER_SILO` Calibration Silo folder and `CE-ALIGN` tag — same cog, older folder-naming convention)

**What "Start an advisor panel review" (Run full council review) does today:** it's the real, sequestered "Seven Bridges" design (SMP-002) — no longer the older shared-context shortcut that asked one model to role-play ARCHITECT/AUDITOR/MUSE together in a single pass (that generator was **deleted** in Round 14, along with the menu item that duplicated it). The button calls `triggerSevenBridgesReview()`, which assembles **one shared stimulus document** and a fresh Council ID. Real sequestration comes from what you do next, not from anything the pipeline does automatically: send that one document to each cog independently — a separate, fresh conversation per cog, no shared context between them (the review document's own wording still says a Gemini Gem conversation, from before the Claude Project replaced the Gem) — then log each cog's verdict back under that same Council ID via **Add → Advisor verdict**. Once enough verdicts are in, `compileCouncilVerdict_()` enforces the halt-execution rule (3 or more non-APPROVED verdicts halts) and the results land in COG_REGISTRY.

**This one rule is on you, not the software.** BRIDGE_FIDELITY_001: *a verdict produced with knowledge of another cog's verdict is VOID.* KOS cannot enforce that — your advisor conversations happen outside it, and nothing in the system can tell whether a cog saw another's answer first. What it can do, and now does, is guarantee it will only ever hand you a sequestered stimulus. If you paste two cogs into one conversation, or summarise ARCHITECT's verdict into AUDITOR's prompt, the review is void and nothing will warn you. One cog, one fresh conversation, every time.

**When to use it:**
- Before a major decision that affects multiple stakeholders
- When you've been working on something for several sessions and want a structured review
- When you're in a planning loop and want external challenge

**How to trigger it:**
Go to System → **Start an advisor panel review**. The button asks for a second tap (with a countdown) to prevent accidental triggers. After confirmation, you'll get a link to the stimulus document and a Review ID (Council ID in the sheets), which is also filled in on the verdict form — send the document to each cog's own fresh conversation, then log each verdict via **Add → Advisor verdict** using that Review ID.

The **Advisor panel review** section of the System tab keeps the latest review: its Review ID with a **Copy ID** button, **Open the review document**, **Record a verdict** (opens Add → Advisor verdict with the ID filled in), and which advisors have answered and which you're still waiting on. To check an earlier review, type its ID in **Look up a review by its ID**.

From the spreadsheet instead of the web app (only when the script is bound to BRAIN_TRUST_INDEX; a standalone deploy has no menu), the same thing lives under **🧠 KOS v8.0 → 📥 Ingest & Context → Generate Seven Bridges Stimulus**. Both surfaces call the same function and produce the same artifact.

**The automatic trigger generates a stimulus, not a finished review.** Every 2 hours KOS checks whether 5 new sessions (configurable, `CFG.COUNCIL_AUTO_TRIGGER_SESSIONS`) have accumulated since the last review. If so, it generates a Seven Bridges stimulus document into `03.4_RAW_EXHAUST` with a fresh Council ID — and stops there. **Nothing reviews it for you.** The fan-out to each cog's own conversation and the verdict logging are still yours to do; until you do them, that document is just a file waiting in a folder. It won't fire again for another 5 sessions once one has been generated.

**Picking a review back up: System → Advisor panel review in the web app, or 📊 Diagnostics → Seven Bridges — Status & Verdict in the spreadsheet menu.** Because you run a council by hand across six separate conversations, it's normal to stop partway and come back later. Enter the Review ID (Council ID) and you get the whole picture: which cogs have verdicted and what they said, **which ones you're still waiting on**, and — once everyone's in — the compiled verdict and whether the halt rule tripped. Nothing was ever lost between sittings; each verdict was written down as it arrived. This is just the view that reads it back.

It also flags two things that otherwise pass silently, both consequences of the Cog field being free text:

- **A misspelled cog name.** Type `ARCHITEKT` and that verdict still counts toward the halt threshold, while the real ARCHITECT keeps showing as never having voted. The status view lists it under "unrecognized" with the exact text you typed, so you can spot it.
- **A cog submitted twice.** Both rows count. You'll see `⚠ 2 submissions` next to that cog.

Neither changes the arithmetic — a review whose count is inflated is flagged, not silently corrected, because deciding what to do about a duplicate or a typo is your call, not the system's.

---

## The Vector Weights

The **Topic focus** list (vector weights) on the System tab show how strongly each knowledge domain featured in your last processed session. Seven domains are tracked by default:

| Domain | What it captures |
|---|---|
| ARCHITECTURE | Systems design, structural decisions, scalability thinking |
| UI | User experience, interface design, interaction patterns |
| SECURITY | Risk, compliance, access control, hardening |
| PEDAGOGY | Teaching, learning design, student outcomes |
| GAS_DEVELOPMENT | Google Apps Script, automation, technical implementation |
| RELATIONAL | Relationships, communication, interpersonal dynamics |
| DOMAIN_COMPLIANCE | Regulatory/domain-specific compliance signals |

Scores run from 0.0 to 1.0. A score of 0.82 in ARCHITECTURE means that domain was strongly present in your last session. Scores decay over time if a domain isn't mentioned — the system models where your current attention actually is, not just your career history.

New domains can be promoted from the incubator as your work evolves. If the same new theme appears consistently across sessions, it starts building up in the incubator (shown as **Emerging topics**, each with its score toward the 3.00 bar) and can be promoted to a tracked domain (System → **Check for topics ready to establish**).

---

## The System Tab Actions

| Action | When to use it |
|---|---|
| **Personalize your advisor** | First setup, or when your role/context has changed significantly |
| **Make today's briefing** | On demand — replaces waiting for the 06:00 trigger |
| **Start an advisor panel review** | Before major decisions, after significant project phases |
| **Check for topics ready to establish** | When you notice your work has shifted domains |
| **Make it a core fact** (Pin to Core) | A button under each emerging topic, not in the Actions row. On an incubator theme you've already decided is permanent, when you don't want to wait for it to recur often enough to promote itself. Write the fact it protects in the box above the button (optional, up to 300 characters; without it only the topic is kept), then tap twice; that fact becomes the asserted fact the Alignment persona checks later decisions against (Threshold D, Value-Consistency Drift) |
| **Archive finished rows** | Periodically, when STAGING_PIPELINE has many processed rows. The first tap counts; the button then asks for a second tap and says how many rows will move. Only finished rows move to STAGING_ARCHIVE; failed rows stay in the queue so they can be retried. A nightly timer does the same at 02:00 |
| **Email me the error summary** | When you want to check the error log immediately |
| **Repair setup (re-run it)** | Only when something is broken and you need to rebuild infrastructure |

The **Personalize your advisor** button shows only until you've done it.

The **Repair setup** button (Re-run full deploy) asks for two taps with a visible countdown. It's safe to use — it's idempotent (it finds or creates, never duplicates) — but it takes 30–60 seconds and should only be needed when a folder or sheet is missing.

---

## What to Expect Over Time

**Sessions 1–5:** Everything works, but the system doesn't know much about you yet. Vector weights are present but not calibrated. Shadow matrix shows UNKNOWN or early HYPOTHESIZED.

**Sessions 10–20:** Shadow matrix starts showing HYPOTHESIZED on your most-visible values. Vector weights begin to show a clear pattern — you'll see the same 2-3 domains consistently high. The daily primer becomes genuinely useful.

**Sessions 30–50:** Shadow matrix transitions some values to VERIFIED, or you've completed the "Personalize your advisor" form. Vector routing is well-calibrated. The system starts auto-promoting new themes from the incubator if your work has expanded.

**Sessions 50+:** The system is fully calibrated. Council reviews produce verdicts that surprise you in useful ways. The daily primer is a genuine accelerator for session quality. The ACTION_REGISTER has accumulated enough history to show patterns in what you repeatedly defer versus complete.

---

## Finding Things in BRAIN_TRUST_INDEX

Your BRAIN_TRUST_INDEX spreadsheet contains all the system's structured outputs. If you want to go directly to source data:

| Sheet | What it contains |
|---|---|
| STAGING_PIPELINE | Current and recent queue status |
| SESSION_LOG | One row per processed session with summary |
| VECTOR_MATRIX | Theme scores per classified session |
| ACTION_REGISTER | All action items extracted from sessions |
| COG_REGISTRY | Council verdicts from all sessions |
| Blackboard | System modification proposals (SMP governance) |
| ERROR_LOG | All errors with timestamps and context |
| STAGING_ARCHIVE | Completed queue rows (after archiving) |
| DECISION_REGISTER | Deferred decisions and whether each is still open |
| DECISION_ECHOES | Deferred decisions held back as repeats of one in DECISION_REGISTER |

The session documents themselves (CURRENT_STATE, PIVOTS_AND_LESSONS, daily primers) live in the Drive folder hierarchy under your root KOS folder.

---

## Frequently Asked Questions

**My session is processing but nothing appears in the sheets after an hour.**
The queue processor runs every 10 minutes. If nothing has appeared after an hour, open STAGING_PIPELINE and check the Status column. If it shows FLOW_COMPLETE with nothing processed, run `processInferenceQueue()` manually from the Apps Script editor. If it shows NEEDS_CURATOR, see the NEEDS YOUR HELP section above. If it shows AUDIT_REJECTED, see the AUDIT_REJECTED section above.

**I submitted a session but the Queue tab still shows 0 pending.**
Tap **Refresh queue** (the tab also refreshes itself every minute while open). If it still shows 0, check STAGING_PIPELINE directly. It's possible the session was chunked into multiple rows.

**The shadow matrix shows 0% on everything after 5 sessions.**
The shadow matrix updates from `alignment_observations` in the inference JSON. If Studio isn't producing these observations, or is producing them with all-zero confidence deltas, the matrix won't update. Check whether your Studio configuration includes the `alignment_observations` section in its output prompt. Alternatively, use "Personalize your advisor" to set your values directly.

**The vector weights look wrong for my session.**
Vector weights are modulated by your operator calibration. If you haven't set calibration values, defaults are used (0.75 for all domains). Complete "Personalize your advisor" to get calibration values matched to your role.

**I accidentally clicked "Repair setup (re-run it)" and it ran.**
No data was lost. The deploy function only creates what doesn't exist — it won't overwrite your CURRENT_STATE or PIVOTS_AND_LESSONS documents, won't clear your SESSION_LOG, and won't reset your PropertiesService values. The only effect is that any missing folders or sheets get recreated.
