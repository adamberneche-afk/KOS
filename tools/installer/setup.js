'use strict';
// kos setup ("Set up KOS.cmd"): the setup guide's steps 1 to 7
// (cas-ccps/docs/SETUP_GUIDE.md) as one window that does what it can and says
// what to click for the rest. Each step is a call kos already has (kos.js),
// or a Google page it opens.
//
// It can be closed and opened again. What is done is read from the install's
// folder (install.json, each project's .clasp.json) and, for what only the
// person can see, from setup-progress.json beside them, by step name and time.
//
// What it reads from Google, with clasp's own sign-in: which permissions that
// sign-in was given, whether the account's Apps Script API is on, and whether the setup wizard has written its last
// page in the Unified Manual's Doc. It writes nothing there itself.
//
// Plain ASCII: a Windows command window may not show the menus' icons.

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const readline = require('readline');
const run = require('../clasp-sync/run.js');
const { wizardFinished } = require('../clasp-sync/install-files.js');
const { claspCredentials, freshToken, driveClient } = require('../notebook-publish/publish.js');

const PROGRESS_FILE = 'setup-progress.json';
const WIZARD_PROJECTS = ['central-ledger', 'rubric-response-sheet'];
const DASHBOARDS = [['teacher-dashboard', 'Teacher Dashboard'], ['student-dashboard', 'Student Dashboard']];
// Of what clasp asks for at sign-in, what kos can't work without (Google lets each be left unticked).
const NEEDED_SCOPES = ['script.projects', 'script.deployments', 'drive.file', 'drive.metadata.readonly'];
// No script has this ID: asking for it reads nothing, and the answer still says when the switch is off.
const NO_SUCH_SCRIPT = 'kos-setup-asks-for-a-script-that-does-not-exist';

const HELLO = `KOS setup

This window takes you through setting up KOS. It does what it can by itself
and tells you what to click for the rest. You can close it at any time: open
"Set up KOS" again and it carries on where it stopped.

If a Google page won't open, or says you need access, it opened in another
account: switch to your school account with the picture at the top right of the
page. A browser signed in to only your school account avoids this.`;

const APPROVAL = `     Google asks for your approval the first time. Pick your school account,
     tick every box (or Select all), then Continue or Allow. If it says the
     app isn't verified, it means your own copy of KOS: choose Advanced, then
     the "Go to" link.`;

/** The person closed the window's input: stop, and carry on next time. */
class Closed extends Error {}

// ---------------------------------------------------------------------------
// What is done
// ---------------------------------------------------------------------------

function state(where) {
  const file = path.join(where.registry, PROGRESS_FILE);
  const read = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return {}; } };
  const dir = (p) => path.join(where.registry, 'cas-ccps', p);
  const script = (p) => run.boundScriptId(dir(p));
  return {
    install: () => run.readInstall(where.registry),
    script,
    file: (p) => run.boundFileId(where.registry, p),
    address: (p) => {
      const live = run.getKeepList(path.join(dir(p), 'deployments.txt')) || [];
      return live.length ? run.webAppUrl(run.readInstall(where.registry), live[0]) : '';
    },
    wizardFilesFound: () => WIZARD_PROJECTS.every(script),
    toldAboutSwitch: false, // in this window
    did: (what) => !!read()[what],
    record: (what) => fs.writeFileSync(file, JSON.stringify({ ...read(), [what]: new Date().toISOString() }, null, 2) + '\n'),
  };
}

// ---------------------------------------------------------------------------
// The steps. w is the world: say, ask, pause, open, kos, account,
// permissionMissing, apiSwitch, wizardDone (realWorld below; a stand-in in the tests).
// ---------------------------------------------------------------------------

/** Opens a page, once the person has read what to do there. */
async function openPage(w, url, what) {
  await w.ask(`  Press Enter to open ${what}: `);
  w.open(url);
  w.say(`  If no page opened, use this link: ${url}`);
}

/** Waits for one of the words; "open" opens the page again. Enter alone never counts: it may be left over from a long step. */
async function typed(w, question, words, url) {
  for (;;) {
    const said = (await w.ask(`  ${question} `)).trim().toLowerCase();
    if (words.includes(said)) return said;
    if (said === 'open' && url) w.open(url);
    else w.say(`  Type ${words.concat(url ? ['open'] : []).join(', or ')}, then press Enter.`);
  }
}

/** An answer where Enter alone is one too. */
const typedOrEnter = async (w, question) => (await w.ask(`  ${question} `)).trim().toLowerCase();

/** A kos command, again until it works. good(): it did what the next step needs. */
async function untilDone(w, st, args, good = () => true, onCode = {}) {
  for (;;) {
    const code = w.kos(args);
    if (code === 0 && good()) return;
    if (onCode[code]) { await onCode[code](); continue; }
    w.say('');
    w.say('  That didn\'t finish. The lines above say why; look for FAILED, SKIPPED or ERROR.');
    w.say('  Stuck? Send those lines to the person who helps you with KOS. You can close the');
    w.say('  window and carry on later.');
    const said = (await w.ask('  Press Enter to try again, or type signin to sign in to Google again: ')).trim().toLowerCase();
    if (said !== 'signin') continue;
    w.kos(['logout']);
    await signIn(w, st);
  }
}

async function signIn(w, st) {
  const install = st.install();
  let sure = install ? install.account : '';
  for (;;) {
    const who = w.account();
    if (who && install && who !== install.account) {
      w.say(`  This copy of KOS belongs to ${install.account}, and you're signed in as ${who}.`);
      w.say(`  Sign in as ${install.account}.`);
    } else if (!install && /@(gmail|googlemail)\.com$/.test(who)) {
      w.say(`  ${who} is a personal account. KOS needs your school account.`);
    } else if (who) {
      w.say(`  Signed in as ${who}.`);
      const no = who === sure ? '' : await w.ask('  Is that the school account that will own KOS? Enter for yes, or type no: ');
      if (!/^\s*n/i.test(no)) {
        sure = who;
        if (!await w.permissionMissing()) return;
        w.say('  Google left out a permission when you signed in. Sign in again and tick every box.');
      }
    } else {
      w.say('  Google\'s sign-in page opens in your browser. Pick the school account that will own');
      w.say('  KOS, and tick every box Google shows.');
    }
    await w.ask('  Press Enter to open the sign-in page: ');
    if (who) w.kos(['logout']);
    w.kos(['login']);
  }
}

/** Until Google stops saying the account's Apps Script API is off. off: a command was just refused for it. */
async function apiSwitch(w, st, off) {
  const isOff = async () => await w.apiSwitch(st.script('teacher-dashboard')) === 'off';
  if (!off && !await isOff()) return;
  const url = run.API_SETTINGS_URL;
  const still = `  Google still says it is off for ${w.account()}. Look at the picture at the
  top right of the settings page: it must be that account. If it is, and the page
  shows the setting on, Google can take a few minutes to notice.`;
  if (st.toldAboutSwitch) {
    w.say(still);
    if (await typedOrEnter(w, 'Press Enter to try again, or type open for the settings page:') === 'open') w.open(url);
    return;
  }
  st.toldAboutSwitch = true;
  w.say(`  One Google setting is off, and KOS needs it: the Google Apps Script API.
  A settings page opens. It must be in ${w.account()}: the picture
  at its top right shows which account it is in, and switches it.
  Click "Google Apps Script API", turn it on, and come back.`);
  await openPage(w, url, 'the settings page');
  await w.ask('  Press Enter when the page says it is on: ');
  let waited = false;
  while (await isOff()) {
    if (!waited) w.say('  Google can take a few minutes to notice. This window keeps checking. Press Enter to check\n  now, or type open for the settings page.');
    waited = true;
    const said = await w.pause(20);
    if (said === null) continue;
    if (said.trim().toLowerCase() === 'open') w.open(url);
    else if (await isOff()) w.say(still);
  }
  if (waited) w.say('  It is on.');
}

async function makeFiles(w, st) {
  if (!st.install()) {
    const name = (await w.ask('  A short name for this copy, such as your room or course (Enter for "KOS"): ')).trim() || 'KOS';
    await untilDone(w, st, ['start', name], () => !!st.install());
  }
  w.say('  Making your files in Google Drive. Leave this window open.');
  await untilDone(w, st, ['bind'], () => !!st.script('unified-manual'), { [run.API_OFF_EXIT]: () => apiSwitch(w, st, true) });
  await untilDone(w, st, ['push', '--only', 'unified-manual']);
  st.record('manual');
}

async function wizard(w, st) {
  const doc = st.file('unified-manual');
  if (await w.wizardDone(doc)) return;
  const url = doc ? `https://docs.google.com/document/d/${doc}/edit` : '';
  w.say(`  Your Unified Manual opens, a Google Doc with a setup wizard in its menu.
  1. Find the menu "Assignment System", after Help. It takes a few seconds to
     appear; if it doesn't, reload the page.
  2. Choose "Run Admin + Teacher Setup".
${APPROVAL}
     If nothing happens after that, choose the menu item again.
  3. Answer its questions: where alerts go (your email), your school's name,
     your name, your email and your subject. It ends with "The Wizard Is Done".`);
  if (url) await openPage(w, url, 'the Doc');
  else w.say('  Open the Doc named "CAS - Unified Manual" in your Google Drive.');
  w.say(`  This window carries on by itself when the wizard is done. Press Enter to check now${url ? ', or\n  type open for the Doc' : ''}.`);
  for (let readable = false; ;) {
    const done = await w.wizardDone(doc);
    if (done) return;
    readable = readable || done === false;
    // null: the Doc can't be read from here. Read once, it is only the network: keep looking.
    if (!readable) { await typed(w, 'Type done when the wizard says it is done:', ['done'], url); return; }
    const said = await w.pause(15);
    if (said === null) continue;
    if (url && said.trim().toLowerCase() === 'open') w.open(url);
    else if (!await w.wizardDone(doc)) {
      w.say('  Not done yet. If the wizard closed early, run it again from the same menu: it picks up where it stopped.');
    }
  }
}

async function codeIn(w, st) {
  w.say('  Putting KOS into your files. This prints a lot and takes a while: leave the window');
  w.say('  open until the next step shows.');
  await untilDone(w, st, ['bind'], st.wizardFilesFound, { [run.API_OFF_EXIT]: () => apiSwitch(w, st, true) });
  // Bound by hand (clasp clone), the registry has these files' scripts and not the files, which the dashboards and step 8 need.
  for (const [p, name] of [['central-ledger', 'Central Ledger'], ['master-student-template', 'Master Student Template']]) {
    while (!st.file(p)) {
      w.say(`  This copy was started by hand, and one thing is missing: which file is your ${name}.`);
      const link = (await w.ask('  Open it, copy its address from the top of the browser, and paste it here: ')).trim();
      if (link) w.kos(['bind', `${p}=${link}`]);
    }
  }
  await untilDone(w, st, ['push'], () => DASHBOARDS.every(([p]) => st.address(p)));
  st.record('push');
}

async function approve(w, st, [project, name]) {
  const url = `https://script.google.com/d/${st.script(project)}/edit`;
  w.say(`
  The ${name}: a page of code opens, on a file named 00_ApproveKos (if it
  shows another, click 00_ApproveKos at the top of the list on the left).
  There is nothing to read or change.
  1. Click Run, at the top of the page.
${APPROVAL}
  2. A log opens at the bottom. When it says "Execution completed", come back.
     If it ends in red about a permission: open myaccount.google.com/connections,
     remove "CAS - ${name}", click Run again and tick every box.`);
  await openPage(w, url, 'the page');
  await typed(w, 'Type done when the log says "Execution completed":', ['done'], url);
  st.record('approve ' + project);
}

async function approveBoth(w, st) {
  w.say('  The two dashboards run as you, so Google needs your approval once for each.');
  for (const d of DASHBOARDS) if (!st.did('approve ' + d[0])) await approve(w, st, d);
}

async function classes(w, st) {
  const url = st.address('teacher-dashboard');
  w.say(`  Your Teacher Dashboard opens. Bookmark it: it is where you work from now on.
  1. Choose More, then Class schedule.
  2. Add each class: its period, the days it meets and its course.
  3. Click Save changes.
  If your course isn't in the list, type skip: you can start it from the
  dashboard once setup is done (setup guide, step 6).`);
  await openPage(w, url, 'your Teacher Dashboard');
  for (;;) {
    const said = await typed(w, 'Type done when your classes are saved (skip for later; approve if the page shows an error):',
      ['done', 'skip', 'approve'], url);
    if (said === 'skip') return 'Skipped. This step comes back when you open "Set up KOS" again.';
    if (said === 'done') break;
    await approve(w, st, DASHBOARDS[0]);
    w.open(url);
  }
  st.record('classes');
  return '';
}

async function finish(w, st) {
  const url = `https://docs.google.com/spreadsheets/d/${st.file('central-ledger')}/edit`;
  w.say(`  Your Central Ledger opens, the spreadsheet behind KOS.
  1. Find the menu "Admin Controls", after Help. It takes a few seconds to
     appear; if it doesn't, reload the page.
  2. Choose "Finish Setup".
${APPROVAL}
     If nothing happens after that, choose the menu item again.
  3. It asks for your name and who helps you with KOS, works for a few
     minutes, and ends with a list. If it says a step failed, run it again.`);
  await openPage(w, url, 'the Ledger');
  await typed(w, 'Type done when its list shows no failed step:', ['done'], url);
  st.record('finish');
}

// title, whether it is done already, and the step. Numbered as the window shows them.
const STEPS = [
  ['Sign in to Google', () => false, signIn],
  ['Turn on one Google setting', (st) => !!st.script('teacher-dashboard'), (w, st) => apiSwitch(w, st, false)],
  ['Make your files', (st) => st.wizardFilesFound() || (st.did('manual') && !!st.script('unified-manual')), makeFiles],
  ['Answer the setup wizard', (st) => st.wizardFilesFound(), wizard],
  ['Put KOS into your files', (st) => st.did('push'), codeIn],
  ['Approve your two dashboards', (st) => DASHBOARDS.every(([p]) => st.did('approve ' + p)), approveBoth],
  ['Add your classes', (st) => st.did('classes'), classes],
  ['Finish Setup in the Ledger', (st) => st.did('finish'), finish],
];

async function setup(w, where) {
  const st = state(where);
  w.say(HELLO);
  for (let i = 0; i < STEPS.length; i++) {
    const [title, done, go] = STEPS[i];
    w.say(`\nStep ${i + 1} of ${STEPS.length}: ${title}`);
    const said = done(st) ? '' : await go(w, st);
    w.say('  ' + (said || 'Done.'));
  }
  const noClasses = !st.did('classes');
  w.say(`
KOS is set up. Your Teacher Dashboard:
  ${st.address('teacher-dashboard')}

${noClasses ? 'Four' : 'Three'} things are left before students use it, in the setup guide
(${path.join(where.code, 'cas-ccps', 'docs', 'SETUP_GUIDE.md')}):${noClasses ? `
  step 6   start your course if it wasn't in the list, then add your classes` : ''}
  step 8   build the Studio flows, which write the feedback
  step 9   put dates on your lessons and add your students
  step 10  try it as a test student`);
  return 0;
}

// ---------------------------------------------------------------------------
// The real world
// ---------------------------------------------------------------------------

/** Was a permission kos needs left out at sign-in? false too when Google doesn't say which were given. */
async function readPermissionMissing(creds, fetchFn = globalThis.fetch) {
  const given = String((await freshToken(creds, fetchFn)).scope || '').split(' ').filter(Boolean).map((s) => s.split('/').pop());
  return given.length > 0 && !NEEDED_SCOPES.every((s) => given.includes(s));
}

/** Is the account's Apps Script API on? 'off', or 'ok': Google didn't say it was off. */
async function readApiSwitch(scriptId, creds, fetchFn = globalThis.fetch) {
  const token = (await freshToken(creds, fetchFn)).access_token;
  const r = await fetchFn('https://script.googleapis.com/v1/projects/' + encodeURIComponent(scriptId || NO_SUCH_SCRIPT),
    { headers: { Authorization: 'Bearer ' + token } });
  return !r.ok && run.API_OFF.test(await r.text()) ? 'off' : 'ok';
}

/** The command that opens a link in the person's browser, or null for anything but a plain https link. */
function openCommand(url, platform = process.platform) {
  if (!/^https:\/\/[A-Za-z0-9./_-]+$/.test(url)) return null;
  if (platform === 'win32') return { file: 'cmd', args: ['/d', '/s', '/c', `"start "" "${url}""`], verbatim: true };
  return { file: platform === 'darwin' ? 'open' : 'xdg-open', args: [url], verbatim: false };
}

/** One line from the person, or Closed when there is no more input. ms: give up waiting after that long, as null. */
function readLine(question, ms) {
  return new Promise((resolve, reject) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    // The first of these counts: closing rl, in either of the other two, emits 'close' as well.
    const timer = ms ? setTimeout(() => { resolve(null); rl.close(); }, ms) : null;
    rl.on('line', (line) => { resolve(line); rl.close(); });
    rl.on('close', () => { clearTimeout(timer); reject(new Closed()); });
    if (question) { rl.setPrompt(question); rl.prompt(); }
  });
}

/** kos: (args) => exit code. account: () => the address signed in, or ''. */
function realWorld(kos, account) {
  let drive = null;
  return {
    say: (text) => console.log(text),
    ask: (question) => readLine(question),
    pause: (seconds) => readLine('', seconds * 1000), // what they typed, or null when the time is up
    open(url) {
      const c = openCommand(url);
      if (!c) return;
      // The link is on the screen too, so a browser that won't start is no failure.
      cp.spawn(c.file, c.args, { stdio: 'ignore', windowsHide: true, detached: !c.verbatim, windowsVerbatimArguments: c.verbatim })
        .on('error', () => {}).unref();
    },
    kos,
    account,
    // Can't ask (no network, a sign-in that expired): the next kos command says so better.
    permissionMissing: () => Promise.resolve().then(() => readPermissionMissing(claspCredentials())).catch(() => false),
    apiSwitch: (scriptId) => Promise.resolve().then(() => readApiSwitch(scriptId, claspCredentials())).catch(() => 'ok'),
    async wizardDone(doc) {
      // Twice: a sign-in lasts an hour, and a long wait outlives it.
      for (let i = 0; doc && i < 2; i++) {
        try { drive = drive || await driveClient(claspCredentials()); } catch { return null; }
        const done = await wizardFinished(drive, doc);
        if (done !== null) return done;
        drive = null;
      }
      return null;
    },
  };
}

module.exports = { setup, realWorld, readApiSwitch, readPermissionMissing, openCommand, Closed, STEPS, PROGRESS_FILE,
  state, signIn, untilDone, openPage, typed, approve, APPROVAL, DASHBOARDS };
