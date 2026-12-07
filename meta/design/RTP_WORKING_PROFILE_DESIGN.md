# The day-21 readout, carried forward as the operator's working profile

Drafted 2026-12-07. Status: **draft for the operator's review.** It is L18's
option 4B (`meta/PLAN_2026-11.md`, "From the RTP session logs"); 4A, the
primer's one-time announcement and compact line, is built (#705).

## What the operator decided (2026-12-07)

"B marks the occasion and shares the report. From that point forward, the
report carries those findings about the user and their preferred process
as a context document."

So: at the end of onboarding the RTP writes a reflective readout of what
it learned about how the operator works. From then on those findings are
a context document the RTP reads every session.

## What exists (measured 12-07)

- **The close-out:** `closeOutOnboarding()` (`kos-personal/36_OnboardingCloseOut.gs`)
  records the date, and the first primer after it says so once.
- **The RTP's context documents** are written each morning by Apps Script
  from sheets: `KOS_LATEST_PRIMER`, `KOS_OPEN_DECISIONS`, `KOS_CORE_FACTS`
  and `KOS_SMP_REGISTER` (`22_BriefingDocs.gs`, `BD_DOCS`). The sheet is the
  record; the Doc is a stamped view; a failed write leaves yesterday's.
- **CORE FACTS** are operator-pinned facts about the work (Incubator rows
  promoted by hand). The profile is a different thing: how the operator
  works, not what is true about the work.
- **Onboarding's answers** (role, audience, vision, necessary struggle,
  relational targets) are Script Properties set once at arming.
- **The RTP cannot write to Drive.** What it proposes reaches the system
  through its session log's closeout, which ingestion reads
  (`3_Queue_Processor.gs` already stages `SMP-NEW` lines this way).

## The design

### 1. The readout (one session, after the close-out)

The RTP writes the readout in a session when the operator asks for it, as
a reflection, not a score: what it has seen about how the operator prefers
to work. Examples of the kind of finding: decides best from three options
with a recommendation; wants the context before the options; prefers plain
words; does deep work in the evening; wants pushback stated once, not
argued. Each finding names its evidence ("seen in 9 sessions since
11-02"). The closeout carries one line per finding:

    PROFILE PROPOSED: <finding> (evidence: <sessions, dates>)

### 2. Nothing counts until the operator confirms it

Ingestion stages each `PROFILE PROPOSED` line as a row in a new
`OPERATOR_PROFILE` tab (BRAIN_TRUST_INDEX) with Status `PROPOSED`. Columns:
`Finding`, `Evidence`, `Status` (`PROPOSED`, `CONFIRMED`, `DECLINED`,
`RETIRED`), `Proposed_At`, `Confirmed_At`, `Reaffirmed_At`, `Notes`.

How a row becomes `CONFIRMED` (the operator chooses):
- **A. The operator sets it in the tab (recommended).** The same act as
  promoting a core fact: no new trust path, and nothing the RTP can do
  alone.
- **B. A decision line in a later log** (`PROFILE DECISION: confirm 3`),
  which Claude Code writes, as it will for the SMP register. More
  machinery; useful only if the operator would rather never open the tab.

### 3. The context document

`KOS_OPERATOR_PROFILE`, written each morning with the other briefing docs:
the `CONFIRMED` findings only, each with its dates, under one line:
"How the operator prefers to work, as they confirmed it. It informs how
the RTP presents things; the operator decides in the moment." With no
confirmed rows it says so, and the RTP treats that as "nothing confirmed",
never as a finding.

### 4. How the RTP uses it

- **How, never what.** It shapes how the RTP presents (the order, the
  format, the pace, how options are laid out), never what it decides,
  claims or recommends, and never which safeguard applies.
- **The request wins.** When the operator asks for something the profile
  says they don't prefer, the RTP does what was asked. If it looks like a
  change, it may propose an update in the closeout; it never cites the
  profile to argue.
- **No new reach.** It reads the profile like the other docs. It does not
  infer new traits between reviews or write any outside the closeout.

### 5. Keeping it current

A review each quarter: when the newest `Reaffirmed_At` is over 90 days
old, the primer says "Profile review due", and the RTP offers a review
session that reaffirms, revises or retires each finding. A finding not
reaffirmed at two reviews in a row becomes `RETIRED`: kept, not shown.

### 6. Boundaries

- Drive only. Nothing from the profile goes in the repo, the session-log
  quotes Claude Code keeps, or CAS and LeaderHub. Counts only in logs.
- About the operator's working process only: no health, family, private
  life, colleagues or students, whatever a session says. Ingestion drops a
  `PROFILE PROPOSED` line that names a person (the same name screen the
  logs already get).
- The operator can clear it at any time: delete the rows, or
  `clearOperatorProfile()` (all rows to `RETIRED`).

## Does it need an SMP?

Yes. It adds standing rules about what the RTP reads and may propose (a
new closeout line, a new context document, the "how, never what" rule).
Under `meta/SMP_PROCESS.md` the RTP drafts it under SMP-018 and the council
reviews it. Recommended order: build the code dark first (the tab,
ingestion's staging, the doc, written only once a row is `CONFIRMED`);
change the RTP's instructions and the Gemini skills only after the SMP is
registered.

## Build, once approved

1. `OPERATOR_PROFILE` tab and headers (`CFG`); `KOS_OPERATOR_PROFILE` in
   `BD_DOCS`, confirmed rows only.
2. Ingestion: `PROFILE PROPOSED` lines to `PROPOSED` rows, with the name
   screen; a repeat of a confirmed finding is not staged twice.
3. The primer: "Operator profile: N confirmed, M waiting for you" and,
   when due, "Profile review due".
4. After the SMP: one instruction block in `PROJECT_INSTRUCTIONS.md` (read
   it at start; how, never what; propose only in the closeout), the same
   in the Gemini skills, and a lifespan-lab check that the RTP follows the
   request over the profile.

Tests: only `CONFIRMED` rows reach the doc; an empty profile reads as
"nothing confirmed"; a `PROFILE PROPOSED` line becomes one `PROPOSED` row
and a named person drops it; review due after 90 days; `RETIRED` rows are
hidden; no finding text in any log.

## Questions for the operator

1. **Confirming a finding:** A (you set it in the tab) or B (a decision
   line in a log)?
2. **The name:** "working profile", "how I work", or another?
3. **The review:** each quarter, or another interval?
4. **The order:** the RTP drafts the SMP now, and the code is built dark
   meanwhile?
