# gas-lint

A static checker for the GAS-based systems in this repo (`kos-personal`,
`cas-ccps`, `leader-hub`). Built after a full manual code review turned up the same
failure pattern repeatedly — bugs that only exist because nothing checks
them automatically, so they ship silently and surface months later. See
the reasoning in the conversation that produced this tool; the short
version: every serious bug found in that review was a thing this kind of
script can catch in seconds.

## Run it

```
node tools/gas-lint/check.js            # human-readable
node tools/gas-lint/check.js --json     # machine-readable
```

Exit code is `1` if any error-level finding exists, `0` otherwise
(warnings don't fail the run). No dependencies — plain Node.

## CI

`.github/workflows/gas-lint.yml`'s `gas-lint` job runs this check first,
then the rest of CI's steps, on every pull request and every push to main.
The steps and their order are `tools/check-all.js`'s list (`npm run check`
runs the same ones), plus an `actionlint` self-check on the
workflow files, which only CI runs (GitHub Actions' schema has real rules a generic YAML
parser can't catch, e.g. `secrets.*` isn't allowed inside an `if:`
conditional; this caught exactly that bug once). The same file's
`docs-check` job (pull requests only) requires the matching README to be
touched when a PR adds files. (`test-inference-service` tested
the inference service until it was archived, 2026-11-17, to
`archive/2026-27-Q2/kos-personal/archive/inference-service/`.) That same workflow file has grown a second,
unrelated job pair (`sandbox-deploy`/`sandbox-deploy-not-configured`,
gated on `main` only — see `tools/clasp-sync/SANDBOX_CI_SETUP.md`) that
pushes HEAD to sandbox Apps Script copies once configured; unrelated to
what this tool checks, mentioned here only so "what runs in CI" is
findable from either doc. Previously gas-lint itself was purely a "run
before trusting any change" README instruction with nothing enforcing
it — that gap is closed now.

## What it checks

1. **Duplicate top-level declarations within a shared Apps Script
   project.** GAS concatenates every file bound to one project into a
   single global scope — two files declaring the same top-level
   `function`/`const`/`let`/`var` either crash the whole project at parse
   time, or silently let one definition shadow the other (worse, if the
   two implementations actually differ — see `buildStudentRoster_` in
   `cas-ccps:central-ledger`, caught on this tool's first run). Project
   membership comes from `project-map.json`, itself built from each
   file's own `BOUND TO:` / `INCLUDE IN:` header comment — not assumed
   from filename, and not always the same as summary tables elsewhere in
   this repo (see `20_SetupCheckpoint.js` vs. `cas-ccps/README.md`'s
   Module 1 table, which disagree — the file's own header wins here).

   A file `project-map.json` lists that isn't on disk is an **error**
   (`missing-file`), and so is the reverse (`unmapped-file`): a script in
   `cas-ccps/scripts/`, `kos-personal/`
   (`.gs` and `.html`) or `leader-hub/` (`.gs`, including `drive-tools/`)
   that is in no project and not in `_excluded_not_deployed_scripts`.
   `tools/clasp-sync` only pushes what the map lists, so an unmapped file
   is never deployed and never scanned by anything here.

2. **`kos-personal` CFG key usage vs. definition.** Parses the literal
   `const CFG = { ... }` object in `1_Config_And_Deploy.gs` for its
   top-level and `PROP.*` keys, then flags any `CFG.X` / `CFG.PROP.X`
   used anywhere else that isn't defined there.

3. **`cas-ccps` config key usage, three-tier.** Same idea, but this
   codebase's `_ADDENDUM` files are patch notes, not mergeable source —
   a key can be genuinely defined, defined-only-in-an-unmerged-addendum
   (this repo's own accepted, documented pattern — flagged as a
   **warning**, not an error, since it's a real accepted deployment step,
   not a bug), or missing entirely (an **error**).

4. **`google.script.run` ↔ server function cross-reference**
   (`findGoogleScriptRunCalls`). Every client call needs a matching
   top-level function in the *same* project, across every file in
   `project-map.json` — not just HTML. Client code lives in three different
   shapes here: a separate `.html` file (kos-personal), an `.html` file that
   is also the whole app (leader-hub), and template literals inside `.js`
   (both cas-ccps dashboards).

   A client call to a name ending in `_` is an error
   (`private-server-function`), even when that function exists. Apps Script
   never exposes `_` functions to `google.script.run`, so the call throws in
   the browser and never reaches the server. leader-hub shipped eight of
   these, which meant none of its server sync ever ran. The fix is a public,
   owner-checked entry point that delegates to the `_` function (see
   `leader-hub/Code.gs`).

   **This check used to verify nothing, and the way it failed is worth
   knowing before touching it.** It scanned raw source with a per-*line*
   regex, and every real call in this repo defeats one half or the other:
   leader-hub and both cas-ccps dashboards write multi-line chains
   (`google.script.run` / `.withSuccessHandler(…)` / `.fn(…)`), which a
   per-line pattern cannot see — 19 real call sites, invisible; meanwhile
   eight kos-personal `.gs` files carry
   `*   google.script.run.withSuccessHandler(fn).executeBootstrap()` in doc
   comments, and those eight were the only names it ever found. The check
   was cross-referencing its own documentation and passing.

   So it now walks the chain from each `google.script.run`, skipping
   balanced parens through the `with*Handler(…)` links, over source stripped
   with `keepStrings: true`. Both halves of that mode are load-bearing, in
   opposite directions: **comments must be blanked** or doc examples
   masquerade as call sites, and **strings must be kept** or the cas-ccps
   dashboards lose every call. `tests/tools/gas-lint-scriptrun.test.js`
   pins both, and asserts a repo-wide floor on the number of resolvable
   calls — because the failure mode here is passing for lack of findings.

   A `google.script.run` the walker can't resolve to a name is reported as
   a `dynamic-server-dispatch` **warning**, once per file, and only when
   *nothing* in that file resolved. kos-personal's web app is the real case:
   it aliases the bridge (`const gsr = … ? google.script.run : null`) and
   dispatches with `runner[fn].apply(runner, args)` fed by
   `callServer('executeBootstrap', …)`, so the name only exists at runtime.
   No static pass can check that, and saying so is better than counting the
   file as covered. The per-file, nothing-resolved condition is what keeps
   leader-hub's many truthiness guards (`if (google.script.run)`) from
   drowning the signal — it has 8 chains that do resolve.

5. **OAuth scope coverage**, for any project with a checked-in manifest
   that declares an explicit `oauthScopes` list. Once a manifest lists
   scopes explicitly, GAS stops auto-detecting what's needed and grants
   exactly what's listed — a used-but-undeclared scope fails
   authorization at the call site, often silently if it's wrapped in a
   `try/catch` (which is exactly how the `UrlFetchApp` regression from
   Round 3 reconciliation hid — this tool exists partly because of that
   specific incident). See `scope-map.json` for the service→scope table.

6. **Cross-project undefined function calls** (`checkUndefinedFunctionCalls`).
   For each project in `project-map.json`, flags any identifier called as
   a function (`foo(...)`, not `x.foo(...)` — method calls are excluded)
   that isn't declared anywhere in that project's own file set and isn't
   on a built-in-globals allowlist. This is exactly the bug class that
   motivated adding it: a function defined in one GAS project silently
   fails at runtime if called from a file bound to a different project,
   since GAS's per-project global scope means there's nothing to catch it
   at "compile" time otherwise. Reported as `possibly-undefined-in-project`
   **warnings**, not errors — heuristic by nature, so every warning is
   worth reading once, not auto-fixing. Two kinds of call are skipped: a
   call to any parameter name in the same file (a callback such as
   `fn`/`createFn`/`validateFn`; file-wide, not scoped), and a call to a
   name the same file guards with `typeof NAME === "function"` (the
   documented way to call into a file one project holds and another
   doesn't; check 15 keeps that guard from being used anywhere else).

7. **Undeclared GCP dependencies** (`checkGcpSurfaces`). Nothing in this
   repo's default architecture needs a Google Cloud project: every system
   reaches Gemini through a hand-built Workspace Flow using the account's
   own built-in access (`cas-ccps` and `kos-personal` call that the Walled
   Garden, `leader-hub` the Bifurcation Boundary — same rule, three
   names). That default isn't a style preference. Whether an account can
   have a standard Cloud project is a Workspace-admin decision nobody
   here controls, and on the `ccpsnet.net` account it is switched off —
   which is how all 2,113 lines of `archive/2026-27-Q2/cas-ccps/archived/studio-steps/` ended up
   permanently unreachable *after* being written, unit-tested, and pushed
   successfully. That's the failure mode this check exists for: a custom
   step needing a project doesn't error, it just never appears in
   Studio's step picker, and an API call 401s inside a `try/catch`.

   So the check scans every file in `project-map.json` for the surfaces
   that actually require a project — a `workflowElements` key in a
   manifest, `generativelanguage.googleapis.com`, `aiplatform.googleapis.com`
   — and requires each one to have an entry in `gcp-map.json` recording
   its status, what breaks without it, and the fallback. An **undeclared
   live** surface is an **error**; an undeclared **latent** one (present
   but commented out) is a **warning**; so is a declaration whose
   dependency has since been removed. A declaration is not approval — it
   just means someone decided this on purpose and wrote it down.

   Live vs. latent is decided positionally, not guessed: the surface is
   live if it survives comment-stripping at the same offset in the
   source. That's what `stripCommentsAndStrings`'s `keepStrings` option
   is for — an endpoint in live code sits inside a string literal, one
   left in a commented-out reference implementation does not, and the
   default (blank both) can't tell them apart. `25_WarmUpWriter.js` was
   the real case: `callFlow4_` kept a commented-out direct-Gemini block
   (removed 2026-09-29, along with its `gcp-map.json` entry). The
   `workflowElements` pattern is scoped to `.json` manifests for the same
   reason — several `.gs` headers discuss the wall at length, and prose
   about a dependency is not a dependency.

   `findGcpSurfaces(relPath, src)` is exported as the pure unit;
   `tests/tools/gas-lint-gcp.test.js` covers it plus `gcp-map.json`'s own
   integrity.

8. **Column-map agreement** (`checkColumnMapAgreement`). When two files
   both declare the column order of one sheet, they drift, and the drift is
   silent: `row[RQ05.STATUS]` comparing a spreadsheet ID against
   `"PENDING_EXTRACTION"` never errors, it just never matches. That exact
   pair — `RQ05` in `05_TeacherIntakePipeline.js` against
   `WD_RUBRIC_QUEUE_COLUMNS` in `34_QueueWatchdog.js` — is the case this
   check was written for, and the Central Ledger version of it (a shift that
   made `LEDGER.TEACHER_EMAIL` return a person's *name*) cost a live session.
   Since 2026-11-21 (structure audit 3.1) cas-ccps declares most tabs once, in
   `00_SharedConfig.js` (`LEDGER`, `WQ`, `TM`, `RBQ`, `RVQ`), so those groups
   hold one map each: declared so a second copy is added to the group rather
   than drifting beside it.

   `flow-map.json`'s `columnMaps` declares the groups; the check parses each
   declared map out of its file and compares every pair on the keys they
   **share**. Disagreement is an **error** naming the differing keys and the
   authoritative row order. Keys in only one map are deliberately not a
   finding — a reader may legitimately name fewer columns than the writer
   (37's old `FI_TM_COLUMNS_` named 13 of TeacherMatrix's 20 because it read 13), and
   requiring parity would report a false conflict on every run, which is how
   a check gets muted. A map that can't be found (typically a rename) is a
   **warning**, because a rename otherwise un-checks the group in silence.

   Groups are **declared, not inferred from names**: `cas-ccps` and
   `kos-personal` both have a `STAGING_PIPELINE`, with different column
   counts. Same name is not same sheet.

   Two shapes are parsed, because the repo uses both: an object literal
   (`const TM = { CONFIG_ID: 0, … }`, read by brace depth) and a flat
   prefix family (`const STG_STATUS = 5;`, keyed by suffix). `exclude`
   drops non-column members like `COL_COUNT`.

9. **Flow surface completeness** (`checkFlowSurfaces`). "Nothing came back"
   is one answer covering four causes — the Flow was never built, its trigger
   matches no rows, it writes to the wrong columns, or the model call errored
   — and the third looks exactly like the first. `meta/FLOW_DOCTRINE.md`
   rule 9 requires a distinct check per cause; `flow-map.json`'s
   `flowSurfaces` declares which function plays each role
   (`materialize`, `harvest`, `canary`, `binding`, `liveness`, `fixture`).

   **One naming scheme** (structure audit 3.7, 2026-11-21):
   `flow-map.json`'s `flowCheckNames` gives each role's pattern
   (`run…Canary`, `check…Binding`, `check…Liveness`, `install…Fixture(s)`,
   `run…Preflight`; `materialize` and `harvest` are free), and a declared
   name that doesn't match is an **error**. A name made before the rule is
   excused in `flowCheckNames.exceptions` with why (two: leader-hub's
   `checkAiFlowFixtures`, cas-ccps's `runFlowPreflightCheck`); an exception
   nothing declares any more is an error too. `preflights` declares each
   project's preflight, the check to run before trusting its flows: it must
   exist in that project, and a project with a flow surface and no preflight
   is a warning.

   A role named but **absent** from the project is an **error** — that is
   worse than an unnamed role, because the declaration claims a check exists
   when it does not, and a rename produces it. A **missing** role is a
   **warning** naming the question that can no longer be answered; warning
   and not error because a flow mid-construction legitimately lacks some,
   and an error would make the linter a thing to work around while building.
   A role that genuinely does not apply is declared away in the entry's
   `_note` (leader-hub has no materialize step — its client submits a whole
   payload as one JSON string, so there is nothing to flatten; kos-personal's
   payload already lives in a Drive Doc a native step reads), and the check
   honours
   `_note` because its own warning text instructs the reader to use it.

   It found a real gap on its first run: cas-ccps Flow 2 had a preflight, a
   canary and a binding probe but no liveness check, so
   `checkFlow2Liveness()` was written to close it.

10. **Fixture coverage** (`checkFixtureConsumers`). A fixture asserted only
    against itself is self-consistent by construction: the test re-derives the
    expected shape from the same code that wrote it, so a fixture whose shape
    its consumer cannot read passes. Five of this repo's six fixtures had
    exactly that defect in one pass, every one a shape mismatch that produced
    no error anywhere — a `kos-personal` fixture planted a prefixed
    `Payload_UID` no staging row could ever match, which exercised the
    not-found path while reading as a pass.

    So for each `fixture` declared in `flow-map.json`, some test outside
    `tests/tools/` must reference it (`meta/FLOW_DOCTRINE.md` rule 4 — the
    read-back is the test, because a Flow's own "Run Completed" over zero rows
    looks exactly like success) **and** that same file must drive one of the
    flow's own consumers: `materialize`, `harvest`, `binding` or `liveness`
    (rule 5). The `canary` is deliberately not a consumer — it stubs the Flow
    and seeds its own row, so naming it would satisfy the check without ever
    reading the fixture.

    Found on its first run: Flow 2's fixture was checked column by column and
    never handed to `harvestFlowInputResults()`. Verified by injection after
    the missing tests were written — a fixture pointing at a doc that does not
    exist passes every column-level assertion in that file and fails only the
    harvest tests.

11. **Sandbox scope** (`checkSandboxScope`). GAS concatenates every file bound
    to a project into one global scope, so a function's collaborators are in
    scope in production whether or not a test loaded them. A sandbox that
    loads fewer files is running a different program, and the failure is
    silent whenever the code degrades instead of throwing:
    `installFlow2Fixture()` seeded an empty `PromptText` for weeks because its
    test loaded neither `15b` (`FLOW_2_SYSTEM_PROMPT`) nor `40`
    (`substituteFlowPrompt_`), and `_fiBuildPromptText_` returns `""` rather
    than throwing when they are missing. The tests were green throughout.

    Requiring the *whole* project file set would fail nearly every test here,
    most of which load two or three files on purpose. What this check requires
    is that the part the test actually drives be closed: it walks out from the
    names each `loadGasFiles(files, expose)` call exposes, and errors on a
    name that reachable code needs, that this project declares in a file the
    sandbox did not load. **Reachability is what keeps it quiet** — without
    that filter the same analysis reports every collaborator of every loaded
    file (nine findings on one fixture test, none of them exercised), and a
    check that noisy is worse than none.

    Identifiers, not just call sites: half of the motivating incident was a
    missing *constant*, and a call-shaped pattern would have found only
    `substituteFlowPrompt_()` while the fixture still seeded an empty prompt.

    It found five gaps on its first run, one worse than the original —
    `runLeaderHubConnectionCheck()`'s three data checks were failing on a
    `ReferenceError` while the test asserted they fail on empty tabs. The
    right verdict from the wrong program. That test now pins the failure
    *message* too, so the narrower scope cannot come back.

12. **Plausibility-gate phrase-list drift** (`checkPlausibilityGateDrift`).
    The AI-groundedness/plausibility gate exists three times — once per
    system (`cas-ccps`, `leader-hub`, `kos-personal`), because GAS gives
    each its own execution scope with no cross-project calls — and each
    implementation's phrase list and stopword set had already drifted from
    the other two independently before `shared/flow-harness/
    plausibility-phrases.json` unified them: `cas-ccps` caught "could not
    open" and `leader-hub` didn't; `leader-hub` caught "insufficient
    context" and `cas-ccps` didn't; `kos-personal` had no phrase list at
    all. This check calls `tools/flow-harness-sync/
    sync-plausibility-phrases.js`'s own drift-detection logic and fails the
    build the moment any of the three files stops matching that canonical
    source — see that tool's own README for the general "canonical source +
    generator + drift check" pattern this is one instance of, and
    `meta/FLOW_DOCTRINE.md` rule 15 for the incident this whole gate exists
    to catch in the first place.

    `sandboxScope.allow` in `flow-map.json` is the escape hatch, for a name
    genuinely absent in production too or one the analysis mis-reads. It is
    not for silencing a real gap: loading the file costs one line.
    `tests/tools/` is skipped entirely — its content is sample data *about*
    GAS code, including literal `loadGasFiles(...)` snippets that would
    otherwise be analysed as real sandboxes.

13b. **Every public function of a shared web app** (`checkWebAppPublicFunctions`,
    `web-app-public-function`, since 2026-10-31). In a project whose
    manifest serves a web app beyond `MYSELF` and runs as its owner,
    `google.script.run` can call any top-level function without a trailing
    `_`, from any page it serves, and the function runs as the owner. KOS
    Audit Docket IV found a student could overwrite a classmate's parent-report
    record this way through a function shared in from another file. Each
    public function must call an owner or teacher check
    (`requireScriptOwner_`, `_isAuthorizedTeacher_`, `_lhRequireOwner_`,
    `_isAuthorizedOwner_`), itself or through private helpers up to three
    hops, or be listed in `webapp-public-allow.json` with the reason any
    visitor may call it (the Student Dashboard's own-record functions, say).
    Reading `Session.getActiveUser()` alone doesn't count. Error; a stale
    allowlist entry is a warning. **Which guard** (`owner-guard-kind`, 2026-12-05): a function a trigger can run (named in a string in any project, a simple trigger, or called by one) keeps `requireScriptOwner_()`, which lets a blank caller through; any other public function of such a web app uses `requireScriptOwnerInteractive_()`, which refuses one. Error both ways. **Raw sheet dates** (`raw-sheet-date`, 2026-12-05): `new Date(<cell>)` in a deployed file fails unless `raw-sheet-date-allow.json` lists it, with who writes the cell (a script or a form: a Date); a cell a flow or a person writes is read with `sheetTimestampMs_`. An entry that no longer matches fails too. **Outbound hosts** (`outbound-host`, 2026-12-13, SPRINTS_2027-02 9.1): every `UrlFetchApp` call in a deployed file is listed in `outbound-hosts-allow.json` for its file, a literal URL by its host and one built at run time by its argument as written, each with the host it reaches and why it carries no student text; an unlisted call fails with its line, and an entry with no reason or no call left fails. It holds that student text reaches a model only through Studio. **Run record** (`run-record`, 2026-12-21): in a project `tools/run-record/run-record.json` lists, every public `check*`, `report*` and `preview*` function is the one-line wrapper `tools/run-record/wrap.js` writes, so what it logged reaches the month's run results Doc (`00r_RunRecord.js`); an unwrapped one fails with its line, an exception with no reason or no function left fails, and so does a project neither recorded nor named with why under `not_recorded`. The web-app gate reads through a wrapper to its `<name>Recorded_` body.

13. **Web-app auth-check presence** (`checkWebAppAuthChecks`). Every
    `doGet()`/`doPost()` needs a visible caller-identity check somewhere
    reachable from it. This catches the exact bug class
    `kos-personal/7_WebApp.gs`'s `doPost()` shipped with once — it
    originally accepted a webhook POST from anyone who found the
    deployment URL, no caller check anywhere in the project (see that
    file's own FIX comment).

    Reading all five `doGet`/`doPost` files in this repo before writing
    this check turned up four *different*, all-legitimate shapes for "who's
    allowed to call this" — so the rule is asymmetric by design:

    - `doGet()` — silent if a recognized check
      (`Session.getActiveUser()`, an `*Auth*`/`*Verify*`/`*Token*`/
      `*Secret*`-named helper call, or an `e.parameter.secret` comparison)
      exists **anywhere in the project**, not necessarily in `doGet()`'s own
      body. Serving a page shell un-gated is normal when the real data is
      gated downstream — `cas-ccps/scripts/13_StudentDashboard.js`'s `doGet()` has
      no check of its own at all; `getStudentDashboardData()` does, and
      only runs later via `google.script.run`. Flagging that would be a
      false positive turned into noise to silence rather than signal to
      act on. Error only if nothing recognizable exists anywhere in the
      project.
    - `doPost()` — silent only if the check is in `doPost()`'s **own
      body** (`kos-personal/7_WebApp.gs`, `cas-ccps/scripts/07_TeacherDashboard.js`
      each call their own dedicated checker directly). A POST typically
      performs the action or returns the data directly, so "gated
      downstream" doesn't apply the way it does to a page shell. Warn, not
      error, if a check exists elsewhere in the project but isn't called
      from `doPost()` itself — this check can't tell whether the manifest's
      `access` setting is the intended gate or a real gap, so it warns
      rather than deciding either way. `leader-hub/EmailBridge.gs`'s
      `doPost()` was exactly this case when the check was written (the
      project's only checker, `_isAuthorizedOwner_` in `Code.gs`, wasn't
      called from it); it now calls `_isAuthorizedOwner_` itself (see that
      file's FIX comment), so the check is silent on all five today.

    Like every other check here, this is a heuristic over stripped source,
    not a real call-graph analysis — it can't prove a same-project checker
    is actually reachable from the handler, only that one exists at all.

14. **Bounded-loop convention** (`checkBoundedLoopConvention`). An
    **error** when a `while (x.hasNext())` loop over a Drive/Docs/Sheets
    iterator lacks a cap or a pacing check. Such a loop runs until the
    resource is exhausted, and Apps Script's 6-minute ceiling stops a big
    one mid-loop with no partial-progress signal. Stop it at a count and an
    elapsed time and log where it stopped (cas-ccps: per-function `MAX_*`
    settings; kos-personal: `CFG.DRIVE_LOOP_MAX_ITEMS` and
    `CFG.DRIVE_LOOP_MAX_MS`). It was a warning while the eleven loops
    written before it were capped (`archive/2026-27-Q1/meta/PROCESS_HARDENING_SPRINT.md` 2b;
    the last four in the 11-22 dead-ends audit, 6.1).

    "References a cap" and "references pacing" are both read loosely on
    purpose: a `break`, or any identifier whose name contains
    `MAX`/`LIMIT`/`CAP`, counts as a cap; `Utilities.sleep(...)`, a
    `*pacing*`/`*throttle*`/`*sleep*`-named call, or an elapsed-time
    comparison against `Date.now()`/`new Date()` counts as pacing. Neither
    can prove the cap is actually wired to loop termination — only that
    something cap- or pacing-shaped is present in the loop body. A false
    negative (a real cap this doesn't recognize) is the safer failure mode
    here than a false positive on code that already does the right thing
    under a naming style this didn't anticipate.

15. **No `typeof` guard inside one project** (`checkSameProjectTypeofGuards`,
    rule 12). An **error** when a file guards a call with
    `typeof fn === "function"` and every project holding that file
    declares `fn`: the guard turns a missing file (a sandbox that didn't
    load it, a project-map change that dropped it) into a silent skip.
    Allowed only where some project holding the file lacks the function,
    such as 31's calls into 55, which the Teacher Dashboard doesn't load.
    Guards inside string literals (21's generated installer) are ignored.
    Tests: `tests/tools/gas-lint-typeof-guard.test.js`.

16. **Comments naming a file no longer in the repo** (`checkStaleFileRefs`,
    structure audit 4.8, 2026-11-21). A comment in a CAS script, a
    kos-personal `.gs` or a leader-hub source file that names a `.js`, `.gs`,
    `.html`, `.md` or `.json` no live file has. Many are history on purpose
    ("folded in from X"), so this is **one summary warning** with the count;
    `node tools/gas-lint/check.js --stale-refs` lists each line, marked
    archived or gone. Where a header sends a reader to such a file for
    something current, point it at the live file. Tests:
    `tests/tools/gas-lint-flow-map.test.js`.

17. **Second copy** (`checkSecondCopy`): an identical 5+-line function body in two
    files of one system; allowed pairs, with why, in `second-copy-allow.json`.
18. **Size budgets** (`checkSizeBudgets`): a ratchet. A source file over 1,500
    lines, a literal over 100 or a README over 250 fails unless `size-budgets.json`
    lists it with its size and why; a listed one may not grow.
19. **Unused file** (`checkUnusedFiles`): a deployed file nothing in its project
    uses, with no public function. Errors, all three, 2026-11-21 (CLAUDE.md, "Keeping debt down"); tests `tests/tools/gas-lint-{second-copy,size-budget,unused-file}.test.js`.
20. **Syntax** (`checkSyntax`, an error): every deployed .js/.gs file parses (`gas-lint-syntax.test.js`). **Same name** (`checkSameNames`, an error): two files of one project named alike without the extension, which Apps Script refuses at push (`gas-lint-same-name.test.js`).

## What this is NOT

Not a JS parser. Comments and string literals are stripped with a small
state machine, and top-level declarations are found via brace-depth
tracking on what's left — reliable for this codebase's consistent,
unminified, hand-written style, not a guarantee against unusual
formatting. The config-key checks are regex-heuristic by nature, because
the addendum files don't parse as normal JS at all (their useful content
is deliberately inside `/* */` blocks). Treat findings as "worth a
human look," not certified fact — though every finding on the first real
run was spot-checked against the actual source and confirmed real, zero
false positives.

## Extending it

- New Apps Script project, or a file moves between projects → update
  `project-map.json`. A listed file that no longer exists is a
  `missing-file` error, and a script file no project lists is an
  `unmapped-file` error (check 1), so a stale map fails the run.
- New GAS advanced service gets used somewhere → add it to
  `scope-map.json`'s `services` table.
- Something starts needing a Cloud project → add a `surfaces` entry to
  `gcp-map.json` **before** writing the code, not after. Check the target
  account's Project Settings first; if GCP isn't there, look for a native
  Flow step instead (`cas-ccps/scripts/37_FlowInputBuilder.js` is the
  worked example of pushing everything except the model call into Apps
  Script). A new *kind* of GCP surface → add a pattern to
  `GCP_PATTERNS` and describe it in `gcp-map.json`'s `_patterns`.
- A system other than `kos-personal`/`cas-ccps` grows a config-object
  pattern worth checking → add a new `check*()` function following the
  same shape as `checkKosPersonalCfgKeys`/`checkCasCcpsConfigKeys`.
- A second file starts declaring the column order of a sheet some other file
  already maps → add a `columnMaps` group to `flow-map.json` naming both,
  with `authoritative` pointing at the code that *writes* the rows. Prefix
  the group with its system (`cas-ccps:RubricQueue`), and declare it even
  with a single map today — the group is where the next reader is told which
  order is authoritative. A one-map group is inert until a second appears,
  and then it is already correct.
- A new flow, or a new check for an existing one → add or extend its
  `flowSurfaces` entry in `flow-map.json`, naming the check to
  `flowCheckNames`' pattern for its role. Declare only functions that
  exist; a stale name is an error by design. If a role does not apply, name
  it in the entry's `_note` rather than leaving the warning standing — a
  warning nobody can clear is a warning everybody learns to skip.
- A new test whose sandbox loads a subset of a project → nothing to
  configure; Check K will tell you if the subset has a hole in the part you
  drive. Add the file it names. Reach for `sandboxScope.allow` only when the
  name is genuinely absent in production too, and give it a `why`.
- A new fixture → write the test that drives it through a consumer at the
  same time as the fixture, not after. Check J will require it, and the
  fixture is guesswork until that test exists.

## Known limitations worth fixing later, not blocking

- The OAuth scope check flags any `Session.*` call conservatively, even
  `Session.getScriptTimeZone()` which needs no scope at all — see
  `scope-map.json`'s `_notes.Session`.
- No check yet for the *reverse* direction of #4 (a server function that
  looks like it should be callable from the client but never is) — that's
  dead-code detection, a different and much noisier kind of check, left
  out deliberately to keep signal-to-noise high.
- #4's dynamic-dispatch warning fires only for a file where *no* call
  resolved, so a file with resolvable chains **and** a genuine dynamic
  dispatch stays silent about the latter. Deliberate: the alternative
  flags every truthiness guard in leader-hub's HTML. Resolving a
  dispatcher's string arguments (`callServer('name', …)`) would give
  kos-personal real coverage and is the obvious next step if that surface
  ever grows past one helper.
