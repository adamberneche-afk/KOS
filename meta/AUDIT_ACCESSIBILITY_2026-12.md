# Accessibility audit: the dashboards, with the CAS brand (2026-12-05)

Sprint item 8.1 (what is left is in `PLAN_2027-01.md`, "Before April 26"): the Teacher Dashboard and the Student
Dashboard against WCAG 2.1 AA, the level the Department of Justice's ADA
Title II rule requires of a county this size by April 26, 2027. Done with the
CAS brand's visual identity applied: the operator approved the logo, the
fonts and the colors on 2026-12-05 (the package's claims are a separate
matter, below).

## Method

`tools/cas-ccps/a11y-audit.js` draws each page in Chromium from the code, with
made-up data only (the Teacher Dashboard's fixture class, the Student
Dashboard's demo student, each of its four tabs), and checks:

| Check | WCAG | How |
|---|---|---|
| Rules a machine can test | 2.0/2.1 A and AA | axe-core (4.10 at the audit; now the version in `package.json`): names, roles, labels, landmarks, contrast of text, ARIA use |
| A visible focus indicator | 2.4.7 | Real Tab presses from the top to the end of each page; at every stop, an outline or a change to the control's look |
| Focus rings that show | 1.4.11 | A drawn outline at least 3:1 against the surface behind it |
| No keyboard trap | 2.1.2 | The Tab walk reaches the end of each page |
| Reflow and zoom | 1.4.10, 1.4.4 | No sideways scrolling at 640 CSS px (200% zoom) or 320 CSS px |
| The palette | 1.4.3, 1.4.11 | Every color pair the theme sets text or a line in, computed |

`tests/cas-ccps/dashboard-a11y.test.js` holds every count to
`tools/cas-ccps/a11y-baseline.json` (all zero) on every pull request, in
GitHub's `browser-tests` job, and
`tests/cas-ccps/cas-theme.test.js` the palette's pairs.

## Findings

Before the theme, the dashboards were close: earlier work had fixed muted
text, labels, the ARIA tab patterns and touch targets.

| # | Where | Finding | WCAG | Fixed |
|---|---|---|---|---|
| 1 | Teacher | The term filter: white on the blue header's translucent fill, 4.05:1 | 1.4.3 | The Deep Canopy masthead: 8.8:1 |
| 2 | Teacher | At 320 px a status chip ("Passed before, now revising") could not wrap and pushed the page 48 px sideways | 1.4.10 | Chips wrap on narrow screens |
| 3 | The brand package | Its contrast claims are wrong for three pairs. **Heliotrope Ochre on Warm Alabaster is 2.36:1**, not 4.5: it fails as text (4.5) and as a line or ring (3). Ochre text on its wash is 7.07 (claimed 7.9); Deep Canopy on Alabaster 14.22 (claimed 15.5) | 1.4.3, 1.4.11 | The theme uses Ochre only as a fill behind dark text (6.0:1), a wash behind Ochre text, a decorative stripe beside a text label, or on the dark masthead (6.0:1) |
| 4 | The brand package | Weathered Loam on Sunlit Parchment is 4.22:1 | 1.4.3 | Secondary text sits on white or Alabaster (5.16, 4.69), never on Parchment |

Two of the first run's results were the check's own errors, corrected before
it gates: controls inside a closed section (Tab never lands there), and
`<summary>` rows focused from script rather than the keyboard (with real Tab
presses they show the browser's ring).

After the theme: **zero** on every check, on every page and tab: 195 keyboard
stops, each with a visible focus indicator; no faint ring; no sideways
scrolling at 200% or 320 px; no axe failure.

## The brand as applied

`cas-ccps/scripts/00i_CasTheme.js`, one file both dashboards load after their
own CSS:

- **Canvas and text:** Warm Alabaster, Deep Canopy text (14.2:1); secondary
  text Weathered Loam on white or Alabaster.
- **Masthead:** Deep Canopy, the Keyhole Trellis Shield before the page title
  (decorative there; standing alone its alt text is "CAS Classroom Agency
  System"), Alabaster controls.
- **Type:** Fraunces for headings, Plus Jakarta Sans for the interface,
  JetBrains Mono for codes, from Google Fonts; the fallbacks keep the same
  layout when they are blocked.
- **Meaning, not decoration:** a human checkpoint (a submission waiting for
  the teacher, work to revise) in the Ochre wash or an Ochre fill with Deep
  Canopy text; done in the Jade wash.
- **Actions and links:** primary actions Deep Canopy with Alabaster text;
  links Jade text, underlined.
- **Focus:** a Deep Canopy ring on light surfaces, Alabaster on the masthead.

## What the package says that the theme does not use

The brand package's claims are not part of this approval: "sovereign",
"zero-server", "FERPA-scoped", "zero PII egress" and "100% client-side" are
retired claims (`cas-ccps/data/Vocabulary.json`); student text reaches Gemini
through Studio flows. Its Google Docs sidebar, five-node SCR scale and
"Request Teacher Check-In" button are features CAS does not have (the
check-in is sprint item 6.1). Its tagline waits on the operator's choice.

## Left

- **Older accents: done the same day.** Every component color in both
  dashboards' own files moved to the palette by meaning: blue actions and
  links to Deep Canopy; done to Jade; a human checkpoint (waiting for the
  teacher, a student's revision, extra credit) to Ochre; a student's turn or a
  machine's (in progress, queued, not met, checked but not passing) to a
  neutral Parchment or Weathered Loam; red kept for errors, which the brand
  has no color for. Ochre is never text and never behind white text
  (`cas-theme.test.js` fails on either, and on any old accent coming back).
  Then the rest of CAS's surfaces: My Context takes the same theme; the
  student doc's status line is Jade for passed and Ochre text for a
  revision; the agenda deck has a Deep Canopy band, Parchment panels and
  Alabaster rows. Two things stay as they were, on purpose: the agenda and
  the doc header keep Arial and the doc's font (the slide's text-fitting is
  measured in Arial, and a doc students write in keeps their font). The
  agenda's band carries the emblem as a PNG (`00j`, drawn from 00i's SVG by
  `tools/cas-ccps/build-emblem-png.js`), since Slides takes no SVG.
- **What a machine can't judge.** A pass with a screen reader (NVDA or
  VoiceOver: the order things are read, what a live region announces) and
  with text spacing raised (1.4.12) is the operator's, once, on the live
  pages.
- **Other surfaces.** The agenda deck, the lesson docs, My Context and RTP's
  web app are outside 8.1's scope; the same audit can draw them later.
