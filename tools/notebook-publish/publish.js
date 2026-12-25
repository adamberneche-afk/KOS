#!/usr/bin/env node
'use strict';
// The notebooks' sources, written into standing Google Docs after a push, so
// a NotebookLM notebook with those Docs as sources is as current as the code
// that is live. run.js runs it after a full push (and alone with
// --notebooks); `kos notebooks` is the installer's name for that.
//
//   node tools/notebook-publish/publish.js --registry <dir> [--repo-root <dir>]
//
// Which notebooks: <registry>/notebooks.txt, one key a line (guides, context,
// code, rtp, rtp-teacher, course-<code> for each course; # comments). No file, nothing written. The sign-in is clasp's own
// (~/.clasprc.json, or clasp_config_auth): its drive.file scope lets it make
// Docs and rewrite the ones it made, and nothing else in Drive. The Docs hold
// the repo's code and documents, which hold no student data.
//
// A Doc's identity is in its own appProperties (notebook, source name, the
// source's hash), so nothing about it is kept in the repo or the registry: a
// new machine finds the same Docs. A source whose hash matches is skipped; a
// written Doc is read back before its hash is recorded, so a failed write is
// retried by the next run. Nothing is ever deleted.

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const SELECTION_FILE = 'notebooks.txt';
const LAST_FILE = 'notebooks-last.json';
const DOC_CAP = 1000000; // a Doc holds about 1.02 million characters; both builders stay under this
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const DOC_MIME = 'application/vnd.google-apps.document';
const API = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';

// Each notebook: its Drive folder's title, how its text is imported (the code
// is imported as plain text so Markdown never reflows it), its sources as
// { name: text } from a checkout, and its audience: the operator's registry,
// a teacher's install (install.json), or both. run.js starts and extends a
// registry's notebooks.txt from it (forRegistry).
const NOTEBOOKS = {
  guides: {
    title: 'KOS user guides', mime: 'text/markdown', audience: 'both',
    sources(root) {
      const dir = path.join(root, 'cas-ccps', 'docs', 'notebooklm-sources');
      const out = {};
      fs.readdirSync(dir).filter((f) => f.endsWith('.md') && f !== 'README.md').sort()
        .forEach((f) => { out[f.slice(0, -3)] = fs.readFileSync(path.join(dir, f), 'utf8'); });
      return out;
    },
  },
  context: { title: 'KOS context', mime: 'text/markdown', audience: 'operator', sources: (root) => built(root, 'notebook-context') },
  code: { title: 'KOS codebase', mime: 'text/plain', audience: 'operator', sources: (root) => built(root, 'notebook-codebase') },
  // The operator's RTP (the thinking partner): its instructions and knowledge, from tools/rtp-harness.
  rtp: { title: 'KOS RTP', mime: 'text/markdown', audience: 'operator',
    sources: (root) => require(path.resolve(root, 'tools', 'rtp-harness', 'build.js')).notebookSources() },
  // A teacher's own RTP (cas-ccps/teacher-rtp/): their classes and CAS, never the operator's state.
  'rtp-teacher': { title: 'CAS teacher RTP', mime: 'text/markdown', audience: 'teacher', sources: (root) => teacherRtpSources(root) },
};

/** The teacher RTP's sources: its instructions, the log format it adapts, and the two teacher guides. */
function teacherRtpSources(root) {
  const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
  const guides = path.join('cas-ccps', 'docs', 'notebooklm-sources');
  const logFormat = path.join('kos-personal', 'claude-project', 'SESSION_LOG_FORMAT.md');
  return {
    RTP_INSTRUCTIONS: read(path.join('cas-ccps', 'teacher-rtp', 'RTP_INSTRUCTIONS.md')),
    SESSION_LOG_FORMAT: '# SESSION_LOG_FORMAT\n\nNotebook source: SESSION_LOG_FORMAT. From the KOS repo, `' +
      logFormat.split(path.sep).join('/') + '`, rewritten into this Doc after every full push. Written for the ' +
      'operator\'s pipeline; RTP_INSTRUCTIONS, section 7, says what a teacher\'s log leaves out.\n\n---\n\n' + read(logFormat),
    TEACHER_REFERENCE_GUIDE: read(path.join(guides, 'TEACHER_REFERENCE_GUIDE.md')),
    '12_TeacherQuickStartGuide': read(path.join(guides, '12_TeacherQuickStartGuide.md')),
  };
}

/** The notebooks for a registry: a teacher's install (install.json) or the operator's. */
function forRegistry(install) {
  return Object.keys(NOTEBOOKS).filter((k) => (NOTEBOOKS[k].audience || 'operator') === 'both' ||
    (NOTEBOOKS[k].audience || 'operator') === (install ? 'teacher' : 'operator'));
}

// One notebook per course in cas-ccps/curriculum/lessons/<code>/: the
// teacher's copy of the whole course (every lesson plan, ahead of what has
// been taught), so never a students' source; theirs is the Ledger's
// "Covered So Far" doc (76). Keys are course-<code>.
const COURSE_DIR = path.join('cas-ccps', 'curriculum', 'lessons');
const PART_CHARS = 900000;

function courseCodes(root) {
  const dir = path.join(root, COURSE_DIR);
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter((d) => /^\d{4}$/.test(d) && fs.statSync(path.join(dir, d)).isDirectory()).sort() : [];
}

const naturally = (a, b) => a.localeCompare(b, 'en', { numeric: true });

/** A course's sources: its lesson plans, its prompts (the student side), and its plan (pacing, competencies, unit rubrics). */
function courseSources(root, code) {
  const dir = path.join(root, COURSE_DIR, code);
  const rel = (f) => path.relative(root, f).split(path.sep).join('/');
  const md = (d) => (fs.existsSync(d) ? fs.readdirSync(d).filter((f) => f.endsWith('.md')).sort(naturally).map((f) => path.join(d, f)) : []);
  const planNames = ['PACING_GUIDE.md', 'COMPETENCY_TRACKER.md'];
  const rubrics = path.join(root, 'cas-ccps', 'curriculum', 'unit-rubrics');
  const groups = [
    ['LESSONS', 'lesson plans', md(dir).filter((f) => !planNames.includes(path.basename(f)))],
    ['PROMPTS', 'student prompts (what each assignment shows the student)', md(path.join(dir, 'prompts'))],
    ['PLAN', 'pacing guide, competency tracker and unit rubrics',
      [...planNames.map((n) => path.join(dir, n)).filter((f) => fs.existsSync(f)),
        ...md(rubrics).filter((f) => path.basename(f).endsWith('_' + code + '.md'))]],
  ];
  const out = {};
  for (const [kind, what, files] of groups) {
    if (!files.length) continue;
    const name = `COURSE_${code}_${kind}`;
    const sections = files.map((f) => `# File: ${rel(f)}\n\n${fs.readFileSync(f, 'utf8').trim()}\n`);
    Object.assign(out, pack(name, (n) => `# ${n}: course ${code}, ${what}\n\nNotebook source: ${n}.\n\n` +
      `The teacher's copy, from the KOS repo, of ${files.length} file(s), each headed "File:" and its path. ` +
      `It holds the whole course, ahead of what has been taught: not a source for a students' notebook.\n\n`, sections));
  }
  return out;
}

/** Sections packed whole into one source, or parts _P01, _P02… of at most PART_CHARS. */
function pack(name, header, sections) {
  const whole = header(name) + sections.join('\n');
  if (whole.length <= PART_CHARS) return { [name]: whole };
  const out = {};
  let n = 0, cur = [];
  const flush = () => { if (!cur.length) return; const pn = `${name}_P${String(++n).padStart(2, '0')}`; out[pn] = header(pn) + cur.join('\n'); cur = []; };
  for (const sec of sections) {
    if (cur.length && header(name).length + 8 + [...cur, sec].join('\n').length > PART_CHARS) flush();
    cur.push(sec);
  }
  flush();
  return out;
}

courseCodes(path.resolve(__dirname, '..', '..')).forEach((code) => {
  NOTEBOOKS['course-' + code] = { title: `KOS course ${code} (teacher)`, mime: 'text/markdown', audience: 'operator', sources: (root) => courseSources(root, code) };
});

function built(root, tool) {
  const { outputs } = require(path.resolve(root, 'tools', tool, 'build.js')).build();
  const out = {};
  Object.keys(outputs).sort().forEach((f) => { out[f.replace(/\.md$/, '')] = outputs[f]; });
  return out;
}

/** The notebook keys in notebooks.txt; null when there is no file. Throws on an unknown key. */
function readSelection(registry) {
  const file = path.join(registry, SELECTION_FILE);
  if (!fs.existsSync(file)) return null;
  const keys = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/)
    .map((l) => l.replace(/#.*/, '').trim()).filter(Boolean);
  const unknown = keys.filter((k) => !NOTEBOOKS[k]);
  if (unknown.length) throw new Error(`${SELECTION_FILE}: not a notebook: ${unknown.join(', ')} (these are: ${Object.keys(NOTEBOOKS).join(', ')})`);
  return [...new Set(keys)];
}

const hashOf = (text) => crypto.createHash('sha256').update(text, 'utf8').digest('hex');

/** The line added at a Doc's end; not part of the hash, so it never forces a rewrite. */
function stampLine(when, commit) {
  return `\n\n---\nWritten to this Doc on ${when}, from the KOS code at commit ${commit ? commit.slice(0, 7) : '(unknown)'}.\n`;
}

/**
 * What a run does for one notebook, from its sources and the Docs found
 * (each { id, source, hash }): which to create, update or skip, which are
 * too large, and which Docs have no source any more. Throws on two Docs for
 * one source, rather than guess which the notebook uses.
 */
function planNotebook(sources, docs) {
  const byName = {};
  for (const d of docs) {
    if (byName[d.source]) throw new Error(`two Docs for ${d.source}: remove one from the notebook's folder and from the notebook`);
    byName[d.source] = d;
  }
  const plan = { create: [], update: [], skip: [], tooLarge: [], gone: [] };
  for (const name of Object.keys(sources)) {
    const text = sources[name];
    if (text.length > DOC_CAP) { plan.tooLarge.push(name); continue; }
    const doc = byName[name];
    const hash = hashOf(text);
    if (!doc) plan.create.push({ name, hash });
    else if (doc.hash === hash) plan.skip.push(name);
    else plan.update.push({ name, hash, id: doc.id });
  }
  plan.gone = docs.filter((d) => !(d.source in sources)).map((d) => d.source).sort();
  return plan;
}

// ── Drive ────────────────────────────────────────────────────────────────────

/** clasp's stored sign-in: { client_id, client_secret, refresh_token }. */
function claspCredentials(env = process.env) {
  let file = env.clasp_config_auth || path.join(os.homedir(), '.clasprc.json');
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, '.clasprc.json');
  if (!fs.existsSync(file)) throw new Error(`no clasp sign-in at ${file}: run kos login (or clasp login)`);
  const store = JSON.parse(fs.readFileSync(file, 'utf8'));
  const c = (store.tokens && store.tokens.default) || null;
  if (!c || !c.refresh_token || !c.client_id) throw new Error(`clasp's sign-in at ${file} has no refresh token: run kos login again`);
  return c;
}

/** Google's answer to clasp's sign-in: { access_token, scope }, scope the permissions it was given. Never logged. */
async function freshToken(creds, fetchFn = globalThis.fetch) {
  if (typeof fetchFn !== 'function') throw new Error('this Node has no fetch: use Node 18 or later (the installer ships one)');
  const tok = await fetchFn('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: creds.client_id, client_secret: creds.client_secret || '',
      refresh_token: creds.refresh_token, grant_type: 'refresh_token' }).toString(),
  });
  if (!tok.ok) throw new Error(`Google refused clasp's sign-in (${tok.status}): run kos login again`);
  return tok.json();
}

/** A Drive client over fetch. */
async function driveClient(creds, fetchFn = globalThis.fetch) {
  const auth = { Authorization: 'Bearer ' + (await freshToken(creds, fetchFn)).access_token };

  async function call(url, init = {}) {
    const r = await fetchFn(url, { ...init, headers: { ...auth, ...(init.headers || {}) } });
    if (!r.ok) throw new Error(`Drive ${init.method || 'GET'} failed (${r.status}): ${(await r.text()).slice(0, 200)}`);
    return r;
  }
  function multipart(meta, mime, text) {
    const b = 'kos' + crypto.randomBytes(8).toString('hex');
    const body = `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n` +
      `--${b}\r\nContent-Type: ${mime}; charset=UTF-8\r\n\r\n${text}\r\n--${b}--`;
    return { headers: { 'Content-Type': `multipart/related; boundary=${b}` }, body };
  }
  const q = (s) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const at = (id) => `${API}/${encodeURIComponent(id)}`;
  // A file made (no id) or rewritten from text, which Google converts to the file's own kind.
  const upload = async (id, meta, mime, text) => (await call(`${UPLOAD}${id ? '/' + encodeURIComponent(id) : ''}?uploadType=multipart&fields=id,webViewLink`,
    { method: id ? 'PATCH' : 'POST', ...multipart(meta, mime, text) })).json();
  const sendJson = (url, method, body) => call(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const exportAs = async (id, mime) => (await call(`${at(id)}/export?mimeType=${encodeURIComponent(mime)}`)).text();
  return {
    upload,
    exportAs,
    patch: (id, meta) => sendJson(`${at(id)}?fields=id`, 'PATCH', meta),
    async permissions(id) {
      return (await (await call(`${at(id)}/permissions?fields=${encodeURIComponent('permissions(type,role,domain,allowFileDiscovery)')}`)).json()).permissions || [];
    },
    share: (id, permission) => sendJson(`${at(id)}/permissions?fields=id`, 'POST', permission),
    async myAddress() {
      const about = await (await call('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)')).json();
      return String((about.user || {}).emailAddress || '').toLowerCase();
    },
    // corpora: 'user' (Google's default) is what this account owns, was given or has opened; 'domain', what its school can find in search.
    async list(query, corpora = '') {
      const files = [];
      let page = '';
      do {
        const u = `${API}?q=${encodeURIComponent(query)}&fields=${encodeURIComponent('nextPageToken,files(id,name,properties,appProperties,webViewLink)')}&pageSize=200${corpora ? '&corpora=' + corpora : ''}${page ? '&pageToken=' + encodeURIComponent(page) : ''}`;
        const j = await (await call(u)).json();
        files.push(...(j.files || []));
        page = j.nextPageToken || '';
      } while (page);
      return files;
    },
    folderQuery: (key) => `mimeType='${FOLDER_MIME}' and trashed=false and appProperties has { key='kosNotebook' and value='${q(key)}' }`,
    sourcesQuery: (folderId) => `'${q(folderId)}' in parents and trashed=false and appProperties has { key='kosRole' and value='source' }`,
    async createFolder(name, key) {
      return (await sendJson(`${API}?fields=id`, 'POST', { name, mimeType: FOLDER_MIME, appProperties: { kosNotebook: key, kosRole: 'folder' } })).json();
    },
    createDoc: (name, folderId, appProperties, mime, text) => upload('', { name, mimeType: DOC_MIME, parents: [folderId], appProperties }, mime, text),
    updateDoc: (id, appProperties, mime, text) => upload(id, { appProperties }, mime, text),
    setProperties: (id, appProperties) => sendJson(`${at(id)}?fields=id`, 'PATCH', { appProperties }),
    exportText: (id) => exportAs(id, 'text/plain'),
    // A file's name, kind, owner and trash state, and this account's own files by name (tools/clasp-sync/install-files.js).
    async about(id) {
      return (await call(`${at(id)}?fields=id,name,mimeType,trashed,ownedByMe`)).json();
    },
    mineQuery: (name, mime) => `name contains '${q(name)}' and mimeType='${q(mime)}' and trashed=false and 'me' in owners`,
  };
}

/** Does the Doc read back as this source? Its "Notebook source:" line and its stamp. */
function readsBack(name, got, stamp) {
  return got.includes('Notebook source: ' + name) && got.includes(stamp.trim().split('\n').pop().slice(0, 40));
}

/** One notebook: find or make its folder, then create, rewrite or skip each source. */
async function publishNotebook(drive, key, sources, stamp, log) {
  const nb = NOTEBOOKS[key];
  const folders = await drive.list(drive.folderQuery(key));
  if (folders.length > 1) throw new Error(`two folders for the ${key} notebook: keep one`);
  const folder = folders[0] || await drive.createFolder(nb.title + ' (notebook sources)', key);
  const docs = (await drive.list(drive.sourcesQuery(folder.id))).map((f) => ({
    id: f.id, link: f.webViewLink, source: (f.appProperties || {}).kosSource, hash: (f.appProperties || {}).kosHash || '' }))
    .filter((d) => d.source);
  const plan = planNotebook(sources, docs);
  const result = { written: [], added: [], skipped: plan.skip.length, tooLarge: plan.tooLarge, gone: plan.gone, failed: [] };
  for (const item of [...plan.create, ...plan.update]) {
    const text = sources[item.name] + stamp;
    try {
      let id = item.id;
      if (id) await drive.updateDoc(id, { kosHash: '' }, nb.mime, text);
      else {
        const made = await drive.createDoc(item.name, folder.id,
          { kosNotebook: key, kosRole: 'source', kosSource: item.name, kosHash: '' }, nb.mime, text);
        id = made.id;
        result.added.push({ name: item.name, link: made.webViewLink || '' });
      }
      if (!readsBack(item.name, await drive.exportText(id), stamp)) throw new Error('the Doc did not read back as written');
      await drive.setProperties(id, { kosHash: item.hash });
      result.written.push(item.name);
    } catch (e) {
      result.failed.push(`${item.name}: ${e.message}`);
    }
  }
  log(`  ${key.padEnd(8)} ${result.written.length} written, ${result.skipped} unchanged` +
    (result.failed.length ? `, ${result.failed.length} FAILED` : '') +
    (result.tooLarge.length ? `, ${result.tooLarge.length} too large for a Doc` : ''));
  result.failed.forEach((f) => log(`    failed: ${f} (the next run tries again)`));
  result.tooLarge.forEach((n) => log(`    too large, not written: ${n} (split it in its builder)`));
  if (result.added.length) {
    log(`    New Docs: add each to the "${nb.title}" notebook once (Add source > Drive):`);
    result.added.forEach((a) => log(`      ${a.name}  ${a.link}`));
  }
  result.gone.forEach((n) => log(`    no longer built: ${n} (its Doc is left as it was; remove it from the notebook)`));
  return result;
}

async function publish({ registry, repoRoot, env = process.env, fetchFn, now = new Date(), log = console.log }) {
  const keys = readSelection(registry);
  if (!keys) { log(`Notebooks: none set up (${path.join(registry, SELECTION_FILE)} lists them: ${Object.keys(NOTEBOOKS).join(', ')}).`); return 0; }
  if (!keys.length) { log(`Notebooks: ${SELECTION_FILE} names none.`); return 0; }
  const commitFile = path.join(repoRoot, '.kos-build-commit');
  const commit = fs.existsSync(commitFile) ? fs.readFileSync(commitFile, 'utf8').trim() : '';
  const when = now.toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
  const stamp = stampLine(when, commit);
  log(`Notebooks (${keys.join(', ')}):`);
  const drive = await driveClient(claspCredentials(env), fetchFn);
  const record = { at: now.toISOString(), commit, notebooks: {} };
  let failed = 0;
  for (const key of keys) {
    try {
      const r = await publishNotebook(drive, key, NOTEBOOKS[key].sources(repoRoot), stamp, log);
      record.notebooks[key] = { written: r.written.length, skipped: r.skipped, added: r.added.map((a) => a.name),
        failed: r.failed.length, tooLarge: r.tooLarge, gone: r.gone };
      if (r.failed.length || r.tooLarge.length) failed++;
    } catch (e) {
      log(`  ${key.padEnd(8)} FAILED: ${e.message}`);
      record.notebooks[key] = { error: e.message };
      failed++;
    }
  }
  fs.writeFileSync(path.join(registry, LAST_FILE), JSON.stringify(record, null, 2) + '\n');
  return failed ? 1 : 0;
}

/** One line for run.js --verify: when the notebooks were last written, and from which commit. */
function lastLine(registry, liveCommit) {
  const file = path.join(registry, LAST_FILE);
  if (!fs.existsSync(path.join(registry, SELECTION_FILE))) return '';
  if (!fs.existsSync(file)) return 'Notebooks: never written (run.js --notebooks writes them).';
  const r = JSON.parse(fs.readFileSync(file, 'utf8'));
  const bad = Object.keys(r.notebooks || {}).filter((k) => r.notebooks[k].error || r.notebooks[k].failed);
  const behind = liveCommit && r.commit && liveCommit !== r.commit;
  return `Notebooks: last written ${r.at.slice(0, 16).replace('T', ' ')} UTC from ${r.commit ? r.commit.slice(0, 7) : 'an unknown commit'}` +
    (behind ? `; BEHIND the code unpacked here (${liveCommit.slice(0, 7)}): run.js --notebooks` : '') +
    (bad.length ? `; not all written: ${bad.join(', ')}` : '') + '.';
}

function parseArgs(argv) {
  const o = { registry: '', repoRoot: path.resolve(__dirname, '..', '..') };
  for (let i = 0; i < argv.length; i++) {
    const [flag, inline] = argv[i].split(/=(.*)/s);
    const value = () => (inline !== undefined ? inline : argv[++i]);
    if (flag === '--registry') o.registry = value();
    else if (flag === '--repo-root') o.repoRoot = value();
    else throw new Error(`unknown argument: ${argv[i]}`);
  }
  if (!o.registry) throw new Error('--registry <dir> is required');
  return { registry: path.resolve(o.registry), repoRoot: path.resolve(o.repoRoot) };
}

module.exports = { NOTEBOOKS, forRegistry, teacherRtpSources, courseCodes, courseSources, pack, PART_CHARS, SELECTION_FILE, LAST_FILE, DOC_CAP, readSelection, hashOf, stampLine, planNotebook,
  claspCredentials, freshToken, driveClient, readsBack, publishNotebook, publish, lastLine, parseArgs };

if (require.main === module) {
  let opts;
  try { opts = parseArgs(process.argv.slice(2)); } catch (e) { console.error('ERROR: ' + e.message); process.exit(1); }
  publish(opts).then((code) => { process.exitCode = code; },
    (e) => { console.error('Notebooks: not written: ' + e.message); process.exitCode = 1; });
}
