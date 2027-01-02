# data-axioms

Static checks over the CAS defaults and curriculum data (SPRINTS_2027-01
B.1; [the design](../../archive/2026-27-Q2/meta/design/LOUD_CHECKS_DESIGN.md), B1). The data is
read from the Central Ledger project's own files through the test sandbox
(`tests/harness/gas-sandbox.js`), so the check sees what Apps Script sees.

```
node tools/data-axioms/check.js            # exits 1 on any finding (CI, npm run check)
node tools/data-axioms/check.js --report   # the same output, exits 0
```

| ID | Axiom | Reads (`cas-ccps/scripts/`) |
|---|---|---|
| S1 | Each block's clock span minus its lunch gap is its class minutes; the lunch line names the gap (3rd block) | `BELL_DEFAULT_TIMES`, `BELL_DEFAULT_CLASS_MINUTES` (00) |
| S2 | Each rotation entry has seven schedules, each with minutes, times and a label; `until` dates increase and only the last is blank | `BELL_DEFAULT_ROTATION` (00) |
| S3 | The default early-release dates are valid, increasing weekdays | `SCHOOL_DEFAULTS.EARLY_RELEASE_DAYS` (00) |
| S4 | Each lesson key starts with a configured course code (and is its `code`), its ConfigID round-trips through `casConfigId_` and `parseCasId_`, and the agenda finds its "L" number | `LESSON_ASSIGNMENTS`, `LESSON_ORDER` (55b), `COURSE_TABLE` (00), `_agLessonLabel_` (67) |
| S5 | Each lesson day's plan, fitted by `itineraryFor_`, fills every block of every schedule exactly | 55b's plans, 00's class minutes |
| S6 | Every lesson key `PARTS.json`, `LESSON_ORDER` or a lesson's `partKeys` names exists | `cas-ccps/curriculum/lessons/PARTS.json`, `LESSON_PARTS` (55b) |

These are the defaults: a school's own `BELL_SCHEDULE` or `EARLY_RELEASE_DAYS`
in `_CONFIG` is live data, which this check never reads (the runtime
check, B2, is SPRINTS_2027-01 7.5).

Output is each axiom's checked count and its findings, as the axiom ID and
the offending key. The first run over the repo (2026-12-05) found nothing,
so it gates CI from the start rather than after a report-only period. A
finding is fixed in the data, or the axiom is corrected here with a test;
there is no allow list. Tested in `tests/tools/data-axioms.test.js`, where
each axiom names a deliberately broken copy of the repo's data.
