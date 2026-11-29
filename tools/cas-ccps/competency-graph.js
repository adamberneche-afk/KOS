#!/usr/bin/env node
'use strict';
/**
 * The competency graph (D12, Thread A): typed links between competencies, in
 * cas-ccps/data/CompetencyGraph.csv, one row per link:
 *
 *   from_id, to_id, type, status, source, note
 *   type    PARALLEL      the same skill in the other course (either way)
 *           PREREQUISITE  from_id comes before to_id
 *           EXTENDS       to_id builds further on from_id
 *   status  APPROVED | PROPOSED | REJECTED
 *
 * Links are drafted by Claude Code in batches by unit, as PROPOSED, and the
 * operator approves or rejects each batch in a session (the operator,
 * 2026-11-29); only APPROVED links are used. The 128 parallels of the SOL
 * transitive mapping entered approved in bulk (the operator, 2026-11-29).
 * Curriculum data, no student data.
 *
 *   node tools/cas-ccps/competency-graph.js            check the file; print counts; exit 1 on a problem
 *   node tools/cas-ccps/competency-graph.js --pending  list the PROPOSED links with each competency's text, for review
 *   node tools/cas-ccps/competency-graph.js --seed-parallels
 *                                                      add the SOL mapping's parallels not yet in the file, as APPROVED
 */

const fs = require('fs');
const path = require('path');
const { parseCsv, writeCsv } = require('./sync-pacing-vocabulary');

const DATA = path.join(__dirname, '..', '..', 'cas-ccps', 'data');
const GRAPH_FILE = path.join(DATA, 'CompetencyGraph.csv');
const REGISTRY_FILE = path.join(DATA, 'CompetencyRegistry.csv');
const SOL_MAPPING_FILE = path.join(DATA, 'sol-correlations', '8177_SOL_Transitive_Mapping.csv');
const HEADER = ['from_id', 'to_id', 'type', 'status', 'source', 'note'];
const TYPES = ['PARALLEL', 'PREREQUISITE', 'EXTENDS'];
const STATUSES = ['APPROVED', 'PROPOSED', 'REJECTED'];

/** Rows of a CSV file as objects keyed by its header; [] when there's no file. */
function readRows(file) {
  if (!fs.existsSync(file)) return [];
  const rows = parseCsv(fs.readFileSync(file, 'utf8')).filter((r) => r.some((c) => c.trim()));
  const head = rows[0].map((h) => h.trim());
  return rows.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] || '').trim()])));
}

/** { id: text } from the registry. */
function registry(file) {
  return Object.fromEntries(readRows(file || REGISTRY_FILE).map((r) => [r.competency_id, r.competency_text]));
}

/** The same link, whichever way a PARALLEL is written. */
function linkKey(e) {
  const pair = e.type === 'PARALLEL' ? [e.from_id, e.to_id].sort() : [e.from_id, e.to_id];
  return e.type + ':' + pair.join('>');
}

/**
 * Problems with a set of links, as sentences: an unknown competency, type or
 * status, a link to itself, the same link twice, a parallel within one
 * course, or a cycle among the approved prerequisites.
 */
function validate(edges, ids) {
  const problems = [];
  const seen = {};
  edges.forEach((e, i) => {
    const at = 'row ' + (i + 2) + ' (' + e.from_id + ' → ' + e.to_id + ')';
    if (!ids[e.from_id]) problems.push(at + ': ' + e.from_id + ' is not in the registry');
    if (!ids[e.to_id]) problems.push(at + ': ' + e.to_id + ' is not in the registry');
    if (TYPES.indexOf(e.type) === -1) problems.push(at + ': type "' + e.type + '" is not one of ' + TYPES.join(', '));
    if (STATUSES.indexOf(e.status) === -1) problems.push(at + ': status "' + e.status + '" is not one of ' + STATUSES.join(', '));
    if (e.from_id === e.to_id) problems.push(at + ': a competency linked to itself');
    if (e.type === 'PARALLEL' && e.from_id.split('-')[0] === e.to_id.split('-')[0]) problems.push(at + ': a parallel links the two courses, not one course');
    const k = linkKey(e);
    if (seen[k]) problems.push(at + ': the same link as row ' + seen[k]);
    else seen[k] = i + 2;
  });
  // Approved prerequisites must not loop back on themselves.
  const next = {};
  edges.filter((e) => e.type === 'PREREQUISITE' && e.status === 'APPROVED')
    .forEach((e) => { (next[e.from_id] = next[e.from_id] || []).push(e.to_id); });
  const state = {};
  const visit = (id, trail) => {
    if (state[id] === 'done') return;
    if (state[id] === 'open') { problems.push('approved prerequisites loop: ' + trail.concat(id).join(' → ')); return; }
    state[id] = 'open';
    (next[id] || []).forEach((n) => visit(n, trail.concat(id)));
    state[id] = 'done';
  };
  Object.keys(next).forEach((id) => visit(id, []));
  return problems;
}

/** The SOL mapping's parallels as links: [{ from_id, to_id, ... }]. */
function solParallels(file) {
  return readRows(file || SOL_MAPPING_FILE).filter((r) => r.mapping_type === 'PARALLEL_TRANSITIVE').map((r) => ({
    from_id: r['8177_task'], to_id: r.source_8175_task, type: 'PARALLEL', status: 'APPROVED',
    source: 'SOL transitive mapping', note: r.node || '' }));
}

function counts(edges) {
  const out = {};
  edges.forEach((e) => { const k = e.type + ' ' + e.status; out[k] = (out[k] || 0) + 1; });
  return out;
}

function writeGraph(edges) {
  fs.writeFileSync(GRAPH_FILE, writeCsv([HEADER].concat(edges.map((e) => HEADER.map((h) => e[h] || ''))), '\n'));
}

function main() {
  const args = process.argv.slice(2);
  const ids = registry();
  let edges = readRows(GRAPH_FILE);
  if (args.includes('--seed-parallels')) {
    const have = {};
    edges.forEach((e) => { have[linkKey(e)] = true; });
    const added = solParallels().filter((e) => !have[linkKey(e)] && (have[linkKey(e)] = true));
    edges = edges.concat(added);
    writeGraph(edges);
    console.log('Added ' + added.length + ' parallel link(s) from the SOL transitive mapping.');
  }
  if (args.includes('--pending')) {
    const pending = edges.filter((e) => e.status === 'PROPOSED');
    if (!pending.length) console.log('No proposed links.');
    pending.forEach((e) => console.log(e.type + '  ' + e.from_id + ' (' + (ids[e.from_id] || '?') + ')  →  ' +
      e.to_id + ' (' + (ids[e.to_id] || '?') + ')' + (e.note ? '\n    why: ' + e.note : '')));
    return;
  }
  const problems = validate(edges, ids);
  const c = counts(edges);
  console.log('Competency graph: ' + edges.length + ' link(s). ' + Object.keys(c).sort().map((k) => k + ' ' + c[k]).join(', '));
  problems.forEach((p) => console.log('  PROBLEM: ' + p));
  if (problems.length) process.exit(1);
}

if (require.main === module) main();

module.exports = { readRows, registry, validate, solParallels, linkKey, counts, GRAPH_FILE, HEADER, TYPES, STATUSES };
