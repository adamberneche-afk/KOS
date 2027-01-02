'use strict';
// 60c_AgendaMail.js (cas-ccps:family-sentinel): labelled mail onto the agenda.
// Each labelled message is read once: its subject is posted to
// AgendaAnnouncements for every course, on the day it names and the school
// day before, or the next two school days; a 2-hour delay, early release or
// activity schedule on a named day is only proposed, and reaches
// SCHEDULE_DAYS when the teacher ticks it. A weekly digest ("Week at A
// Glance") is never posted; its day lines propose the days whose bell
// differs from 00's. Every message here is made up.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const ROOT = path.join(__dirname, '..', '..');
const FILES = require('../../tools/gas-lint/project-map.json')['cas-ccps:family-sentinel'].files.map((f) => path.join(ROOT, f));
// 9 a.m. New York on Monday, Dec 7, 2026.
const MON_9AM = Date.UTC(2026, 11, 7, 14);

function makeGmail(messages) {
  const labels = [];
  const threadLabels = {};
  return {
    Users: {
      Messages: {
        list() { return { messages: messages.map((m) => ({ id: m.id, threadId: m.id })) }; },
        get(user, id) {
          const m = messages.find((x) => x.id === id);
          return { id: m.id, threadId: m.id, internalDate: String(m.at),
            payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: 'office@example.org' }, { name: 'Subject', value: m.subject }],
              body: { data: Buffer.from(m.body || '').toString('base64url') } } };
        },
      },
      Threads: { modify(req, user, id) { (threadLabels[id] = threadLabels[id] || new Set()); req.addLabelIds.forEach((l) => threadLabels[id].add(l)); return {}; } },
      Labels: {
        list() { return { labels: labels.slice() }; },
        create(l) { const x = { id: 'Label_' + (labels.length + 1), name: l.name }; labels.push(x); return x; },
      },
    },
    labelsOf(id) { return [...(threadLabels[id] || [])].map((x) => labels.find((l) => l.id === x).name); },
  };
}

function setup(messages) {
  const gmail = makeGmail(messages);
  const env = loadGasFiles(FILES, ['runAgendaMail', 'agendaMailText_', 'agendaMailDate_', 'agendaMailRange_', 'agendaMailBell_',
    'installAgendaMailTrigger', 'agendaMailWeek_', 'AM_PROP'], { Gmail: gmail });
  const ss = env.sandbox.SpreadsheetApp.create('Central Ledger');
  env.sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  env.sandbox.PropertiesService.getScriptProperties().setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  const config = ss.insertSheet('_CONFIG');
  config.appendRow(['Key', 'Value']);
  config.appendRow(['SCHEDULE_DAYS', '2026-11-05=ACTIVITY']);
  return Object.assign(env, { gmail, ss, x: env.exported });
}
const rows = (ss, tab) => { const s = ss.getSheetByName(tab); return s ? s.getDataRange().getValues().slice(1) : []; };

test('the subject as a line: reply and forward markers and bracketed tags gone, long ones cut', () => {
  const { x } = setup([]);
  assert.equal(x.agendaMailText_('Re: FW: [EXTERNAL] Picture day  Thursday'), 'Picture day Thursday');
  assert.equal(x.agendaMailText_('Fwd: Re: Spirit week'), 'Spirit week');
  assert.ok(x.agendaMailText_('a'.repeat(300)).length <= 140);
});

test('the day a message names: tomorrow, a weekday, 12/14, Jan 5, a full date; none when it names none', () => {
  const { x } = setup([]);
  const d = (t) => x.agendaMailDate_(t, '2026-12-07');
  assert.equal(d('Assembly tomorrow'), '2026-12-08');
  assert.equal(d('Picture day Thursday'), '2026-12-10');
  assert.equal(d('Monday reminder'), '2026-12-07', 'today\'s weekday is today');
  assert.equal(d('Grades close 12/14'), '2026-12-14');
  assert.equal(d('Back on Jan 5'), '2027-01-05', 'the school year\'s January');
  assert.equal(d('Drill 12/10/26'), '2026-12-10');
  assert.equal(d('Coat drive this week'), '');
});

test('which days a line shows: a named day and the school day before; else the next two; none in the past or summer', () => {
  const { x } = setup([]);
  const r = (day, rec, h) => JSON.parse(JSON.stringify(x.agendaMailRange_(day, rec, h)));
  assert.deepEqual(r('2026-12-10', '2026-12-07', 9), { from: '2026-12-09', to: '2026-12-10' });
  assert.deepEqual(r('2026-12-08', '2026-12-07', 16), { from: '2026-12-07', to: '2026-12-08' }, 'not before it came');
  assert.deepEqual(r('', '2026-12-07', 9), { from: '2026-12-07', to: '2026-12-08' });
  assert.deepEqual(r('', '2026-12-11', 16), { from: '2026-12-14', to: '2026-12-15' }, 'Friday afternoon: Monday and Tuesday');
  assert.equal(x.agendaMailRange_('2026-12-04', '2026-12-07', 9), null, 'a day already past');
  assert.equal(x.agendaMailRange_('', '2027-07-06', 9), null, 'the summer');
});

test('a bell change: a 2-hour delay, an early dismissal, an activity schedule; none otherwise', () => {
  const { x } = setup([]);
  assert.equal(x.agendaMailBell_('Two-hour delay tomorrow'), 'DELAY');
  assert.equal(x.agendaMailBell_('2 hour delay on Thursday'), 'DELAY');
  assert.equal(x.agendaMailBell_('Early dismissal Friday'), 'EARLY_RELEASE');
  assert.equal(x.agendaMailBell_('Pep rally: activity schedule'), 'ACTIVITY');
  assert.equal(x.agendaMailBell_('Activity Bell Schedule 8:30-3:00'), 'ACTIVITY');
  assert.equal(x.agendaMailBell_('Picture day'), '');
});

test('a run posts each labelled message once, proposes a bell day, and labels it read', () => {
  const fx = setup([
    { id: 'm1', at: MON_9AM, subject: 'FW: Picture day Thursday', body: 'Bring forms.' },
    { id: 'm2', at: MON_9AM, subject: 'Two-hour delay tomorrow', body: 'Buses run two hours late.' },
  ]);
  const out = fx.x.runAgendaMail();
  assert.deepEqual([out.read, out.posted, out.proposed], [2, 2, 1]);
  assert.deepEqual(rows(fx.ss, 'AgendaAnnouncements').map((r) => r.slice(0, 4)), [
    ['2026-12-09', '2026-12-10', 'all', 'Picture day Thursday'],
    ['2026-12-07', '2026-12-08', 'all', 'Two-hour delay tomorrow'],
  ]);
  const p = rows(fx.ss, 'ScheduleProposals')[0];
  assert.deepEqual([p[0], p[1], p[3], p[4]], ['2026-12-08', 'DELAY', false, 'PROPOSED']);
  assert.deepEqual(fx.gmail.labelsOf('m1'), ['Agenda/Read']);
  const again = fx.x.runAgendaMail();
  assert.deepEqual([again.posted, again.proposed], [0, 0], 'never twice');
  assert.equal(rows(fx.ss, 'AgendaAnnouncements').length, 2);
  const cfg = rows(fx.ss, '_CONFIG').find((r) => r[0] === 'SCHEDULE_DAYS');
  assert.equal(cfg[1], '2026-11-05=ACTIVITY', 'a proposal changes nothing on its own');
});

test('a ticked proposal reaches SCHEDULE_DAYS on the next run, beside the days already set', () => {
  const fx = setup([{ id: 'm2', at: MON_9AM, subject: 'Two-hour delay tomorrow' }]);
  fx.x.runAgendaMail();
  fx.ss.getSheetByName('ScheduleProposals').getRange(2, fx.x.AM_PROP.APPROVE + 1).setValue(true);
  assert.equal(fx.x.runAgendaMail().applied, 1);
  const cfg = rows(fx.ss, '_CONFIG').find((r) => r[0] === 'SCHEDULE_DAYS');
  assert.equal(cfg[1], '2026-11-05=ACTIVITY,2026-12-08=DELAY');
  assert.equal(rows(fx.ss, 'ScheduleProposals')[0][fx.x.AM_PROP.STATUS], 'APPLIED');
  assert.equal(fx.x.runAgendaMail().applied, 0, 'applied once');
});

test('the trigger installs once, hourly', () => {
  const fx = setup([]);
  assert.equal(fx.x.installAgendaMailTrigger(), true);
  assert.equal(fx.x.installAgendaMailTrigger(), false);
  assert.deepEqual(fx.sandbox.ScriptApp.getProjectTriggers().map((t) => t.getHandlerFunction()), ['runAgendaMail']);
});

// Sunday, Dec 6, 2026, 9 a.m. New York: the week of Dec 7 runs Mon/Tue/Fri A, Wed/Thu B.
const SUN_9AM = Date.UTC(2026, 11, 6, 14);
const DIGEST = ['*Straight to it.* Staff business here.', '', '*Week at A Glance:*',
  '*Monday*: A Bell. Try-outs begin.', '*Tuesday*: A Bell. *Concert @ 6:30 pm. *A long line that',
  'wraps onto a second line.', '*Wednesday*: B Bell, morning meeting.', '*Thursday: A Bell. Swapped this week.*',
  '*Friday*: Early Release Schedule. Release at Noon.', '', 'More staff business, a Monday: B Bell mention outside.'].join('\n');

test('a digest\'s week: each day line\'s bell, plain or flattened to one line; none without the section', () => {
  const { x } = setup([]);
  const want = [['2026-12-07', 'A'], ['2026-12-08', 'A'], ['2026-12-09', 'B'], ['2026-12-10', 'A'], ['2026-12-11', 'EARLY_RELEASE']];
  const got = (b) => x.agendaMailWeek_(b, '2026-12-06').map((w) => [w.day, w.schedule]);
  assert.deepEqual(got(DIGEST), want);
  assert.deepEqual(got(DIGEST.replace(/\s+/g, ' ')), want, 'an HTML body flattened');
  assert.equal(x.agendaMailWeek_('Picture day Thursday', '2026-12-06'), null);
});

test('a digest is never posted; only the days whose bell changes are proposed', () => {
  const fx = setup([{ id: 'd1', at: SUN_9AM, subject: 'STAFF Highlights 12.6', body: DIGEST }]);
  const out = fx.x.runAgendaMail();
  assert.deepEqual([out.read, out.posted, out.proposed], [1, 0, 2]);
  assert.deepEqual(rows(fx.ss, 'ScheduleProposals').map((r) => [r[0], r[1], r[4]]),
    [['2026-12-10', 'A', 'PROPOSED'], ['2026-12-11', 'EARLY_RELEASE', 'PROPOSED']]);
  assert.equal(fx.x.runAgendaMail().proposed, 0, 'never twice');
});

test('a subject that is only a day is not posted; its body proposes the day; a day already on that bell is not', () => {
  const fx = setup([
    { id: 't1', at: MON_9AM, subject: 'TODAY', body: 'Activity Bell Schedule\n1st 8:30-9:15' },
    { id: 'e1', at: Date.UTC(2027, 0, 18, 14), subject: 'Early release Friday', body: '' },
  ]);
  const out = fx.x.runAgendaMail();
  assert.deepEqual(rows(fx.ss, 'AgendaAnnouncements').map((r) => r[3]), ['Early release Friday']);
  assert.deepEqual(rows(fx.ss, 'ScheduleProposals').map((r) => [r[0], r[1]]), [['2026-12-07', 'ACTIVITY']],
    'Jan 22 is already an early-release day');
  assert.equal(out.proposed, 1);
});
