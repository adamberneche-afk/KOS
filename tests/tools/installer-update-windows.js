'use strict';
// Run by .github/workflows/installer.yml on Windows, from a .cmd in a built
// package (Swap.cmd) with the package's own node.exe: puts a second copy of
// the package in place of the first while both are running, which no other
// system refuses and Windows might. Then the one-window-at-a-time lock, between
// two programs, as the window and the one it restarts are.
//
//   "%~dp0node\node.exe" tests\tools\installer-update-windows.js smoke\KOS & exit /b

const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { unpack, swapIn, onlyWindow, WORK_DIR } = require('../../tools/installer/update.js');
const { readRecord } = require('../../tools/kos-library/release.js');

const home = path.resolve(process.argv[2]);
const zip = path.resolve('dist', fs.readdirSync('dist').find((f) => /^KOS-installer-.*\.zip$/.test(f)));
const fresh = path.join(home, WORK_DIR, 'new'), old = path.join(home, WORK_DIR, 'old');
assert.equal(fs.realpathSync(process.execPath), fs.realpathSync(path.join(home, 'node', 'node.exe')), 'the package\'s own node.exe runs this');

fs.rmSync(path.join(home, WORK_DIR), { recursive: true, force: true });
unpack(zip, fresh, readRecord().release);
fs.appendFileSync(path.join(fresh, 'node', 'node.exe'), 'x'); // another node.exe, that still runs
fs.writeFileSync(path.join(fresh, 'code', 'NEW'), 'the new one');
fs.writeFileSync(path.join(fresh, 'Swap.cmd'), '@rem the new one\r\n');
swapIn(home, fresh, old);

assert.ok(fs.existsSync(path.join(home, 'code', 'NEW')) && !fs.existsSync(path.join(old, 'code', 'NEW')), 'the code changed places');
assert.ok(fs.existsSync(path.join(home, 'clasp', 'clasp.cmd')) && fs.existsSync(path.join(old, 'clasp', 'clasp.cmd')), 'and clasp');
assert.equal(fs.statSync(path.join(home, 'node', 'node.exe')).size, fs.statSync(path.join(old, 'node', 'node.exe')).size + 1, 'and node.exe, while it runs');
assert.match(fs.readFileSync(path.join(home, 'Swap.cmd'), 'utf8'), /the new one/, 'and the .cmd that is running');
const r = cp.spawnSync(process.execPath, ['-p', '"the new node.exe runs"'], { encoding: 'utf8' });
assert.match(r.stdout, /the new node\.exe runs/, String(r.error || r.stderr));
console.log('Swapped while running, and the new node.exe runs.');

/** Does another program get this folder's lock? */
function another() {
  const code = `require(${JSON.stringify(require.resolve('../../tools/installer/update.js'))}).onlyWindow(${JSON.stringify(home)}).then((r) => console.log(r ? 'mine' : 'taken'))`;
  const p = cp.spawnSync(process.execPath, ['-e', code], { encoding: 'utf8', timeout: 30000 });
  assert.equal(p.status, 0, String(p.error || p.stderr));
  return p.stdout.trim();
}
(async () => {
  const release = await onlyWindow(home);
  assert.equal(typeof release, 'function');
  assert.equal(another(), 'taken', 'a second window is told');
  await release();
  assert.equal(another(), 'mine', 'the restarted one is not');
  assert.equal(another(), 'mine', 'nor one opened after a window was simply closed');
  console.log('One window at a time.');
})().catch((e) => { console.error(e); process.exitCode = 1; });
