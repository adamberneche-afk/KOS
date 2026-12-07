# The RTP as Gemini skills (generated)

Three skills, built from `kos-personal/rtp/core/` and the `gemini` adapter
by `node tools/rtp-harness/build.js` (`meta/design/RTP_ANY_HARNESS_DESIGN.md`,
PR 3). Everything here but this README is generated: edit
`kos-personal/rtp/`, never these files, and never the skills inside Gemini.

| Skill | Used with | What it does |
|---|---|---|
| `run-rtp-thinking-partner` | any KOS session | The whole RTP: who it is, what it reads, the gates, the council, ALIGNMENT, the firewall, start and closeout. Its `references/` are the Claude Project's knowledge files, copied unchanged |
| `start-kos-session` | `@start-kos-session` | Reads `KOS_GEMINI_BRIEF` first and begins with its three check words, then the start report; carries the mail rules |
| `close-kos-session` | `@close-kos-session` | The ALIGNMENT closeout scan and the log, with `Harness: Gemini skills`; `SESSION_LOG_FORMAT` in its references |

## What changed from the skills running since 12-02

The review of 12-06 (the design, C1–C8), fixed here:
- **C1, C2:** mail is read when a step or the operator asks, and every mail
  request states the exclusions (KOS/Family, student.ccpsnet.net,
  instructure.com) in plain words; a student's account is skipped unopened;
  anything about a student is counted, never read.
- **C3:** the skills write nothing in any app. Where a row is due, they
  show it for you to paste.
- **C4, C5:** no doc IDs or links in the skills; start reads
  `KOS_GEMINI_BRIEF` first and repeats its check words (test S9).
- **C6:** the six persona files are whole again, in the main skill's
  references, read one at a time.
- **C7:** the log carries `Harness: Gemini skills`.

## Replacing the skills

1. Ask your admin whether Gmail can be on for Gemini (R2): the kit's
   checklist kept it off; this design reads mail in the session.
2. Zip each skill folder (the folder itself, with its `SKILL.md` and
   `references/`), and in Gemini use **More → Replace skill** for each of
   the three. Don't edit a skill inside Gemini: if its upload check refuses
   one, bring the wording back to Claude Code to change here.
3. Attach the KOS docs the skills open by name (the primer, open decisions,
   core facts, the family and CAS signals, the SMP register,
   `KOS_CODE_REPLY` and `KOS_GEMINI_BRIEF`).
4. Run the kit's tests 1–8, then S9, M1–M3 and C1 (the design's table).
