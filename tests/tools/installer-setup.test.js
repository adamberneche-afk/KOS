'use strict';
// tools/installer/setup.js, the setup walkthrough ("Set up KOS.cmd"), against
// a stand-in for the person, the browser, Google and the kos commands. Pins:
// the order of a whole setup; it carries on where it stopped; what only the
// person can see counts when they type the word, never on Enter alone; a
// command that fails is tried again, not passed; the Apps Script switch, off,
// is turned on before anything is made; the wrong account never goes on; it
// prints plain ASCII and no file ID outside a link.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');
const run = require('../../tools/clasp-sync/run.js');
const { setup, readApiSwitch, readPermissionMissing, openCommand, Closed, STEPS, PROGRESS_FILE } = require('../../tools/installer/setup.js');

const ROOT = path.join(__dirname, '..', '..');
const ME = ['teacher.two', 'example.org'].join('@');
const OTHER = ['someone.else', 'example.org'].join('@');
const HOME = ['pat', 'gmail.com'].join('@');
const editor = (id) => 'https://script.google.com/d/' + id + '/edit';
const LEDGER = 'LEDGERFILExxxxxxxxxxxxxx1', DOC = 'MANUALDOCxxxxxxxxxxxxxxx1';

/**
 * A new account and an empty install folder. answers: [part of the question,
 * the reply] for what isn't a plain Enter or "done"; a reply of Closed closes
 * the window there. fail: { 'push': n } makes that command fail n times.
 */
function world(o = {}) {
  const registry = o.registry || path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'kos-setup-test-')), 'KOS-install');
  const cas = (p, f) => path.join(registry, 'cas-ccps', p, f);
  const put = (p, f, text) => { fs.mkdirSync(path.dirname(cas(p, f)), { recursive: true }); fs.writeFileSync(cas(p, f), text); };
  const g = { who: '', apiOn: true, wizard: false, ...o.google };
  const fail = { ...(o.fail || {}) }, answers = (o.answers || []).slice();
  const w = { registry, where: { registry, code: ROOT }, g, said: [], asked: [], opened: [], ran: [], cas, put, pauses: 0 };
  w.say = (t) => w.said.push(t);
  w.ask = async (q) => {
    assert.ok(w.asked.push(q.trim()) < 200, 'it asks for ever: ' + q);
    const at = answers.findIndex(([part]) => q.includes(part));
    const reply = at === -1 ? (/Type done/.test(q) ? 'done' : '') : answers.splice(at, 1)[0][1];
    if (reply === Closed) throw new Closed();
    return reply;
  };
  w.open = (url) => { w.opened.push(url); assert.ok(openCommand(url, 'win32'), 'a link the browser command takes: ' + url); };
  w.account = () => g.who;
  w.apiSwitch = async (id) => { w.askedApi = (w.askedApi || []).concat(id); return o.apiUnclear || g.apiOn ? 'ok' : 'off'; };
  w.permissionMissing = async () => !!g.boxLeft;
  w.wizardDone = async (doc) => (o.docUnreadable || !doc ? null : g.wizard);
  w.pause = async (s) => { w.pauses++; assert.ok(w.pauses < 50, 'it waits for ever'); return (o.onPause || (() => { g.apiOn = true; g.wizard = true; return null; }))(g, s); };
  w.kos = (args) => {
    const cmd = args.join(' ');
    w.ran.push(cmd);
    if (fail[args[0]]) { fail[args[0]]--; return 1; }
    if (cmd === 'login') { g.who = (o.logins || []).shift() || ME; g.boxLeft = false; }
    else if (cmd === 'logout') g.who = '';
    else if (args[0] === 'start') {
      fs.mkdirSync(registry, { recursive: true });
      fs.writeFileSync(path.join(registry, run.INSTALL_FILE), JSON.stringify({ name: args[1], account: g.who, projects: run.CAS_INSTALL_PROJECTS }));
    } else if (cmd === 'bind') {
      if (!g.apiOn) return run.API_OFF_EXIT;
      const manualThere = fs.existsSync(cas('unified-manual', '.clasp.json')); // run.js looks for the wizard's files only then
      const bind = (p, extra) => { if (!fs.existsSync(cas(p, '.clasp.json'))) put(p, '.clasp.json', JSON.stringify({ scriptId: 'SCRIPT-' + p, ...extra })); };
      bind('teacher-dashboard'); bind('student-dashboard'); bind('unified-manual', { parentId: DOC }); bind('master-student-template', { parentId: 'TEMPLATE' });
      if (g.wizard && manualThere) { bind('central-ledger', { parentId: LEDGER }); bind('rubric-response-sheet', { parentId: 'RUBRIC' }); }
    } else if (args[0] === 'bind') { // a link for one bound by hand
      const [p, link] = args[1].split('=');
      const id = (/\/d\/([\w-]+)/.exec(link) || [])[1];
      if (!id) return 1;
      put(p, '.clasp.json', JSON.stringify({ scriptId: 'SCRIPT-' + p, parentId: id }));
    } else if (cmd === 'push') {
      put('teacher-dashboard', 'deployments.txt', 'AKfyTEACHER\n');
      put('student-dashboard', 'deployments.txt', 'AKfySTUDENT\n');
    }
    return 0;
  };
  w.setup = () => setup(w, w.where);
  w.progress = () => Object.keys(JSON.parse(fs.readFileSync(path.join(registry, PROGRESS_FILE), 'utf8')));
  w.text = () => w.said.concat(w.asked).join('\n');
  return w;
}
const again = (w, o = {}) => world({ registry: w.registry, google: { ...w.g }, ...o });

test('a whole setup: every command, page and question, in order', async () => {
  const w = world();
  assert.equal(await w.setup(), 0);
  assert.deepEqual(w.ran, ['login', 'start KOS', 'bind', 'push --only unified-manual', 'bind', 'push']);
  assert.deepEqual(w.opened, [
    `https://docs.google.com/document/d/${DOC}/edit`,
    editor('SCRIPT-teacher-dashboard'),
    editor('SCRIPT-student-dashboard'),
    'https://script.google.com/a/macros/example.org/s/AKfyTEACHER/exec',
    `https://docs.google.com/spreadsheets/d/${LEDGER}/edit`,
  ]);
  assert.deepEqual(w.progress(), ['manual', 'push', 'approve teacher-dashboard', 'approve student-dashboard', 'classes', 'finish']);
  const heads = w.said.join('\n').match(/Step \d of \d: .*/g);
  assert.deepEqual(heads, STEPS.map(([t], i) => `Step ${i + 1} of ${STEPS.length}: ${t}`));
  assert.match(w.said[w.said.length - 1], /KOS is set up[\s\S]*AKfyTEACHER\/exec[\s\S]*step 8[\s\S]*step 9[\s\S]*step 10/);
});

test('what it says is plain ASCII, fits the window, and shows an ID only in a link', async () => {
  const w = world({ google: { apiOn: false }, fail: { push: 1 } });
  await w.setup();
  const lines = w.text().replaceAll(ROOT, '').split('\n');
  assert.deepEqual(lines.filter((l) => /[^\x20-\x7E]/.test(l)), []);
  assert.deepEqual(lines.filter((l) => l.length > 100 && !l.includes('https://')), []);
  assert.deepEqual(lines.filter((l) => new RegExp([LEDGER, DOC, 'SCRIPT-', 'AKfy'].join('|')).test(l) && !l.includes('https://')), []);
});

test('closed and opened again anywhere, it carries on: nothing is made, pushed or approved twice', async () => {
  // Close it at each question in turn; the second run finishes.
  const full = world();
  await full.setup();
  for (let i = 0; i < full.asked.length; i++) {
    const w = world();
    const ask = w.ask;
    let n = 0;
    w.ask = async (q) => { if (n++ === i) throw new Closed(); return ask(q); };
    await assert.rejects(w.setup(), Closed);
    const next = again(w);
    assert.equal(await next.setup(), 0, 'stopped at: ' + full.asked[i]);
    const ran = w.ran.concat(next.ran);
    for (const once of ['login', 'start KOS', 'push --only unified-manual', 'push']) {
      assert.equal(ran.filter((c) => c === once).length, 1, `${once}, stopped at: ${full.asked[i]}`);
    }
    const done = w.asked.filter((q) => q.startsWith('Type done')).length;
    assert.equal(done + next.asked.filter((q) => q.startsWith('Type done')).length, 4, 'each word typed once');
  }
  const over = again(full);
  assert.equal(await over.setup(), 0);
  assert.deepEqual([over.ran, over.asked, over.opened], [[], [], []], 'all done: it asks nothing');
});

test('Enter alone, or another word, never counts as done; "open" opens the page again', async () => {
  const w = world({ answers: [['log says', ''], ['log says', 'yes'], ['log says', 'OPEN'], ['log says', ' Done ']] });
  await w.setup();
  assert.equal(w.asked.filter((q) => q.includes('log says')).length, 5, 'four for the first dashboard, one for the second');
  assert.equal(w.opened.filter((u) => u.includes('SCRIPT-teacher-dashboard')).length, 2);
  assert.match(w.text(), /Type done, or open, then press Enter/);
});

test('the Apps Script switch, off: it is turned on before anything is made, and checked until Google agrees', async () => {
  let waits = 0;
  const w = world({ google: { apiOn: false }, onPause: (g) => { if (++waits === 3) g.apiOn = true; g.wizard = waits > 3; return null; } });
  await w.setup();
  assert.equal(w.opened[0], 'https://script.google.com/home/usersettings');
  assert.equal(w.ran.filter((c) => c === 'bind').length, 2, 'never tried while it was off');
  assert.ok(waits >= 3);
  assert.match(w.text(), /can take a few minutes to notice[\s\S]*It is on\./);
});

test('a switch only the first command finds off: the page once, then "try again" until it works', async () => {
  const w = world({ google: { apiOn: false }, apiUnclear: true });
  const kos = w.kos;
  w.kos = (args) => { if (w.ran.filter((c) => c === 'bind').length === 3) w.g.apiOn = true; return kos(args); };
  await w.setup();
  assert.equal(w.ran.filter((c) => c === 'bind').length, 5, 'three refused, then the two that work');
  assert.equal(w.opened.filter((u) => u.includes('usersettings')).length, 1);
  assert.equal(w.asked.filter((q) => q.startsWith('Press Enter to try again')).length, 2);
  assert.doesNotMatch(w.text(), /That didn't finish|It is on\./);
});

test('the switch turned on in another account: Enter says which one it must be, "open" opens the page again', async () => {
  let n = 0;
  const w = world({ google: { apiOn: false, wizard: true }, onPause: (g) => { n++; if (n === 4) g.apiOn = true; return [null, '', 'Open', ''][n - 1]; } });
  await w.setup();
  assert.equal(n, 4);
  assert.match(w.said.find((t) => t.includes('A settings page opens')), new RegExp('It must be in ' + ME));
  assert.equal(w.said.filter((t) => t.includes(`still says it is off for ${ME}`)).length, 1, 'for Enter while it is off, not each check');
  assert.equal(w.opened.filter((u) => u.includes('usersettings')).length, 2);
});

test('a sign-in with a box left unticked is made again, whoever signs in then is checked too, and no install starts before', async () => {
  const w = world({ google: { who: ME, boxLeft: true }, logins: [HOME, ME] });
  await w.setup();
  assert.deepEqual(w.ran.slice(0, 5), ['logout', 'login', 'logout', 'login', 'start KOS']);
  assert.match(w.text(), /left out a permission.*tick every box/);
  assert.match(w.text(), /is a personal account/);
  assert.equal(run.readInstall(w.registry).account, ME);
  // The same on an install already begun.
  const later = again(w, { google: { ...w.g, boxLeft: true } });
  await later.setup();
  assert.deepEqual(later.ran, ['logout', 'login']);
});

test('a command that keeps failing for the sign-in: "signin" signs in again, then it is tried again', async () => {
  const w = world({ fail: { bind: 2 }, answers: [['type signin', ''], ['type signin', ' Signin ']] });
  await w.setup();
  assert.deepEqual(w.ran.slice(0, 8), ['login', 'start KOS', 'bind', 'bind', 'logout', 'login', 'bind', 'push --only unified-manual']);
});

test('an install whose files were bound by hand: it asks for the ones it needs before it pushes, until it has them', async () => {
  const w = world({ google: { who: ME, wizard: true }, answers: [['paste it here', 'the ledger'], ['paste it here', ''],
    ['paste it here', `https://docs.google.com/spreadsheets/d/${LEDGER}/edit?gid=0#gid=0`], ['paste it here', 'https://docs.google.com/document/d/TEMPLATE1/edit']] });
  w.kos(['start', 'KOS']);
  for (const p of ['teacher-dashboard', 'student-dashboard', 'unified-manual', 'master-student-template', 'central-ledger', 'rubric-response-sheet']) {
    w.put(p, '.clasp.json', JSON.stringify({ scriptId: 'SCRIPT-' + p }));
  }
  await w.setup();
  const push = w.ran.indexOf('push');
  assert.equal(w.ran.filter((c, i) => i < push && c.startsWith('bind central-ledger=')).length, 2);
  assert.equal(w.ran.filter((c, i) => i < push && c.startsWith('bind master-student-template=')).length, 1);
  assert.match(w.text(), /which file is your Central Ledger/);
  assert.equal(w.opened[w.opened.length - 1], `https://docs.google.com/spreadsheets/d/${LEDGER}/edit`);
});

test('the account: a personal one, the wrong one or a "no" signs in again; only the install\'s own goes on', async () => {
  const w = world({ google: { who: OTHER }, logins: [HOME, ME], answers: [['Is that the school account', 'no']] });
  await w.setup();
  assert.deepEqual(w.ran.slice(0, 5), ['logout', 'login', 'logout', 'login', 'start KOS']);
  assert.match(w.text(), /is a personal account\. KOS needs your school account/);
  assert.equal(run.readInstall(w.registry).account, ME);

  const later = again(w, { google: { ...w.g, who: OTHER }, logins: [OTHER, ME] });
  await later.setup();
  assert.deepEqual(later.ran, ['logout', 'login', 'logout', 'login']);
  assert.match(later.text(), new RegExp(`belongs to ${ME}, and you're signed in as ${OTHER}`));
});

test('a command that fails is tried again, and its step is not passed until it works', async () => {
  const w = world({ fail: { start: 1, push: 2 } });
  await w.setup();
  assert.deepEqual(w.ran, ['login', 'start KOS', 'start KOS', 'bind', 'push --only unified-manual', 'push --only unified-manual',
    'push --only unified-manual', 'bind', 'push']);
  assert.equal(w.text().match(/That didn't finish/g).length, 3);

  // A push that says it worked but left a dashboard with no address didn't do its job.
  const half = world();
  const kos = half.kos;
  half.kos = (args) => {
    const code = kos(args);
    if (args.join(' ') === 'push' && half.ran.filter((c) => c === 'push').length === 1) fs.rmSync(half.cas('student-dashboard', 'deployments.txt'));
    return code;
  };
  await half.setup();
  assert.equal(half.ran.filter((c) => c === 'push').length, 2);
});

test('the wizard: it waits for the last page; Enter checks at once; a Doc it can\'t read takes the word', async () => {
  let n = 0;
  const w = world({ onPause: (g) => { n++; if (n === 4) g.wizard = true; return [null, '', 'open', null][n - 1]; } });
  await w.setup();
  assert.equal(n, 4);
  assert.equal(w.text().match(/Not done yet/g).length, 1);
  assert.equal(w.opened.filter((u) => u.includes(DOC)).length, 2, '"open" opens the Doc again');
  assert.ok(!w.asked.some((q) => q.includes('wizard says it is done')));

  // Once read, a Doc that stops answering is a network that blinked: it goes on waiting.
  let looks = 0;
  const blink = world({ google: { wizard: true }, onPause: () => null });
  blink.wizardDone = async () => [false, false, null, null, true][looks++];
  await blink.setup();
  assert.equal(looks, 5);
  assert.ok(!blink.asked.some((q) => q.includes('wizard says it is done')));

  const blind = world({ docUnreadable: true, google: { wizard: true } });
  await blind.setup();
  assert.equal(blind.pauses, 0);
  assert.ok(blind.asked.some((q) => q.includes('Type done when the wizard says it is done')));

  const already = world({ google: { wizard: true } });
  await already.setup();
  assert.ok(!already.opened.some((u) => u.includes('/document/')), 'done before it asked: the Doc isn\'t opened');
});

test('classes: skipped, they come back next time; "approve" does the Teacher Dashboard\'s approval again', async () => {
  const w = world({ answers: [['classes are saved', 'approve'], ['classes are saved', 'skip']] });
  await w.setup();
  assert.equal(w.opened.filter((u) => u.includes('SCRIPT-teacher-dashboard')).length, 2);
  assert.equal(w.opened.filter((u) => u.includes('AKfyTEACHER')).length, 2, 'then the dashboard again');
  assert.match(w.text(), /Skipped\. This step comes back/);
  assert.match(w.said[w.said.length - 1], /Four things are left[\s\S]*step 6 .*add your classes\n {2}step 8/);
  assert.ok(!w.progress().includes('classes') && w.progress().includes('finish'));
  const next = again(w);
  await next.setup();
  assert.deepEqual(next.asked.length, 2);
  assert.ok(next.progress().includes('classes'));
  assert.match(next.said[next.said.length - 1], /Three things are left/);
  assert.doesNotMatch(next.said[next.said.length - 1], /step 6/);
});

test('readPermissionMissing: one kos needs, left out; one it doesn\'t, or no list from Google, is not', async () => {
  const given = (...names) => async () => ({ ok: true, json: async () => ({ access_token: 'T',
    ...(names.length ? { scope: names.map((s) => 'https://www.googleapis.com/auth/' + s).join(' ') } : {}) }) });
  const creds = { client_id: 'c', refresh_token: 'r' };
  const all = ['userinfo.email', 'script.projects', 'script.deployments', 'drive.file', 'drive.metadata.readonly'];
  assert.equal(await readPermissionMissing(creds, given(...all)), false, 'cloud-platform and the rest are not needed');
  for (const s of all.slice(1)) assert.equal(await readPermissionMissing(creds, given(...all.filter((x) => x !== s))), true, s);
  assert.equal(await readPermissionMissing(creds, given()), false);
});

test('readApiSwitch: off is read from Google\'s answer; it asks for one script, by GET', async () => {
  const calls = [];
  const google = (status, message) => async (url, init = {}) => {
    calls.push([init.method || 'GET', url]);
    if (url.startsWith('https://oauth2.googleapis.com/')) return { ok: true, json: async () => ({ access_token: 'T' }) };
    assert.equal(init.headers.Authorization, 'Bearer T');
    return { ok: status === 200, status, text: async () => JSON.stringify({ error: { code: status, message } }) };
  };
  const creds = { client_id: 'c', refresh_token: 'r' };
  const off = 'User has not enabled the Apps Script API. Enable it by visiting https://script.google.com/home/usersettings then retry.';
  assert.equal(await readApiSwitch('S1', creds, google(403, off)), 'off');
  assert.equal(await readApiSwitch('S1', creds, google(403, 'Request had insufficient authentication scopes.')), 'ok', 'not what it asks');
  assert.equal(await readApiSwitch('S1', creds, google(200, '')), 'ok');
  assert.equal(await readApiSwitch('', creds, google(404, 'Requested entity was not found.')), 'ok');
  assert.deepEqual(calls.filter(([, u]) => u.includes('script.googleapis')).map(([m, u]) => [m, u.replace(/.*projects\//, '')]),
    [['GET', 'S1'], ['GET', 'S1'], ['GET', 'S1'], ['GET', 'kos-setup-asks-for-a-script-that-does-not-exist']]);
});

test('openCommand: a plain https link only, quoted for a Windows command window', () => {
  assert.deepEqual(openCommand('https://script.google.com/d/A_b-1/edit', 'win32'),
    { file: 'cmd', args: ['/d', '/s', '/c', '"start "" "https://script.google.com/d/A_b-1/edit""'], verbatim: true });
  assert.equal(openCommand('https://x.example/a', 'darwin').file, 'open');
  assert.equal(openCommand('https://x.example/a', 'linux').file, 'xdg-open');
  for (const bad of ['http://x.example/a', 'https://x.example/a"&calc', 'https://x.example/%PATH%', 'calc', '']) {
    assert.equal(openCommand(bad, 'win32'), null, bad);
  }
});

test('kos setup itself: with no input left it stops, says how to carry on, and exits 1', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kos-setup-real-'));
  const r = cp.spawnSync(process.execPath, [path.join(ROOT, 'tools', 'installer', 'kos.js'), 'setup'],
    { encoding: 'utf8', input: '', timeout: 30000, env: { ...process.env, KOS_REGISTRY: path.join(dir, 'KOS-install'), HOME: dir, USERPROFILE: dir } });
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /Step 1 of 8: Sign in to Google[\s\S]*Press Enter to open the sign-in page:[\s\S]*Stopped\. Open "Set up KOS" again/);
  assert.equal(fs.existsSync(path.join(dir, 'KOS-install')), false, 'nothing written');
});

test('the dashboards\' first file is the approval, with one function to run; it checks, sets up the report and says so', () => {
  const { loadGasFiles } = require('../harness/gas-sandbox');
  const MAP = require('../../tools/gas-lint/project-map.json');
  for (const [p, title] of [['teacher-dashboard', 'Teacher'], ['student-dashboard', 'Student']]) {
    const m = MAP['cas-ccps:' + p];
    // clasp pushes files in this order, and the editor opens on the first.
    const first = m.files.concat(m.html || []).map((f) => path.basename(f)).sort((a, b) => a.localeCompare(b))[0];
    assert.equal(first, '00_ApproveKos.js', p);
    const src = fs.readFileSync(path.join(ROOT, 'cas-ccps', 'scripts', first), 'utf8');
    assert.deepEqual([...src.matchAll(/^(?:async )?function (\w+)/gm)].map((x) => x[1]), ['approveKos'], 'one function: Run needs no choosing');

    const load = (overrides) => {
      const env = loadGasFiles(m.files.map((f) => path.join(ROOT, f)), ['approveKos'], overrides);
      const ss = env.sandbox.SpreadsheetApp.create('Central Ledger');
      env.sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
      env.sandbox.PropertiesService.getScriptProperties().setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
      env.jobs = () => env.sandbox.ScriptApp.getProjectTriggers().map((t) => t.getHandlerFunction());
      return env;
    };
    const ok = load();
    ok.exported.approveKos();
    assert.deepEqual(ok.jobs(), ['reportDeployVersion'], title);

    const denied = load();
    denied.sandbox.SlidesApp = { openById: () => { throw new Error('You do not have permission to call SlidesApp.openById. Required permissions: https://www.googleapis.com/auth/presentations'); } };
    assert.throws(() => denied.exported.approveKos(), /missing a permission: presentations \(SlidesApp\)/);
    assert.deepEqual(denied.jobs(), [], 'not approved: no job yet');

    const student = load({ Session: { getActiveUser: () => ({ getEmail: () => 'student@example.com' }), getEffectiveUser: () => ({ getEmail: () => 'teacher@example.com' }),
      getScriptTimeZone: () => 'America/New_York' } });
    assert.throws(() => student.exported.approveKos(), /Not authorized/);
  }
});

test('the walkthrough\'s words for menus, buttons and files match the pages they name', () => {
  const src = (f) => fs.readFileSync(path.join(ROOT, 'cas-ccps', 'scripts', f), 'utf8');
  const said = fs.readFileSync(path.join(ROOT, 'tools', 'installer', 'setup.js'), 'utf8');
  for (const [file, words] of [
    ['16_UnifiedManualSetup.js', ['Assignment System', 'Run Admin + Teacher Setup', 'The Wizard Is Done']],
    ['10_AdminRecoveryPanel.js', ['Admin Controls', 'Finish Setup']],
    ['97_ClassSchedule.js', ['Class schedule']],
    ['97b_ClassSchedulePanel.html', ['Save changes']],
  ]) for (const word of words) {
    assert.ok(src(file).includes(word), `${file}: ${word}`);
    assert.ok(said.includes(word), 'setup.js: ' + word);
  }
});
