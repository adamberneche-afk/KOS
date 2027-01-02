// =============================================================================
// FILE: 60f_FamilyMailText.js
// BOUND TO: Family Mail Sentinel (cas-ccps:family-sentinel)
// TRIGGERS: none.
//
// PURPOSE: A Gmail message as the text the sentinel reads: its body however the sender's app built it, the part that is new to the teacher, and the names in forwarded headers.
//
// 60's scan reads every message through _fmsBodyText_, so a format this file
// gets wrong is a message no check sees. When unsure it keeps more text.
//
// DATA: works in memory. Nothing is stored or logged here.
// =============================================================================

// ── The body ────────────────────────────────────────────────────────────────

const FMS_WORDS_RE = /[\p{L}\p{N}]/u;

// Gmail's MIME tree → text. Of a message's alternatives, the first with any
// words (plain text comes first); every other part, joined: a photo in the
// middle splits a body in two. An attached message is read as a forward, but
// not in a delivery report, where it is the teacher's own. Attached text files
// are read when the message has no plain text of its own (some phones send
// their words as one).
function _fmsBodyText_(payload) {
  const text = _fmsPartText_(payload);
  const plain = _fmsPlainParts_(payload);
  const words = function (p) { return _fmsEntities_(_fmsDecode_(p.body && p.body.data)); };
  if (plain.some(function (p) { return !p.filename && FMS_WORDS_RE.test(words(p)); })) return text;
  return [text].concat(plain.filter(function (p) { return p.filename; }).map(words))
    .filter(function (t) { return t.trim(); }).join("\n") || text;
}

// The message's own text/plain parts, not those of a message attached to it.
function _fmsPlainParts_(part) {
  if (!part || /^message\//i.test(part.mimeType || "")) return [];
  if (/^text\/plain$/i.test(part.mimeType || "")) return [part];
  return (part.parts || []).reduce(function (all, p) { return all.concat(_fmsPlainParts_(p)); }, []);
}

function _fmsPartText_(part) {
  if (!part) return "";
  const type = String(part.mimeType || "").toLowerCase();
  const attachedMessage = type === "message/rfc822";
  if (part.filename && !attachedMessage) return "";
  const data = part.body && part.body.data;
  if (type === "text/plain") return _fmsEntities_(_fmsDecode_(data));
  if (type === "text/html") return _fmsHtmlText_(_fmsDecode_(data));
  const texts = (part.parts || []).filter(function (p) {
    return type !== "multipart/report" || !/^message\//i.test(p.mimeType || "");
  }).map(_fmsPartText_);
  if (type === "multipart/alternative") {
    return texts.filter(function (t) { return FMS_WORDS_RE.test(t); })[0] || texts[0] || "";
  }
  const text = texts.filter(function (t) { return t.trim(); }).join("\n");
  return attachedMessage && text ? [FMS_FORWARD_LINE].concat(_fmsAttachedHeaders_(part), text).join("\n") : text;
}

// An attached message's own From, To, Cc and Subject, as a forward shows
// them: its subject is read, and the people it names are redacted.
function _fmsAttachedHeaders_(part) {
  const lines = [];
  (((part.parts || [])[0] || {}).headers || []).concat(part.headers || []).forEach(function (h) {
    const m = /^(from|to|cc|subject)$/i.exec(h.name || "");
    if (m) lines.push(m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase() + ": " + String(h.value || "").replace(/\s+/g, " "));
  });
  return lines.sort(function (a, b) { return /^From/.test(b) - /^From/.test(a); });
}

// A body part's data, as text. In Apps Script the advanced Gmail service
// usually hands back the bytes already decoded (a byte array), not the
// API's base64url string; decoding that again throws "Could not decode
// string". Both shapes are handled, a string gets its "=" padding back
// first, and anything undecodable comes back "" so one odd message can't
// stop a scan.
function _fmsDecode_(data) {
  if (data === null || data === undefined || data === "") return "";
  try {
    if (typeof data !== "string") return Utilities.newBlob(data).getDataAsString("UTF-8");
    const padded = data + "===".slice(0, (4 - data.length % 4) % 4);
    return Utilities.newBlob(Utilities.base64DecodeWebSafe(padded)).getDataAsString("UTF-8");
  } catch (e) {
    return "";
  }
}

// Tags that sit inside a word or a line: dropped without a space, as a
// browser shows them ("cut<b>ting</b>"). Any other tag starts a new line.
const FMS_INLINE_TAG_RE = /^<\/?(?:a|abbr|b|big|code|del|em|font|i|ins|mark|s|small|span|strong|sub|sup|u|wbr)\b/i;
const FMS_UNSHOWN_TAG_RE = /^<(style|script|title)\b/i;

// HTML → the text a person sees. A style block or comment that never closes
// is not skipped: it would take the rest of the message with it.
function _fmsHtmlText_(html) {
  const text = String(html || ""), lower = text.toLowerCase();
  const missing = {}; // endings already looked for and not there
  const find = function (what, from) {
    if (missing[what]) return -1;
    const at = lower.indexOf(what, from);
    if (at === -1) missing[what] = true;
    return at;
  };
  let out = "", i = 0;
  while (i < text.length) {
    const open = text.indexOf("<", i);
    const close = open === -1 ? -1 : find(">", open);
    if (close === -1) { out += text.slice(i).replace(/\s+/g, " "); break; }
    out += text.slice(i, open).replace(/\s+/g, " ");
    const tag = text.slice(open, Math.min(close + 1, open + 40));
    const hidden = FMS_UNSHOWN_TAG_RE.exec(tag);
    const end = tag.indexOf("<!--") === 0 ? find("-->", open + 2) : hidden ? find("</" + hidden[1].toLowerCase(), close) : -1;
    if (!FMS_INLINE_TAG_RE.test(tag)) out += "\n";
    i = end === -1 ? close + 1 : hidden ? end : end + 3;
  }
  return _fmsEntities_(out).replace(/[ \t\u00A0]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

const FMS_ENTITIES = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", lsquo: "\u2018", rsquo: "\u2019",
  ldquo: "\u201C", rdquo: "\u201D", ndash: "\u2013", mdash: "\u2014", hellip: "\u2026", shy: "", zwj: "", zwnj: "" };
const FMS_ENTITY_MARKS = { acute: "\u0301", grave: "\u0300", circ: "\u0302", uml: "\u0308", tilde: "\u0303", cedil: "\u0327", ring: "\u030A" };
// 128-159 are read as Windows does, as a browser reads them (Word writes them).
const FMS_ENTITY_WINDOWS = { 133: 0x2026, 145: 0x2018, 146: 0x2019, 147: 0x201C, 148: 0x201D, 150: 0x2013, 151: 0x2014 };

// "doesn&#39;t", "doesn&rsquo;t" → "doesn't"; "ma&ntilde;ana" → "mañana".
function _fmsEntities_(text) {
  return String(text || "").replace(/&#x([0-9a-f]{1,6});?|&#(\d{1,7});?|&([a-z]+);/gi, function (all, hex, dec, name) {
    if (name) {
      const known = name.toLowerCase();
      if (Object.prototype.hasOwnProperty.call(FMS_ENTITIES, known)) return FMS_ENTITIES[known];
      const accented = /^([a-z])(acute|grave|circ|uml|tilde|cedil|ring)$/i.exec(name);
      return accented ? (accented[1] + FMS_ENTITY_MARKS[accented[2].toLowerCase()]).normalize("NFC") : all;
    }
    const code = hex ? parseInt(hex, 16) : Number(dec);
    if (code > 0x10FFFF) return " ";
    return String.fromCodePoint(FMS_ENTITY_WINDOWS[code] || code);
  });
}

// ── What is new to the teacher ──────────────────────────────────────────────

const FMS_FORWARD_LINE = "---------- Forwarded message ----------";
const FMS_FORWARD_RE = /^[ \t]*(?:-{2,}[ \t]*(?:forwarded message|mensaje reenviado)|begin forwarded message)/im;

// Whether the older messages under this one are new to the teacher: it is a
// forward, or the first of its thread in this mailbox (someone added the
// teacher to an exchange). Gmail names a thread by its first message's ID.
function _fmsHistoryIsNew_(msg) {
  return msg.id === msg.threadId || /^\s*(?:fwd?|rv)\s*:/i.test(msg.subject || "") || FMS_FORWARD_RE.test(msg.body || "");
}

// The text a check should read: the whole message when the history under it
// is new to the teacher, else only what the sender added.
function _fmsNewText_(msg) {
  if (!_fmsHistoryIsNew_(msg)) return _fmsStripQuoted_(msg.body);
  return String(msg.body || "").replace(/\r\n/g, "\n").replace(/^[ \t]*(?:>[ \t]?)+/gm, "").trim();
}

// Drops the quoted history under a reply, so an old message isn't re-read.
function _fmsStripQuoted_(body) {
  const lines = String(body || "").replace(/\r\n/g, "\n").split("\n");
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*>/.test(lines[i])) continue;
    if (_fmsAttribution_(lines, i) || /^-{2,}\s*Original Message/i.test(lines[i]) || out.length && _fmsHeaderBlock_(lines, i)) break;
    out.push(lines[i]);
  }
  return out.join("\n").trim();
}

// The line a mail app puts above what it quotes, "On Mon, Dec 7, 2026 at
// 3:04 PM Pat Lee <pat@...> wrote:", as one string, or "". Apps wrap it onto
// two or three lines; it needs a time, a year or an address, so "On Monday
// her friend wrote:" is the sender's own sentence.
function _fmsAttribution_(lines, i) {
  let text = "";
  for (let n = 1; n <= 3 && i + n <= lines.length; n++) {
    text = (text + " " + _fmsPlainLine_(lines[i + n - 1])).trim();
    if (!/^(?:On|El) /.test(text) || text.length > 400) return "";
    if (!/(?:wrote|escribi\u00F3|escribio) ?:\*{0,2}$/i.test(text)) continue;
    const time = /\d:\d\d/.test(text), year = /\b\d{4}\b/.test(text);
    return /@/.test(text) || (n === 1 ? time || year || /\d\/\d/.test(text) : time && year) ? text : "";
  }
  return "";
}

// Outlook's way: "From:" with "Sent:", "To:" or the like just under it. A
// "From: Pat Lee" on its own is part of the message (a web form's notice).
function _fmsHeaderBlock_(lines, i) {
  return /^From: .+/.test(lines[i]) && lines.slice(i + 1, i + 5).some(function (l) { return /^(?:Sent|Date|To|Cc|Subject): /.test(l); });
}

// A line without the marks quoting and bold put before it, one space between
// words (so no pattern after it has a run of spaces to try over and over).
function _fmsPlainLine_(line) {
  return String(line || "").replace(/^[\s>*]+/, "").replace(/\s+/g, " ").trim();
}

// ── Names in forwarded headers ──────────────────────────────────────────────

// Words of an office's or a group's mailbox name, or of a date, never
// redacted as a name.
const FMS_MAILBOX_WORDS = ["admin", "am", "assistant", "at", "attendance", "class", "counseling", "counselor", "daylight", "department", "desk",
  "eastern", "edt", "est", "for", "from", "front", "gmt", "group", "guidance", "he", "help", "high", "home", "message", "nurse", "office", "on",
  "parent", "parents", "pm", "principal", "reply", "school", "sent", "services", "she", "social", "staff", "standard", "student", "students",
  "support", "teacher", "teachers", "team", "the", "they", "time", "to", "utc", "worker"];

// The people a forwarded message's headers name (its sender, who it went to,
// "Pat Lee <pat@...>", "... Pat Lee wrote:"), as name words for the redactor:
// they are not on the roster and not this message's sender.
function _fmsHeaderNames_(body) {
  const names = {};
  const take = function (text) {
    _fmsNameTokens_(String(text).replace(/\S+@\S+/g, " ")).forEach(function (w) {
      if (_fmsIsNameWord_(w) && FMS_MAILBOX_WORDS.indexOf(w) === -1) names[w] = true;
    });
  };
  const text = String(body || "").replace(/\r\n/g, "\n");
  const lines = text.split("\n");
  let header = 0; // lines left in this header block, which starts at "From:"
  let goesOn = false; // a list of people that ends in a comma goes on below
  lines.forEach(function (raw, i) {
    const line = _fmsPlainLine_(raw);
    const m = /^(from|de|to|para|cc|bcc)\*? ?:\*? ?(.*)$/i.exec(line);
    const other = /^[a-z]{2,10}\*? ?:/i.test(line);
    if (m && /^(?:from|de)$/i.test(m[1])) header = 8;
    if (m && header > 0) take(m[2]);
    else if (goesOn && !other && line.split(/[,;]/).every(function (p) { return p.trim().split(" ").length <= 3; })) take(line); // people, not a sentence
    goesOn = header > 0 && (!!m || goesOn && !other) && /[,;]$/.test(line);
    header--;
    // "..., Pat Lee wrote:", with or without the quote on the same line: the
    // name is what follows the date's last digit.
    const at = line.search(/ (?:wrote|escribi\u00F3|escribio) ?:/i);
    const before = at === -1 ? "" : line.slice(Math.max(0, at - 300), at);
    const said = /\d:\d\d/.test(before) && /@|\b\d{4}\b/.test(before) ? before : _fmsAttribution_(lines, i);
    if (said) take(said.replace(/<[^<>]*>|\([^()]*\)|\S+@\S+|(?:wrote|escribi\S+) ?:\*{0,2}$/gi, " ").split(/\d/).pop().slice(-80));
  });
  // The words just before an address in brackets.
  const bits = text.split("<");
  for (let i = 1; i < bits.length; i++) {
    if (!/^[\s>]*(?:mailto:)?[^\s<>]+@[^\s<>]+>/i.test(bits[i])) continue;
    take(bits[i - 1].slice(-60).split(/[\n:;>\d]/).pop().trim().split(/\s+/).slice(-4).join(" "));
  }
  return Object.keys(names);
}
