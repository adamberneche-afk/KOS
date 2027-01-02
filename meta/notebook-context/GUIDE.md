# KOS_CONTEXT_00_GUIDE — How to read this notebook

Notebook source: KOS_CONTEXT_00_GUIDE.

This notebook explains why KOS exists, what each of its systems promises,
and what case can be made for it. A companion notebook, "KOS Codebase",
holds the code itself. This guide was written on 2026-10-23 and is kept in
the repo as `meta/notebook-context/GUIDE.md`; the other sources are copies
of repo files, made by `tools/notebook-context/build.js`. Each file is its
own section, headed by its path. When two sources disagree, the newer one
wins, and the code beats both.

## What KOS is, in one paragraph

KOS is one teacher's monorepo of three separate Google Apps Script
systems, built and run by that teacher (the "operator", Adam Berneche, a
CTE business and marketing teacher at Clover Hill High School,
Chesterfield County Public Schools, Virginia).
Each runs on Google Apps Script in the district's Google Workspace. CAS's
AI calls go through Workspace's own Gemini (Studio Flows); RTP's thinking
partner is a Claude Project (a Gemini harness is on trial), which sees
CAS only through two name-free summaries. The three systems are kept apart on
purpose:

| System | What it is | Who uses it |
|---|---|---|
| `kos-personal/`, RTP (the Recursive Thought Partner; KOS is the whole repo) | A personal pipeline that turns the operator's AI working sessions into structured knowledge: decisions, action items, a values profile, and a daily primer | The operator alone |
| `cas-ccps/`, the Classroom Agency System | A classroom platform for the marketing courses (8175, 8177 and 8110), its student data kept in the district's Google Workspace: AI feedback on student drafts before they turn in on Canvas, personalized daily warm-ups, lesson framing, and competency tracking | Students, the teacher, and (in time) other teachers |
| `leader-hub/`, LeaderHub | A command center for the operator's other roles: DECA advisor, field trips, the school store and work-based learning, esports | The operator alone |

## The North Star, system by system

Each system states its own North Star. They differ in wording and share
one idea: **automation should clear the way for human attention, never
replace human judgment.**

- **kos-personal:** "We automate the machine so we can be free to be
  human." The white paper (written when RTP was called KOS) frames it as a
  "cognitive harness designed to protect human presence from digital
  extraction", shifting the goal "from efficiency of output to density of
  insight". It runs on infrastructure the operator already has; the white
  paper's "zero-server sovereignty" is a retired claim (Apps Script runs on
  Google's servers). A
  six-persona Council challenges the operator instead of agreeing.
  (`KOS_CONTEXT_NORTH_STAR`, `kos-personal/KOS_WHITE_PAPER.md`.)
- **cas-ccps:** "Automate the prerequisite. Protect the human moment.
  Never replace judgment." Its stated North Star is "a classroom where
  teacher attention is concentrated precisely where it does the most good —
  in the messy, uncertain, genuinely human middle of the learning process".
  Its design rule for anything a teacher sets up: "The system should never
  require the user to type something it already has", and it should "fail
  loudly, at the right moment". (`archive/2026-27-Q2/cas-ccps/docs/PLATFORM_DOCUMENTATION.html`,
  `cas-ccps/docs/CAS_ContextualGates_DesignPrinciples.html`.)
- **leader-hub:** "Out of sight, out of mind. This dashboard exists to keep
  everything in sight so that everything stays in mind." A teacher in five
  roles doesn't lack information; they lack "organized attention".
  (`leader-hub/LEADERHUB_PRINCIPLES.md`.)

Under all three sits a larger thesis, **the Economics of Depth**
(`KOS_CONTEXT_FOUNDATIONS`). As AI pushes the cost of physical and
cognitive work toward zero, human value moves from *scale* to *depth*:
unscalable, high-trust human connection. A classroom run on relational
trust rather than transactional grading is presented as an early working
model of that economy, and KOS as the system that teaches those ideas to
teenagers. The paper calls itself a thought exercise and flags where it
asserts rather than proves. Its companion, *Assumptions Deep Dive v2*,
audits each load-bearing claim against published research. Two claims
remain contested on their own terms: the debt-deflation mechanism, and
whether AI friction helps learning.

## The value proposition

Put together from the sources, by audience. Each line names where it
comes from. Claims marked *stated* are written in the docs but not yet
backed by data in the repo.

**For students (cas-ccps)**
- Feedback on a draft within minutes, any time, as often as needed,
  against the lesson's own criteria, before turning in on Canvas
  (`IMPACT_DASHBOARD.html`, `cas-ccps/README.md`).
- A daily warm-up written for them from their own work so far.
- No score shown until the teacher confirms it; the system flags and the
  teacher decides.
- *Measured, with no baseline:* a usual wait of 5 minutes for feedback, 1.7
  drafts per student per lesson, and about 4 in 10 pieces revised
  (`IMPACT_DASHBOARD.html`, November and early December 2026). They don't
  show a gain.

**For the teacher (cas-ccps, leader-hub)**
- The formative-feedback load on assignments that run through CAS, done
  before the teacher opens the final work.
- Lessons, warm-ups, competency evidence and the Student Context view
  prepared ahead, so the teacher "begins instruction knowing the room".
- Every role's deadlines and paperwork in one place, surfaced at the right
  time (LeaderHub).
- *Stated:* hours recovered. No teacher-reported hours exist yet.

**For families (cas-ccps, D1, decided 2026-10-23)**
- A weekly report KOS writes and the teacher sends from their own email:
  each item by lesson title and where it stands, a score only where the
  teacher confirmed one, and what is still open.

**For the school and district**
- It runs in the district's existing Google Workspace, and no other AI
  company processes student work (`IMPACT_DASHBOARD.html`,
  `cas-ccps/docs/FERPA_DATA_MAP.md` in the codebase notebook). The district
  hasn't confirmed the terms that apply.
- *Stated:* deploys "in approximately one hour". The first live setup, in
  October 2026, took weeks of fixes, recorded in the handoff
  (`KOS_CONTEXT_DIRECTION`).

**For the operator (kos-personal)**
- A record of their own thinking that compounds: working, reflective and
  core memory; a values profile (the Shadow Matrix) inferred from sessions;
  a Council that pushes back. Free for individuals and educators under the
  Polyform Noncommercial license.

## Where the promise and the system stand (December 2026)

- **cas-ccps is live in one teacher's classes.** Students submit from the
  Student Dashboard and get feedback as a comment on their doc. Its four
  Studio Flows run. Warm-ups go out nightly, and the nightly lesson rollout
  makes every student's lesson docs, catching itself up when a run stops
  short. Everything merged through #337 was pushed and checked live on
  10-29. On 10-31 every code finding of an external security audit (KOS
  Audit Docket IV) was fixed, and student records and phone numbers were
  removed from the repo's whole history. On 11-01 the plan's first week was
  built a day early (the SCR retry, the Registrar's flows, Flow 2's health
  numbers, Flow 5 merged into Flow 3) and D9 was decided: one install per
  teacher, with a student's teachers sharing context. Everything through
  #370 was pushed the same day, and the Mothership hub now polls KOS on
  its own. On 11-09 everything through #417 was pushed: Forms, Slides and
  Sheets as work files, and the turn-in code on for every lesson. On 11-15
  and 11-16 everything through #459 was pushed: Flow 2's resilience, the
  Student Dashboard's navigation, Competencies tab and news, Flow 2's
  results checked before a student sees them, and provenance on every
  result (the code, the prompt and the model). Studio itself changed under
  CAS that week (a release paused it on 11-13, a new Gemini model, a
  rebuild on 11-15), recorded in `meta/FLOW2_VERSIONS_2026-11.md`. On 12-21
  everything through #850 was pushed; the next push waits for January.
  `meta/QUEUE.md` says what is left for the operator, one batch at a time, and
  the handoff (`meta/HANDOFF_<date>.md`) what is live. October's plan, CAS live by 2026-10-30
  one feature at a time (`archive/2026-27-Q1/meta/PLAN_2026-10.md`), was met. November's plan
  (`archive/2026-27-Q2/meta/PLAN_2026-11.md`) is to measure Flow 2 and the warm-ups, build
  work files in Forms, Slides and Sheets, and start packaging CAS so a
  second teacher can run their own install; all three were built. January's
  (`meta/PLAN_2027-01.md`) is one push of everything merged since, the
  division's meeting and letters, and the first evidence of learning.
- **kos-personal** finished its 21-day onboarding on 2026-10-13. Its
  thinking surface moved from a Gemini Gem to a Claude Project, and is moving
  to a NotebookLM notebook. Two sessions with no Vector State row are under investigation.
- **leader-hub** now runs as a server-backed web app and stores nothing
  in the browser. It is the system that most fully meets its own North
  Star (`archive/summer-2026/meta/CODEBASE_REVIEW.md`).
- **The gap the review named:** where a system depends on an outside AI
  flow, the anticipatory feature is built but not always closed end to
  end. For cas-ccps that gap has mostly closed since: Apps Script now
  feeds and harvests every flow.

## Which sources are current and which are dated

| Source file | Read it as |
|---|---|
| `archive/summer-2026/meta/CODEBASE_REVIEW.md` (August 2026) | The clearest North Star and value review, with "⚠ Stale" notes inline. Its "no tests" finding is closed: over 2,000 tests run now |
| `archive/2026-27-Q2/cas-ccps/docs/PLATFORM_DOCUMENTATION.html` | The original platform plan. Its opening note (2026-10-23) gives what is live now; module statuses and the build plan below it are as first written |
| `cas-ccps/docs/IMPACT_DASHBOARD.html` | One page for an administrator, as of the date on it: what CAS does, who decides, privacy, what is measured and what isn't known. "next update" marks what is built and not live yet |
| `cas-ccps/docs/SYSTEM_ARCHITECTURE.html` | Its design principles and security model still hold. The rest describes the original Module 1 system, as its own banner says; the cas-ccps README is the current map |
| `leader-hub/LEADERHUB_PRINCIPLES.md` (March 2026) | The principles hold. The roles and dates describe spring 2026, and "single-page" now means the front end of a server-backed app |
| `kos-personal/KOS_WHITE_PAPER.md` | Positioning, not a spec: the README and schema docs say what is built |
| Economics of Depth and its assumptions audit (April 2026) | A thought exercise written for colleague and administrator discussion, with its own open questions |
| `archive/2026-27-Q2/meta/PRD_CAS_RESEARCH_PIVOT.md` (Oct 10) | The plan to make CAS implement the research it cites. Phase 0 is done; the rest was closed in December 2026, most of it built another way |
| `archive/2026-27-Q1/meta/PRODUCT_EXPERIENCE_GAP_AUDIT.md`, `archive/2026-27-Q1/meta/UX_AUDIT_2026-10-22.md` | Where the experience falls short of the promise, by stakeholder. The UX audit's Status section says what was fixed (nearly all of it, by 2026-10-23) |
| `meta/PLAN_2027-01.md`, `meta/HANDOFF_<date>.md` | Current: the order of work and where each system stands |
| `archive/2026-27-Q1/meta/PLAN_2026-10.md` | October's plan: its order of work is replaced; its design (which AI does what) and decision record still hold |
| The pilot's sprint plan (`meta/SPRINTS_2027-02.md`) | Proposed, February to July: planned work, not built work, unless a row says it was built |
| `meta/BACKLOG.md`, the design threads, the course library plan | Direction: ideas and plans, not built work, unless they say so |

## How the sources are cut

| Source | Holds |
|---|---|
| `KOS_CONTEXT_00_GUIDE` | This guide |
| `KOS_CONTEXT_NORTH_STAR` | The KOS white paper; CAS's platform plan and its Contextual Gates principles; LeaderHub's guiding principles |
| `KOS_CONTEXT_FOUNDATIONS` | The Economics of Depth white paper and its assumptions audit |
| `KOS_CONTEXT_VALUE` | The North Star and value review; the impact page for administrators; the research-alignment PRD; the product experience and UX audits |
| `KOS_CONTEXT_SYSTEMS` | The repo README; the kos-personal, cas-ccps and LeaderHub READMEs; CAS's system architecture; the Flow Doctrine (how the AI flows must be built) |
| `KOS_CONTEXT_DIRECTION` | The current plans and sprint plan, the current handoff, the operator's queue, the backlog, CAS's design threads (mastery map, portfolio) and cognitive exhaust |

## Words you will meet

- **Operator:** the one person who runs a system (here, the teacher who built it).
- **Studio / Flow:** Google Workspace Studio's AI automations. In cas-ccps, Flow 1 reads rubrics, Flow 2 gives feedback, Flow 3 writes warm-ups, Flow 4 scores them and Flow 6 checks turn-in answers (Flow 5 was merged into Flow 3).
- **Central Ledger:** cas-ccps's main spreadsheet, one row per student workspace.
- **SCR:** the Student Competency Record, ratings on Virginia's 1 to 5 competency scale, where 1 is the highest.
- **Council / personas / Cogs:** kos-personal's six reviewing personas (Architect, Auditor, Curator, Developer, Muse, Alignment).
- **Shadow Matrix:** kos-personal's calibration model: its confidence in five of the operator's values (such as relational targets and necessary struggle), updated from each session; a value it becomes confident in is marked VERIFIED.
- **RTP:** the Recursive Thought Partner (`kos-personal/`), the operator's thinking partner and the pipeline behind it. Its first version, a Gemini Gem, is frozen at V6.0.
- **D1, D2:** numbered decisions in the October plan (D1: parent reports; D2: the lesson rollout).
