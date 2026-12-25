// =============================================================================
// FILE: 98b_UpdateNotice.js
// INCLUDE IN: cas-ccps:teacher-dashboard
// TRIGGERS: none; the page (07) draws it.
//
// PURPOSE: The strip at the top of the Teacher Dashboard that says an update to KOS is ready, and what to double-click.
//
// It compares two release numbers: the one this dashboard was built from
// (KOS_RELEASE, which run.js builds in) and the newest, which the Ledger's
// nightly check passes on in _CONFIG (KOS_UPDATE, 98). So it goes by itself
// the moment the updated dashboard is live. Only a teacher's install has a
// KOS_RELEASE: without one it draws nothing.
//
// DATA BOUNDARY: two numbers and a sentence; no student data.
// =============================================================================

function updateNoticeHtml_() {
  let here = 0, ready = null;
  try {
    const values = _resolveConfigValues_().values;
    here = Number(values.KOS_RELEASE) || 0;
    ready = JSON.parse(values.KOS_UPDATE || "null");
  } catch (e) { ready = null; }
  if (!here || !ready || !(Number(ready.n) > here)) return "";
  const note = String(ready.note || "").trim();
  return '<section id="kos-update" aria-labelledby="kos-update-h" style="padding:12px 24px;background:#EDF4F0;' +
    'border-bottom:1px solid #184A34;font-size:13px;line-height:1.45;color:#1A2621">' +
    '<h2 id="kos-update-h" style="font:inherit;font-weight:600;margin:0">An update to KOS is ready</h2>' +
    '<p style="margin:4px 0 0">' + (note ? _casHtml_(note) + " " : "") +
    "When no class is using KOS, go to the laptop you set it up on, open the KOS folder and double-click <strong>Update KOS</strong>.</p></section>";
}
