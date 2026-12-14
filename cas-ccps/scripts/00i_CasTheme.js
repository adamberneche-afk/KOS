// =============================================================================
// FILE: 00i_CasTheme.js
// INCLUDE IN: cas-ccps:teacher-dashboard, cas-ccps:student-dashboard
// TRIGGERS: none (constants read by 07's and 13's page builders).
//
// PURPOSE: The CAS brand (approved 2026-12-05: the logo, the fonts and the colors), layered over both dashboards.
//
// The page templates keep their own CSS; CAS_THEME_HTML comes after it and
// restyles the shell: the canvas and text, the Deep Canopy masthead with the
// emblem, the three type voices, the primary actions, the status chips (an
// Ochre wash for a human checkpoint, a Jade wash for done) and every focus
// ring. Only pairs that meet WCAG 2.1 AA are used, checked by
// tests/cas-ccps/cas-theme.test.js and the dashboards' audit
// (tools/cas-ccps/a11y-audit.js; meta/AUDIT_ACCESSIBILITY_2026-12.md).
// Heliotrope Ochre itself is 2.4:1 on the canvas, so it is never text or a
// line on a light surface: on light it is the wash behind Ochre text.
//
// DATA: none. Fonts load from Google Fonts; with them blocked, the fallbacks
// (Georgia, the system sans, monospace) carry the same layout.
// =============================================================================

// The palette, as the brand package names it; the theme's CSS uses these.
const CAS_BRAND = {
  deepCanopy: "#1A2621", warmAlabaster: "#F6F4EE", sunlitParchment: "#ECE8DD", heliotropeOchre: "#E08E36",
  ochreWash: "#FDF3E7", ochreText: "#7A460E", photosynthesisJade: "#2E7D5B", jadeWash: "#EAF4EF", jadeText: "#184A34",
  weatheredLoam: "#64706A", white: "#FFFFFF",
};

// The pairs the theme sets text or a line in: [foreground, background, minimum].
// 4.5 for text, 3 for a border or focus ring (WCAG 1.4.3, 1.4.11).
const CAS_BRAND_PAIRS = [
  ["deepCanopy", "warmAlabaster", 4.5], ["deepCanopy", "white", 4.5], ["weatheredLoam", "white", 4.5],
  ["weatheredLoam", "warmAlabaster", 4.5], ["warmAlabaster", "deepCanopy", 4.5], ["white", "photosynthesisJade", 4.5],
  ["jadeText", "jadeWash", 4.5], ["ochreText", "ochreWash", 4.5], ["jadeText", "white", 4.5], ["ochreText", "white", 4.5],
  ["deepCanopy", "heliotropeOchre", 4.5], ["heliotropeOchre", "deepCanopy", 3], ["warmAlabaster", "deepCanopy", 3],
  ["deepCanopy", "warmAlabaster", 3],
];

// The emblem (the inverted Keyhole Trellis Shield), for the dark masthead.
// Decorative beside the page's own title, so the masthead hides it from
// screen readers; alt text, where it stands alone: "CAS Classroom Agency System".
const CAS_EMBLEM_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 220" fill="none">' +
  '<path d="M100 16 L176 48 V112 C176 160 140 192 100 206 C60 192 24 160 24 112 V48 L100 16 Z" stroke="#F6F4EE" stroke-width="10" stroke-linejoin="round" fill="#1A2621"/>' +
  '<g stroke="#F6F4EE" stroke-width="10" stroke-linecap="round"><line x1="100" y1="16" x2="100" y2="54"/><line x1="100" y1="98" x2="100" y2="206"/>' +
  '<line x1="100" y1="166" x2="54" y2="120"/><line x1="100" y1="166" x2="146" y2="120"/></g>' +
  '<path d="M54 120 C34 120 26 106 26 92 C40 92 54 100 54 120 Z" fill="#2E7D5B" stroke="#F6F4EE" stroke-width="8" stroke-linejoin="round"/>' +
  '<path d="M146 120 C166 120 174 106 174 92 C160 92 146 100 146 120 Z" fill="#2E7D5B" stroke="#F6F4EE" stroke-width="8" stroke-linejoin="round"/>' +
  '<circle cx="100" cy="76" r="22" fill="#E08E36" stroke="#F6F4EE" stroke-width="10"/></svg>';

const CAS_THEME_HTML = [
  '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>',
  '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,600&family=JetBrains+Mono:wght@400;600&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap">',
  '<style id="cas-theme">',
  ':root{--color-deep-canopy:#1A2621;--color-warm-alabaster:#F6F4EE;--color-sunlit-parchment:#ECE8DD;--color-heliotrope-ochre:#E08E36;',
  '--color-ochre-wash:#FDF3E7;--color-ochre-text:#7A460E;--color-photosynthesis-jade:#2E7D5B;--color-jade-wash:#EAF4EF;--color-jade-text:#184A34;',
  '--color-weathered-loam:#64706A;--text-secondary:#64706A;--font-serif:"Fraunces",Georgia,serif;',
  // The neutrals the page templates use for body text, lines and washes, by
  // step (900 darkest). Text steps lean toward Deep Canopy; lines and fills
  // come from Sunlit Parchment and Warm Alabaster (the operator, 12-14).
  '--neutral-900:#1A2621;--neutral-800:#34403a;--neutral-700:#56615b;--neutral-600:#77807b;--neutral-500:#949a93;',
  '--neutral-300:#d8d2c4;--neutral-200:#e6e1d5;--neutral-100:#ECE8DD;--neutral-50:#F6F4EE;',
  '--font-sans:"Plus Jakarta Sans",-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;--font-mono:"JetBrains Mono",ui-monospace,monospace}',
  'body{background:var(--color-warm-alabaster);color:var(--color-deep-canopy);font-family:var(--font-sans)}',
  'button,input,select,textarea{font-family:inherit}',
  'h1,h2,.modal-header h2,.modal-header h3{font-family:var(--font-serif);font-weight:600;letter-spacing:0}',
  'code,kbd,.comp-id,.mono{font-family:var(--font-mono)}',
  // The masthead: Deep Canopy, the emblem before the title.
  'header,.modal-header{background:var(--color-deep-canopy)!important;color:var(--color-warm-alabaster)!important}',
  'header h1{display:flex;align-items:center;gap:10px}',
  'header h1::before{content:"";flex:0 0 22px;height:24px;background:url("data:image/svg+xml;utf8,' + encodeURIComponent(CAS_EMBLEM_SVG) + '") center/contain no-repeat}',
  'header select,#term-filter{background:rgba(255,255,255,0.15);color:#fff;border:1px solid rgba(246,244,238,0.6)}',
  'header button:not([role="menuitem"]):not(#refresh-btn){background:var(--color-warm-alabaster)!important;color:var(--color-deep-canopy)!important;border-color:var(--color-warm-alabaster)!important}',
  // Primary actions: Deep Canopy, Alabaster text.
  '#submit-btn,.act-primary,.tic-btn.tic-primary,button[data-pr-copy],.setting-savebar .st-yes{background:var(--color-deep-canopy)!important;color:var(--color-warm-alabaster)!important;border-color:var(--color-deep-canopy)!important}',
  '#submit-btn:hover,.act-primary:hover{background:#2c3d35!important}',
  '.course-tab .tab-badge,.course-tab.active .tab-badge{background:var(--color-deep-canopy)}',
  '.dash-tabs button[aria-selected="true"]{border-bottom-color:var(--color-deep-canopy);color:var(--color-deep-canopy)}',
  // Status: a human checkpoint in the Ochre wash, done in the Jade wash.
  '.badge-pending-review,.pill-NEEDS_ACTION{background:var(--color-ochre-wash);color:var(--color-ochre-text)}',
  '.badge-compliant,.badge-passed-before,.pill-DONE,.rec-chip.done,.pill-submit{background:var(--color-jade-wash);color:var(--color-jade-text)}',
  // The human checkpoint (a submission waiting for the teacher, work to revise): Heliotrope Ochre.
  '.card-pending-review .count{color:var(--color-ochre-text)}',
  '.student-row.pending-review,.card.NEEDS_ACTION{border-left-color:var(--color-heliotrope-ochre)}',
  'button[onclick^="openScoreReview"]{background:var(--color-heliotrope-ochre)!important;color:var(--color-deep-canopy)!important}',
  '.do-next{border-color:var(--color-sunlit-parchment);border-left-color:var(--color-deep-canopy)}',
  // Links: Jade text, underlined, in the page (the masthead's keep their own look).
  'a:not([role="menuitem"]):not(.skip-link):not(header a){color:var(--color-jade-text)}',
  // Focus: a Deep Canopy ring on light surfaces, Alabaster on the masthead.
  ':focus-visible{outline-color:var(--color-deep-canopy)!important}',
  'header :focus-visible,.modal-header :focus-visible{outline-color:var(--color-warm-alabaster)!important}',
  // A status chip wraps rather than pushing a narrow page sideways (1.4.10).
  '@media (max-width:600px){.badges{max-width:100%;min-width:0}.status-badge{white-space:normal;text-align:right}}',
  '</style>',
].join("\n");
