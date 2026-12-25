'use strict';
// tools/clasp-sync/install-files.js finds the files the setup wizard made, so
// run.js --bind needs no link. Pins: the IDs come from the Manual's Doc, each
// checked (a spreadsheet, this account's own, not in the trash); a Doc with no
// wizard page yet is "waiting"; a Doc that can't be read falls back to one
// exact name match; anything unsure is a problem, never a guess; it only
// reads. That it reads the wizard's real page: setup-wizard.test.js. Drive is
// an in-memory stand-in behind fetch.

const test = require('node:test');
const assert = require('node:assert/strict');
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { driveClient } = require('../../tools/notebook-publish/publish.js');
const { findWizardFiles, wizardFinished } = require('../../tools/clasp-sync/install-files.js');

const SHEET = 'application/vnd.google-apps.spreadsheet';
const LEDGER = 'LEDGERxxxxxxxxxxxxxxxxxx1', RUBRIC = 'RUBRICxxxxxxxxxxxxxxxxxx2', DOC = 'MANUALxxxxxxxxxxxxxxxxxx3';
const page = (ledger, rubric) => `Technical Reference\r\nCentral Ledger SS ID:  ${ledger}\r\nAdmin Root Folder ID:  FOLDER\r\n` +
  `Master Rubric Response SS ID:  ${rubric}\r\nRubric Response SS ID:  TEACHERCOPYxxxxxxxxxxxxxx\r\n`;

/** Like Drive: only the fields the request names. */
const only = (f, fields) => Object.fromEntries(fields.split(',').map((k) => [k, f[k]]));

/** doc: the Manual's text, or null when this sign-in can't read it. files: [{ id, name, ... }] in Drive. */
async function drive(doc, files) {
  const calls = [];
  const res = (body, status = 200) => ({ ok: status < 300, status, json: async () => body, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });
  const all = files.map((f) => ({ mimeType: SHEET, trashed: false, ownedByMe: true, ...f }));
  const client = await driveClient({ client_id: 'c', refresh_token: 'r' }, async (url, init = {}) => {
    if (url.startsWith('https://oauth2.googleapis.com/')) return res({ access_token: 'T' });
    calls.push(init.method || 'GET');
    const u = new URL(url), id = (/\/files\/([^/?]+)/.exec(u.pathname) || [])[1];
    if (id && u.pathname.endsWith('/export')) return id === DOC && doc !== null ? res(doc) : res({ error: { message: 'File not found: ' + id } }, 404);
    if (id) {
      const f = all.find((x) => x.id === id);
      return f ? res(only(f, u.searchParams.get('fields'))) : res({ error: { message: 'File not found: ' + id } }, 404);
    }
    const q = u.searchParams.get('q');
    assert.match(q, /mimeType='application\/vnd\.google-apps\.spreadsheet' and trashed=false and 'me' in owners$/);
    const words = /^name contains '([^']+)'/.exec(q)[1];
    return res({ files: all.filter((f) => f.ownedByMe && !f.trashed && f.name.includes(words)).map((f) => only(f, /files\(([^)]*)\)/.exec(u.searchParams.get('fields'))[1])) });
  });
  return Object.assign(client, { calls });
}
const LEDGER_FILE = { id: LEDGER, name: 'Example High — Assignment System Ledger' };
const RUBRIC_FILE = { id: RUBRIC, name: 'MASTER — Rubric Response Sheet' };

test('it finds the wizard\'s two files from the Manual\'s page, and only reads', async () => {
  const d = await drive(page(LEDGER, RUBRIC), [LEDGER_FILE, RUBRIC_FILE, { id: 'OTHERxxxxxxxxxxxxxxxxxxx', name: 'Old — Assignment System Ledger' }]);
  assert.deepEqual(await findWizardFiles(d, DOC), { found: {
    'central-ledger': LEDGER_FILE, 'rubric-response-sheet': RUBRIC_FILE }, waiting: false, problems: {} });
  assert.ok(d.calls.every((m) => m === 'GET'));
});

test('a Manual the wizard hasn\'t written to yet: waiting, whatever else is in Drive', async () => {
  const d = await drive('CAS - Unified Manual\r\n', [LEDGER_FILE, RUBRIC_FILE]);
  assert.deepEqual(await findWizardFiles(d, DOC), { found: {}, waiting: true, problems: {} });
});

test('wizardFinished: only its last page counts; null when the Doc can\'t be read', async () => {
  assert.equal(await wizardFinished(await drive(page(LEDGER, RUBRIC), []), DOC), false, 'the page before it, written while it still asks questions');
  assert.equal(await wizardFinished(await drive(page(LEDGER, RUBRIC) + 'Teacher Folder ID:  FOLDERxxxxxxxxxxxxxxxxxxxx\r\n', []), DOC), true);
  assert.equal(await wizardFinished(await drive('My notes: Teacher Folder ID:  x', []), DOC), false);
  assert.equal(await wizardFinished(await drive(null, []), DOC), null);
});

test('a named file that is trashed, someone else\'s, not a spreadsheet or unreadable is a problem, not used', async () => {
  const why = async (ledger) => (await findWizardFiles(await drive(page(LEDGER, RUBRIC), [RUBRIC_FILE].concat(ledger ? [{ ...LEDGER_FILE, ...ledger }] : [])), DOC));
  for (const [f, re] of [[{ trashed: true }, /in the trash/], [{ ownedByMe: false }, /does not own it/],
    [{ mimeType: 'application/pdf' }, /not a spreadsheet/], [null, /can't be read \(Drive answered 404: deleted, or not this account's\)$/]]) {
    const r = await why(f);
    assert.match(r.problems['central-ledger'], re);
    assert.deepEqual(Object.keys(r.found), ['rubric-response-sheet'], 'the other one is still found');
    assert.doesNotMatch(r.problems['central-ledger'], /\n/, 'one line: run.js shows the last line');
  }
  const half = await findWizardFiles(await drive(page('—', RUBRIC), [RUBRIC_FILE]), DOC);
  assert.match(half.problems['central-ledger'], /does not name the Central Ledger/);
});

test('a Manual that can\'t be read, or isn\'t known: one exact name match counts, none or two is a problem', async () => {
  const lookalike = { id: 'COPYxxxxxxxxxxxxxxxxxxxxx', name: 'Assignment System Ledger notes' };
  for (const id of [DOC, '']) {
    const r = await findWizardFiles(await drive(null, [LEDGER_FILE, RUBRIC_FILE, lookalike]), id);
    assert.deepEqual(r.found, { 'central-ledger': LEDGER_FILE, 'rubric-response-sheet': RUBRIC_FILE });
  }
  const two = await findWizardFiles(await drive(null, [LEDGER_FILE, { ...LEDGER_FILE, id: 'SECONDxxxxxxxxxxxxxxxxxxx' }]), DOC);
  assert.deepEqual(two.found, {});
  assert.match(two.problems['central-ledger'], /2 files are named like the Central Ledger/);
  assert.match(two.problems['rubric-response-sheet'], /no file is named like the MASTER Rubric Response sheet/);
});

test('run as run.js runs it: clasp\'s own sign-in, and one last line of JSON; no Manual named is one line of error', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inst-files-'));
  try {
    fs.writeFileSync(path.join(dir, 'rc.json'), JSON.stringify({ tokens: { default: { client_id: 'c', refresh_token: 'r' } } }));
    fs.writeFileSync(path.join(dir, 'fetch.js'), `
      const files = ${JSON.stringify([LEDGER_FILE, RUBRIC_FILE].map((f) => ({ mimeType: SHEET, trashed: false, ownedByMe: true, ...f })))};
      globalThis.fetch = async (url) => {
        const u = String(url);
        const body = u.includes('oauth2') ? { access_token: 'T' } : u.includes('/${DOC}/export') ? ${JSON.stringify(page(LEDGER, RUBRIC))} : files.find((f) => u.includes('/files/' + f.id));
        return { ok: !!body, status: body ? 200 : 404, json: async () => body, text: async () => String(body) };
      };`);
    const go = (...args) => cp.spawnSync(process.execPath, ['--require', path.join(dir, 'fetch.js'), path.join(__dirname, '..', '..', 'tools', 'clasp-sync', 'install-files.js'), ...args],
      { encoding: 'utf8', env: { ...process.env, clasp_config_auth: path.join(dir, 'rc.json') } });
    const r = go('--manual', DOC);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout.trim().split('\n').pop()).found, { 'central-ledger': LEDGER_FILE, 'rubric-response-sheet': RUBRIC_FILE });
    const none = go();
    assert.equal(none.status, 1);
    assert.match(none.stderr, /^--manual <the Manual's Doc ID> is required\n$/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
