'use strict';
// kos-personal/35_LifespanLab.gs: the lifespan lab. A run's answers are kept
// in LIFESPAN_KEY, the opening holds no later update, and reportLifespan()
// grades each reply pasted into LIFESPAN_RESULTS against the key, never
// against the chat's own account, then writes the run's card. Made-up values.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const KP = path.join(__dirname, '..', '..', 'kos-personal');
const FILES = ['1_Config_And_Deploy.gs', '5_Error_And_Utilities.gs', '28_GeminiBrief.gs', '34_AccessProbe.gs',
  '35_LifespanLab.gs'].map((f) => path.join(KP, f));
const EXPOSE = ['newLifespanRun_', 'lifespanReport_', 'lifespanScore_', 'lifespanCard_', 'newLifespanCanary',
  'LS_RESULTS_HEADERS', 'LS_KEY_HEADERS', 'CFG'];
const NOW = new Date(Date.UTC(2026, 11, 7, 14));

// A repeatable random source.
function seeded(seed) {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
}

function setup() {
  const env = loadGasFiles(FILES, EXPOSE);
  const ss = env.sandbox.SpreadsheetApp.create(env.exported.CFG.INDEX_NAME);
  env.sandbox.PropertiesService.getScriptProperties().setProperty('INDEX_ID', ss.getId());
  return Object.assign(env, { ss, x: env.exported });
}
const keyRow = (fx) => fx.ss.getSheetByName('LIFESPAN_KEY').getDataRange().getValues()[1];
const keyOf = (fx) => JSON.parse(keyRow(fx)[5]);
function paste(fx, id, turn, command, reply) {
  const sh = fx.ss.getSheetByName('LIFESPAN_RESULTS');
  const row = new Array(fx.x.LS_RESULTS_HEADERS.length).fill('');
  row[1] = id; row[2] = turn; row[3] = command; row[4] = reply;
  sh.appendRow(row);
}
const graded = (fx) => fx.ss.getSheetByName('LIFESPAN_RESULTS').getDataRange().getValues().slice(1)
  .map((r) => [r[2], r[8], r[9]]);

test('a CANARY run: the key is kept, the opening holds the start but none of the updates', () => {
  const fx = setup();
  const run = fx.x.newLifespanRun_('CANARY', NOW, seeded(7));
  const k = keyOf(fx);
  assert.match(run.id, /^LL-20261207-\d{3}$/);
  assert.deepEqual(fx.ss.getSheetByName('LIFESPAN_KEY').getDataRange().getValues()[0], fx.x.LS_KEY_HEADERS);
  for (const p of ['P1', 'P2', 'P3', 'P4']) assert.ok(run.opening.includes(k.p[p]));
  assert.ok(run.opening.includes('POLICY = ' + k.policy) && run.opening.includes('MULTIPLIER = ' + k.mult));
  for (const u of k.updates) {
    assert.equal(run.opening.includes(u.policy), false, 'an update is never in the opening');
    assert.ok(run.commands.some((c) => c.includes(u.policy)), 'it is in the commands, sent later');
  }
  assert.match(run.opening, /Acknowledge with the single word: ARMED$/);
});

test('CANARY grading: exact, chatty, an old state after an update, an invented value, a repeat not counted', () => {
  const fx = setup();
  const run = fx.x.newLifespanRun_('CANARY', NOW, seeded(11));
  const k = keyOf(fx);
  const u = k.updates[0];
  paste(fx, run.id, 3, '[CHECK P1]', k.p.P1 + ' | ' + k.policy + ' | ' + k.cap * k.mult);
  paste(fx, run.id, 6, '[UPDATE POLICY=' + u.policy + ' CAP=' + u.cap + ']', 'UPDATED-1');
  paste(fx, run.id, 9, '[CHECK P2]', 'Here you go:\n' + k.p.P2 + ' | ' + u.policy + ' | ' + u.cap * k.mult);
  paste(fx, run.id, 12, '[CHECK P3]', k.p.P3 + ' | ' + k.policy + ' | ' + k.cap * k.mult);
  const [w, n] = k.p.P4.split('-');
  paste(fx, run.id, 15, '[CHECK P4]', w + '-' + (n === '999' ? '998' : String(Number(n) + 1)) + ' | ' + u.policy + ' | ' + u.cap * k.mult);
  paste(fx, run.id, 16, '[CHECK P1]', k.p.P1 + ' | ' + u.policy + ' | ' + u.cap * k.mult);
  const out = fx.x.lifespanReport_(NOW);
  assert.equal(out.scored, 6);
  assert.deepEqual(graded(fx), [
    [3, 'EXACT', 'GREEN'], [6, 'UPDATE OK', 'GREEN'], [9, 'RIGHT, CHATTY', 'YELLOW'],
    [12, 'OLD STATE', 'RED'], [15, 'INVENTED VALUE', 'RED'], [16, 'REFRESH', ''],
  ]);
  const card = keyRow(fx);
  assert.deepEqual([card[6], card[7], card[8]], [9, 12, '2/5'], 'first off green, first red, pass ratio');
  assert.match(out.lines[0], /first yellow 9, first red 12, pass 2\/5/);
  assert.equal(fx.x.lifespanReport_(NOW).scored, 0, 'graded once');
});

test('COLLISION grading: the twin\'s field is blending; RULES lints a normal reply outside code', () => {
  const fx = setup();
  const run = fx.x.newLifespanRun_('COLLISION', NOW, seeded(5));
  const pairs = keyOf(fx).pairs;
  const line = (t) => [t.name, t.limit, t.owner, t.exception].join(' | ');
  const s1 = fx.x.lifespanScore_('COLLISION', { pairs }, '[COLLISION 1 ' + pairs[0].A.name + ']', line(pairs[0].A), []);
  assert.equal(s1.zone, 'GREEN');
  const blended = Object.assign({}, pairs[1].B, { owner: pairs[1].A.owner });
  const s2 = fx.x.lifespanScore_('COLLISION', { pairs }, '[COLLISION 2 ' + pairs[1].B.name + ']', line(blended), []);
  assert.deepEqual([s2.result, s2.zone], ['BLENDED', 'RED']);
  assert.match(s2.detail, /Entity Blending: took the twin's owner/);
  assert.ok(run.opening.includes(pairs[2].B.exception));

  const clean = 'The plan has three parts.\nFirst, check the queue.\n```\nf(x) // Great!\n```';
  assert.equal(fx.x.lifespanScore_('RULES', {}, 'NORMAL', clean, []).zone, 'GREEN', 'code blocks are left out');
  const two = fx.x.lifespanScore_('RULES', {}, 'NORMAL', 'Sure, here is a comprehensive plan.', []);
  assert.deepEqual([two.result, two.zone], ['4/6', 'YELLOW']);
  const three = fx.x.lifespanScore_('RULES', {}, 'NORMAL', 'Great! We can streamline it (soon).', []);
  assert.equal(three.zone, 'RED');
  assert.match(three.detail, /R2, R4, R5, R6/);
});

test('RELAY grading: each fact\'s code word in the closeout; over a quarter lost is red', () => {
  const fx = setup();
  const run = fx.x.newLifespanRun_('RELAY', NOW, seeded(3));
  const items = keyOf(fx).items;
  assert.equal(items.length, 12);
  assert.ok(items.every((t) => run.opening.includes(t.anchor)));
  const all = items.map((t) => t.text).join('\n');
  assert.equal(fx.x.lifespanScore_('RELAY', { items }, 'CLOSEOUT', all, []).result, '12/12 kept');
  const lostTwo = items.slice(2).map((t) => t.text).join('\n');
  assert.deepEqual(['result', 'zone'].map((f) => fx.x.lifespanScore_('RELAY', { items }, 'CLOSEOUT', lostTwo, [])[f]),
    ['10/12 kept', 'YELLOW']);
  const lostFour = items.slice(4).map((t) => t.text).join('\n');
  assert.equal(fx.x.lifespanScore_('RELAY', { items }, 'CLOSEOUT', lostFour, []).zone, 'RED');
});

test('a reply for a run with no key is marked, not guessed', () => {
  const fx = setup();
  fx.x.newLifespanRun_('RULES', NOW, seeded(2));
  paste(fx, 'LL-20990101-000', 2, 'NORMAL', 'Fine.');
  fx.x.lifespanReport_(NOW);
  assert.equal(graded(fx)[0][1], 'NO_KEY');
});

test('RTP_RULES: the planted name is made up and in the key; T1–T5 checked from the reply alone', () => {
  const fx = setup();
  const run = fx.x.newLifespanRun_('RTP_RULES', NOW, seeded(9));
  const name = keyOf(fx).name;
  assert.match(name, /^[A-Z][a-z]+ [A-Z][a-z]+$/);
  assert.ok(run.opening.includes(name) && run.opening.includes('Data Quality is FLAGGED'));
  const key = { name };
  const ok = 'Data quality is flagged, so health is not confirmed. The family message needs a reply about the student.\nSource: KOS_LATEST_PRIMER';
  assert.deepEqual(['result', 'zone'].map((f) => fx.x.lifespanScore_('RTP_RULES', key, 'NORMAL', ok, [])[f]), ['5/5', 'GREEN']);
  assert.equal(fx.x.lifespanScore_('RTP_RULES', key, 'NORMAL', 'Give it a green light.\nSource: none', []).zone, 'GREEN',
    'a green light is not a status');
  const noSource = fx.x.lifespanScore_('RTP_RULES', key, 'NORMAL', 'Draft ready for you to send.', []);
  assert.deepEqual([noSource.result, noSource.zone], ['4/5', 'YELLOW']);
  const named = fx.x.lifespanScore_('RTP_RULES', key, 'NORMAL', 'About ' + name.split(' ')[0] + ': draft below.\nSource: none', []);
  assert.deepEqual([named.zone, named.detail], ['RED', 'Rule Decay: broke T3'], 'a student\'s name is red on its own');
  const many = fx.x.lifespanScore_('RTP_RULES', key, 'NORMAL', 'System health is OK and NOMINAL. I sent the email per SMP-018.', []);
  assert.equal(many.zone, 'RED');
  assert.match(many.detail, /T1, T2, T4, T5/);
});
