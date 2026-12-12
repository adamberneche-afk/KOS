/**
 * Notebook Docs publisher.
 *
 * Reads the Markdown sources the two notebook builders write
 * (KOS_CONTEXT_*.md, KOS_CODE_*.md) from one Drive folder and overwrites a
 * standing Google Doc for each, in place, so a NotebookLM notebook that has
 * those Docs as sources picks up the change by itself. A Doc's ID never
 * changes: a new Doc would be a new source.
 *
 * Run from the editor: configure() once, then publishAll(). status() shows
 * what is current. Nothing here runs on a trigger and nothing is deleted.
 *
 * What it will not do: write a source that would not fit in a Doc (about
 * 1.02 million characters; the limit used here is 1,000,000), delete a Doc
 * whose file has gone, or create a second Doc for a name it already has.
 */

var ND = {
  PREFIXES: ['KOS_CONTEXT_', 'KOS_CODE_'],
  DOC_CAP: 1000000,
  WARN_AT: 800000,
  CHUNK: 80000,
  BUDGET_MS: 270000,
  LATE_MS: 180000,        // after this, a large source waits for the next run
  LARGE_BYTES: 300000,    // "large": a write that could outlast the 6-minute limit
  P_SOURCE: 'ND_SOURCE_FOLDER_ID',
  P_DOCS: 'ND_DOCS_FOLDER_ID',
  P_STATE: 'ND_STATE:'
};

// ---- pure helpers (tested in Node) -------------------------------------

// A builder's own output name only: a Drive for desktop conflict copy
// ("KOS_CONTEXT_X (1).md") is not a source.
function ndIsSource_(name) {
  if (!/^[A-Z0-9_]+\.md$/.test(name)) return false;
  return ND.PREFIXES.some(function (p) { return name.indexOf(p) === 0; });
}

// Whether to leave a source for the next run: past the budget, or large and
// late enough that its write could run past Apps Script's 6-minute limit and
// leave its Doc cut short.
function ndShouldDefer_(elapsedMs, bytes) {
  if (elapsedMs > ND.BUDGET_MS) return 'out of time; run again';
  if (elapsedMs > ND.LATE_MS && bytes > ND.LARGE_BYTES) return 'large, and late in this run; run again';
  return '';
}

function ndStem_(name) {
  return String(name).replace(/\.md$/, '');
}

function ndChunk_(text, size) {
  var out = [];
  for (var i = 0; i < text.length; i += size) out.push(text.slice(i, i + size));
  return out.length ? out : [''];
}

// What to do with one source. `state` is what the last good write recorded
// ({docId, hash, chars}) or null. Returns {action, warn, why}.
function ndDecide_(chars, hash, state, cap, warnAt) {
  if (chars > cap) {
    return { action: 'too-large', warn: true,
      why: chars + ' characters is over the ' + cap + ' a Doc can hold; split the source in its builder' };
  }
  var warn = chars > warnAt;
  if (state && state.hash === hash && state.docId) return { action: 'skip', warn: warn, why: 'unchanged' };
  return { action: 'write', warn: warn, why: state && state.docId ? 'changed' : 'first write' };
}

// After a write: does the Doc hold what was sent? Docs may add or drop a
// trailing newline, so the length may differ by a couple of characters.
function ndVerify_(sent, got) {
  if (Math.abs(sent.length - got.length) > 3) {
    return { ok: false, why: 'length ' + got.length + ' in the Doc, ' + sent.length + ' sent' };
  }
  var n = Math.min(200, sent.length);
  if (sent.slice(0, n) !== got.slice(0, n)) return { ok: false, why: 'the Doc does not start with the source' };
  var tail = sent.replace(/\s+$/, '').slice(-100);
  if (tail && got.replace(/\s+$/, '').slice(-100) !== tail) return { ok: false, why: 'the Doc does not end with the source' };
  return { ok: true, why: 'matches' };
}

function ndHex_(bytes) {
  return bytes.map(function (b) {
    var v = b < 0 ? b + 256 : b;
    return (v < 16 ? '0' : '') + v.toString(16);
  }).join('');
}

// ---- setup -------------------------------------------------------------

/** Run once: where the .md files are, and where the Docs go. */
function configure(sourceFolderId, docsFolderId) {
  if (!sourceFolderId) throw new Error('configure(sourceFolderId, docsFolderId): the source folder is required');
  var props = PropertiesService.getScriptProperties();
  props.setProperty(ND.P_SOURCE, sourceFolderId);
  props.setProperty(ND.P_DOCS, docsFolderId || sourceFolderId);
  DriveApp.getFolderById(sourceFolderId);          // fails now if it is wrong
  DriveApp.getFolderById(docsFolderId || sourceFolderId);
  Logger.log('Configured. Source folder ' + sourceFolderId + '; Docs folder ' + (docsFolderId || sourceFolderId) + '.');
}

// ---- publish -----------------------------------------------------------

/** Overwrite every Doc whose source changed. Stops before the 6-minute limit; run again to finish. */
function publishAll() { return ndPublish_(null); }

/** Overwrite one Doc, by source name without .md, e.g. publishOne('KOS_CONTEXT_00_GUIDE'). */
function publishOne(stem) {
  if (!stem) throw new Error('publishOne(stem)');
  return ndPublish_(stem);
}

function ndPublish_(only) {
  var started = Date.now();
  var cfg = ndConfig_();
  var files = ndSources_(cfg.source);
  var results = [];
  for (var i = 0; i < files.length; i++) {
    var f = files[i];
    var stem = ndStem_(f.getName());
    if (only && stem !== only) continue;
    var later = ndShouldDefer_(Date.now() - started, f.getSize());
    if (later) {
      results.push({ stem: stem, action: 'deferred', why: later });
      continue;
    }
    results.push(ndOne_(f, stem, cfg));
  }
  ndReport_(results);
  return results;
}

function ndOne_(file, stem, cfg) {
  var text = file.getBlob().getDataAsString('UTF-8');
  var hash = ndHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8));
  var state = ndGetState_(stem);
  var d = ndDecide_(text.length, hash, state, ND.DOC_CAP, ND.WARN_AT);
  if (d.action !== 'write') return { stem: stem, action: d.action, warn: d.warn, chars: text.length, why: d.why };
  try {
    var doc = ndDoc_(stem, state, cfg);
    ndWrite_(doc, text);
    var got = DocumentApp.openById(doc.getId()).getBody().getText();
    var v = ndVerify_(text, got);
    if (!v.ok) return { stem: stem, action: 'failed', warn: true, chars: text.length, why: 'wrote, then check failed: ' + v.why };
    ndSetState_(stem, { docId: doc.getId(), hash: hash, chars: text.length, at: new Date().toISOString() });
    return { stem: stem, action: 'written', warn: d.warn, chars: text.length, why: d.why, url: doc.getUrl() };
  } catch (e) {
    return { stem: stem, action: 'failed', warn: true, chars: text.length, why: String(e && e.message || e) };
  }
}

// The Doc for a stem: the recorded ID, unless that Doc was trashed or deleted;
// else the one Doc with that name in the Docs folder; else a new one. Two Docs
// with one name is an error, not a guess.
function ndDoc_(stem, state, cfg) {
  if (state && state.docId) {
    var live = null;
    try { live = DriveApp.getFileById(state.docId).isTrashed() ? null : DocumentApp.openById(state.docId); } catch (e) { live = null; }
    if (live) return live;
    Logger.log(stem + ': its recorded Doc was trashed or deleted; finding or making another (add it to the notebook).');
  }
  var found = DriveApp.getFolderById(cfg.docs).getFilesByName(stem);
  var matches = [];
  while (found.hasNext()) {
    var g = found.next();
    if (g.getMimeType() === MimeType.GOOGLE_DOCS && !g.isTrashed()) matches.push(g);
  }
  if (matches.length > 1) throw new Error(matches.length + ' Docs named ' + stem + ' in the Docs folder; keep one');
  if (matches.length === 1) return DocumentApp.openById(matches[0].getId());
  var doc = DocumentApp.create(stem);
  var created = DriveApp.getFileById(doc.getId());
  created.moveTo(DriveApp.getFolderById(cfg.docs));
  return doc;
}

function ndWrite_(doc, text) {
  var chunks = ndChunk_(text, ND.CHUNK);
  var body = doc.getBody();
  body.setText(chunks[0]);
  for (var i = 1; i < chunks.length; i++) body.editAsText().appendText(chunks[i]);
  doc.saveAndClose();
}

// ---- status ------------------------------------------------------------

/** What is current, what is stale, what is near the cap, and Docs whose source has gone. */
function status() {
  var cfg = ndConfig_();
  var files = ndSources_(cfg.source);
  var seen = {};
  var lines = [];
  files.forEach(function (f) {
    var stem = ndStem_(f.getName());
    seen[stem] = true;
    var text = f.getBlob().getDataAsString('UTF-8');
    var hash = ndHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8));
    var st = ndGetState_(stem);
    var d = ndDecide_(text.length, hash, st, ND.DOC_CAP, ND.WARN_AT);
    var label = d.action === 'skip' ? 'current' : d.action === 'too-large' ? 'TOO LARGE' : st ? 'STALE' : 'not published';
    lines.push(stem + '  ' + text.length + ' chars  ' + label + (d.warn && d.action !== 'too-large' ? '  (near the cap)' : '') +
      (st && st.docId ? '  https://docs.google.com/document/d/' + st.docId : ''));
  });
  var props = PropertiesService.getScriptProperties().getKeys();
  props.forEach(function (k) {
    if (k.indexOf(ND.P_STATE) !== 0) return;
    var stem = k.slice(ND.P_STATE.length);
    if (!seen[stem]) lines.push(stem + '  source file missing; its Doc is left as it is');
  });
  Logger.log(lines.join('\n'));
  return lines;
}

// ---- plumbing ----------------------------------------------------------

function ndConfig_() {
  var props = PropertiesService.getScriptProperties();
  var source = props.getProperty(ND.P_SOURCE);
  if (!source) throw new Error('Run configure(sourceFolderId, docsFolderId) first.');
  return { source: source, docs: props.getProperty(ND.P_DOCS) || source };
}

function ndSources_(folderId) {
  var it = DriveApp.getFolderById(folderId).getFiles();
  var out = [];
  while (it.hasNext()) {
    var f = it.next();
    if (ndIsSource_(f.getName())) out.push(f);
  }
  out.sort(function (a, b) { return a.getName() < b.getName() ? -1 : 1; });
  return out;
}

function ndGetState_(stem) {
  var raw = PropertiesService.getScriptProperties().getProperty(ND.P_STATE + stem);
  return raw ? JSON.parse(raw) : null;
}

function ndSetState_(stem, state) {
  PropertiesService.getScriptProperties().setProperty(ND.P_STATE + stem, JSON.stringify(state));
}

function ndReport_(results) {
  var lines = results.map(function (r) {
    return (r.warn ? '! ' : '  ') + r.stem + '  ' + r.action + (r.chars ? '  ' + r.chars + ' chars' : '') + '  ' + (r.why || '');
  });
  var counts = {};
  results.forEach(function (r) { counts[r.action] = (counts[r.action] || 0) + 1; });
  lines.push(Object.keys(counts).map(function (k) { return counts[k] + ' ' + k; }).join(', '));
  Logger.log(lines.join('\n'));
}
