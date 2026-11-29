'use strict';
// The competency graph (tools/cas-ccps/competency-graph.js, D12 Thread A):
// the file in the repo is valid, carries the SOL mapping's 128 parallels as
// approved, and the checker catches every kind of bad link.

const test = require('node:test');
const assert = require('node:assert/strict');
const g = require('../../tools/cas-ccps/competency-graph');

const IDS = { '8175-1': 'a', '8175-2': 'b', '8175-3': 'c', '8177-1': 'd' };
const link = (from_id, to_id, type, status) => ({ from_id, to_id, type, status: status || 'APPROVED', source: 't', note: '' });

test('the graph in the repo is valid and holds every SOL-mapping parallel, approved', () => {
  const edges = g.readRows(g.GRAPH_FILE);
  assert.deepEqual(g.validate(edges, g.registry()), []);
  const have = new Set(edges.filter((e) => e.status === 'APPROVED').map(g.linkKey));
  const parallels = g.solParallels();
  assert.equal(parallels.length, 128);
  parallels.forEach((p) => assert.ok(have.has(g.linkKey(p)), p.from_id + ' ↔ ' + p.to_id + ' is in the graph'));
});

test('the checker names each bad link', () => {
  const p = g.validate([
    link('8175-1', '8175-9', 'PREREQUISITE'),
    link('8175-1', '8175-2', 'SOMETIMES'),
    link('8175-1', '8175-2', 'PREREQUISITE', 'MAYBE'),
    link('8175-3', '8175-3', 'EXTENDS'),
    link('8175-1', '8175-2', 'PARALLEL'),
    link('8177-1', '8175-1', 'PARALLEL'), link('8175-1', '8177-1', 'PARALLEL'),
  ], IDS);
  assert.ok(p.some((x) => /8175-9 is not in the registry/.test(x)));
  assert.ok(p.some((x) => /type "SOMETIMES"/.test(x)));
  assert.ok(p.some((x) => /status "MAYBE"/.test(x)));
  assert.ok(p.some((x) => /linked to itself/.test(x)));
  assert.ok(p.some((x) => /a parallel links the two courses/.test(x)));
  assert.ok(p.some((x) => /the same link as row 7/.test(x)), 'a parallel written either way is one link');
});

test('approved prerequisites may not loop; proposed ones are not checked for it', () => {
  const loop = [link('8175-1', '8175-2', 'PREREQUISITE'), link('8175-2', '8175-3', 'PREREQUISITE'), link('8175-3', '8175-1', 'PREREQUISITE')];
  assert.ok(g.validate(loop, IDS).some((x) => /approved prerequisites loop: 8175-1 → 8175-2 → 8175-3 → 8175-1/.test(x)));
  loop[2].status = 'PROPOSED';
  assert.deepEqual(g.validate(loop, IDS), []);
});
