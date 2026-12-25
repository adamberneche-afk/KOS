#!/usr/bin/env node
'use strict';
// The release record, release.json: which release of KOS this code is, and
// what the central library (publish.js) says about each prompt and flow.
//
//   release   a whole number, one higher each time an installer package goes
//             out. It is the release's tag too: installer-<release>.
//   note      one sentence for teachers: what is new.
//   library   the central library sheet's fingerprint (SHA-256 of its file
//             ID), so an install knows the real sheet without its ID here.
//   prompts   each Studio prompt's fingerprint; its version, one higher with
//             every change; `from`, the first version whose code can use this
//             wording; and `fixed`, a fingerprint of what code relies on in
//             it (40's flowPromptFixed_: placeholders, markers, labels, sizes).
//   flows     each flow's version: one higher when a tab, column or trigger
//             its Studio steps are bound to changes.
//
//   node tools/kos-library/release.js                 record what changed
//   node tools/kos-library/release.js --check         CI: is it recorded?
//     --wording FLOW_2,FLOW_4   those prompts changed in wording only: the code
//                               teachers already have works with them too, so
//                               they get them overnight, with no update to
//                               run. Refused when `fixed` changed.
//     --above FLOW_2:3          a wording taken back in git after the library
//                               had version 3: this one becomes version 4
//     --flow "Flow 2"           a change inside Studio that no column shows
//     --next "What is new."     the next release: number up, new note
//     --library <fingerprint>   the library sheet, as publish.js prints it
//
// A changed prompt goes out with the code it came with unless --wording says
// otherwise: of the prompt changes so far, most also changed the code that
// fills the prompt in or reads the answer. The code teachers have is the last
// release's, not main's: when an earlier change made room for this one, it
// isn't wording only.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const RECORD_REL = path.join('tools', 'kos-library', 'release.json');
const REPO_URL = 'https://github.com/adamberneche-afk/KOS';
const SHA256 = /^[0-9a-f]{64}$/;
const FLOWS = ['Flow 1', 'Flow 2', 'Flow 3', 'Flow 4', 'Flow 6'];
const NOTE_MAX = 200;

/** Text as it is compared everywhere: a sheet cell and a file end lines differently. The Ledger's copy (98) does the same. */
const normal = (text) => String(text).replace(/\r\n?/g, '\n').trim();
const sha256 = (text) => crypto.createHash('sha256').update(text, 'utf8').digest('hex');
const releaseTag = (n) => `installer-${n}`;
const releaseFileUrl = (n, file) => `${REPO_URL}/releases/download/${releaseTag(n)}/${file}`;

/** A checkout's release record, or null when it has none (a checkout older than this). */
function readRecord(root = REPO_ROOT) {
  const file = path.join(root, RECORD_REL);
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/**
 * The prompts and flows as the code has them: { prompts: { key: { flow, title,
 * text, fixed } }, flows: { name: fingerprint } }. The harness is only in the repo,
 * never in a teacher's package, so it loads here.
 */
function current(root = REPO_ROOT) {
  const { loadGasFiles } = require(path.join(root, 'tests', 'harness', 'gas-sandbox'));
  const files = ['00_SharedConfig.js', '00c_CentralLedgerShared.js', '00d_TeacherDashboardShared.js', '00e_StudentDashboardShared.js',
    '15b_StudioFlowPrompts_Flow2_Revised.js', '25_WarmUpWriter.js', '32_CompetencyRubricImporter.js', '37_FlowInputBuilder.js',
    '39e_ConsistencyProbe.js', '39g_HeldFeedback.js', '68_LessonParts.js', '03_QueueBridge.js', '40_FlowPrompts.js',
    '41_WarmUpFlowBridge.js', '42_FlowBuildSpec.js', '71_TurnInCodes.js', '71b_TurnInStudent.js', '72_TurnInCheckFlow.js']
    .map((f) => path.join(root, 'cas-ccps', 'scripts', f));
  const SPEC = ['_fbsAppendFlow1_', '_fbsAppendFlow2_', '_fbsAppendWarmUpFlows_', '_fbsAppendReturnSurface_', '_fbsAppendFlow6_'];
  const g = loadGasFiles(files, ['FLOW_PROMPT_KEYS', 'flowPromptOwn_', 'flowPromptFixed_', 'flowPromptMeta_', ...SPEC]).exported;
  const prompts = {};
  for (const key of g.FLOW_PROMPT_KEYS) {
    const meta = g.flowPromptMeta_(key), text = normal(g.flowPromptOwn_(key));
    prompts[key] = { flow: 'Flow ' + meta.flow, title: meta.title, text, fixed: sha256(g.flowPromptFixed_(text)) };
  }
  const rows = [];
  SPEC.forEach((f) => g[f](rows));
  return { prompts, flows: flowFingerprints(rows) };
}

/**
 * Each flow's fingerprint, from 42's build spec: the tabs, columns and
 * headers its steps are bound to and the status its trigger waits for, not
 * the notes' wording. A row marked "Flows 3/4" counts for both.
 */
function flowFingerprints(rows) {
  const out = {};
  for (const flow of FLOWS) {
    const mine = rows.filter((r) => /^Flows? /.test(r[0]) && r[0].split(' ')[1].split('/').includes(flow.split(' ')[1]));
    if (!mine.length) throw new Error(`42_FlowBuildSpec.js has no rows for ${flow}`);
    out[flow] = sha256(JSON.stringify(mine.map((r) => [r[1], r[2], r[3], r[4],
      r[1] === 'trigger' ? (/ = ([A-Z_]+)/.exec(r[6]) || [])[1] || '' : ''])));
  }
  return out;
}

/** The record brought up to date with the code: { record, changes: [a line each] }. */
function plan(record, now, opts = {}) {
  const r = JSON.parse(JSON.stringify(record));
  const changes = [];
  const wording = opts.wording || [], flows = opts.flow || [];
  const known = (list, have, what) => list.filter((k) => !have[k]).forEach((k) => { throw new Error(`${k} is not a ${what} (these are: ${Object.keys(have).join(', ')})`); });
  known(wording, now.prompts, 'prompt');
  known(flows, now.flows, 'flow');
  const above = opts.above || {};
  known(Object.keys(above), now.prompts, 'prompt');
  if (opts.next !== undefined) {
    r.note = noteOf(opts.next);
    r.release += 1;
    changes.push(`release ${r.release}: ${r.note}`);
  }
  if (opts.library !== undefined) {
    if (!SHA256.test(opts.library)) throw new Error('--library takes the 64-character fingerprint publish.js prints, never the file\'s ID or link');
    r.library = opts.library;
    changes.push('the library sheet\'s fingerprint');
  }
  const prompts = {};
  for (const [key, p] of Object.entries(now.prompts)) {
    const was = (record.prompts || {})[key], hash = sha256(p.text);
    if (above[key] !== undefined && !(was && above[key] >= was.version)) throw new Error(`${key} is recorded as version ${was ? was.version : 0}: --above is for that one or a higher one in the library`);
    if (was && was.sha256 === hash && !above[key]) {
      if (wording.includes(key)) throw new Error(`${key}'s wording is the one already recorded`);
      prompts[key] = { ...was, fixed: p.fixed };
      if (was.fixed !== p.fixed) changes.push(`${key}: what code relies on in it is worked out another way now`);
      continue;
    }
    if (wording.includes(key)) {
      if (!was) throw new Error(`${key} is new: no earlier code has it`);
      if (was.fixed !== p.fixed) throw new Error(`${key} changed in more than wording: a placeholder, marker, label, JSON key, number or length, their order, or its opening words. The code teachers have may not work with it, so record it without --wording`);
    }
    const version = (above[key] || (was ? was.version : 0)) + 1, from = wording.includes(key) ? was.from : version;
    prompts[key] = { version, sha256: hash, from, fixed: p.fixed };
    changes.push(`${key}: wording ${version}, ${from < version ? `overnight for teachers whose code has ${from} or later` : 'with the next update'}`);
  }
  Object.keys(record.prompts || {}).filter((k) => !now.prompts[k]).forEach((k) => changes.push(`${k}: gone`));
  r.prompts = prompts;
  const outFlows = {};
  for (const [name, hash] of Object.entries(now.flows)) {
    const was = (record.flows || {})[name];
    const same = was && was.sha256 === hash && !flows.includes(name);
    outFlows[name] = same ? was : { version: was ? was.version + 1 : 1, sha256: hash };
    if (!same) changes.push(`${name}: version ${outFlows[name].version}`);
  }
  r.flows = outFlows;
  return { record: r, changes };
}

/** A release's note, or why it can't be one: it is shown on every teacher's dashboard, as plain text. */
function noteOf(text) {
  const note = String(text).trim();
  if (!note) throw new Error('the release needs a note: one sentence for teachers, what is new');
  if (note.length > NOTE_MAX) throw new Error(`the note is ${note.length} characters; the notice has room for ${NOTE_MAX}`);
  if (/[\r\n]/.test(note) || /^[=+\-@']/.test(note)) throw new Error('the note is one line, and starts with a word');
  return note;
}

function parseArgs(argv) {
  const o = { check: false };
  const list = (v) => v.split(',').map((s) => s.trim()).filter(Boolean);
  for (let i = 0; i < argv.length; i++) {
    const [flag, inline] = argv[i].split(/=(.*)/s);
    const value = () => {
      const v = inline !== undefined ? inline : argv[++i];
      if (v === undefined) throw new Error(`${flag} needs a value`);
      return v;
    };
    if (flag === '--check') o.check = true;
    else if (flag === '--wording') o.wording = (o.wording || []).concat(list(value()));
    else if (flag === '--above') {
      const m = /^([A-Z0-9_]+):(\d+)$/.exec(value());
      if (!m) throw new Error('--above takes a prompt and the version the library has, e.g. --above FLOW_2:3');
      o.above = { ...o.above, [m[1]]: Number(m[2]) };
    } else if (flag === '--flow') o.flow = (o.flow || []).concat(list(value()));
    else if (flag === '--next') o.next = value();
    else if (flag === '--library') o.library = value().trim().toLowerCase();
    else throw new Error(`unknown argument: ${argv[i]}`);
  }
  if (o.check && Object.keys(o).length > 1) throw new Error('--check changes nothing, so it goes alone');
  return o;
}

function main(argv) {
  const o = parseArgs(argv);
  const { record, changes } = plan(readRecord(), current(), o);
  if (o.check) {
    if (!changes.length) { console.log(`release record: release ${record.release}, ${Object.keys(record.prompts).length} prompts, ${Object.keys(record.flows).length} flows, all recorded.`); return 0; }
    console.log(`release record: ${changes.length} change(s) not recorded in ${RECORD_REL}:`);
    changes.forEach((c) => console.log('  ' + c));
    console.log('Run: node tools/kos-library/release.js   (a prompt whose wording alone changed: --wording <its key>, and teachers get it overnight)');
    return 1;
  }
  if (changes.length) fs.writeFileSync(path.join(REPO_ROOT, RECORD_REL), JSON.stringify(record, null, 2) + '\n');
  console.log(changes.length ? 'Recorded:\n' + changes.map((c) => '  ' + c).join('\n') : 'Nothing to record.');
  return 0;
}

module.exports = { readRecord, current, flowFingerprints, plan, noteOf, normal, sha256, releaseTag, releaseFileUrl, parseArgs,
  RECORD_REL, REPO_URL, SHA256, NOTE_MAX };

if (require.main === module) {
  try { process.exitCode = main(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exitCode = 1; }
}
