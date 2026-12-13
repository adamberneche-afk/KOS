# Processor register

> **Status: draft, not reviewed by the operator (2026-12-09; corrected against the code 2026-12-12; pilot register item A4).** Written from `FERPA_DATA_MAP.md` and the code. **Nothing here has been confirmed by the district.** The "Terms that apply" column is empty on purpose: it is filled only from the agreement the district gives (sprint items 5.1 and 9.2), quoted from its source, never from this file's own words.

This lists every party that can receive data from CAS or from the work around it: what it receives, whether that can include student data, and which terms govern it. It answers one of the statute's tests: that student data is not used to train models outside the division's control. A party with no row here must not receive CAS data, and a planned lint (9.1) will fail the build on a new network host that is not listed.

## Who receives what

| Party | What it receives | Student data? | Terms that apply | Status |
|---|---|---|---|---|
| **Google Workspace** (Drive, Docs, Sheets, Forms, Apps Script, the district's accounts) | Everything CAS stores: the Central Ledger, each student's workspace Doc, the tabs in `FERPA_DATA_MAP.md` | Yes | *To be filled from the district's Workspace agreement* | District's service |
| **Workspace Studio flows, with Gemini** (Flows 2, 3, 4 and 6 with student data; Flow 1 reads rubrics only; Flow 5 is retired; the consistency and zero-shot probes send made-up text) | One input row per job, written by Apps Script and nothing else: Flow 2 gets one submission's answers, the student's process reflection and their work on earlier parts of the lesson; Flows 3 and 4 get the lesson, a profile snapshot with the student's **first name only** (full name only if `FERPA_FLOW3_FULL_NAME_OVERRIDE` is set) and the warm-up answer; Flow 6 gets one answer, its question and milestone | Yes, limited as described | *To be filled; the statement about model training is the pending claim in `Vocabulary.json` (5.1)* | Inside Workspace, as the district's account |
| **Google Translate** (`LanguageApp`, in `85_HomeLanguage.js`) | The text of home-language parent reports, to translate it | Yes: reports built from the teacher's confirmed decisions | *To be filled* | Inside Google's services; the vocabulary names it |
| **Google Chat** (the alert webhook, when `CAS_CHAT_WEBHOOK_URL` is set) | Alert text: a sheet name, a row number, a status and how long it was stuck | No | *To be filled* | Inside Workspace |
| **ntfy.sh** (the Family Mail Sentinel's safety push only) | Fixed wording and a count, to the teacher's phone, on a private random topic; anyone who knew the topic could read it. The same wording also goes by email to the teacher's own address, inside Google (`60d`) | No, by design | The service's own terms; none from the district | Outside Workspace, a public service; the one send outside the domain besides parent reports. The scheduled system notices moved to email on 2026-12-07 |
| **GitHub** (the public repository, CI, the deploy-drift report) | The code and documents; each CAS project posts its name and deployed commit to GitHub's dispatch API with a token | No; `student-data-scan` and `release-check` fail CI on student data, Drive IDs and exports | GitHub's terms | Outside Workspace; the repo is public (D11) |
| **Claude, building the code** (Claude Code and chat sessions) | Code and documents from the repo | No, for the same reason | The operator's own account terms, not the district's | Outside Workspace; no student data enters |
| **The RTP's Claude Project** (`kos-personal`) | Two name-free Google Docs through its Drive connector: `KOS_CAS_SIGNAL` (counts only; a count of one can point at a known student) and `KOS_FAMILY_SIGNAL` (course, period, source, category, a one-line ask checked to name nobody, hours waiting; sensitive categories show only "sensitive"). Its Gmail search excludes the family label, student accounts and Canvas; mail arriving between two 15-minute scans is the remaining gap | No names, emails, IDs or work, by instruction: its connectors are authorized on the district account and could technically reach what that account can | The operator's own Claude account; the disclosure to the district is item 5.1 | The Claude Project is outside Workspace; the RTP's Apps Script and Gemini flows run under the district account (D24). **Needs the district's written approval before a pilot (D-C)** |
| **Family Mail Sentinel** (Gmail, then Gemini in Workspace Studio) | One student or parent email per job, with names, addresses, phone numbers and long numbers redacted | Yes, after redaction | *To be filled* | Inside Workspace; the sheet is the teacher's private one, not the Ledger |
| **Claude Code** (this repo's build sessions, reading the RTP's logs) | Through its Drive connector, the RTP's session logs in the operator's Drive, and it writes two docs there (`KOS_CODE_REPLY`, `KOS_WEEKLY_REVIEW`); it never opens CAS or LeaderHub files, by instruction | No, by instruction | The operator's own account terms | Outside Workspace |
| **NotebookLM** (the code and context notebooks) | The repo's code and documents as sources | No | Google's terms for the account the notebook is in | Under the account that owns the notebook |
| **Canvas** | CAS reads gradebook exports and submission downloads the teacher exports by hand (names, SIS IDs, student text), and writes a completion CSV the teacher uploads (`52`, `74`) | Yes, by the teacher's hand both ways | The district's Canvas agreement | Outside Workspace; the teacher moves every file |
| **Families' email** (the weekly parent report) | The report text, which the teacher copies and sends from their own Gmail (`36`) | Yes: one student's teacher-confirmed record | The district's email policy | The one designed disclosure outside the domain |
| **LeaderHub** (the teacher's separate web app) | On request, CAS's API returns the roster (name, email, period) to LeaderHub (`07`'s `getRoster`; parked, D16); LeaderHub also holds students' SCR scores the teacher enters | Yes | The operator's own deployment | Same account; parked |
| **A direct Gemini API** | Nothing: the path was removed 2026-12-13 (9.1). CAS has one model route, Studio flows inside Workspace, and gas-lint's outbound-host check fails any call to a host not listed with why it carries no student text (`tools/gas-lint/outbound-hosts-allow.json`) | — | — | Removed |

## What this register does not say

- That the district's agreement forbids training on student data. That is the claim waiting for the district's written reply; until it is filed, `Vocabulary.json` keeps it pending and no document may state it.
- That Studio or Gemini inside Workspace is covered by any particular edition's terms. Only the district's agreement can say, and IT must name the edition.
- That the operator's own accounts (Claude, GitHub, NotebookLM) are the district's. They are not, which is why no student data may reach them and why the RTP's read is disclosed.
- That the RTP's and Claude Code's limits are permissions. Their connectors are authorized on the operator's account and can technically reach what it can; what they read is limited by instructions (`RTP_DISCLOSURE.md`).

## What fills the empty column

For each row, district IT or procurement supplies: the agreement or terms page that applies, the edition, and the settings (for example, whether model improvement from customer data is off). The entry is a quotation with its source and date, added in a PR that also updates the vocabulary's claim. A row with no source stays empty and keeps its status.

## Keeping it true

A new party is added in the PR that adds the code or the use. The planned host lint (9.1) lists each allowed network host with its reason; this register is the plain-language side of the same list, and a reviewer should see both agree.
