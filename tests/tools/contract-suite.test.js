'use strict';
// tools/contract-suite: the ten probes run in the tests' copy of Apps Script,
// a pasted log read back, and the copy compared with the last live run.

const test = require('node:test');
const assert = require('node:assert/strict');
const { sandboxRun, parseLog, compare, readLive } = require('../../tools/contract-suite/compare.js');

const copy = sandboxRun();
const names = Object.keys(copy.results);

test('all ten probes run to their end, and each line is named once', () => {
  assert.equal(copy.probes.length, 10);
  for (const p of copy.probes) assert.ok(names.some((n) => n.startsWith(p + '.')), p);
  assert.deepEqual(names.filter((n) => n.endsWith('.stopped')), []);
  const logged = copy.log.split('\n').filter((l) => copy.probes.some((p) => l.startsWith(p + '.')));
  assert.equal(logged.length, names.length, 'a repeated name would hide a line');
});

test('the log holds no address and no file ID, and is plain characters', () => {
  assert.doesNotMatch(copy.log, /@|teacher|fake-ss/);
  assert.equal(copy.results['session.active user'], '"an address"');
  assert.match(copy.log, /^[\x20-\x7e\n]*$/);
});

test('it stops before doing anything in a project that belongs to a file or has settings', () => {
  const made = (prepare) => {
    let created = 0, props;
    const out = sandboxRun((sandbox) => {
      sandbox.SpreadsheetApp.create = () => { created++; throw new Error('made a spreadsheet'); };
      props = sandbox.PropertiesService.getScriptProperties();
      prepare(sandbox, props);
    });
    return { refused: out.refused, created, props: props.getProperties() };
  };
  const bound = made((sandbox) => { sandbox.SpreadsheetApp.getActiveSpreadsheet = () => ({}); });
  assert.match(bound.refused, /belongs to a spreadsheet/);
  assert.equal(bound.created, 0);
  const used = made((sandbox, props) => { props.setProperty('LEDGER_SS_ID', 'x'); });
  assert.match(used.refused, /already has settings/);
  assert.equal(used.created, 0);
  assert.deepEqual(used.props, { LEDGER_SS_ID: 'x' });
});

test('it takes away the settings it made, even when a probe stops partway', () => {
  let props;
  const out = sandboxRun((sandbox) => {
    props = sandbox.PropertiesService.getScriptProperties();
    props.setProperties = () => { props.setProperty('contract_suite_many0', 'x'); throw new Error('too much'); };
  });
  assert.equal(out.results['properties.540,000 characters in all'], 'throws: too much');
  assert.deepEqual(props.getProperties(), {});
});

test('a pasted log is read whatever the editor puts around it, and a cut one is refused', () => {
  const pasted = copy.log.split('\n').map((l, i) => (i % 3 ? l : '3:05:09 PM\tInfo\t' + l)).join('\r\n');
  assert.deepEqual(parseLog('Execution started\r\n' + pasted + '\r\nExecution completed', copy.probes), copy.results);
  assert.throws(() => parseLog(copy.log.split('\n').slice(0, -1).join('\n'), copy.probes), /its end is missing/);
  assert.throws(() => parseLog(copy.log.replace(/\nlocks\.taken \|.*/, ''), copy.probes), /should hold \d+ lines and \d+ were found/);
});

test('a difference must be fixed or explained, and an explanation must still be true', () => {
  const live = (results, explained) => ({ ranOn: '2027-01-05', results, explained });
  assert.deepEqual(compare(live({ a: '1' }), { a: '1' }), []);
  assert.match(compare(live({ a: '1' }), { a: '2' })[0], /^a: Apps Script gives 1; the tests' copy gives 2$/);
  assert.deepEqual(compare(live({ a: '1' }, { a: { copySays: '2', why: 'no test needs it' } }), { a: '2' }), []);
  assert.match(compare(live({ a: '1' }, { a: { copySays: '2', why: '' } }), { a: '2' })[0], /gives no reason/);
  assert.match(compare(live({ a: '1' }, { a: { copySays: '2', why: 'x' } }), { a: '3' })[0], /out of date/);
  assert.match(compare(live({ a: '1' }, { a: { copySays: '2', why: 'x' } }), { a: '1' })[0], /no longer differs/);
  assert.match(compare(live({}), { a: '1' })[0], /not in the live run/);
  assert.match(compare(live({ a: '1', b: '1' }), { a: '1' })[0], /^b: .*no longer in the suite/);
});

const live = readLive();
test('the tests\' copy of Apps Script matches the last live run', { skip: !live && 'no live run is recorded yet (queue row contract-suite-run)' }, () => {
  assert.deepEqual(compare(live, copy.results), []);
});
