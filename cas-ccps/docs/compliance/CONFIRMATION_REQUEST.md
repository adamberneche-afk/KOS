# Request for written confirmation

> **Status: draft, not reviewed by the operator (2026-12-09; corrected against the code 2026-12-12; pilot register item C1; sprint 5.1). Not to be sent until the operator has read it.** Written for the operator to edit and send, **together with** [`RTP_DISCLOSURE.md`](../../../kos-personal/docs/RTP_DISCLOSURE.md): both name the teacher's own Claude Project, so the district should receive them in one packet. Lines marked **CONFIRM** are facts only the operator can supply; fill or remove each before sending. The facts about CAS below come from `FERPA_DATA_MAP.md`, `PROCESSOR_REGISTER.md` and `Vocabulary.json`, and each has a source the district can check. The district's replies are filed in the FERPA data map; **only the district's own words are quoted, never a paraphrase of them**.

**To:** the district's privacy or technology contact, as named at the division meeting (5.2)
**From:** the teacher who built the Classroom Agency System (CAS)
**Date:** the day it is sent
**About:** written confirmation of how student data is handled by the tools CAS uses

## What this is

I teach CONFIRM: the courses, and the school. Over the past year I built CAS, a set of Google Apps Script and Google Workspace Studio tools that run inside my district Google account. It reads student submissions in Google Docs, uses Gemini through Workspace Studio to write feedback, and keeps class records in Google Sheets. I decide every assignment grade and every competency rating. The AI scores warm-up practice and checks students' turn-in answers; both are formative, and both are under my control (the notice explains them). A plain-language notice for students and families is attached.

I am preparing to describe CAS to others, including a possible state pilot, and I do not want to describe the data handling in any way the district has not confirmed. I am asking for five written answers. For each, I say why I am asking and what I will do with the answer.

## What I am asking

**1. Model training.** Does the district's agreement with Google (Workspace for Education, including Gemini in Workspace Studio and Google Translate) say that student and school data is not used to train models outside the district's control? If so, please give me the agreement's wording and name it.
*Why:* I currently say nothing about this, because I cannot confirm it. *What I will do:* quote the district's wording, with its source and date, and nothing more.

**2. Edition and settings.** Which Google Workspace edition does the district have, and are Gemini and Workspace Studio approved for staff use with student data? Separately: CAS reads Canvas gradebook exports and submission downloads that I export by hand, and writes a completion file I upload to Canvas. Does the district's Canvas agreement need anything for that?
*Why:* the terms depend on the edition. *What I will do:* record it in the processor register next to each service.

**3. Records retention.** I adopted a retention schedule for CAS's records on October 13, 2026, with a longer tier (5 years) for records a grade or rating decision rests on and a shorter operational tier, based on the Library of Virginia's records schedule for schools. I have treated it as in force since October 17. The tab-by-tab table is in the attached data map, under "Retention schedule". Does the records officer confirm it, or what should change? No record in the schedule is deleted automatically: past its period it is archived, and disposing of it needs an approval code I set. A few working tabs outside the schedule are cleared on short timers (Studio's return and turn-in check tabs after 14 days; the family-mail input after 48 hours); the data map lists them.
*Why:* I do not want to keep records longer than allowed or delete them too soon. *What I will do:* change the schedule to match the answer.

**4. Students' ages and consent.** What are the ages or grade levels of the students in these courses (CONFIRM: grades), and does the district rely on the school-official exception for educational technology like this, or does it want parental consent for it?
*Why:* it decides what the COPPA position is. *What I will do:* record the district's answer in the data map and change nothing until then.

**5. Audit logs.** Which Drive, Docs and Sheets events does the district's Workspace record, who can export them, and for how long are they kept? Could I or the person who administers CAS ask for a monthly export?
*Why:* CAS records who changed its settings but not who opened a student's page, and the district's logs may already cover part of that. *What I will do:* describe the district's logs accurately and build only what they do not cover.

## What CAS does with student data

- It runs inside the district's Google Workspace. Google's services (Gemini through Workspace Studio, and Google Translate for home-language reports) process the AI parts.
- No other AI company processes student work, and no AI API key is configured. (Family email is triaged by Gemini inside Workspace after redaction; the disclosure explains it.) The attached processor register lists every outside party and what it receives. The one phone alert, a safety alert sent through ntfy.sh (a public notification service), carries fixed wording and a count, never a student, sender, course or message detail.
- The other link is my own AI thinking partner, described in the separate disclosure. It runs under my district account; it reads two name-free documents from my Drive (a counts-only CAS signal and a family-mail signal with no names or message text), and its Drive, Gmail, Calendar and Sheets connections are limited by instructions, not by permissions. The disclosure states what that means plainly.
- The code is public. Automated checks block new student data, Drive IDs and exports from entering it; older commits in its public history still hold some Drive IDs.

## What I am not asking

I am not asking the district to host, adopt or endorse CAS, and this letter says nothing about who owns it; I will raise that separately.

## Attached

1. `PROCESSOR_REGISTER.md`: who receives what, with the terms column left for the district's answer.
2. `FERPA_DATA_MAP.md` (the tab-by-tab data and the retention section).
3. `AI_USE_NOTICE.md`: the draft notice for students and families.
4. `RTP_DISCLOSURE.md`: the separate disclosure.

## Timing

Answers by CONFIRM: a date would let me stop describing each of these as pending. I am glad to meet to go through any of them.

Thank you.

CONFIRM: the teacher's name, title, school and contact line
