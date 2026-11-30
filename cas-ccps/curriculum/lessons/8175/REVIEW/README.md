# 8175's D20 step-ups, for review (draft 1, 2026-11-30)

D20 (`meta/D20_8110_SCOPE_2026-11.md`): 8110 comes first, and where an 8175
activity repeats one 8110 now teaches, 8110 keeps the foundational version
and the 8175 lesson becomes the step-up. Nothing here is live: the builder
reads only `../prompts/`, `../../COMPETENCY_TIERS.json`,
`../../STUDENT_CRITERIA.json` and `../../PARTS.json`.

| File | What it is |
|---|---|
| `prompts/L<NN>.md` | The draft prompt; replaces `../prompts/L<NN>.md` when approved |
| `L34.md`, `L35.md` | The redrafted teacher plans; each replaces `../L<NN>.md` and its Drive doc together |
| `COMPETENCY_TIERS.json`, `STUDENT_CRITERIA.json` | Each draft's tiers and "I can" lines; replace its entries in the shared files |
| `../../PARTS_DRAFTS.json` (8175-L25 … L35) | Each draft's parts, with why and concerns; `../../LESSON_PARTS.md` shows them |

`node tools/cas-ccps/check-parts-drafts.js` builds each draft as if approved,
reading these files in place of the live ones. Every competency stays the
one the lesson already lists.

## The five lessons

| 8175 lesson | Today | The draft (the step-up) | What 8110 now does |
|---|---|---|---|
| L25 BHM Entrepreneur | Extra credit: a Valentine with three facts | How a Black entrepreneur in sports, entertainment or events built a brand; the Valentine in that brand's style; a tribute night at a Richmond team or venue (3 parts) | The journey, a Valentine and an infographic |
| L26 Elevator Pitch | A fill-in inventory of examples | The product is you: the inventory narrowed to one organization, a recorded 30-second pitch, a networking plan (3 parts) | A 60-second pitch for a $5–15 item |
| L33 The Paper Trail | A one-page résumé and a posting link | A real résumé tailored to a real posting's keywords, a cover letter for it, the application (4 parts); no contact details in the CAS copy | The future self's résumé, cover letter and a sample application |
| L34 Interview Practice Plan | A video and a 100-word plan | The hiring process for one role, research into the organization and questions from it, a dated practice plan (3 parts) | The same 100-word plan, as Interview Skills Part 1 |
| L35 Google Interview Challenge | Google Interview Warmup (the link is broken) | The interview simulation for a sports or events role: STAR answers, a role scenario, a debrief, with the interviewer's follow-up on Parts 2–4 (5 parts) | Five common questions for a part-time job |

L34 wasn't in D20's list (L25, L26, L33, L35) but needs a step-up: today
it is word for word what 8110's Interview Skills Part 1 now asks.

**Decided 2026-11-30:** L25 stays extra credit; 113 stays Part 5's primary
in L35; Claude Code drafts the new L34 and L35 teacher plans (here, as
`L34.md` and `L35.md`: new titles, hooks, notes, grading tips and exit
tickets, with no video or Google Interview Warmup); the sponsorship recap
goes to Tournament Sponsorship Proposal. **On approval, beyond moving
these files,** the two plans replace the Drive docs too (the operator pastes
them), and L34's waiting video entry is dropped.

## The recap lines (proposed)

A one-line recap where an 8175/8177 lesson extends an 8110 one, so the
lesson still works for a student who didn't take 8110. Each goes first
in the lesson's task, as "In Marketing Exploration you …". The five
lessons above carry theirs in their Background.

| Lesson | Recap |
|---|---|
| 8175 L01, 8177 The 4 Ps of the Fan Experience | … found the features, benefits and five utilities in a product you own. |
| 8175 L08 Rule of Six | … fixed a set of badly designed slides. |
| 8177 The Business of the Game | … used the seven functions of marketing on a home-theater seating case. |
| 8175 L14 Local Business Deep Dive | … found the marketing function that failed a real product. |
| 8175 L15, 8177 The Economics of the Arena | … learned supply, demand and the business cycle on everyday products. |
| 8175 L16 Break-Even | … went on a pricing strategy scavenger hunt. |
| 8177 The Millionaire's Strike | … studied how boycotts use buyers' power. |
| 8177 The Stadium Economy | … followed one company's stock for a week. |
| 8175 L09, 8177 Brand Board | … created a brand name for a product. |
| 8175 L11 Brand Audit | … ran a taste test of national against store brands. |
| 8177 Product Pitch | … developed a better mousetrap. |
| 8175 L18 E-Sports Olympics | … presented a revolutionary product. |
| 8175 L17 The Ticketmaster Problem | … mapped a product's channels of distribution. |
| 8177 Promotional Flyer | … took apart a zoo's print ad. |
| 8175 L22, 8177 The Hype Machine | … mapped a Virginia company's promotional mix. |
| 8175 L19 The Album Drop | … planned a $20,000 media buy for one concert at the Altria. |
| 8175 L24, 8177 The Ticket Office | … wrote a sales script and pitched a $5–15 item. |
| 8175 L10 Service Experience | … practiced customer service, suggestion selling and payment. |
| 8177 The Front Lines | … practiced workplace communication and etiquette. |
| 8177 Tournament Sponsorship Proposal | … wrote business letters, including a resignation letter. |
| 8175 L02, L03 | … made trading cards of your personality, skills and career choices. |
| 8177 The Final Whistle | … wrote your future self's résumé for a dream job. |
| 8177's Cavalier Shop series | … wrote a business plan for an idea of your own. |

D20's table names "8177 The Sponsorship Letter"; no 8177 lesson has that
name, and Tournament Sponsorship Proposal, the one with a letter, takes the
recap (decided 2026-11-30). L15's
link is the business cycle only (Olymponomics, the economics of hosting).
