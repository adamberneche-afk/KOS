// =============================================================================
// Diagnostics.gs — see what a deployment is doing when DevTools is blocked.
//
// District policy blocks DevTools on the devices LeaderHub runs on, so a
// blank or broken page gives no console, no network panel and no error
// text to go on. These modes put that information on the page itself and
// in the Apps Script editor's Executions log. They're reached through the
// same /exec or /dev URL as the app:
//
//   checkCasServerSignIn()  (editor) whether Apps Script's own OpenID
//                      token could sign LeaderHub in to CAS server to
//                      server, with no Cloud Console OAuth client; below.
//   ?diag=1            A tiny server-checks page, no app code: who you're
//                      signed in as, whether you're the owner, how big the
//                      served app is, and two live google.script.run calls
//                      (a ping, and lhGetAllConfig, the owner-only entry
//                      point the app's settings sync uses). Also the
//                      page's own origin and whether Google's sign-in
//                      library loads there: the origin the CAS
//                      connection's OAuth client must list.
//   ?diag=probe        The full app, plus a status panel pinned to the
//                      bottom of the screen: which of the page's script
//                      blocks actually ran, every error with its block and
//                      line, and page-load milestones. A summary is also
//                      sent to lhDiagReport, which logs it to Executions.
//   ?diag=probe&parts=N  The same, but only the first N script blocks are
//                      served. Use it to bisect a block that hangs the page
//                      before anything paints, when even the panel can't
//                      appear.
//   ?diag=raw          The app page exactly as Apps Script holds it, as
//                      plain text (Ctrl+S saves it). Add &from=N&len=M for
//                      just that stretch, with positions from ?diag=1.
//
// Owner-only, like the app: ?diag=1 tells anyone else only the address
// they're signed in as, and probe mode serves nothing to them.
//
// Test changes at the /dev link without touching users:
//   node run.js --latest --head-only --only leader-hub
// =============================================================================

// The attribute build.js puts on each script block's opening tag
// (data-lh-block="leader-hub-block-1-part-2-of-15"). Every block the probe
// tracks carries one. It used to be a "//# sourceURL=" comment; HtmlService
// strips some of those, and took the closing tag with them (see build.js).
const LH_DIAG_BLOCK_ATTR = 'data-lh-block="';

// The block name in one opening tag, or null.
function lhDiagBlockName_(tag) {
  const at = tag.toLowerCase().indexOf(LH_DIAG_BLOCK_ATTR);
  if (at === -1) return null;
  const from = at + LH_DIAG_BLOCK_ATTR.length;
  const to = tag.indexOf('"', from);
  return to === -1 || to === from ? null : tag.slice(from, to);
}

// ?diag=raw's text: the whole page, or html.slice(from, from + len) when
// from is given. Non-numeric values are ignored rather than guessed at.
function lhDiagRawSlice_(html, from, len) {
  const num = function (v) { return /^\d+$/.test(String(v || '').trim()) ? parseInt(v, 10) : null; };
  const start = num(from);
  if (start === null) return html;
  const size = num(len);
  return html.slice(start, size === null ? html.length : start + size);
}

// Called from doGet() whenever ?diag is present.
function lhDiagnosticResponse_(e) {
  const mode = String((e && e.parameter && e.parameter.diag) || '');
  const cfg = getConfig_();
  const owner = _isAuthorizedOwner_(cfg);

  if (mode === 'raw') {
    if (!owner) return _lhDiagNotOwner_();
    const html = HtmlService.createHtmlOutputFromFile('student-leader-hub').getContent();
    return ContentService.createTextOutput(lhDiagRawSlice_(html, e.parameter.from, e.parameter.len))
      .setMimeType(ContentService.MimeType.TEXT);
  }
  if (mode === 'probe') {
    if (!owner) return _lhDiagNotOwner_();
    const raw = String((e.parameter && e.parameter.parts) || '').trim();
    const parts = /^\d+$/.test(raw) ? parseInt(raw, 10) : null;
    const html = HtmlService.createHtmlOutputFromFile('student-leader-hub').getContent();
    // The app only starts with the server's data in the page (Phase 5's
    // retired-file guard, src/00), so the probe gets it too.
    let boot;
    try { boot = lhBootData_(); } catch (err) { boot = { ok: false, error: String((err && err.message) || err) }; }
    return HtmlService.createHtmlOutput(lhInjectBootData_(lhDiagInstrument_(html, parts), boot))
      .setTitle('LeaderHub — diagnostic')
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  }
  return HtmlService.createHtmlOutput(_lhDiagServerPage_(cfg, owner))
    .setTitle('LeaderHub — diagnostic');
}

function _lhDiagNotOwner_() {
  const viewer = Session.getActiveUser().getEmail();
  return HtmlService.createHtmlOutput(
    '<p>Not authorized for this diagnostic. You are signed in as <b>' +
    _lhDiagEsc_(viewer || '(no address visible to this script)') +
    '</b>, which is not this deployment\'s OWNER_EMAIL.</p>'
  ).setTitle('LeaderHub — diagnostic');
}

// Finds every <script> element the way a browser's tokenizer does: HTML
// comments are skipped, and inside a script element nothing but its own
// closing tag counts. A plain search would trip on "<script" text inside
// a comment in the head, or inside a JavaScript string (a print template
// in block 1 builds a whole page as a string). Returns
// [{ start, end, name }] where name is the block's data-lh-block, or null.
function lhDiagScriptElements_(html) {
  const out = [];
  const lower = html.toLowerCase();
  let pos = 0;
  while (pos < html.length) {
    const comment = lower.indexOf('<!--', pos);
    const script = lower.indexOf('<script', pos);
    if (script === -1) break;
    if (comment !== -1 && comment < script) {
      const close = lower.indexOf('-->', comment + 4);
      if (close === -1) break;
      pos = close + 3;
      continue;
    }
    const tagEnd = html.indexOf('>', script);
    const closeTag = lower.indexOf('</script', tagEnd + 1);
    if (tagEnd === -1 || closeTag === -1) break;
    const end = html.indexOf('>', closeTag) + 1;
    out.push({ start: script, end: end, name: lhDiagBlockName_(html.slice(script, tagEnd + 1)) });
    pos = end;
  }
  return out;
}

// The app's HTML with the probe added: a bootstrap at the top of <head>
// (so it runs before any app script), a marker after every named block,
// and, when `parts` is a number, every named block after the first
// `parts` replaced by a comment. Unnamed scripts (the Google sign-in
// loader) are left alone. Throws rather than serve a page it can't
// instrument correctly.
function lhDiagInstrument_(html, parts) {
  const blocks = lhDiagScriptElements_(html).filter(function (b) { return b.name; });
  const nameCount = lhDiagCountNames_(html);
  if (blocks.length === 0 || blocks.length !== nameCount) {
    throw new Error('Diagnostic probe: found ' + blocks.length + ' named script blocks but ' +
      nameCount + ' block names in the raw text. The page layout changed; the probe needs updating.');
  }
  const keep = parts === null || parts === undefined ? blocks.length : Math.max(0, parts);

  let out = '';
  let pos = 0;
  blocks.forEach(function (b, i) {
    out += html.slice(pos, b.start);
    if (i < keep) {
      out += html.slice(b.start, b.end) +
        '<script>window.__lhDiagRan && window.__lhDiagRan(' + lhDiagJsLiteral_(b.name) + ')</script>';
    } else {
      out += '<!-- lh-diag: ' + b.name + ' not served (parts=' + keep + ') -->';
    }
    pos = b.end;
  });
  out += html.slice(pos);

  const expected = blocks.slice(0, keep).map(function (b) { return b.name; });
  const boot = '<script>' + _lhDiagBootstrapJs_(expected, blocks.length, parts) + '</script>';
  const headStart = out.toLowerCase().indexOf('<head');
  const headEnd = headStart === -1 ? -1 : out.indexOf('>', headStart);
  if (headEnd === -1) throw new Error('Diagnostic probe: the page has no <head> tag.');
  const at = headEnd + 1;
  return out.slice(0, at) + boot + out.slice(at);
}

// A value as a JavaScript literal that is safe inside an inline <script>.
// JSON.stringify alone leaves <, >, / and the U+2028/U+2029 line
// separators as they are, so a value containing "</script>" would end the
// script element early. Block names can't contain "<" today (the marker
// pattern stops at it), but the probe shouldn't depend on that.
function lhDiagJsLiteral_(value) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/\//g, '\\u002f')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

// How many data-lh-block names the raw text has, by plain string search
// rather than a tag-matching regex. lhDiagInstrument_ checks this against
// what the tokenizer found, so a name it can't place (inside a comment, or
// in a tag that no longer opens a script) stops the probe.
function lhDiagCountNames_(html) {
  const lower = html.toLowerCase();
  let count = 0;
  let pos = lower.indexOf(LH_DIAG_BLOCK_ATTR);
  while (pos !== -1) {
    count++;
    pos = lower.indexOf(LH_DIAG_BLOCK_ATTR, pos + LH_DIAG_BLOCK_ATTR.length);
  }
  return count;
}

// Browser-side probe. Plain ES5 and self-contained, so it runs even if the
// app's own code is what's broken. Uses addEventListener rather than
// window.onerror, which the app's error handler replaces. The panel is
// attached to <html> straight away and moved into <body> once there is one.
function _lhDiagBootstrapJs_(expected, total, parts) {
  const cfg = lhDiagJsLiteral_({ expected: expected, total: total, parts: parts });
  return '(' + function (CFG) {
    var t0 = Date.now();
    var st = { expected: CFG.expected, total: CFG.total, parts: CFG.parts, ran: [], errors: [], events: [],
      ua: navigator.userAgent };
    window.__lhDiag = st;
    function ms() { return (Date.now() - t0) + 'ms'; }
    var panel = document.createElement('div');
    panel.id = 'lh-diag-panel';
    panel.setAttribute('style', 'position:fixed;left:0;right:0;bottom:0;z-index:2147483647;' +
      'max-height:45vh;overflow:auto;background:#111;color:#eee;font:12px/1.45 monospace;' +
      'padding:8px 10px;border-top:3px solid #f5a623;white-space:pre-wrap;');
    function attach() {
      var root = document.body || document.documentElement;
      if (panel.parentNode !== root) root.appendChild(panel);
    }
    function ranNames() { return st.ran.map(function (r) { return r.name; }); }
    function render() {
      var names = ranNames();
      var missing = st.expected.filter(function (n) { return names.indexOf(n) === -1; });
      var lines = ['LeaderHub diagnostic -- ' + (st.parts === null ? 'all ' + st.total + ' blocks served'
        : 'first ' + st.expected.length + ' of ' + st.total + ' blocks served')];
      lines.push('Blocks ran: ' + names.length + ' of ' + st.expected.length +
        (missing.length ? '   NOT RUN: ' + missing.join(', ') : '   (all)'));
      lines.push('Errors: ' + st.errors.length);
      st.errors.forEach(function (e) { lines.push('  ! ' + e); });
      if (st.events.length) lines.push('Events: ' + st.events.join(' | '));
      panel.textContent = lines.join('\n');
    }
    window.__lhDiagRan = function (name) { st.ran.push({ name: name, at: ms() }); render(); attach(); };
    window.addEventListener('error', function (ev) {
      var t = ev.target;
      var what = (t && t !== window && (t.src || t.href))
        ? 'failed to load ' + (t.src || t.href)
        : (ev.message || 'error') + ' @ ' + (ev.filename || '?') + ':' + (ev.lineno || '?') + ':' + (ev.colno || '?');
      st.errors.push(what + ' (' + ms() + ')');
      render(); attach();
    }, true);
    window.addEventListener('unhandledrejection', function (ev) {
      var r = ev.reason;
      st.errors.push('unhandled promise rejection: ' + ((r && r.message) || r) + ' (' + ms() + ')');
      render(); attach();
    });
    function report(label) {
      try {
        if (!(window.google && google.script && google.script.run)) {
          st.events.push(label + ': google.script.run unavailable'); render(); return;
        }
        var summary = { label: label, at: ms(), parts: st.parts, total: st.total,
          ran: ranNames(), missing: st.expected.filter(function (n) { return ranNames().indexOf(n) === -1; }),
          errors: st.errors, events: st.events, ua: st.ua };
        google.script.run
          .withSuccessHandler(function () { st.events.push(label + ' logged to Executions'); render(); })
          .withFailureHandler(function (e) { st.events.push(label + ' log failed: ' + ((e && e.message) || e)); render(); })
          .lhDiagReport(JSON.stringify(summary));
      } catch (e) {
        st.events.push(label + ' log threw: ' + e.message); render();
      }
    }
    document.addEventListener('DOMContentLoaded', function () {
      st.events.push('DOMContentLoaded ' + ms()); render(); attach();
    });
    window.addEventListener('load', function () {
      st.events.push('load ' + ms()); render(); attach();
      window.setTimeout(function () { report('after load'); }, 3000);
    });
    window.setTimeout(function () { report('20s snapshot'); }, 20000);
    render(); attach();
  }.toString() + ')(' + cfg + ');';
}

// The ?diag=1 page: server-side facts, plus two live calls from the
// browser. Everything past the signed-in address is owner-only.
function _lhDiagServerPage_(cfg, owner) {
  const viewer = Session.getActiveUser().getEmail();
  let scriptTable = '';
  const rows = [
    ['Time (server)', new Date().toISOString()],
    ['Signed in as', viewer || '(no address visible to this script)'],
    ['OWNER_EMAIL set', cfg.ownerEmail ? 'yes' : 'NO -- set it in Project Settings > Script Properties'],
    ['You are the owner', owner ? 'yes' : 'no'],
  ];
  if (owner) {
    try {
      const html = HtmlService.createHtmlOutputFromFile('student-leader-hub').getContent();
      const all = lhDiagScriptElements_(html);
      const blocks = all.filter(function (b) { return b.name; });
      const sizes = blocks.map(function (b) { return b.end - b.start; });
      rows.push(['App page size', html.length + ' characters']);
      rows.push(['Named script blocks', blocks.length + ' (largest ' + Math.max.apply(null, sizes) + ' characters)']);
      rows.push(['All script elements', String(all.length)]);
      rows.push(['Block names in raw text', String(lhDiagCountNames_(html))]);
      rows.push(['sourceURL comments in raw text', String(html.split('//# sourceURL=').length - 1) +
        ' (the build writes none; see build.js)']);
      scriptTable = _lhDiagScriptTable_(html, all);
    } catch (err) {
      rows.push(['App page', 'could not be read: ' + err.message]);
    }
    rows.push(['Deploy marker', typeof LH_DEPLOY_VERSION_SHA === 'string' ? LH_DEPLOY_VERSION_SHA.slice(0, 7) : '(none)']);
  }
  const table = rows.map(function (r) {
    return '<tr><th>' + _lhDiagEsc_(r[0]) + '</th><td>' + _lhDiagEsc_(r[1]) + '</td></tr>';
  }).join('');

  const browser = owner ? (
    '<h2>From this browser</h2><table>' +
    '<tr><th>JavaScript runs</th><td id="js">NO -- scripts are blocked or failed to load</td></tr>' +
    '<tr><th>google.script.run</th><td id="gsr">not checked</td></tr>' +
    '<tr><th>Public server call (lhDiagPing)</th><td id="pub">waiting</td></tr>' +
    '<tr><th>Settings sync call (lhGetAllConfig)</th><td id="priv">waiting</td></tr>' +
    '<tr><th>Page origin</th><td id="origin">not checked</td></tr>' +
    '<tr><th>Google sign-in library</th><td id="gsi">waiting</td></tr>' +
    '</table>' +
    '<p>Page origin is what the CAS connection\'s OAuth client needs under Authorized ' +
    'JavaScript origins (cas-ccps/docs/LEADERHUB_CONNECTION_SETUP.md): Apps Script serves this ' +
    'page, like the app, from its own googleusercontent.com address, not script.google.com.</p>' +
    '<p>The app loads and saves settings, data and SCR scores through owner-only public ' +
    'functions (Code.gs). If this call fails while the ping works, none of that is ' +
    'reaching the server.</p>' +
    scriptTable +
    '<p>Probe the full app: add <code>?diag=probe</code> to this URL (or ' +
    '<code>?diag=probe&amp;parts=8</code> to serve only the first 8 blocks). The page text as ' +
    'Apps Script holds it: <code>?diag=raw</code>, or one stretch with ' +
    '<code>?diag=raw&amp;from=N&amp;len=400</code>.</p>' +
    '<script>(function(){' +
    'function set(id,t){document.getElementById(id).textContent=t;}' +
    'set("js","yes");' +
    'set("origin",location.origin);' +
    'var g=document.createElement("script");g.src="https://accounts.google.com/gsi/client";g.async=true;' +
    'g.onload=function(){set("gsi",(window.google&&google.accounts&&google.accounts.id)?' +
    '"loaded (google.accounts.id available)":"loaded, but google.accounts.id is missing");};' +
    'g.onerror=function(){set("gsi","FAILED to load accounts.google.com/gsi/client");};' +
    'document.head.appendChild(g);' +
    'if(!(window.google&&google.script&&google.script.run)){set("gsr","NOT available");return;}' +
    'set("gsr","available");' +
    'google.script.run.withSuccessHandler(function(r){set("pub","OK -- "+JSON.stringify(r));})' +
    '.withFailureHandler(function(e){set("pub","FAILED -- "+((e&&e.message)||e));}).lhDiagPing();' +
    'var priv=google.script.run.withSuccessHandler(function(){set("priv","OK -- settings sync reaches the server");})' +
    '.withFailureHandler(function(e){set("priv","FAILED -- "+((e&&e.message)||e));});' +
    'if(typeof priv.lhGetAllConfig!=="function"){set("priv","FAILED -- google.script.run has no lhGetAllConfig ' +
    '(this deployment predates the public entry points)");return;}' +
    'priv.lhGetAllConfig();' +
    '})();</script>'
  ) : '';

  return '<!doctype html><html><head><meta charset="utf-8"><style>' +
    'body{font:14px/1.5 system-ui,sans-serif;margin:24px;color:#222}' +
    'th{text-align:left;padding:4px 14px 4px 0;vertical-align:top;white-space:nowrap}' +
    'td{padding:4px 0;font-family:monospace}h1{font-size:20px}h2{font-size:16px;margin-top:22px}' +
    'table.blocks td,table.blocks th{padding:2px 8px;font-size:11px;border-bottom:1px solid #ddd;word-break:break-all}' +
    '</style></head><body><h1>LeaderHub diagnostic</h1><table>' + table + '</table>' +
    browser + '</body></html>';
}

// Every script element in the page as Apps Script serves it: position,
// size, name, and how it starts and ends. Compare against the repo's built
// student-leader-hub.html, where no named block is over ~70,000
// characters. If what's served differs, the difference is on Google's side
// of the push, not in the build.
function _lhDiagScriptTable_(html, all) {
  const rows = all.map(function (b, i) {
    const el = html.slice(b.start, b.end);
    const flat = function (t) { return t.replace(/\s+/g, ' '); };
    return '<tr><td>' + (i + 1) + '</td><td>' + b.start + '</td><td>' + (b.end - b.start) + '</td><td>' +
      _lhDiagEsc_(b.name || '(unnamed)') + '</td><td>' + _lhDiagEsc_(flat(el.slice(0, 70))) + '</td><td>' +
      _lhDiagEsc_(flat(el.slice(-70))) + '</td></tr>';
  }).join('');
  return '<h2>Script elements as served</h2><table class="blocks"><tr><th>#</th><th>starts at</th>' +
    '<th>size</th><th>name</th><th>begins</th><th>ends</th></tr>' + rows + '</table>';
}

// ── Server-side sign-in check for the CAS connection (2026-10-23) ────────
//
// The CAS connection signs in from the browser with Google Identity
// Services, which needs an OAuth client registered in Cloud Console, and
// GCP access is off for ccpsnet.net (tools/gas-lint/gcp-map.json,
// google-oauth-client). Since 2026-10-22 LeaderHub runs on the server, so it
// could call CAS server to server with Apps Script's own OpenID token
// instead (ScriptApp.getIdentityToken(), which needs the openid scope): no
// client to register and no page origin. Whether that token exists on this
// account is unknown; this answers it. Run from the editor; owner-only,
// changes nothing, and never logs the token itself.
//
//   1. Gets the token. Empty means the openid scope isn't granted yet.
//   2. Reads its claims: aud is the value CAS's LEADER_HUB_OAUTH_CLIENT_ID
//      would have to hold; email has to equal CAS's TEACHER_EMAIL.
//   3. Has Google verify it at tokeninfo, the same check CAS's
//      _verifyLeaderHubToken_ (07) makes.
//   4. If lh_cas_ccps_api_url is set, sends CAS one read-only
//      getPacingGuide with it and reports the answer (counts only).
function checkCasServerSignIn() { return runRecorded_("checkCasServerSignIn", checkCasServerSignInRecorded_, this, arguments); }
function checkCasServerSignInRecorded_() {
  _lhRequireOwner_();
  const out = { token: false, claims: null, verified: null, cas: null };
  const say = function (line) { console.log('[CasSignIn] ' + line); };

  let token = '';
  try { token = ScriptApp.getIdentityToken() || ''; } catch (e) {
    say('ScriptApp.getIdentityToken() threw: ' + e.message);
  }
  if (!token) {
    say('No identity token. appsscript.json needs the "openid" scope, and the owner has to approve it once ' +
      '(run this from the editor and accept the prompt). If the scope is approved and this is still empty, the ' +
      'account does not issue Apps Script identity tokens, and the server-to-server route is closed.');
    return out;
  }
  out.token = true;

  try {
    const body = token.split('.')[1] || '';
    const padded = body + '===='.slice((body.length + 3) % 4);
    const c = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(padded)).getDataAsString());
    out.claims = { aud: String(c.aud || ''), iss: String(c.iss || ''), email: String(c.email || ''),
      emailVerified: c.email_verified === true || String(c.email_verified) === 'true',
      minutesLeft: c.exp ? Math.round((Number(c.exp) * 1000 - Date.now()) / 60000) : null };
    say('Token claims: aud=' + out.claims.aud + ', iss=' + out.claims.iss + ', email=' + out.claims.email +
      ', email_verified=' + out.claims.emailVerified + ', expires in ' + out.claims.minutesLeft + ' min.');
  } catch (e) {
    say('The token could not be read: ' + e.message);
  }

  try {
    const resp = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(token),
      { muteHttpExceptions: true });
    const code = resp.getResponseCode();
    const info = code === 200 ? JSON.parse(resp.getContentText()) : {};
    out.verified = { code: code, aud: String(info.aud || ''), email: String(info.email || '') };
    say(code === 200
      ? 'Google verified it (tokeninfo 200): aud=' + out.verified.aud + ', email=' + out.verified.email + '.'
      : 'Google did not verify it (tokeninfo HTTP ' + code + ').');
  } catch (e) {
    say('tokeninfo call failed: ' + e.message);
  }

  const url = String(lhGetConfig_('lh_cas_ccps_api_url') || '');
  if (!url) {
    say('No CAS API URL in Settings (lh_cas_ccps_api_url), so CAS was not called.');
  } else {
    try {
      const resp = UrlFetchApp.fetch(url, { method: 'post', contentType: 'text/plain;charset=utf-8',
        payload: JSON.stringify({ idToken: token, action: 'getPacingGuide' }), muteHttpExceptions: true });
      const code = resp.getResponseCode();
      let r = {};
      try { r = JSON.parse(resp.getContentText()); } catch (_) { r = {}; }
      const units = Array.isArray(r.units) ? r.units.length : (r.data && Array.isArray(r.data.units) ? r.data.units.length : null);
      out.cas = { code: code, success: r.success === true, message: String(r.message || '').slice(0, 200), units: units };
      say('CAS answered HTTP ' + code + ': ' + (r.success === true
        ? 'success' + (units != null ? ', ' + units + ' pacing unit(s)' : '')
        : 'refused: ' + (out.cas.message || '(no message; not JSON)')) + '.');
    } catch (e) {
      say('The call to CAS failed: ' + e.message);
    }
  }

  if (out.verified && out.verified.code === 200) {
    say('For CAS to accept this token: on the teacher-dashboard project, set LEADER_HUB_OAUTH_CLIENT_ID to ' +
      out.verified.aud + ', and TEACHER_EMAIL must be ' + out.verified.email + '. No Cloud Console client is needed.');
  }
  return out;
}

function _lhDiagEsc_(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// ── Callable from the browser (no trailing underscore: google.script.run
// cannot call private functions) ─────────────────────────────────────────

// Round-trip check for ?diag=1. Returns only the caller's own address.
function lhDiagPing() {
  return { ok: true, server_time: new Date().toISOString(), you: Session.getActiveUser().getEmail() || '' };
}

// Probe mode's summary, logged so it shows in the editor's Executions view
// (open the lhDiagReport run). Capped so a flood of errors can't make a
// huge log entry. Returns nothing sensitive.
function lhDiagReport(summaryJson) {
  const text = String(summaryJson || '').slice(0, 20000);
  console.log('[LH-DIAG] ' + text);
  return true;
}
