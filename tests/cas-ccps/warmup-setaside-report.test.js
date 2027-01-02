'use strict';
// The warm-up set-aside report (41e): why Flow 3 and 4 returns were set
// aside, each reason with its count, over the 14 days WarmUpFlowReturn
// keeps. A fallback the morning check made (no answer from Studio) is a
// missing return, counted apart. Reasons only: detail in parentheses and
// quoted words are dropped, and no output or queue ID appears.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const ROOT = path.join(__dirname, '..', '..');
const PROJECT = require('../../tools/gas-lint/project-map.json')['cas-ccps:central-ledger'];
const FILES = PROJECT.files.map((f) => path.join(ROOT, f));

function setup() {
  const env = loadGasFiles(FILES, ['warmUpSetAsides_', 'wsaReason_', 'WFB_RETURN_HEADERS']);
  const ss = env.sandbox.SpreadsheetApp.create('Central Ledger');
  const tab = ss.insertSheet('WarmUpFlowReturn');
  tab.appendRow(env.exported.WFB_RETURN_HEADERS);
  return Object.assign(env, { ss, tab, x: env.exported });
}
const NOW = new Date(2026, 11, 6, 12);
const D = (days) => new Date(NOW.getTime() - days * 86400000);

test('per flow: returns, jobs answered more than once, applied, set aside by reason, missing apart', () => {
  const fx = setup();
  const add = (at, flow, id, raw, status, error) => fx.tab.appendRow([at, flow, id, raw, status, 1, error]);
  add(D(1), 3, 'WUQ-1', 'A good warm-up?', 'HARVESTED', '');
  add(D(1), 3, 'WUQ-2', 'Some text.', 'HARVESTED', 'ANCHOR_FALLBACK: asks no question');
  add(D(1), 3, 'WUQ-2', 'Some text again.', 'HARVESTED', 'ANCHOR_FALLBACK: asks no question');
  add(D(2), 3, 'WUQ-3', '- a\n- b', 'HARVESTED', 'ANCHOR_FALLBACK: is a list');
  add(D(2), 3, 'WUQ-4', 'x', 'HARVESTED', 'ANCHOR_FALLBACK: contains the prompt\'s own wording ("your task is")');
  add(D(2), 3, 'WUQ-5', 'y', 'HARVESTED', 'ANCHOR_FALLBACK: SUSPECT_FABRICATION: the output shares none of the lesson\'s distinguishing words (marketing, brand)');
  add(D(3), 3, 'WUQ-6', '', 'HARVESTED', 'ANCHOR_FALLBACK: no warm-up from Studio by the 6:15 morning check');
  add(D(3), 3, 'WUQ-7', 'z', 'FAILED', 'DOC_CREATE_FAILED: Service error (doc 1AbC)');
  add(D(3), 3, 'WUQ-8', '', 'PENDING', '');
  add(D(20), 3, 'WUQ-OLD', 'old', 'HARVESTED', 'ANCHOR_FALLBACK: is a list');
  add(D(1), 4, 'WUQ-9', '{"grammar":3}', 'HARVESTED', '');
  add(D(1), 4, 'WUQ-10', '', 'FAILED', 'no return from Studio after 2 retries'); // 41g's own row
  const r = fx.x.warmUpSetAsides_(fx.ss, NOW, 14);
  const f3 = r.flows['3'];
  assert.deepEqual([f3.returns, f3.jobs, f3.retried, f3.applied, f3.setAside, f3.missing], [9, 8, 1, 1, 6, 1]);
  assert.deepEqual(JSON.parse(JSON.stringify(f3.reasons)), {
    "asks no question (the teacher's anchor went out)": 2,
    "is a list (the teacher's anchor went out)": 1,
    "contains the prompt's own wording (the teacher's anchor went out)": 1,
    "SUSPECT_FABRICATION: the output shares none of the lesson's distinguishing words (the teacher's anchor went out)": 1,
    'DOC_CREATE_FAILED': 1,
  });
  assert.match(r.lines[0], /^Flow 3, last 14 days: 9 returns for 8 jobs \(1 answered more than once\); applied 1, set aside 6 \(67%\), never answered 1\.$/);
  assert.match(r.lines[1], /^ {2}2 \(22%\): asks no question/);
  assert.match(r.lines.find((l) => l.startsWith('Flow 4')), /2 returns for 2 jobs .* applied 1, set aside 0 \(0%\), never answered 1\.$/);
  const all = r.lines.join('\n');
  for (const leak of ['WUQ-', 'your task is', 'marketing', '1AbC', 'Some text']) assert.equal(all.includes(leak), false, leak);
});

test('no tab or no returns: said, not guessed', () => {
  const fx = setup();
  const r = fx.x.warmUpSetAsides_(fx.ss, NOW, 14);
  assert.deepEqual(r.lines, ['Flow 3: no returns in the last 14 days.', 'Flow 4: no returns in the last 14 days.']);
  assert.equal(fx.x.wsaReason_(''), '(no reason recorded)');
});
