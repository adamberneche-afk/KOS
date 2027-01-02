# leader-hub — process history

Bug-fix narration and dated hardening rounds pulled out of `README.md`
(external product review, Finding 10 / "structural" tier — the same split
applied to `cas-ccps/README.md` and already present for
`kos-personal/README.md` via `HISTORY.md`). `README.md` documents the
system as it is today; come here when you need to know *why* something is
the way it is — what was wrong, how it was confirmed, and what changed —
for closed items.

Everything that describes a still-live feature or an ongoing design
decision (AI drafting, the Settings panels, the Organizations/EE1/EE2/
FF1/GG1/HH1/II1 feature arc, the cas-ccps↔leader-hub integration, the
credentials cleanup, the `src/` split, clasp) stays in `README.md` or,
since 2026-11-17, the feature doc in `docs/` that it maps,
even where it also narrates a bug found while building it — moving that
here would break its own internal "see X below/above" pointers for no
reason, and a new reader needs it to understand the current app, not just
its history.

---

<!-- archive:pointer (tools/archive/file.js writes this) -->
**Entries before 2026-12-28** are archived word for word by school quarter: [2026-27, 1st quarter](../archive/2026-27-Q1/leader-hub/HISTORY.md), [2026-27, 2nd quarter](../archive/2026-27-Q2/leader-hub/HISTORY.md).
This file holds the current plan of record's era; `node tools/archive/search.js --entries`
searches the archived ones entry by entry.
<!-- /archive:pointer -->

### What the CAS connection's second deployment would open (2026-12-30)

The connection to CAS was never set up: it needs a Cloud project the district
account can't create. Its guide (`cas-ccps/docs/LEADERHUB_CONNECTION_SETUP.md`)
said `doPost()`'s token check was the only way into the second deployment, but
a web app serves the whole project, so a visitor with no account could also
call a public function that lets a trigger's blank caller through (the 12-28
sweep of the repos). One of those prepared the family reports. It is private
now, `generateWeeklyParentReports_()`, since only other functions ever called
it. The guide says what to settle before anyone makes that deployment, and a
test holds the list of the four functions still open to a blank caller.

### The one-off Drive scripts are archived (2026-12-28)

`drive-tools/` held two paste-and-run scripts, the 8177 rename and the doc
splitter. Neither was ever run or deployed, and LeaderHub is on hold with
fixes only. The folder is in the archive (`node tools/archive/search.js
drive-tools`), gas-lint no longer reads it, and the Drive test in
`docs/scopes.md` waits with LeaderHub (D34, `meta/PLAN_2027-01.md`).
