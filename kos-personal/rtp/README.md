# The RTP's source: one core, one adapter per harness

The RTP (the thinking partner) is one RTP on any harness: the Claude
Project, Gemini skills or any chat LLM (`meta/design/RTP_ANY_HARNESS_DESIGN.md`).
Since 2026-12-27 the operator's is moving to the NotebookLM notebook (D33,
`meta/PLAN_2027-01.md`).
What every harness must say is written once here; what differs is a slot.

- **`core/`**: the instructions every harness carries. `RTP.md` is the
  entry; `{{> START.md}}`, `{{> MAIL.md}}` and `{{> CLOSE.md}}` place the
  start, mail and closeout sections in it. A `{{SLOT}}` is wording that
  differs by harness: how a doc is opened, the mail and calendar tools, the
  write tool, how `start` and the closeout are invoked, and the harness's
  own overrides. The core names no connector or product.
- **`adapters/<target>/`**: `slots.json` (each slot's value) and
  `HEADER.md` (the target's own preamble). `claude` writes
  `kos-personal/claude-project/PROJECT_INSTRUCTIONS.md`, and reproduces it
  byte for byte. `gemini` writes `kos-personal/rtp/gemini/`: three skills to upload (its README says how), each `SKILL.md` from a core file, and the Claude Project's knowledge files copied unchanged into the main skill's `references/`. A skill header may place a core file too (`{{> MAIL.md}}` in `start-kos-session`), so a skill used on its own carries the rules it needs. `generic` writes `kos-personal/rtp/generic/`: one system prompt for any chat LLM and one context file joining the same knowledge files. `notebook` writes `kos-personal/rtp/notebook/`: the instructions as a NotebookLM source and the short chat settings that point to it; `notebookSources()` gives the notebook's 13 sources, which `tools/notebook-publish` writes into Google Docs after every push (its README says how to set it up).
- **`probe/`**: the `check-kos-connections` skill (Phase 0).

To change the instructions, edit `core/` (or a slot), then run
`node tools/rtp-harness/build.js`. `--check` fails when a generated file
differs, and a test runs it. A rule change still goes through the SMP path;
an edit made inside a harness is never the source.

`SESSION_LOG_FORMAT.md` and `FLOWS_BRIEFING.md` stay in `claude-project/`
for now; every harness reads them from there.
