#!/usr/bin/env node
'use strict';
// The installer package's launcher (KOS\kos.cmd runs it with the package's
// node.exe). A short name for each step of an install, each one a call to
// tools/clasp-sync/run.js or to the package's own clasp. The install's
// registry folder is %USERPROFILE%\KOS-install (KOS_REGISTRY overrides it),
// outside the package, so a newer package uses the same install.
//
// Package layout (tools/installer/build.js): <home>\node\node.exe,
// <home>\clasp\, <home>\code\ (this repo, where this file is).

const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');

const HELP = `kos: a teacher's KOS install, from this package.

  kos setup                 the whole setup, step by step ("Set up KOS.cmd");
                            run again, it carries on where it stopped

  kos update                the newest release: downloads it, puts it in place
                            and pushes it ("Update KOS.cmd")

  Setup's steps one at a time, and what comes later:
  kos login                 sign in to Google (clasp) as the install's account
  kos logout                sign out
  kos whoami                the account clasp is signed in as
  kos start "<name>"        start the install, for the account signed in
  kos bind                  make the projects (setup guide step 2); run again
                            after the setup wizard, it finds the wizard's
                            files (step 3)
  kos push [run.js flags]   push every project; the dashboards' first push
                            makes their deployments (steps 3 and 5)
  kos verify                is each dashboard's live deployment on the last push?
  kos notebooks             write the notebooks into their Google Docs (the first
                            time, it turns them all on); every full push then
                            keeps them current
  kos clasp <args>          run the package's clasp
  kos where                 where the install, the code and clasp are

The install's folder: %USERPROFILE%\\KOS-install (set KOS_REGISTRY to use another).
The setup guide: code\\cas-ccps\\docs\\SETUP_GUIDE.md`;

/** Where things are, from this file's place in the package. */
function layout(env = process.env) {
  const code = path.resolve(__dirname, '..', '..');
  const home = path.dirname(code);
  return {
    home,
    code,
    runJs: path.join(code, 'tools', 'clasp-sync', 'run.js'),
    claspJs: path.join(home, 'clasp', 'node_modules', '@google', 'clasp', 'build', 'src', 'index.js'),
    claspCmd: env.KOS_RUN_CLASP || path.join(home, 'clasp', process.platform === 'win32' ? 'clasp.cmd' : 'clasp'),
    registry: path.resolve(env.KOS_REGISTRY || path.join(os.homedir(), 'KOS-install')),
  };
}

/**
 * What a kos command runs: { help } or { args } for this node, with
 * `account` (the signed-in address) needed by start. Throws a message.
 */
function plan(argv, where, account) {
  const [cmd, ...rest] = argv;
  const runJs = (...a) => ({ args: [where.runJs, ...a] });
  const clasp = (...a) => ({ args: [where.claspJs, ...a] });
  switch ((cmd || '').toLowerCase()) {
    case 'login': return clasp('login', ...rest);
    case 'logout': return clasp('logout');
    case 'whoami': return clasp('show-authorized-user');
    case 'clasp': return clasp(...rest);
    case 'start': {
      if (rest.length !== 1 || !rest[0].trim()) throw new Error('kos start needs the install\'s name, in quotes: kos start "Pilot 8110"');
      if (!account) throw new Error('Sign in first: kos login (as the account that will own the install).');
      return runJs('--init', where.registry, '--repo-root', where.code, '--name', rest[0], '--account', account);
    }
    case 'bind': return runJs('--registry', where.registry, '--repo-root', where.code, '--bind', ...rest);
    case 'push': return runJs('--registry', where.registry, '--repo-root', where.code, ...rest);
    case 'verify': return runJs('--registry', where.registry, '--repo-root', where.code, '--verify');
    case 'notebooks': return runJs('--registry', where.registry, '--repo-root', where.code, '--notebooks');
    case 'setup': return { setup: true };
    case 'update': return { update: true };
    case 'where': return { text: `install: ${where.registry}\ncode:    ${where.code}\nclasp:   ${where.claspJs}` };
    case '': case 'help': case '-h': case '--help': case '/?': return { text: HELP };
    default: throw new Error(`Not a kos command: ${cmd}\n\n${HELP}`);
  }
}

/** The address clasp is signed in as, or ''. */
function signedInAs(where) {
  const r = cp.spawnSync(process.execPath, [where.claspJs, 'show-authorized-user'], { encoding: 'utf8' });
  const m = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.exec(`${r.stdout || ''}${r.stderr || ''}`);
  return m ? m[0].toLowerCase() : '';
}

/** Runs one kos command here; its exit code. */
function runKos(argv, where) {
  const account = (argv[0] || '').toLowerCase() === 'start' ? signedInAs(where) : '';
  let p;
  try {
    p = plan(argv, where, account);
  } catch (e) {
    console.error(e.message);
    return 1;
  }
  if (p.text) { console.log(p.text); return 0; }
  if (p.setup) return inWindow('Set up KOS', where, (w) => require('./setup.js').setup(w, where));
  if (p.update) return inWindow('Update KOS', where, (w) => require('./update.js').update(w, where));
  const env = { ...process.env, KOS_RUN_CLASP: where.claspCmd };
  const r = cp.spawnSync(process.execPath, p.args, { stdio: 'inherit', env });
  // A push of everything puts this package's release live: kos update asks.
  if (r.status === 0 && argv.length === 1 && argv[0].toLowerCase() === 'push') require('./update.js').recordLive(where);
  return r.status === null ? 1 : r.status;
}

/** A window that asks and waits (setup.js, update.js), opened from its .cmd file; a promise of its exit code. */
async function inWindow(file, where, go) {
  const { realWorld, Closed } = require('./setup.js');
  process.env.KOS_SETUP = '1'; // run.js leaves out what to run next: the window runs it
  try {
    return await go(realWorld((args) => runKos(args, where), () => signedInAs(where)));
  } catch (e) {
    console.log(e instanceof Closed ? `\nStopped. Open "${file}" again and it carries on from here.` : e.message);
    return 1;
  }
}

if (require.main === module) Promise.resolve(runKos(process.argv.slice(2), layout())).then((code) => process.exit(code));

module.exports = { plan, layout, runKos, HELP };
