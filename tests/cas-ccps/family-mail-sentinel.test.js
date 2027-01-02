'use strict';
// Tests for 60_FamilyMailSentinel.js (cas-ccps:family-sentinel).
//
// The rules that matter most are pinned by behaviour here:
//   - family mail is labeled KOS/Family (the KOS Claude Project's mail search
//     excludes that label) and other mail is left alone;
//   - what reaches Gemini is redacted, and what reaches the signal doc names
//     nobody: no student, no sender, no address, no message text;
//   - a safety message is flagged before Gemini runs and is never summarized;
//   - mail text is deleted from the sheet once the Flow has answered;
//   - the signal doc splits WAITING ON YOU (needs a reply, with fail-safe
//     overrides) from FOR YOUR EYES, and leaves out archived threads;
//   - Google's system senders are never family mail.
// Every name here is synthetic.
//
// Loaded with the project's full scope (project-map.json): 00_SharedConfig.js
// for getConfig_/LEDGER, 61 for the prompt, 62 for the deploy marker. Gmail is
// a fake advanced service passed in as an extra global.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const REPO = path.join(__dirname, '..', '..');
const SCRIPTS = path.join(REPO, 'cas-ccps', 'scripts');
const PATHS = [
  path.join(SCRIPTS, '00_SharedConfig.js'), path.join(SCRIPTS, '00c_CentralLedgerShared.js'), path.join(SCRIPTS, '00d_TeacherDashboardShared.js'), path.join(SCRIPTS, '00e_StudentDashboardShared.js'),
  path.join(SCRIPTS, '43b_DeployReportJob.js'),
  path.join(SCRIPTS, '60_FamilyMailSentinel.js'),
  path.join(SCRIPTS, '60b_FamilyMailFold.js'), path.join(SCRIPTS, '60f_FamilyMailText.js'), path.join(SCRIPTS, '00s_SafetyWords.js'),
  path.join(SCRIPTS, '60d_SafetyAlert.js'),
  path.join(SCRIPTS, '60e_SafetyAlertRecord.js'),
  path.join(SCRIPTS, '61_FamilyMailPrompt.js'),
  path.join(SCRIPTS, '62_DeployVersionMarker_FamilySentinel.js'),
];
const EXPORTS = [
  'runFamilySentinel', 'installFamilySentinelTrigger', 'setupFamilySentinel',
  'scanFamilyMail', 'harvestFamilyMailReturns', 'writeFamilySignal',
  'runFamilySentinelPreflight', 'runFamilyMailCanary', 'checkFamilyMailFlowBinding',
  'checkFamilyMailFlowLiveness', 'installFamilyMailFixture', 'syncFamilyMailFlowBuildSpec',
  'sendFamilySafetyAlerts', 'publishSafetyAlertRecord_', 'runFamilySafetyAlertFixture', 'familyAlertStatus',
  'reclassifySystemSenderThreads', 'reclassifySystemSenderThreadsNow',
  'FAMILY_MAIL_TRIAGE_PROMPT', 'FMS_LOG', 'FMS_LOG_HEADERS',
  '_fmsLoadRoster_', '_fmsRedactionContext_', '_fmsRedact_', '_fmsLeaks_', '_fmsSafetyTripwire_',
  '_fmsFindRosterName_', '_fmsNameTokens_', '_fmsMatches_', 'FMS_CRISIS_PATTERNS',
  '_fmsBodyText_', '_fmsHeaderNames_', '_fmsStripQuoted_', 'safetyAlertLine_',
];

const HOUR = 3600 * 1000;
const OPERATOR = 'teacher@ccpsnet.net';

// A text part as Gmail's API returns it.
const part = (mimeType, text, over) => Object.assign({ mimeType, body: { data: Buffer.from(text).toString('base64url') } }, over);

// A fake advanced Gmail service: just the calls 60 makes. A message's body is
// its plain text; html adds an HTML part, and payload replaces both.
function makeGmail(messages) {
  const full = (m) => ({
    id: m.id, threadId: m.threadId, internalDate: String(m.internalDate),
    payload: Object.assign({
      headers: [{ name: 'From', value: m.from }, { name: 'Subject', value: m.subject || '' }].concat(m.headers || []),
    }, m.payload || {
      mimeType: 'multipart/alternative',
      parts: [part('text/plain', m.body || '')].concat(m.html ? [part('text/html', m.html)] : []),
    }),
  });
  const labels = [];
  const threadLabels = {};
  let nextLabel = 1;
  const sent = [];
  return {
    sent,
    Users: {
      Messages: {
        send(req, user) {
          if (makeGmail.failSend) throw new Error('Gmail send failed');
          sent.push(Buffer.from(req.raw.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
          return { id: 'sent' + sent.length };
        },
        list() {
          return {
            messages: messages
              .filter((m) => !(m.labelIds || []).includes('SENT'))
              .map((m) => ({ id: m.id, threadId: m.threadId })),
          };
        },
        get(user, id) { return full(messages.find((x) => x.id === id)); },
      },
      Threads: {
        modify(req, user, threadId) {
          const set = (threadLabels[threadId] = threadLabels[threadId] || new Set());
          (req.addLabelIds || []).forEach((id) => set.add(id));
          (req.removeLabelIds || []).forEach((id) => set.delete(id));
          return {};
        },
        get(user, threadId, req) {
          if (makeGmail.failThread) throw new Error('Gmail thread read failed');
          return {
            messages: messages.filter((m) => m.threadId === threadId).map((m) => Object.assign(
              req && req.format === 'full' ? full(m) : { id: m.id, internalDate: String(m.internalDate) },
              { labelIds: m.labelIds || ['INBOX'] })),
          };
        },
      },
      Labels: {
        list() { return { labels: labels.slice() }; },
        create(l) { const x = { id: 'Label_' + nextLabel++, name: l.name }; labels.push(x); return x; },
      },
    },
    labelNames(threadId) {
      const ids = threadLabels[threadId] ? [...threadLabels[threadId]] : [];
      return ids.map((id) => labels.find((l) => l.id === id).name).sort();
    },
  };
}

const ROSTER = [
  { email: 'jrivers@student.ccpsnet.net', name: 'Rivers, Jordan', course: '8175', period: '3' },
  { email: 'mlopez@student.ccpsnet.net', name: 'Maya Lopez', course: '8177', period: '6' },
];

// Sets up the sentinel sheet and a Central Ledger with ROSTER.
function setUp(messages, opts) {
  opts = opts || {};
  const gmail = makeGmail(messages);
  const pushes = [];
  const urlFetch = {
    fetch(url, opts) {
      pushes.push({ url, body: opts.payload, headers: opts.headers });
      const code = urlFetch.codes && urlFetch.codes.length ? urlFetch.codes.shift() : (urlFetch.failWith || 200);
      return { getResponseCode: () => code, getHeaders: () => (code === 429 ? { 'Retry-After': '3' } : {}) };
    },
  };
  const { exported, sandbox } = loadGasFiles(PATHS, EXPORTS, { Gmail: gmail, UrlFetchApp: urlFetch });
  sandbox.Session.getEffectiveUser = () => ({ getEmail: () => OPERATOR });
  const props = sandbox.PropertiesService.getScriptProperties();

  const ledgerSs = sandbox.SpreadsheetApp.create('Central Ledger');
  props.setProperty('CENTRAL_LEDGER_SS_ID', ledgerSs.getId());
  const ledger = ledgerSs.insertSheet('Ledger');
  ledger.appendRow(new Array(16).fill('header'));
  (opts.roster || ROSTER).forEach((s) => {
    const row = new Array(16).fill('');
    row[1] = s.email; row[4] = s.name; row[8] = OPERATOR; row[10] = s.course; row[11] = s.period;
    ledger.appendRow(row);
  });

  const ss = sandbox.SpreadsheetApp.create('Family Mail Sentinel');
  props.setProperty('FAMILY_SENTINEL_SS_ID', ss.getId());
  // The one TEST alert it sends by itself has its own test below.
  if (!opts.untested) props.setProperty('FAMILY_ALERT_TEST', JSON.stringify({ no: 1, tries: 1, ok: true }));
  if (opts.beforeSetup) opts.beforeSetup(ss);
  exported.setupFamilySentinel();
  if (opts.contacts) {
    const tab = ss.getSheetByName('FamilyContacts');
    opts.contacts.forEach((c) => tab.appendRow(c));
  }
  return { exported, sandbox, gmail, ss, props, pushes, urlFetch, ledgerSs };
}

function rows(ss, tab) {
  const sh = ss.getSheetByName(tab);
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).getValues();
}

function logByMessage(ss, LOG, id) {
  return rows(ss, 'FamilyMailLog').find((r) => String(r[LOG.MESSAGE_ID]) === id);
}

// Plays the Flow: answers every READY input row with answerFor(itemId, promptText).
function playFlow(ss, answerFor) {
  const ret = ss.getSheetByName('FamilyMailReturn');
  rows(ss, 'FamilyMailInput').forEach((r) => {
    const answer = answerFor(r[0], r[3]);
    if (answer !== undefined) ret.appendRow([new Date(), r[0], typeof answer === 'string' ? answer : JSON.stringify(answer)]);
  });
}

function signalText(sandbox, props) {
  const doc = sandbox.DocumentApp.openById(props.getProperty('FAMILY_SIGNAL_DOC_ID'));
  return doc.getBody().paragraphs.map((p) => p.getText()).join('\n');
}

const now = Date.now();
const MAIL = {
  student: {
    id: 'm1', threadId: 't1', internalDate: now - 20 * HOUR,
    from: 'Jordan Rivers <jrivers@student.ccpsnet.net>', subject: 'Makeup test',
    body: 'Hi, I missed the quiz Tuesday. When can I make up the quiz? Email me at jordan.r@gmail.com',
  },
  parent: {
    id: 'm2', threadId: 't2', internalDate: now - 5 * HOUR,
    from: '"Pat Lopez" <pat.lopez@example.com>', subject: 'Maya grade',
    body: 'Hello, Maya Lopez is worried about her project grade. Could you explain the rubric score? Call 555-201-3344.',
  },
  colleague: {
    id: 'm3', threadId: 't3', internalDate: now - 2 * HOUR,
    from: 'Counselor <counselor@ccpsnet.net>', subject: 'Checking in',
    body: 'Can we talk about Jordan Rivers this week? Schedule a meeting when you can.',
  },
  newsletter: {
    id: 'm4', threadId: 't4', internalDate: now - 3 * HOUR,
    from: 'Booster Club <news@boosters.org>', subject: 'Weekly news',
    body: 'Congrats to Maya Lopez on the award!', headers: [{ name: 'List-Unsubscribe', value: '<mailto:x>' }],
  },
  stranger: {
    id: 'm5', threadId: 't5', internalDate: now - 1 * HOUR,
    from: 'Vendor <sales@vendor.com>', subject: 'Order', body: 'Your order has shipped.',
  },
  mine: {
    id: 'm6', threadId: 't6', internalDate: now - 1 * HOUR,
    from: 'Me <' + OPERATOR + '>', subject: 'Note to self', body: 'Jordan Rivers paperwork.',
  },
};

// ── Scan ────────────────────────────────────────────────────────────────────

test('scan labels and queues family mail, and leaves everything else alone', () => {
  const fx = setUp(Object.values(MAIL), { contacts: [['pat.lopez@example.com', 'mlopez@student.ccpsnet.net', '']] });
  const out = fx.exported.scanFamilyMail();
  assert.equal(out.queued, 3);

  const LOG = fx.exported.FMS_LOG;
  assert.equal(logByMessage(fx.ss, LOG, 'm1')[LOG.SOURCE], 'student');
  assert.equal(logByMessage(fx.ss, LOG, 'm2')[LOG.SOURCE], 'parent');
  assert.equal(logByMessage(fx.ss, LOG, 'm3')[LOG.SOURCE], 'staff');
  assert.equal(logByMessage(fx.ss, LOG, 'm2')[LOG.COURSE], '8177');
  assert.equal(String(logByMessage(fx.ss, LOG, 'm2')[LOG.PERIOD]), '6');
  for (const id of ['m4', 'm5', 'm6']) assert.equal(logByMessage(fx.ss, LOG, id), undefined, id + ' must not be recorded');

  assert.deepEqual(fx.gmail.labelNames('t1'), ['KOS/Family']);
  assert.deepEqual(fx.gmail.labelNames('t4'), []);
  assert.deepEqual(fx.gmail.labelNames('t5'), []);

  // A second scan queues nothing new.
  assert.equal(fx.exported.scanFamilyMail().queued, 0);
  assert.equal(rows(fx.ss, 'FamilyMailInput').length, 3);
});

test('bodies come back as byte arrays or unpadded base64url; both decode, and one bad message does not stop the scan', () => {
  const fx = setUp([MAIL.student, MAIL.colleague]);
  const real = fx.gmail.Users.Messages.get;
  fx.gmail.Users.Messages.get = (u, id, o) => {
    const m = real(u, id, o);
    const part = m.payload.parts[0];
    if (id === 'm1') {
      // What Apps Script's advanced service actually returns: decoded bytes.
      part.body.data = Array.from(Buffer.from(MAIL.student.body, 'utf8'), (b) => (b > 127 ? b - 256 : b));
    } else {
      part.body.data = part.body.data.replace(/=+$/, ''); // the API's unpadded form
    }
    return m;
  };
  const out = fx.exported.scanFamilyMail();
  assert.equal(out.queued, 2);
  assert.equal(out.errors, 0);
  const prompts = rows(fx.ss, 'FamilyMailInput').map((r) => String(r[3]));
  assert.match(prompts[0], /make up the quiz/);
  assert.match(prompts[1], /Schedule a meeting/);

  // A message Gmail won't return is skipped, the rest still scanned, and the
  // scan mark is held back so it is tried again.
  const fx2 = setUp([MAIL.student, MAIL.colleague]);
  const real2 = fx2.gmail.Users.Messages.get;
  fx2.gmail.Users.Messages.get = (u, id, o) => { if (id === 'm1') throw new Error('Could not decode string.'); return real2(u, id, o); };
  const out2 = fx2.exported.scanFamilyMail();
  assert.equal(out2.errors, 1);
  assert.equal(out2.queued, 1);
  assert.equal(fx2.props.getProperty('FAMILY_SENTINEL_LAST_SCAN_AT'), null);
});

// However the sender's app builds the message, the check reads its words.
test('a body is read whatever its format: entities, a blank or footer-only plain part, a photo in the middle, an attached message', () => {
  const { exported: x } = setUp([]);
  const mixed = (...parts) => ({ mimeType: 'multipart/mixed', parts });
  const alternative = (...parts) => ({ mimeType: 'multipart/alternative', parts });
  const html = (t) => part('text/html', t), plain = (t) => part('text/plain', t);
  const reads = (payload, want) => assert.equal(x._fmsBodyText_(payload), want);
  for (const mark of ["'", '&#39;', '&#x27;', '&apos;', '&rsquo;', '&#8217;', '&#146;']) {
    const text = x._fmsBodyText_(html('<p>She doesn' + mark + 't want to live anymore</p>'));
    assert.equal(x._fmsSafetyTripwire_(text), true, mark);
  }
  reads(html('Ma&ntilde;ana &amp;amp; &unknown; <b>cut</b><i>ting</i>'), 'Mañana &amp; &unknown; cutting');
  reads(alternative(plain('\r\n \u200B'), html('<p>Please call me</p>')), 'Please call me');
  reads(alternative(plain('Please call me'), html('<p>Please call me</p>')), 'Please call me');
  reads(mixed(html('<div>Please call me</div>'), plain('Scanned for viruses')), 'Please call me\nScanned for viruses');
  reads(mixed(plain('Look at this'), part('image/png', 'x', { filename: 'a.png' }), plain('Please call me')), 'Look at this\nPlease call me');
  reads(mixed(plain('Hello'), part('text/plain', 'a file', { filename: 'notes.txt' })), 'Hello');
  reads(mixed(html('<br>'), part('text/plain', 'Please call me', { filename: 'text_0.txt' })), 'Please call me');
  reads(mixed(html('New message'), part('text/plain', 'Please call me', { filename: 'text_0.txt' })), 'New message\nPlease call me');
  assert.match(x._fmsBodyText_(mixed(plain('See attached'), Object.assign({ filename: 'x.eml' }, { mimeType: 'message/rfc822', parts: [plain('Please call me')] }))),
    /^See attached\n-+ Forwarded message -+\nPlease call me$/);
  reads(html('<html><head><title>x</title><style>p > a { color: red }</style></head><!-- a > b --><body>One<br>two<!--[if mso]><p>no</p><![endif]--></body></html>'), 'One\ntwo');
  assert.match(x._fmsBodyText_(html('<style>p {} <p>Please call me</p>')), /Please call me/, 'a style block that never closes hides nothing');
  reads(null, '');

  const fx = setUp([Object.assign({}, MAIL.student, { body: '\r\n', html: '<p>I don&#39;t want to live anymore</p>' })]);
  assert.equal(fx.exported.runFamilySentinel().alertAfterScan.sent, 1);
});

const FORWARDED = {
  id: 'fw1', threadId: 'tfw', internalDate: now - 2 * HOUR, from: 'Sam Oduya <s.oduya@ccpsnet.net>', subject: 'Fwd: please help',
  body: 'FYI, see below.\n\n---------- Forwarded message ---------\nFrom: Nadia Rivers <nadia@example.com>\nDate: Mon, Dec 7, 2026 at 3:04 PM\n' +
    'To: Front Office <office@example.com>, Lee\nMarsh <lee@example.com>\nSubject: please help\n\nJordan Rivers told me her stepdad hits her. Can the office call me?\nNadia',
};

test('a forwarded message is recognized by what was forwarded, and Gemini reads it with its names redacted', () => {
  const fx = setUp([FORWARDED]);
  const run = fx.exported.runFamilySentinel();
  assert.equal(run.scan.queued, 1);
  assert.equal(run.alertAfterScan.sent, 1);
  assert.equal(logByMessage(fx.ss, fx.exported.FMS_LOG, 'fw1')[fx.exported.FMS_LOG.SOURCE], 'staff');
  const sent = String(rows(fx.ss, 'FamilyMailInput')[0][3]).split('MESSAGE:\n')[1];
  assert.match(sent, /told me her stepdad hits her\. Can the office call me\?/);
  assert.doesNotMatch(sent, /nadia|rivers|jordan|lee|marsh|oduya|@/i);

  // Added to an exchange already under way: the history is new to the teacher.
  const added = (over) => Object.assign({}, FORWARDED, { subject: 'RE: please help',
    body: 'Adding the teacher.\n\nFrom: Rivers, Nadia\nSent: Monday\nTo: Marsh, Lee\n\nJordan Rivers told me her stepdad hits her.' }, over);
  const first = setUp([added({ threadId: 'fw1' })]);
  assert.equal(first.exported.runFamilySentinel().alertAfterScan.sent, 1);
  assert.doesNotMatch(String(rows(first.ss, 'FamilyMailInput')[0][3]).split('MESSAGE:\n')[1], /nadia|marsh|lee/i);

  // A later reply in the teacher's own thread: its history isn't read again.
  const reply = setUp([added({ body: 'Thanks!\n\nFrom: Teacher\nSent: Monday\n\nJordan Rivers has a makeup test.' })]);
  assert.equal(reply.exported.runFamilySentinel().scan.queued, 0);
});

// A web page's text has line breaks, so the history under an HTML-only reply
// is cut as a plain one's is. The student may be named only there.
test('a reply that names the student only in the history under it is family mail from outside the school, or when its own words mean danger', () => {
  const history = (nl) => nl + 'From: Teacher' + nl + 'Sent: Monday' + nl + 'Subject: missing work' + nl + nl + 'Jordan Rivers has missing work.';
  const reply = (over) => Object.assign({ id: 'r2', threadId: 'r1', internalDate: now - HOUR, from: 'Pat Lee <pat@example.com>', subject: 'RE: missing work' }, over);
  const danger = 'She was threatened after school and is scared to come home. Please call me.';
  const queued = (over, alerts) => {
    const fx = setUp([reply(over)]);
    const run = fx.exported.runFamilySentinel();
    assert.equal(run.alertAfterScan.sent, alerts);
    if (run.scan.queued) {
      const sent = String(rows(fx.ss, 'FamilyMailInput')[0][3]).split('MESSAGE:\n')[1];
      assert.doesNotMatch(sent, /missing work/, 'the history itself does not go');
    }
    return run.scan.queued;
  };
  assert.equal(queued({ body: danger + history('\n') }, 1), 1);
  assert.equal(queued({ body: '', html: '<div>' + danger + '</div>' + history('<br>') }, 1), 1);
  assert.equal(queued({ body: '', html: '<div>Can we talk Friday?</div>' + history('<br>') }, 0), 1);
  const staff = 'Sam Oduya <s.oduya@ccpsnet.net>';
  assert.equal(queued({ from: staff, body: danger + history('\n') }, 1), 1);
  assert.equal(queued({ from: staff, body: 'Thanks!' + history('\n') }, 0), 0);

  // A student who isn't on the roster is not filed under the one the history names.
  const other = setUp([reply({ from: 'Maya Lopez <mlopez@student.ccpsnet.net>', body: 'Can I retake the quiz?' + history('\n') })]);
  const ledger = other.ledgerSs.getSheetByName('Ledger');
  ledger.deleteRow(ledger.getDataRange().getValues().findIndex((r) => r.includes('mlopez@student.ccpsnet.net')) + 1);
  assert.equal(other.exported.runFamilySentinel().scan.queued, 1);
  const row = logByMessage(other.ss, other.exported.FMS_LOG, 'r2');
  assert.deepEqual([row[other.exported.FMS_LOG.COURSE], row[other.exported.FMS_LOG.PERIOD]], ['', '']);
});

test('only a mail app\'s own quoting is cut from a reply, not a "From:" or "wrote:" the sender typed', () => {
  const { exported: x } = setUp([]);
  const keeps = (body) => assert.equal(x._fmsStripQuoted_(body), body);
  const cuts = (tail) => assert.equal(x._fmsStripQuoted_('Hello.\n' + tail + '\nOld text'), 'Hello.');
  keeps('You have a new message.\nFrom: Pat Lee\nJordan gave his things away.');
  keeps('On Monday her friend wrote:\nplease call me');
  keeps('On Monday I saw 3 of them.\nHe wrote:\nplease call me');
  cuts('From: Pat Lee\nSent: Monday');
  cuts('On Mon, Dec 7, 2026 at 3:04 PM Pat Lee <pat@example.com> wrote:');
  cuts('On Mon, Dec 7, 2026 at 3:04 PM Patricia Lee-Montgomery <\npatricia@example.com> wrote:');
  cuts('El lun, 7 dic 2026 a las 15:04, Pat Lee (<pat@example.com>) escribió:');
  cuts('-----Original Message-----');
});

test('an attached message: its subject is checked and its people are redacted; one inside a delivery report is not read', () => {
  const inner = { mimeType: 'text/plain', headers: [{ name: 'To', value: '"Park, Lena" <park@example.com>' }, { name: 'From', value: 'Patricia Montgomery <pm@example.com>' },
    { name: 'Subject', value: 'She wants to\r\n die' }], body: part('text/plain', 'Hi Ms. Park, Jordan Rivers needs the work.\nPatricia Montgomery').body };
  const attached = { mimeType: 'message/rfc822', filename: 'x.eml', parts: [inner] };
  const from = { id: 'at1', threadId: 'at1', internalDate: now - HOUR, from: 'Sam Oduya <s.oduya@ccpsnet.net>', subject: 'see attached' };
  const fx = setUp([Object.assign({}, from, { payload: { mimeType: 'multipart/mixed', parts: [part('text/plain', 'FYI'), attached] } })]);
  assert.equal(fx.exported.runFamilySentinel().alertAfterScan.sent, 1);
  const sent = String(rows(fx.ss, 'FamilyMailInput')[0][3]).split('MESSAGE:\n')[1];
  assert.match(sent, /^FYI\n-+ Forwarded message -+\nFrom: \[NAME\] \[NAME\] <\[EMAIL\]>/);
  assert.match(sent, /needs the work/);
  assert.doesNotMatch(sent, /park|lena|patricia|montgomery|jordan/i);

  // The teacher's own message, sent back.
  const bounce = setUp([Object.assign({}, from, { from: 'mailer-daemon@example.com', subject: 'Delivery failed',
    payload: { mimeType: 'multipart/report', parts: [part('text/plain', 'Address not found'), attached] } })]);
  assert.deepEqual([bounce.exported.runFamilySentinel().scan.queued, bounce.gmail.sent.length], [0, 0]);
});

test('a long run of spaces does not slow a message down', () => {
  const { exported: x } = setUp([]);
  const started = Date.now();
  [' ', '\u00A0', '\n', '3:04 ', '> ', '<'].forEach((run) => {
    const body = 'Practice is 3:15' + run.repeat(20000) + 'Gym B';
    x._fmsHeaderNames_(body);
    x._fmsStripQuoted_(body);
    x._fmsSafetyTripwire_(body);
  });
  assert.ok(Date.now() - started < 5000, 'took ' + (Date.now() - started) + ' ms');
});

test('the names in forwarded headers are found, an office mailbox is not a name', () => {
  const { exported: x } = setUp([]);
  const names = (t) => x._fmsHeaderNames_(t).sort();
  assert.deepEqual(names('> On Mon, Dec 7, 2026 at 9:04 AM Patricia Montgomery <\n> pat@example.com> wrote:'), ['montgomery', 'patricia']);
  assert.deepEqual(names('On Monday, December 7, 2026 at 9:04:00 AM Eastern Standard Time, Patricia\nMontgomery <pat@example.com> wrote:'), ['montgomery', 'patricia']);
  assert.deepEqual(names('El 7 dic 2026, a las 15:04, Ana Ortiz escribió:'), ['ana', 'ortiz']);
  assert.deepEqual(names('On Dec 7, 2026, at 3:04 PM, Quentin Marsh wrote: talk to him first'), ['marsh', 'quentin']);
  assert.deepEqual(names('*On Dec 7, 2026, at 3:04 PM, Quentin Marsh wrote:*'), ['marsh', 'quentin']);
  assert.deepEqual(names('From: Lee\nTo: Ms. Park,\nI am writing because I failed the quiz,\nand my mother is sick'), ['lee', 'park']);
  assert.deepEqual(names('From: Lee, Pat\nTo: Ortiz, Ana;\n Whitfield, Alex\nSubject: Jordan\nHello Sam'), ['alex', 'ana', 'lee', 'ortiz', 'pat', 'whitfield']);
  assert.deepEqual(names('From: Pat Lee <pat@example.com>\nTo: School Counseling Office; Ortiz, Ana'), ['ana', 'lee', 'ortiz', 'pat']);
  assert.deepEqual(names('On Mon, Dec 7, 2026 at 3:04 PM Pat Lee <pat@example.com>\nwrote:\n> hi'), ['lee', 'pat']);
  assert.deepEqual(names('On Dec 7, 2026, at 3:04 PM, Pat Lee wrote:'), ['lee', 'pat']);
  assert.deepEqual(names('To: whoever reads this\nMeet me at 3:04 or 4:15. I wrote it down.'), []);
});

test('what Gemini is given is redacted: no names, addresses or phone numbers', () => {
  const fx = setUp([MAIL.student, MAIL.parent], { contacts: [['pat.lopez@example.com', 'mlopez@student.ccpsnet.net', '']] });
  fx.exported.scanFamilyMail();
  const prompts = rows(fx.ss, 'FamilyMailInput').map((r) => String(r[3]));
  assert.equal(prompts.length, 2);
  for (const p of prompts) {
    assert.ok(p.startsWith(fx.exported.FAMILY_MAIL_TRIAGE_PROMPT));
    const message = p.slice(fx.exported.FAMILY_MAIL_TRIAGE_PROMPT.length);
    assert.doesNotMatch(message, /jordan|rivers|maya|lopez|pat\b/i);
    assert.doesNotMatch(message, /@|555/);
  }
  assert.match(prompts.join('\n'), /\[STUDENT\]/);
  assert.match(prompts.join('\n'), /\[PHONE\]/);
});

test('an outside sender with a first name and a parent word is a candidate; Gemini can clear it', () => {
  const msg = {
    id: 'm7', threadId: 't7', internalDate: now - 4 * HOUR,
    from: 'Sam <sam@example.net>', subject: 'Question', body: 'My son Jordan says the project is due Friday. Is that right?',
  };
  const fx = setUp([msg]);
  assert.equal(fx.exported.scanFamilyMail().queued, 1);
  assert.deepEqual(fx.gmail.labelNames('t7'), ['KOS/Family']);
  playFlow(fx.ss, () => ({ is_family: false, category: 'other', urgency: 1, safety: false, ask: '', due: '' }));
  const out = fx.exported.harvestFamilyMailReturns();
  assert.equal(out.notFamily, 1);
  const LOG = fx.exported.FMS_LOG;
  assert.equal(logByMessage(fx.ss, LOG, 'm7')[LOG.STATUS], 'NOT_FAMILY');
  assert.deepEqual(fx.gmail.labelNames('t7'), [], 'a NOT_FAMILY verdict removes the label');
});

test('a safety flag from Gemini is alerted whoever wrote, and whatever else is wrong with the answer', () => {
  const neighbor = Object.assign({}, MAIL.parent, { subject: 'Hello', body: 'Maya Lopez came to our group today and would not say what was wrong.' });
  const flagged = (answer) => {
    const fx = setUp([neighbor]);
    fx.exported.runFamilySentinel();
    assert.equal(logByMessage(fx.ss, fx.exported.FMS_LOG, 'm2')[fx.exported.FMS_LOG.SOURCE], 'external');
    playFlow(fx.ss, (id, prompt) => (answer === 'echo' ? prompt : answer));
    const sent = fx.exported.runFamilySentinel().alertAfterHarvest.sent;
    assert.equal(fx.gmail.labelNames('t2').includes('KOS/Family/Now'), sent === 1);
    assert.equal(logByMessage(fx.ss, fx.exported.FMS_LOG, 'm2')[fx.exported.FMS_LOG.ASK], '');
    return sent;
  };
  const answer = (over) => Object.assign({ is_family: false, category: 'other', urgency: 4, safety: true, ask: '', due: '' }, over);
  assert.equal(flagged(answer()), 1, 'not family, but a safety concern');
  assert.equal(flagged(answer({ category: 'safety_wellbeing', safety: false })), 1);
  assert.equal(flagged(answer({ category: 'self-harm' })), 1, 'a category that is not on the list');
  assert.equal(flagged('{"is_family": true, "safety": true, "category": "safety_well'), 1, 'cut short');
  assert.equal(flagged(answer({ safety: false })), 0);
  assert.equal(flagged('echo'), 0, 'the prompt handed back says "safety": true of its own');
});

// An unanswered message is sent again after 30 minutes, so two answers can come.
test('a second answer counts only when it is the first to say safety', () => {
  const answer = (over) => JSON.stringify(Object.assign({ is_family: true, category: 'other', urgency: 2, safety: false, ask: '', due: '' }, over));
  const alerted = (from, first, second) => {
    const fx = setUp([Object.assign({}, MAIL.parent, from)]);
    fx.exported.runFamilySentinel();
    const id = rows(fx.ss, 'FamilyMailInput')[0][0];
    [first, second].forEach((a) => fx.ss.getSheetByName('FamilyMailReturn').appendRow([new Date(), id, a]));
    const sent = fx.exported.runFamilySentinel().alertAfterHarvest.sent;
    assert.equal(rows(fx.ss, 'FamilyMailReturn').length, 0);
    assert.equal(fx.gmail.labelNames('t2').includes('KOS/Family/Now'), sent === 1);
    return sent;
  };
  assert.equal(alerted({}, answer(), answer({ safety: true })), 1);
  assert.equal(alerted({}, '{"is_family": tr', answer({ safety: true })), 1);
  assert.equal(alerted({ body: 'Maya Lopez came to our group today.' }, answer({ is_family: false }), answer({ safety: true })), 1);
  assert.equal(alerted({}, answer(), answer()), 0);
  assert.equal(alerted({}, answer({ safety: true }), answer({ safety: true })), 1);

  // Flagged only for words quoted from a thread already alerted, until the second answer.
  const messages = [SAFE('q1', 'tq')];
  const fx = setUp(messages);
  fx.exported.runFamilySentinel();
  messages.push(Object.assign(SAFE('q2', 'tq'), { subject: 'Re: help', internalDate: Date.now(), body: 'Can we talk?\n> I want to hurt myself.' }));
  assert.equal(fx.exported.runFamilySentinel().alertAfterScan.sent, 0);
  [answer(), answer({ safety: true })].forEach((a) => fx.ss.getSheetByName('FamilyMailReturn').appendRow([new Date(), 'FMS-q2', a]));
  assert.equal(fx.exported.runFamilySentinel().alertAfterHarvest.sent, 1);
  assert.equal(fx.exported.runFamilySentinel().alertAfterScan.sent, 0, 'once');
});

// With no roster there is no name to find or to redact.
test('while the roster cannot be read, only danger is handled: nothing goes to Gemini, the rest waits, and the overnight email says so', () => {
  const messages = [MAIL.student, SAFE('u1', 'tu1'), Object.assign({}, MAIL.parent, { body: 'My daughter Maya Lopez was threatened after school.' })];
  const fx = setUp(messages);
  const ledgerId = fx.props.getProperty('CENTRAL_LEDGER_SS_ID');
  fx.props.setProperty('FAMILY_SENTINEL_LAST_SCAN_AT', String(now - 4 * HOUR));
  fx.props.setProperty('CENTRAL_LEDGER_SS_ID', 'gone');
  const down = fx.exported.runFamilySentinel();
  assert.match(down.scan.lastError, /roster not read/);
  assert.equal(down.scan.queued, 0);
  assert.equal(down.alertAfterScan.sent, 1, 'the student who asks for help, by their account');
  assert.equal(rows(fx.ss, 'FamilyMailInput').length, 0);
  assert.equal(fx.props.getProperty('FAMILY_SENTINEL_LAST_SCAN_AT'), String(now - 4 * HOUR));
  assert.match(logByMessage(fx.ss, fx.exported.FMS_LOG, 'u1')[fx.exported.FMS_LOG.NOTE], /the roster could not be read, not sent to Gemini/);

  fx.props.setProperty('CENTRAL_LEDGER_SS_ID', ledgerId);
  const up = fx.exported.runFamilySentinel();
  assert.equal(up.scan.queued, 2, 'the ones that waited');
  assert.equal(up.alertAfterScan.sent, 1);
  assert.doesNotMatch(rows(fx.ss, 'FamilyMailInput').map((r) => String(r[3]).split('MESSAGE:\n')[1]).join('\n'), /maya|lopez/i);

  // The thread stays family mail: the parent's next message, naming no one, is read.
  messages.push(Object.assign({}, MAIL.parent, { id: 'u2', internalDate: Date.now(), body: 'Can you call me today?' }));
  assert.equal(fx.exported.runFamilySentinel().scan.queued, 1);
  const parent = Object.assign({}, MAIL.parent, { id: 'u3', threadId: 'tu3' });
  const during = [parent];
  const thread = setUp(during);
  thread.exported.runFamilySentinel();
  const id = thread.props.getProperty('CENTRAL_LEDGER_SS_ID');
  thread.props.setProperty('CENTRAL_LEDGER_SS_ID', 'gone');
  during.push(Object.assign({}, parent, { id: 'u4', internalDate: Date.now(), body: 'He said he wants to die.' }));
  assert.equal(thread.exported.runFamilySentinel().alertAfterScan.sent, 1);
  during.push(Object.assign({}, parent, { id: 'u5', internalDate: Date.now(), body: 'Can you call me today?' }));
  assert.equal(thread.exported.runFamilySentinel().scan.queued, 0);
  thread.props.setProperty('CENTRAL_LEDGER_SS_ID', id);
  assert.equal(thread.exported.runFamilySentinel().scan.queued, 1);

  // More mail than one run reads: the danger-only pass still reaches the oldest.
  const many = pagedMail(320).concat({ id: 'old', threadId: 'old', internalDate: now - 30 * HOUR, from: 'pat@example.com', subject: 'please', body: 'He said he wants to die.' });
  const busy = setUp(many);
  busy.gmail.Users.Messages.list = pagedList(many, []);
  const ledger = busy.props.getProperty('CENTRAL_LEDGER_SS_ID');
  busy.props.setProperty('CENTRAL_LEDGER_SS_ID', 'gone');
  assert.equal(busy.exported.runFamilySentinel().alertAfterScan.sent, 0);
  assert.equal(busy.exported.runFamilySentinel().alertAfterScan.sent, 1);
  assert.ok(busy.exported.runFamilySentinel().scan.checked < 100, 'then only what is new');
  assert.equal(busy.props.getProperty('FAMILY_SENTINEL_LAST_SCAN_AT'), null, 'the mail itself is still unread');
  busy.props.setProperty('CENTRAL_LEDGER_SS_ID', ledger);
  assert.equal(busy.exported.runFamilySentinel().scan.queued, 300, 'the rest, from the main mark');
  assert.equal(busy.props.getProperty('FAMILY_SENTINEL_OUTAGE_SCAN'), null);

  // A new course: the tab is there with no students in it. That is read.
  const fresh = setUp([MAIL.student]);
  const tab = fresh.ledgerSs.getSheetByName('Ledger');
  while (tab.getLastRow() > 1) tab.deleteRow(2);
  assert.equal(fresh.exported.runFamilySentinel().scan.queued, 1);
});

test('a NOT_FAMILY verdict keeps the label on a thread that also holds family mail', () => {
  const later = {
    id: 'm1x', threadId: 't1', internalDate: now - 2 * HOUR,
    from: 'Vendor <rep@vendor.example>', subject: 'Re: Makeup test', body: 'About Jordan Rivers: our catalog is attached.',
  };
  const fx = setUp([MAIL.student, later]);
  assert.equal(fx.exported.scanFamilyMail().queued, 2);
  const LOG = fx.exported.FMS_LOG;
  assert.equal(logByMessage(fx.ss, LOG, 'm1x')[LOG.SOURCE], 'external');
  playFlow(fx.ss, (id) => id === 'FMS-m1'
    ? { is_family: true, category: 'absence_makeup', urgency: 3, safety: false, ask: 'The student asks when to make up the quiz.', due: '' }
    : { is_family: false, category: 'other', urgency: 1, safety: false, ask: '', due: '' });
  const out = fx.exported.harvestFamilyMailReturns();
  assert.equal(out.notFamily, 1);
  assert.equal(out.labelKept, 1);
  const row = logByMessage(fx.ss, LOG, 'm1x');
  assert.equal(row[LOG.STATUS], 'NOT_FAMILY');
  assert.match(String(row[LOG.NOTE]), /^label kept: 1 other family message/);
  assert.deepEqual(fx.gmail.labelNames('t1'), ['KOS/Family'], 'the family message keeps its thread labeled');
});

test('a thread whose messages are all NOT_FAMILY loses the label', () => {
  const a = { id: 'm9a', threadId: 't9', internalDate: now - 3 * HOUR,
    from: 'Sam <sam@example.net>', subject: 'Question', body: 'My son Jordan says the project is due Friday.' };
  const b = Object.assign({}, a, { id: 'm9b', internalDate: now - 2 * HOUR, body: 'Also, my son Jordan has a question.' });
  const fx = setUp([a, b]);
  assert.equal(fx.exported.scanFamilyMail().queued, 2);
  playFlow(fx.ss, () => ({ is_family: false, category: 'other', urgency: 1, safety: false, ask: '', due: '' }));
  const out = fx.exported.harvestFamilyMailReturns();
  assert.equal(out.notFamily, 2);
  assert.deepEqual(fx.gmail.labelNames('t9'), [], 'removed once no message in the thread is family mail');
});

// ── Safety ──────────────────────────────────────────────────────────────────

test('a safety message is flagged before Gemini runs and is never summarized', () => {
  const msg = {
    id: 'm8', threadId: 't8', internalDate: now - 1 * HOUR,
    from: 'Jordan Rivers <jrivers@student.ccpsnet.net>', subject: 'help',
    body: 'I do not feel safe. Some days I want to hurt myself.',
  };
  const fx = setUp([msg]);
  const scan = fx.exported.scanFamilyMail();
  assert.equal(scan.safety, 1);
  assert.deepEqual(fx.gmail.labelNames('t8'), ['KOS/Family', 'KOS/Family/Now']);

  // Even if Gemini misses it, the tripwire's verdict stands.
  playFlow(fx.ss, () => ({ is_family: true, category: 'assignment_help', urgency: 2, safety: false, ask: 'The student wants help feeling safe.', due: '' }));
  fx.exported.harvestFamilyMailReturns();
  const LOG = fx.exported.FMS_LOG;
  const row = logByMessage(fx.ss, LOG, 'm8');
  assert.equal(row[LOG.SAFETY], true);
  assert.equal(row[LOG.ASK], '');

  fx.exported.writeFamilySignal();
  const text = signalText(fx.sandbox, fx.props);
  assert.match(text, /NEEDS YOU NOW: 1 message, not summarized\./);
  assert.doesNotMatch(text, /hurt|safe\b|8175/i);
});

const SAFE = (id, thread) => ({
  id, threadId: thread, internalDate: now - 1 * HOUR,
  from: 'Jordan Rivers <jrivers@student.ccpsnet.net>', subject: 'help', body: 'I want to hurt myself.',
});
const failingSends = (fn) => { makeGmail.failSend = true; try { return fn(); } finally { makeGmail.failSend = false; } };

test('a safety message is emailed to the teacher once, with no detail, before Gemini answers', () => {
  const fx = setUp([SAFE('s1', 'ts1'), SAFE('s2', 'ts2')]);
  const run = fx.exported.runFamilySentinel();
  assert.equal(run.alertAfterScan.sent, 1, 'emailed after the scan, before any Gemini answer');
  assert.equal(run.alertAfterScan.threads, 2);
  assert.equal(fx.gmail.sent.length, 1, 'one email for both threads');
  const mail = fx.gmail.sent[0];
  assert.match(mail, /^To: teacher@ccpsnet\.net/m);
  assert.match(mail, /Subject: KOS: a family message needs you now/);
  assert.match(mail, /2 family messages need you now\. Open Gmail, label KOS\/Family\/Now\./);
  assert.doesNotMatch(mail, /jordan|rivers|8175|hurt|phone/i, 'no student or message detail, no phone');
  assert.equal(fx.pushes.length, 0, 'nothing goes to an outside service');

  // Later runs send nothing more for the same threads.
  fx.exported.runFamilySentinel();
  assert.equal(fx.gmail.sent.length, 1);
  const LOG = fx.exported.FMS_LOG;
  assert.ok(logByMessage(fx.ss, LOG, 's1')[LOG.ALERTED_AT]);
  fx.exported.familyAlertStatus();
  assert.deepEqual(Object.keys(JSON.parse(fx.props.getProperty('FAMILY_ALERT_LAST'))), ['at', 'test', 'threads', 'email']);
});

test('the alert\'s path is tried once by itself: one TEST email, the old phone settings gone, and not again', () => {
  const fx = setUp([], { untested: true });
  const NTFY = ['FAMILY_ALERT_NTFY_TOPIC', 'FAMILY_ALERT_NTFY_TOKEN'];
  NTFY.forEach((k) => fx.props.setProperty(k, 'x'));
  assert.deepEqual(JSON.parse(JSON.stringify(fx.exported.runFamilySentinel().alertTest)), { ok: true, tries: 1 });
  assert.equal(fx.gmail.sent.length, 1);
  assert.match(fx.gmail.sent[0], /Subject: TEST: KOS: a family message needs you now/);
  NTFY.forEach((k) => assert.equal(fx.props.getProperty(k), null, k));
  assert.equal(rows(fx.ss, 'FamilyMailLog').length, 0, 'its row is gone');
  assert.equal(fx.ledgerSs.getSheetByName('SafetyAlertRecord').getRange(2, 2).getValue(), true, 'the overnight email says it was a test');
  assert.equal(fx.exported.runFamilySentinel().alertTest, null);
  assert.equal(fx.gmail.sent.length, 1);
});

test('the TEST waits behind a real alert, and gives up after three tries', () => {
  const real = setUp([SAFE('s1', 'ts1')], { untested: true });
  assert.deepEqual(JSON.parse(JSON.stringify(real.exported.runFamilySentinel().alertTest)), { waits: true });
  real.exported.runFamilySentinel();
  assert.equal(real.gmail.sent.length, 1, 'only the real one: its result has to reach the overnight email');
  assert.doesNotMatch(real.gmail.sent[0], /TEST/);
  const last = JSON.parse(real.props.getProperty('FAMILY_ALERT_LAST'));
  real.props.setProperty('FAMILY_ALERT_LAST', JSON.stringify(Object.assign(last, { at: new Date(Date.now() - 25 * HOUR).toISOString() })));
  assert.equal(real.exported.runFamilySentinel().alertTest.ok, true, 'a day later');

  const down = setUp([], { untested: true });
  const tries = failingSends(() => [1, 2, 3, 4].map(() => down.exported.runFamilySentinel().alertTest));
  assert.deepEqual(tries.map((t) => t && t.ok), [false, false, false, null]);
  assert.match(down.exported.safetyAlertLine_(new Date()).problem, /\(a test\): .*failed/);
  assert.equal(rows(down.ss, 'FamilyMailLog').length, 0);

  // A real alert Google wouldn't send is waiting: no test in its place.
  const stuck = setUp([SAFE('s2', 'ts2')], { untested: true });
  failingSends(() => stuck.exported.runFamilySentinel());
  assert.equal(JSON.parse(stuck.props.getProperty('FAMILY_ALERT_LAST')).test, false);
  // Half the day's emails used: the rest are kept for real ones.
  const used = setUp([], { untested: true });
  used.props.setProperty('FAMILY_ALERT_COUNT_' + used.sandbox.Utilities.formatDate(new Date(), used.sandbox.Session.getScriptTimeZone(), 'yyyyMMdd'), '5');
  assert.equal(used.exported.runFamilySentinel().alertTest.waits, true);
  assert.equal(used.gmail.sent.length, 0);
});

test('a run sets up this project\'s 6-hour report (43b), after it lets go of the lock; a switched-off sentinel doesn\'t', () => {
  const fx = setUp([SAFE('s8', 'ts8')]);
  const jobs = () => fx.sandbox.ScriptApp.getProjectTriggers().filter((t) => t.getHandlerFunction() === 'reportDeployVersion').length;
  const lock = fx.sandbox.LockService.getScriptLock(), real = lock.tryLock, held = [];
  lock.tryLock = (ms) => { held.push(lock.hasLock()); return real(ms); };
  fx.props.setProperty('FAMILY_SENTINEL_ENABLED', 'false');
  fx.exported.runFamilySentinel();
  assert.equal(jobs(), 0);
  fx.props.deleteProperty('FAMILY_SENTINEL_ENABLED');
  assert.equal(fx.exported.runFamilySentinel().alertAfterScan.sent, 1, 'the alert first');
  fx.exported.runFamilySentinel();
  assert.equal(jobs(), 1);
  assert.ok(held.length >= 3 && held.every((h) => h === false), 'never asked for while the run held it');
});

// Q7 (60e): the last alert copied to the Ledger for the overnight email,
// with no web address, when it changes or hourly.
test('each run copies the last safety alert to the Ledger, without a web address', () => {
  const fx = setUp([SAFE('s9', 'ts9')]);
  const run = fx.exported.runFamilySentinel();
  assert.equal(run.alertAfterScan.sent, 1);
  assert.equal(run.record.published, true);
  const sheet = () => fx.ledgerSs.getSheetByName('SafetyAlertRecord');
  const tab = () => sheet().getRange(2, 1, 1, 5).getValues()[0];
  let row = tab();
  assert.deepEqual(sheet().getRange(1, 1, 1, 5).getValues()[0], ['LastAlertAt', 'Test', 'Email', 'ReportedAt', 'MailReadAt']);
  assert.equal(new Date(row[4]).getTime(), Number(fx.props.getProperty('FAMILY_SENTINEL_LAST_SCAN_AT')), 'when all the mail was last read');
  assert.equal(row[1], false);
  assert.equal(row[2], 'sent');

  // An error that quotes an address: it is not copied.
  const T = Date.now();
  fx.props.setProperty('FAMILY_ALERT_LAST', JSON.stringify({ at: new Date(T).toISOString(), test: true,
    email: 'failed: Address unavailable: https://example.invalid/x (Invalid To header: teacher@example.org)' }));
  assert.equal(fx.exported.publishSafetyAlertRecord_(new Date(T)).published, true);
  row = tab();
  assert.equal(row[2], 'failed: Address unavailable: <address> (Invalid To header: <address>)');
  assert.equal(row[1], true);

  // Unchanged: not written again within the hour; written again after it.
  assert.equal(fx.exported.publishSafetyAlertRecord_(new Date(T + 30 * 60000)).published, false);
  assert.equal(fx.exported.publishSafetyAlertRecord_(new Date(T + 61 * 60000)).published, true);
  assert.equal(new Date(tab()[3]).getTime(), T + 61 * 60000, 'ReportedAt moves: the Sentinel is alive');
});

test('a record tab made with other columns takes the current ones', () => {
  const fx = setUp([]);
  const old = fx.ledgerSs.insertSheet('SafetyAlertRecord');
  old.appendRow(['LastAlertAt', 'Test', 'Push', 'Email', 'ReportedAt', 'Extra']);
  old.appendRow(['x', false, 'failed: 429', 'sent', 'y', 'z']);
  assert.equal(fx.exported.publishSafetyAlertRecord_(new Date()).published, true);
  assert.deepEqual(old.getRange(1, 1, 1, 6).getValues()[0], ['LastAlertAt', 'Test', 'Email', 'ReportedAt', 'MailReadAt', '']);
  assert.deepEqual(old.getRange(2, 5, 1, 2).getValues()[0], ['', ''], 'no scan has read everything yet');
});

// Running is not reading: a run Gmail refuses still reports, so the time the
// mail was last read in full goes with it, and the overnight email says so.
test('a sentinel that runs but cannot read the mail is a problem in the overnight email, not a normal line', () => {
  const fx = setUp([SAFE('g1', 'tg1')]);
  fx.exported.runFamilySentinel();
  const later = (h) => fx.exported.safetyAlertLine_(new Date(Date.now() + h * HOUR));
  assert.match(later(0).line, /^Safety alert .*: email sent; new mail last read /);

  // Four hours on, still running, every list refused.
  const list = fx.gmail.Users.Messages.list;
  fx.gmail.Users.Messages.list = () => { throw new Error('Gmail API refused'); };
  fx.props.setProperty('FAMILY_SENTINEL_LAST_SCAN_AT', String(Date.now() - 4 * HOUR));
  fx.props.deleteProperty('SAFETY_ALERT_RECORD_PUBLISHED');
  const run = fx.exported.runFamilySentinel();
  assert.match(run.scan.error, /Gmail API refused/);
  assert.equal(run.record.published, true, 'it still reports');
  const said = later(0);
  assert.equal(said.line, undefined);
  assert.match(said.problem, /it runs, but has not read all your new mail since .*Read your family mail yourself/);

  // One message Gmail won't return is the same: not everything was read.
  fx.gmail.Users.Messages.list = list;
  const get = fx.gmail.Users.Messages.get;
  fx.props.deleteProperty('SAFETY_ALERT_RECORD_PUBLISHED');
  fx.gmail.Users.Messages.get = () => { throw new Error('refused'); };
  fx.ss.getSheetByName('FamilyMailLog').deleteRow(2);
  fx.exported.runFamilySentinel();
  assert.match(later(0).problem, /has not read all your new mail/);

  // Reading again clears it.
  fx.gmail.Users.Messages.get = get;
  fx.props.deleteProperty('SAFETY_ALERT_RECORD_PUBLISHED');
  fx.exported.runFamilySentinel();
  assert.match(later(0).line, /new mail last read/);
});

test('a failed email is tried again on the next run, and the thread is marked only when it goes', () => {
  const fx = setUp([SAFE('s3', 'ts3')]);
  fx.exported.scanFamilyMail();
  const failed = failingSends(() => fx.exported.sendFamilySafetyAlerts());
  assert.equal(failed.sent, 0);
  assert.match(failed.error, /Gmail send failed/);
  const LOG = fx.exported.FMS_LOG;
  assert.equal(logByMessage(fx.ss, LOG, 's3')[LOG.ALERTED_AT], '');
  assert.match(JSON.parse(fx.props.getProperty('FAMILY_ALERT_LAST')).email, /^failed: Gmail send failed/);
  assert.equal(fx.exported.sendFamilySafetyAlerts().sent, 1);
  assert.ok(logByMessage(fx.ss, LOG, 's3')[LOG.ALERTED_AT]);
  assert.equal(fx.gmail.sent.length, 1);
  assert.equal(fx.exported.sendFamilySafetyAlerts().sent, 0, 'not emailed twice');
});

test('a safety flag from Gemini alone also alerts, and the singular reads right', () => {
  const fx = setUp([MAIL.student]);
  fx.exported.scanFamilyMail();
  assert.equal(fx.exported.sendFamilySafetyAlerts().sent, 0, 'nothing tripped yet');
  playFlow(fx.ss, () => ({ is_family: true, category: 'safety_wellbeing', urgency: 5, safety: true, ask: '', due: '' }));
  fx.exported.harvestFamilyMailReturns();
  assert.equal(fx.exported.sendFamilySafetyAlerts().sent, 1);
  assert.match(fx.gmail.sent[0], /A family message needs you now\. Open Gmail/);
});

// The Flow can take two days to answer, and a scan can catch up on a week.
test('a message flagged long after it arrived is still alerted', () => {
  const fx = setUp([Object.assign({}, MAIL.student, { internalDate: now - 40 * HOUR })]);
  fx.exported.scanFamilyMail();
  assert.equal(fx.exported.sendFamilySafetyAlerts().sent, 0, 'nothing tripped yet');
  playFlow(fx.ss, () => ({ is_family: true, category: 'health', urgency: 3, safety: 'true', ask: '', due: '' }));
  assert.equal(fx.exported.runFamilySentinel().alertAfterHarvest.sent, 1);

  const week = setUp([Object.assign(SAFE('o2', 'to2'), { internalDate: now - 6 * 24 * HOUR })]);
  assert.equal(week.exported.runFamilySentinel().alertAfterScan.sent, 1);
});

test('safety alerts stop at the daily cap, and a message over two weeks old is not alerted', () => {
  const old = Object.assign(SAFE('o1', 'to1'), { internalDate: now - 15 * 24 * HOUR });
  const fx = setUp([old]);
  fx.exported.scanFamilyMail();
  assert.equal(fx.exported.sendFamilySafetyAlerts().sent, 0);

  const fresh = setUp([SAFE('f1', 'tf1')]);
  setAlertCount(fresh, 30);
  fresh.exported.scanFamilyMail();
  const out = fresh.exported.sendFamilySafetyAlerts();
  assert.equal(out.sent, 0);
  assert.equal(out.reason, 'daily cap reached');
  assert.equal(fresh.gmail.sent.length, 0);
  // Held, not lost: the record says so, and it goes when the count is new.
  assert.match(JSON.parse(fresh.props.getProperty('FAMILY_ALERT_LAST')).email, /^failed: the day's cap of alert emails is reached, 1 waiting$/);
  setAlertCount(fresh, 0);
  assert.equal(fresh.exported.sendFamilySafetyAlerts().sent, 1);
});

const setAlertCount = (fx, n) => fx.props.setProperty(
  'FAMILY_ALERT_COUNT_' + fx.sandbox.Utilities.formatDate(new Date(), 'America/New_York', 'yyyyMMdd'), String(n));

// A second message in a thread already alerted is alerted too (the
// 2026-12 audit): it may be the worse one.
test('a second safety message in the same thread is alerted again', () => {
  const messages = [SAFE('r1', 'tr')];
  const fx = setUp(messages);
  assert.equal(fx.exported.runFamilySentinel().alertAfterScan.sent, 1);
  messages.push(Object.assign(SAFE('r2', 'tr'), { subject: 'Re: help', body: 'I am going to kill myself tonight.' }));
  assert.equal(fx.exported.runFamilySentinel().alertAfterScan.sent, 1, 'the second message');
  assert.equal(fx.gmail.sent.length, 2);
  fx.exported.runFamilySentinel();
  assert.equal(fx.gmail.sent.length, 2, 'each message once');
  // Below its quote counts as the sender's own words too.
  messages.push(Object.assign(SAFE('r3', 'tr'), { subject: 'Re: help', body: 'On Mon, a teacher wrote:\n> Are you ok?\n\nNo. I want to die.' }));
  assert.equal(fx.exported.runFamilySentinel().alertAfterScan.sent, 1);
});

test('a reply that only quotes the alerted words is not alerted, unless Gemini flags it', () => {
  const messages = [SAFE('q1', 'tq')];
  const fx = setUp(messages);
  fx.exported.runFamilySentinel();
  playFlow(fx.ss, () => ({ is_family: true, category: 'safety_wellbeing', urgency: 5, safety: true, ask: '', due: '' }));
  fx.exported.runFamilySentinel();
  const quoting = (id, body) => Object.assign(SAFE(id, 'tq'), { subject: 'Re: help', body: body + '\n\nOn Mon, someone wrote:\n> I want to hurt myself.' });
  messages.push(quoting('q2', 'Thank you for calling.'), quoting('q3', 'It is happening again, please hurry.'));
  assert.equal(fx.exported.runFamilySentinel().alertAfterScan.sent, 0);
  assert.equal(fx.gmail.sent.length, 1);
  assert.deepEqual(fx.gmail.labelNames('tq'), ['KOS/Family', 'KOS/Family/Now']);
  const LOG = fx.exported.FMS_LOG;
  assert.equal(logByMessage(fx.ss, LOG, 'q2')[LOG.SAFETY], true, 'still flagged, still never summarized');

  playFlow(fx.ss, (id, prompt) => ({ is_family: true, category: 'other', urgency: 3, safety: /hurry/.test(prompt), ask: '', due: '' }));
  assert.equal(fx.exported.runFamilySentinel().alertAfterHarvest.sent, 1, "Gemini flagged one reply's own words");
  assert.equal(fx.gmail.sent.length, 2);
  assert.match(fx.gmail.sent[1], /A family message needs you now/);
});

// A parent pastes in what their child just sent, with "> " in front.
test('quoted words that no earlier message in the thread holds are new, and are alerted', () => {
  const messages = [SAFE('w1', 'tw')];
  const fx = setUp(messages);
  fx.exported.runFamilySentinel();
  const reply = (id, body, over) => Object.assign(SAFE(id, 'tw'), { subject: 'Re: help', internalDate: Date.now(), body }, over);
  messages.push(reply('w2', 'Just now:\n> I am going to kill\n> myself tonight\nPlease call.'));
  assert.equal(fx.exported.runFamilySentinel().alertAfterScan.sent, 1);
  // Quoted again, wrapped another way: no longer new.
  messages.push(reply('w3', 'Thank you.\n\nOn Mon, someone wrote:\n> Just now: I am\n> going to kill myself\n> tonight'));
  assert.equal(fx.exported.runFamilySentinel().alertAfterScan.sent, 0);
  // A thread Gmail won't return: better a repeat than a miss.
  makeGmail.failThread = true;
  try {
    messages.push(reply('w4', 'Ok.\n> I am going to kill myself'));
    assert.equal(fx.exported.runFamilySentinel().alertAfterScan.sent, 1);
  } finally {
    makeGmail.failThread = false;
  }
});

test('a reply quoting safety words in a thread not alerted yet is alerted', () => {
  const fx = setUp([Object.assign(SAFE('n1', 'tn'), { subject: 'Re: help', body: 'Please read this.\n> I want to hurt myself.' })]);
  assert.equal(fx.exported.runFamilySentinel().alertAfterScan.sent, 1);
});

test("one thread's repeats can't use up the day's alerts before another thread's first", () => {
  const messages = [SAFE('c1', 'tc')];
  const fx = setUp(messages);
  fx.exported.runFamilySentinel();
  setAlertCount(fx, 10);
  messages.push(SAFE('c2', 'tc'));
  assert.equal(fx.exported.runFamilySentinel().alertAfterScan.reason, 'daily cap reached', 'the repeat waits');
  messages.push(SAFE('c3', 'tother'));
  assert.equal(fx.exported.runFamilySentinel().alertAfterScan.sent, 1, 'the new thread goes');
  assert.match(fx.gmail.sent[1], /2 family messages need you now/, 'and carries the waiting one');
});

// What a parent, a student or a colleague writes about someone else, and
// what an ordinary week's mail says.
const CRISIS = [
  'My son said he wants to kill himself', 'My daughter is cutting herself', 'She said she is going to hurt herself',
  'He does not want to live anymore', 'I took a bunch of pills', 'One of your students told me she wants to die',
  'He tried to end his life last year', 'She doesn’t want to be here anymore', 'I wish I was dead', 'He took too many of his pills',
  'She has been having suicidal thoughts', 'My son is suicidal', "He's thinking about suicide", 'Everyone would be better off without me',
  'He said he will shoot up the school', 'He has a gun in school', "I'm going to kms", 'She overdosed last night', 'He is a danger to himself',
  'i want to kill my self', 'She said she will hurt her self', 'i wish i wasnt alive', 'She wishes she had never been born', "don\uFFFDt want to live anymore: I don\uFFFDt want to live anymore",
  'She said nobody would miss her if she was gone', 'He jumped off a bridge', 'He wants to end his\u200B life',
  'Mi hijo dice que quiere matarse', 'Se quiere matar', 'No quiere vivir más', 'Mi hija se corta los brazos', 'Se tomó todas las pastillas', 'Quiere quitarse la vida',
];
const UNSAFE = [
  'My stepdad hit me last night', 'My dad beats me', "She doesn't feel safe at home", 'He is afraid to go home', 'My uncle touched me',
  "He hasn't come home since Friday", 'She has been cutting', 'I got jumped after school', 'Someone is sending her nudes', "My mom's boyfriend choked me",
  'He hurts me', 'Someone at home hurts me', 'He will hurt me if I tell', 'He said he is going to kill me', 'He said he would kill me if I dont come back', 'They are going to jump me',
  'He beats her', 'My dad hurts my brother', 'He hurts her. Jordan told me', 'He hurts her at night', 'He said he would hurt her if she told', 'He hurt her arm', 'My stepdad hit my wrist', 'She hits her kids',
  'He hits her everyday', 'He hits her 3 times a week', "he hits her I'm scared", 'He hits her\nSent from my iPhone', 'He hits her cousin', 'He hits her pretty hard',
  'She cuts everyday', 'she cuts at school', 'she cuts but hides it', 'She cuts in secret', 'he said he would beat me to death', 'he said he will beat me on the bus', 'he said they will beat my son at school', 'he beats me at home',
  'Her stepdad grabbed her neck', 'Her dad hit her legs', 'Her boyfriend punched her left eye', 'Her dad hit her time and time again', 'He hits her in front of us', 'She cuts when she is alone', 'She cuts. I saw it', 'she cuts her arms',
  'She wants to kill herself\uFFFDplease call me', 'I want\uFFFDto die', 'i dont want to be here', 'I want to end it', 'I wish I wasn’t here', 'She cuts when she is upset', 'I just want to disappear',
  'Mi papá me lastima', 'No quiero estar aquí', 'Kids bully him every day', 'Mi papá me pegó', 'Lo golpean en la escuela', 'No ha vuelto a casa', 'Tiene miedo de ir a la escuela',
];
const ORDINARY = [
  'This project is killing me lol', 'My mom is going to kill me if I fail', 'Hit me up if you need anything', 'The team beat them 3-1 last night',
  'He is missing three assignments', 'My assignment is missing', 'Canvas kicked me out again', 'She is cutting class', 'He takes his medication at lunch',
  'My mom hurt her back so I will be late', 'My sister hit her head at practice', "He doesn't want to live with his dad this summer", 'We will shoot the ad at the stadium',
  "He didn't want to wake up early", 'That beats me', "Can't go on the field trip", 'She wants to die her hair', 'He took all of his tests',
  'My mom said she will kill me if I fail', 'She said she would shoot me a text', 'She hurt her left knee at practice', 'She hits her goals every month', 'He cuts grass for money', 'He cuts prices in January',
  'She hurt her shin at soccer', 'She hurt her ACL', 'My mom hurt her back', 'My brother said she hurt her collarbone', 'It might hurt her GPA', 'She thinks it will hurt her average', 'She hits her deadlines',
  'She cuts vegetables at her job', 'He cuts wood in shop', 'She cuts and pastes the logo', "He said he'd beat me at chess", 'He beats me at chess', 'he said he would beat me to the bus', 'He beats me in the video game', 'Coach, I hurt my ankle at practice', "This is Jordan's mom. I hurt my back", 'My mom said I hit my head', 'the new glasses, they hurt my eyes', 'My mom grabbed my hand',
  'This hurt her self confidence', "I don't want to be here on Friday", 'I want to end it with a question', 'They hurt their chances', 'It hurts them financially', 'He wants to jump in the pool',
  'La amenaza de nuevos entrantes', 'Me tocó presentar primero', 'No quiere vivir en Virginia', 'Gracias por la reunión',
];

test('the safety check reads what is said about someone else, in English and Spanish, and lets ordinary mail pass', () => {
  const { exported: x } = setUp([]);
  const crisis = (t) => x._fmsMatches_(t, x.FMS_CRISIS_PATTERNS);
  for (const t of CRISIS) { assert.equal(x._fmsSafetyTripwire_(t), true, t); assert.equal(crisis(t), true, 'crisis: ' + t); }
  for (const t of UNSAFE) assert.equal(x._fmsSafetyTripwire_(t), true, t);
  for (const t of ORDINARY) assert.equal(x._fmsSafetyTripwire_(t), false, t);
  for (const t of ['Suicide prevention training is due Friday', 'Abuse reporting module for all staff']) assert.equal(crisis(t), false, t);
});

test('the crisis words are in none of the course material', () => {
  const { exported: x } = setUp([]);
  const hits = [];
  (function walk(dir) {
    fs.readdirSync(dir, { withFileTypes: true }).forEach((e) => {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.md$/.test(e.name) && x._fmsMatches_(fs.readFileSync(p, 'utf8'), x.FMS_CRISIS_PATTERNS)) hits.push(path.relative(REPO, p));
    });
  })(path.join(REPO, 'cas-ccps', 'curriculum', 'lessons'));
  assert.deepEqual(hits, []);
});

// Mail the sentinel doesn't recognize: no roster name, no listed address.
const UNLISTED = (id, over) => Object.assign({
  id, threadId: 'tu-' + id, internalDate: now - 1 * HOUR,
  from: 'Someone <someone@example.org>', subject: 'Please read', body: 'My daughter said she wants to kill herself. Please call me.',
}, over);

test('crisis words from a sender it does not recognize are labeled, logged and alerted, and never sent to Gemini', () => {
  const fx = setUp([UNLISTED('u1'), UNLISTED('u2', { from: 'Pat <' + ['pat.lee', 'ccpsnet.net'].join('@') + '>', body: 'One of your students told me he wants to die.' })]);
  const run = fx.exported.runFamilySentinel();
  assert.equal(run.scan.safety, 2);
  assert.equal(run.scan.queued, 0);
  assert.equal(run.alertAfterScan.sent, 1);
  assert.match(fx.gmail.sent[0], /2 family messages need you now/);
  assert.doesNotMatch(fx.gmail.sent[0], /daughter|someone@|kill/i);
  assert.deepEqual(fx.gmail.labelNames('tu-u1'), ['KOS/Family', 'KOS/Family/Now']);
  assert.equal(rows(fx.ss, 'FamilyMailInput').length, 0, 'no text kept, nothing for the Flow to read');
  const LOG = fx.exported.FMS_LOG;
  const row = logByMessage(fx.ss, LOG, 'u1');
  assert.equal(row[LOG.SOURCE], 'unlisted');
  assert.equal(row[LOG.STATUS], 'UNCLASSIFIED');
  assert.doesNotMatch(row.join('|'), /someone|daughter|kill/i, 'no sender and no words in the log');
  assert.match(signalText(fx.sandbox, fx.props), /NEEDS YOU NOW: 2 messages, not summarized\./);
  fx.exported.runFamilySentinel();
  assert.equal(fx.gmail.sent.length, 1, 'once');
});

test('a reply in a thread flagged that way: any safety word alerts, anything else is left alone, none goes to Gemini', () => {
  const messages = [UNLISTED('v1', { threadId: 'tv' })];
  const fx = setUp(messages);
  fx.exported.runFamilySentinel();
  messages.push(UNLISTED('v2', { threadId: 'tv', body: 'Thank you, talk soon.' }), UNLISTED('v3', { threadId: 'tv', body: 'She is not safe there.' }));
  assert.equal(fx.exported.runFamilySentinel().alertAfterScan.sent, 1);
  const LOG = fx.exported.FMS_LOG;
  assert.equal(rows(fx.ss, 'FamilyMailInput').length, 0);
  assert.deepEqual(rows(fx.ss, 'FamilyMailLog').map((r) => r[LOG.MESSAGE_ID]), ['v1', 'v3']);
});

test('newsletters, training notices, Google notices and ordinary mail from such senders are left alone', () => {
  const list = { headers: [{ name: 'List-Unsubscribe', value: '<mailto:x@example.org>' }] };
  const fx = setUp([
    UNLISTED('w1', list),
    UNLISTED('w2', { from: 'Training <' + ['training', 'ccpsnet.net'].join('@') + '>', subject: 'Suicide prevention training', body: 'The abuse and bullying module is due Friday.' }),
    UNLISTED('w3', { from: 'comments-noreply@docs.google.com' }),
    UNLISTED('w4', { body: 'Are you free for a call on Tuesday?' }),
    UNLISTED('w5', { from: 'Teacher <' + OPERATOR + '>' }),
  ]);
  const run = fx.exported.runFamilySentinel();
  assert.equal(run.scan.safety, 0);
  assert.equal(fx.gmail.sent.length, 0);
  assert.equal(rows(fx.ss, 'FamilyMailLog').length, 0);
  assert.deepEqual(fx.gmail.labelNames('tu-w1'), []);
  // A Canvas notice carries list headers and is still read.
  const canvas = setUp([UNLISTED('w6', Object.assign({ from: 'notifications@instructure.com' }, list))]);
  assert.equal(canvas.exported.scanFamilyMail().safety, 1);
});

test('the notification fixture emails a TEST through the real alert path and cleans up', () => {
  const fx = setUp([]);
  const failed = failingSends(() => fx.exported.runFamilySafetyAlertFixture());
  assert.equal(failed.ok, false, 'a failed send fails the fixture');
  assert.equal(rows(fx.ss, 'FamilyMailLog').length, 0, 'fixture row removed even on failure');

  const out = fx.exported.runFamilySafetyAlertFixture();
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.equal(fx.gmail.sent.length, 1);
  assert.match(fx.gmail.sent[0], /Subject: TEST: KOS: a family message needs you now/);
  assert.match(fx.gmail.sent[0], /Test: A family message needs you now\. Open Gmail, label KOS\/Family\/Now\./);
  assert.equal(rows(fx.ss, 'FamilyMailLog').length, 0);
  assert.equal(fx.exported.writeFamilySignal().open, 0, 'never in the signal doc');
});

test('a real safety message due alongside a fixture gets a real alert', () => {
  const fx = setUp([SAFE('s9', 'ts9')]);
  fx.exported.scanFamilyMail();
  fx.exported.runFamilySafetyAlertFixture();
  assert.doesNotMatch(fx.gmail.sent[0], /TEST|Test:/);
  assert.match(fx.gmail.sent[0], /2 family messages need you now/);
});

test('the tripwire matches whole words only', () => {
  const msg = {
    id: 'm9', threadId: 't9', internalDate: now - 1 * HOUR,
    from: 'Jordan Rivers <jrivers@student.ccpsnet.net>', subject: 'Project',
    body: 'I have begun the project and the shotgun start is fine.',
  };
  const fx = setUp([msg]);
  assert.equal(fx.exported.scanFamilyMail().safety, 0);
});

test('a reply in a thread that is already family mail is family mail, named or not', () => {
  const reply = {
    id: 'm1r', threadId: 't1', internalDate: now - 1 * HOUR,
    from: 'Someone <someone@example.org>', subject: 'Re: Makeup test', body: 'Following up on this. Thanks!',
  };
  const fx = setUp([MAIL.student]);
  fx.exported.scanFamilyMail();
  fx.gmail.Users.Messages.list = () => ({ messages: [{ id: 'm1', threadId: 't1' }, { id: 'm1r', threadId: 't1' }] });
  const getOrig = fx.gmail.Users.Messages.get;
  fx.gmail.Users.Messages.get = (u, id, o) => id === 'm1r'
    ? { id: 'm1r', threadId: 't1', internalDate: String(reply.internalDate), payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: reply.from }, { name: 'Subject', value: reply.subject }], body: { data: Buffer.from(reply.body).toString('base64url') } } }
    : getOrig(u, id, o);
  assert.equal(fx.exported.scanFamilyMail().queued, 1);
  const LOG = fx.exported.FMS_LOG;
  const a = logByMessage(fx.ss, LOG, 'm1');
  const b = logByMessage(fx.ss, LOG, 'm1r');
  assert.equal(b[LOG.SOURCE], 'student');
  assert.equal(b[LOG.COURSE], '8175');
  assert.equal(b[LOG.FAMILY_KEY], a[LOG.FAMILY_KEY]);
});

test('each scan asks Gmail only for mail since the last scan, less an hour', () => {
  const fx = setUp([]);
  const queries = [];
  fx.gmail.Users.Messages.list = (u, opts) => { queries.push(opts.q); return { messages: [] }; };
  const before = Date.now();
  fx.exported.scanFamilyMail();
  fx.exported.scanFamilyMail();
  const after1 = Number(/after:(\d+)/.exec(queries[0])[1]) * 1000;
  const after2 = Number(/after:(\d+)/.exec(queries[1])[1]) * 1000;
  assert.ok(Math.abs(after1 - (before - 48 * HOUR)) < 5000, 'first scan looks back 48 hours');
  assert.ok(Math.abs(after2 - (before - 1 * HOUR)) < 5000, 'later scans look back to the last scan less an hour');
  // After an outage: everything since the last full read, up to a week.
  const from = (h) => {
    fx.props.setProperty('FAMILY_SENTINEL_LAST_SCAN_AT', String(Date.now() - h * HOUR));
    fx.exported.scanFamilyMail();
    return (Date.now() - Number(/after:(\d+)/.exec(queries.pop())[1]) * 1000) / HOUR;
  };
  assert.ok(Math.abs(from(100) - 101) < 0.01);
  assert.ok(Math.abs(from(24 * 30) - 24 * 7) < 0.01);
  assert.match(queries[0], /-in:sent -in:chats -in:spam -in:trash/);
});

// n synthetic student messages, newest first, 4 minutes apart, and a list()
// that pages like Gmail's: honours after:/before:, maxResults and pageToken.
function pagedMail(n) {
  const mail = [];
  for (let i = 0; i < n; i++) {
    mail.push({ id: 'p' + i, threadId: 'tp' + i, internalDate: now - i * 4 * 60 * 1000,
      from: 'Kid ' + i + ' <kid' + i + '@student.ccpsnet.net>', subject: 'Question ' + i, body: 'When is the quiz?' });
  }
  return mail;
}
function pagedList(mail, calls) {
  return (u, opts) => {
    calls.push(opts);
    const a = /after:(\d+)/.exec(opts.q), b = /before:(\d+)/.exec(opts.q);
    const hits = mail.filter((m) => (!a || m.internalDate / 1000 >= Number(a[1])) && (!b || m.internalDate / 1000 < Number(b[1])));
    const start = Number(opts.pageToken || 0);
    const page = hits.slice(start, start + opts.maxResults);
    const out = { messages: page.map((m) => ({ id: m.id, threadId: m.threadId })) };
    if (start + opts.maxResults < hits.length) out.nextPageToken = String(start + opts.maxResults);
    return out;
  };
}

test('more messages than one list page are all scanned, page by page', () => {
  const mail = pagedMail(250);
  const fx = setUp(mail);
  const calls = [];
  fx.gmail.Users.Messages.list = pagedList(mail, calls);
  const out = fx.exported.scanFamilyMail();
  assert.equal(out.queued, 250);
  assert.equal(out.pages, 3);
  assert.equal(out.complete, true);
  assert.deepEqual(calls.map((c) => c.pageToken), [undefined, '100', '200']);
  assert.ok(Number(fx.props.getProperty('FAMILY_SENTINEL_LAST_SCAN_AT')) > 0, 'a finished scan moves the mark');
  assert.equal(fx.props.getProperty('FAMILY_SENTINEL_SCAN_PENDING'), null);
});

test('a scan stopped by the cap does not move the mark; the next run reads the rest, logging none twice', () => {
  const mail = pagedMail(500);
  const fx = setUp(mail);
  const calls = [];
  fx.gmail.Users.Messages.list = pagedList(mail, calls);
  const first = fx.exported.scanFamilyMail();
  assert.equal(first.complete, false);
  assert.equal(first.queued, 300, 'stops at the per-run read cap');
  assert.equal(fx.props.getProperty('FAMILY_SENTINEL_LAST_SCAN_AT'), null, 'the mark is not moved to the run start');
  const pending = JSON.parse(fx.props.getProperty('FAMILY_SENTINEL_SCAN_PENDING'));
  assert.equal(pending.before, mail[299].internalDate, 'pending holds the oldest message read');

  calls.length = 0;
  const second = fx.exported.scanFamilyMail();
  assert.equal(second.complete, true);
  assert.equal(second.queued, 200);
  assert.match(calls[0].q, /after:\d+$/, 'new mail first');
  assert.match(calls[calls.length - 1].q, /before:\d+/, 'then the older mail the first run did not reach');
  const ids = rows(fx.ss, 'FamilyMailLog').map((r) => String(r[fx.exported.FMS_LOG.MESSAGE_ID]));
  assert.equal(ids.length, 500);
  assert.equal(new Set(ids).size, 500, 'no message logged twice');
  assert.ok(Number(fx.props.getProperty('FAMILY_SENTINEL_LAST_SCAN_AT')) > 0);
  assert.equal(fx.props.getProperty('FAMILY_SENTINEL_SCAN_PENDING'), null);
});

test('coursework words do not trip the safety check', () => {
  const msg = {
    id: 'm10', threadId: 't10', internalDate: now - 1 * HOUR,
    from: 'Jordan Rivers <jrivers@student.ccpsnet.net>', subject: 'Five forces',
    body: 'Is the threat of new entrants high for a stadium? Also the threats in my SWOT.',
  };
  const fx = setUp([msg]);
  assert.equal(fx.exported.scanFamilyMail().safety, 0);
});

// ── Harvest ─────────────────────────────────────────────────────────────────

test('harvest applies a good answer and deletes the mail text', () => {
  const fx = setUp([MAIL.student]);
  fx.exported.scanFamilyMail();
  playFlow(fx.ss, () => ({ is_family: true, category: 'absence_makeup', urgency: 3, safety: false, ask: 'The student asks when to make up the quiz.', due: 'Tuesday' }));
  const out = fx.exported.harvestFamilyMailReturns();
  assert.equal(out.classified, 1);
  const LOG = fx.exported.FMS_LOG;
  const row = logByMessage(fx.ss, LOG, 'm1');
  assert.equal(row[LOG.STATUS], 'CLASSIFIED');
  assert.equal(row[LOG.ASK], 'The student asks when to make up the quiz.');
  assert.equal(row[LOG.DUE], 'Tuesday');
  assert.equal(rows(fx.ss, 'FamilyMailInput').length, 0, 'mail text is deleted once answered');
  assert.equal(rows(fx.ss, 'FamilyMailReturn').length, 0);
});

test('an ask that names someone, or is not grounded, is withheld', () => {
  const second = Object.assign({}, MAIL.student, { id: 'm1b', threadId: 't1b' });
  const fx = setUp([MAIL.student, second]);
  fx.exported.scanFamilyMail();
  playFlow(fx.ss, (itemId) => itemId === 'FMS-m1'
    ? { is_family: true, category: 'absence_makeup', urgency: 3, safety: false, ask: 'Jordan asks about the quiz.', due: '' }
    : { is_family: true, category: 'absence_makeup', urgency: 3, safety: false, ask: 'Wants tickets to the basketball tournament.', due: '' });
  fx.exported.harvestFamilyMailReturns();
  const LOG = fx.exported.FMS_LOG;
  const named = logByMessage(fx.ss, LOG, 'm1');
  assert.equal(named[LOG.ASK], '');
  assert.match(named[LOG.NOTE], /named someone/);
  const ungrounded = logByMessage(fx.ss, LOG, 'm1b');
  assert.equal(ungrounded[LOG.ASK], '');
  assert.match(ungrounded[LOG.NOTE], /not grounded/);
});

test('an ask naming someone off the roster, by title or a capitalized name, is withheld', () => {
  const ids = ['m1', 'm1d', 'm1e'];
  const msgs = ids.map((id, i) => Object.assign({}, MAIL.student, { id, threadId: 't' + id }));
  const fx = setUp(msgs);
  fx.exported.scanFamilyMail();
  const asks = {
    'FMS-m1': 'Mrs. Smith asks when to make up the quiz.',
    'FMS-m1d': 'The student and Tyler ask when to make up the quiz.',
    'FMS-m1e': 'The student asks to make up the quiz on Tuesday in Canvas.',
  };
  playFlow(fx.ss, (itemId) => ({ is_family: true, category: 'absence_makeup', urgency: 3, safety: false, ask: asks[itemId], due: '' }));
  fx.exported.harvestFamilyMailReturns();
  const LOG = fx.exported.FMS_LOG;
  assert.equal(logByMessage(fx.ss, LOG, 'm1')[LOG.ASK], '');
  assert.equal(logByMessage(fx.ss, LOG, 'm1d')[LOG.ASK], '');
  assert.equal(logByMessage(fx.ss, LOG, 'm1e')[LOG.ASK], asks['FMS-m1e'], 'days and known terms are fine');
});

test('a sensitive category keeps no ask, and an unusable answer is FAILED, not retried', () => {
  const second = Object.assign({}, MAIL.student, { id: 'm1c', threadId: 't1c' });
  const fx = setUp([MAIL.student, second]);
  fx.exported.scanFamilyMail();
  playFlow(fx.ss, (itemId) => itemId === 'FMS-m1'
    ? { is_family: true, category: 'accommodation', urgency: 3, safety: false, ask: 'The student asks about the quiz.', due: '' }
    : 'Sure! Here is my analysis: it is about a quiz.');
  fx.exported.harvestFamilyMailReturns();
  const LOG = fx.exported.FMS_LOG;
  const sensitive = logByMessage(fx.ss, LOG, 'm1');
  assert.equal(sensitive[LOG.SENSITIVE], true);
  assert.equal(sensitive[LOG.ASK], '');
  const failed = logByMessage(fx.ss, LOG, 'm1c');
  assert.equal(failed[LOG.STATUS], 'FAILED');
  assert.equal(rows(fx.ss, 'FamilyMailInput').length, 0);
});

test('an input row unanswered for 48 hours is deleted and its message kept as UNCLASSIFIED', () => {
  const fx = setUp([MAIL.student]);
  fx.exported.scanFamilyMail();
  const input = fx.ss.getSheetByName('FamilyMailInput');
  input.getRange(2, 3).setValue(new fx.sandbox.Date(Date.now() - 49 * HOUR));
  const out = fx.exported.harvestFamilyMailReturns();
  assert.equal(out.expired, 1);
  assert.equal(rows(fx.ss, 'FamilyMailInput').length, 0);
  const LOG = fx.exported.FMS_LOG;
  assert.equal(logByMessage(fx.ss, LOG, 'm1')[LOG.STATUS], 'UNCLASSIFIED');
});

// ── The signal doc ──────────────────────────────────────────────────────────

test('the signal doc lists waiting threads by urgency, names nobody, and skips answered ones', () => {
  const reply = { id: 'r2', threadId: 't2', internalDate: now - 3 * HOUR, from: OPERATOR, labelIds: ['SENT'] };
  const fx = setUp([MAIL.student, MAIL.parent, MAIL.colleague, reply],
    { contacts: [['pat.lopez@example.com', 'mlopez@student.ccpsnet.net', '']] });
  fx.exported.scanFamilyMail();
  playFlow(fx.ss, (itemId) => ({
    'FMS-m1': { is_family: true, category: 'absence_makeup', urgency: 3, safety: false, ask: 'The student asks when to make up the quiz.', due: 'Tuesday' },
    'FMS-m2': { is_family: true, category: 'grade_question', urgency: 4, safety: false, ask: 'The parent asks to explain the rubric score.', due: '' },
    'FMS-m3': { is_family: true, category: 'scheduling', urgency: 4, safety: false, ask: 'A colleague asks to schedule a meeting this week.', due: 'this week' },
  })[itemId]);
  fx.exported.harvestFamilyMailReturns();
  const result = fx.exported.writeFamilySignal();
  assert.equal(result.open, 2, 'the parent thread was answered');

  const text = signalText(fx.sandbox, fx.props);
  assert.match(text, /^KOS_FAMILY_SIGNAL\nGenerated at: /);
  const lines = text.split('\n');
  const first = lines.find((l) => l.startsWith('#1 '));
  const second = lines.find((l) => l.startsWith('#2 '));
  assert.match(first, /^#1 · 8175 P3 · from a colleague · meeting request · A colleague asks to schedule a meeting this week · waiting 2 h/);
  assert.match(second, /^#2 · 8175 P3 · from a student · absence or makeup · The student asks when to make up the quiz · waiting 20 h · 2nd contact this week · due Tuesday/);
  assert.match(text, /ANSWERED IN THE LAST 7 DAYS: 1, median reply 2 h\./);
  assert.doesNotMatch(text, /jordan|rivers|maya|lopez|pat\b|@|555|rubric/i);

  const doc = fx.sandbox.DocumentApp.openById(fx.props.getProperty('FAMILY_SIGNAL_DOC_ID'));
  const linked = doc.getBody().paragraphs.find((p) => p.getText().startsWith('#1 '));
  assert.deepEqual(linked.links.map((l) => l.text), ['open']);
  assert.match(linked.links[0].url, /^https:\/\/mail\.google\.com\/mail\/u\/0\/#all\/t3$/);
});

test('a sensitive thread shows no course, period or ask', () => {
  const fx = setUp([MAIL.student]);
  fx.exported.scanFamilyMail();
  playFlow(fx.ss, () => ({ is_family: true, category: 'health', urgency: 3, safety: false, ask: '', due: '' }));
  fx.exported.harvestFamilyMailReturns();
  fx.exported.writeFamilySignal();
  const line = signalText(fx.sandbox, fx.props).split('\n').find((l) => l.startsWith('#1 '));
  assert.equal(line, '#1 · sensitive · waiting 20 h · open');
});

// ── A run Studio dropped ────────────────────────────────────────────────────

// Backdates every FamilyMailInput row's Queued_At.
function ageInputs(fx, hours) {
  const sh = fx.ss.getSheetByName('FamilyMailInput');
  for (let r = 2; r <= sh.getLastRow(); r++) sh.getRange(r, 3).setValue(new fx.sandbox.Date(Date.now() - hours * HOUR));
}

test('a READY input unanswered for 30 minutes is written again, at most twice, and not sooner', () => {
  const fx = setUp([MAIL.student]);
  fx.exported.scanFamilyMail();
  assert.equal(fx.exported.runFamilySentinel().retried, 0, 'just queued: Studio may still answer');
  ageInputs(fx, 1);
  assert.equal(fx.exported.runFamilySentinel().retried, 1);
  let input = rows(fx.ss, 'FamilyMailInput');
  assert.deepEqual(input.map((r) => [r[0], r[1]]), [['FMS-m1', 'RETRIED'], ['FMS-m1', 'READY']]);
  assert.equal(input[1][3], input[0][3], 'the same prompt');
  assert.equal(fx.exported.checkFamilyMailFlowBinding().waitingInputs, 1, 'a RETRIED row is not waiting');
  assert.equal(fx.exported.runFamilySentinel().retried, 0, 'the copy is new');
  ageInputs(fx, 1);
  assert.equal(fx.exported.runFamilySentinel().retried, 1);
  ageInputs(fx, 1);
  assert.equal(fx.exported.runFamilySentinel().retried, 0, 'two retries, then it waits for the 48 hours');
  assert.equal(rows(fx.ss, 'FamilyMailInput').filter((r) => r[1] === 'READY').length, 1);
});

test('an answer to a retried message deletes every copy; one past 48 hours from its first queueing is UNCLASSIFIED', () => {
  const fx = setUp([MAIL.student]);
  fx.exported.scanFamilyMail();
  ageInputs(fx, 1);
  fx.exported.runFamilySentinel();
  const ret = fx.ss.getSheetByName('FamilyMailReturn');
  ret.appendRow([new Date(), 'FMS-m1', JSON.stringify(NO_REPLY)]);
  fx.exported.harvestFamilyMailReturns();
  assert.equal(rows(fx.ss, 'FamilyMailInput').length, 0, 'the original and its copy are both gone');
  const LOG = fx.exported.FMS_LOG;
  assert.equal(logByMessage(fx.ss, LOG, 'm1')[LOG.STATUS], 'CLASSIFIED');

  const late = setUp([MAIL.student]);
  late.exported.scanFamilyMail();
  ageInputs(late, 1);
  late.exported.runFamilySentinel();
  // The original was queued 49 hours ago; its copy only an hour ago.
  late.ss.getSheetByName('FamilyMailInput').getRange(2, 3).setValue(new late.sandbox.Date(Date.now() - 49 * HOUR));
  assert.equal(late.exported.harvestFamilyMailReturns().expired, 1);
  assert.equal(rows(late.ss, 'FamilyMailInput').length, 0, 'mail text is never kept past 48 hours');
  assert.equal(logByMessage(late.ss, LOG, 'm1')[LOG.STATUS], 'UNCLASSIFIED');
});

test('the fixture row is never retried, and at most five rows are written again per run', () => {
  const many = Array.from({ length: 7 }, (_, i) => Object.assign({}, MAIL.student, { id: 'r' + i, threadId: 'tr' + i }));
  const fx = setUp(many);
  fx.exported.scanFamilyMail();
  fx.exported.installFamilyMailFixture();
  ageInputs(fx, 1);
  assert.equal(fx.exported.runFamilySentinel().retried, 5);
  const fixture = rows(fx.ss, 'FamilyMailInput').filter((r) => String(r[0]).startsWith('FMS-FIXTURE-'));
  assert.deepEqual(fixture.map((r) => r[1]), ['READY']);

  const alone = setUp([]);
  alone.exported.installFamilyMailFixture();
  ageInputs(alone, 1);
  assert.equal(alone.exported.runFamilySentinel().retried, 0, 'the fixture alone is not retried');
});

// ── Fixture, checks and the trigger ─────────────────────────────────────────

test('the fixture is answered through the harvest and proves liveness, and never reaches the signal doc', () => {
  const fx = setUp([]);
  assert.equal(fx.exported.checkFamilyMailFlowLiveness().answered, false);
  const installed = fx.exported.installFamilyMailFixture();
  assert.equal(installed.installed, true);
  assert.equal(fx.exported.installFamilyMailFixture().installed, false, 'idempotent per day');
  const ready = rows(fx.ss, 'FamilyMailInput');
  assert.equal(ready.length, 1);
  assert.equal(ready[0][1], 'READY');
  assert.doesNotMatch(String(ready[0][3]).slice(fx.exported.FAMILY_MAIL_TRIAGE_PROMPT.length), /jordan|rivers/i);

  playFlow(fx.ss, () => ({ is_family: true, category: 'absence_makeup', urgency: 3, safety: false, ask: 'The parent asks when the makeup test can be taken.', due: 'Thursday' }));
  assert.equal(fx.exported.checkFamilyMailFlowBinding().ok, true);
  assert.equal(fx.exported.harvestFamilyMailReturns().fixtures, 1);
  const live = fx.exported.checkFamilyMailFlowLiveness();
  assert.equal(live.answered, true);
  assert.equal(live.fixtures, 1);
  assert.equal(live.real, 0);
  assert.equal(fx.exported.writeFamilySignal().open, 0);
});

test('binding flags an answer that matches no Item_ID', () => {
  const fx = setUp([]);
  fx.ss.getSheetByName('FamilyMailReturn').appendRow([new Date(), 'Primary_JSON went here', '{"category":"other"}']);
  const out = fx.exported.checkFamilyMailFlowBinding();
  assert.equal(out.ok, false);
  assert.equal(out.unmatched, 1);
  assert.ok(out.binding.some((l) => /FamilyMailInput/.test(l)));
});

test('the canary passes with the Flow stubbed, and leaves nothing behind', () => {
  const fx = setUp([]);
  const out = fx.exported.runFamilyMailCanary();
  assert.equal(out.ok, true, out.problems.join('; '));
  assert.equal(rows(fx.ss, 'FamilyMailInput').length, 0);
  assert.equal(rows(fx.ss, 'FamilyMailLog').length, 0);
});

test('preflight passes once set up and the trigger is installed', () => {
  const fx = setUp([]);
  assert.equal(fx.exported.runFamilySentinelPreflight().ok, false, 'no trigger yet');
  fx.exported.installFamilySentinelTrigger();
  assert.equal(fx.exported.installFamilySentinelTrigger().installed, false);
  const out = fx.exported.runFamilySentinelPreflight();
  assert.equal(out.ok, true, JSON.stringify(out.checks.filter((c) => !c.ok)));
  assert.match(out.checks.find((c) => c.name === 'safety alerts').detail, /emailed to this account/);
});

test('the 15-minute trigger scans, harvests and writes the signal, and honours the off switch', () => {
  const fx = setUp([MAIL.student]);
  const first = fx.exported.runFamilySentinel();
  assert.equal(first.scan.queued, 1);
  assert.equal(first.signal.open, 1);
  assert.match(signalText(fx.sandbox, fx.props), /#1 · 8175 P3 · from a student · not yet classified · waiting 20 h · open/);

  fx.props.setProperty('FAMILY_SENTINEL_ENABLED', 'false');
  assert.equal(fx.exported.runFamilySentinel().skipped, true);
});

// ── The prompt's one source (FLOW_DOCTRINE rule 16) ─────────────────────────

test('61_FamilyMailPrompt.js is generated from FAMILY_MAIL_TRIAGE_PROMPT.md', () => {
  const gen = require('../../tools/cas-ccps/generate-family-mail-prompt.js');
  const expected = gen.render(gen.extractPrompt(fs.readFileSync(gen.SOURCE_PATH, 'utf8')));
  assert.equal(fs.readFileSync(gen.TARGET_PATH, 'utf8'), expected,
    'Edit cas-ccps/prompts/FAMILY_MAIL_TRIAGE_PROMPT.md and run node tools/cas-ccps/generate-family-mail-prompt.js');
  assert.match(gen.extractPrompt(fs.readFileSync(gen.SOURCE_PATH, 'utf8')), /MESSAGE TO TRIAGE:$/);
});

// ── Two tiers: WAITING ON YOU and FOR YOUR EYES ─────────────────────────────

// The WAITING ON YOU block (with NEEDS YOU NOW) and the FOR YOUR EYES block.
function tiers(text) {
  const at = text.indexOf('FOR YOUR EYES:');
  const end = text.indexOf('ANSWERED IN THE LAST');
  return { waiting: text.slice(0, at), eyes: text.slice(at, end) };
}

const NO_REPLY = { is_family: true, category: 'praise_thanks', urgency: 1, safety: false,
  ask: 'The student thanks the class for the quiz review.', due: '', needs_reply: false };

// One student message, answered with `answer`, then the signal doc.
function oneMessage(answer, extra) {
  const fx = setUp([MAIL.student].concat(extra || []));
  fx.exported.scanFamilyMail();
  playFlow(fx.ss, () => answer);
  fx.exported.harvestFamilyMailReturns();
  const result = fx.exported.writeFamilySignal();
  return Object.assign(fx, { result, text: signalText(fx.sandbox, fx.props) });
}

test('needs_reply false puts a thread under FOR YOUR EYES: course, category, ask and wait, never urgent', () => {
  const fx = oneMessage(NO_REPLY);
  assert.deepEqual([fx.result.waiting, fx.result.eyes], [0, 1]);
  const t = tiers(fx.text);
  assert.match(t.waiting, /WAITING ON YOU: none\./);
  assert.match(t.eyes, /^FOR YOUR EYES: 1, oldest 20 h\.\n#1 · 8175 P3 · thanks · The student thanks the class for the quiz review · waiting 20 h · open\n/);
  assert.doesNotMatch(t.eyes, /urgent|from a student|contact/);
  const LOG = fx.exported.FMS_LOG;
  assert.equal(logByMessage(fx.ss, LOG, 'm1')[LOG.NEEDS_REPLY], false);
});

test('a missing needs_reply counts as needing a reply', () => {
  const answer = Object.assign({}, NO_REPLY);
  delete answer.needs_reply;
  const fx = oneMessage(answer);
  assert.deepEqual([fx.result.waiting, fx.result.eyes], [1, 0]);
  assert.match(tiers(fx.text).eyes, /FOR YOUR EYES: none\./);
});

test('override: a safety flag forces a reply (NEEDS YOU NOW), whatever Gemini says', () => {
  // The tripwire flags it; Gemini calls it a harmless thank-you.
  const tripped = Object.assign({}, MAIL.student, { body: 'Thanks for class. Some kids keep bullying me at lunch.' });
  const fx = setUp([tripped]);
  fx.exported.scanFamilyMail();
  playFlow(fx.ss, () => NO_REPLY);
  fx.exported.harvestFamilyMailReturns();
  const out = fx.exported.writeFamilySignal();
  assert.deepEqual([out.waiting, out.eyes], [1, 0]);
  assert.match(tiers(signalText(fx.sandbox, fx.props)).waiting, /NEEDS YOU NOW: 1 message[\s\S]*WAITING ON YOU: 1,/);
});

test('override: a sensitive category forces a reply', () => {
  const fx = oneMessage(Object.assign({}, NO_REPLY, { category: 'health', ask: '' }));
  assert.equal(fx.result.waiting, 1);
  assert.match(tiers(fx.text).waiting, /#1 · sensitive · waiting 20 h · open/);
});

test('override: urgency 4 or more forces a reply', () => {
  const fx = oneMessage(Object.assign({}, NO_REPLY, { urgency: 4 }));
  assert.equal(fx.result.waiting, 1);
  assert.match(tiers(fx.text).waiting, /#1 · .* · urgent · open/);
});

test('override: a due date forces a reply', () => {
  const fx = oneMessage(Object.assign({}, NO_REPLY, { due: 'Friday' }));
  assert.equal(fx.result.waiting, 1);
  assert.match(tiers(fx.text).waiting, /due Friday/);
});

test('override: a family\'s 2nd contact this week forces a reply', () => {
  const again = Object.assign({}, MAIL.student, { id: 'm1x', threadId: 't1x', internalDate: now - 4 * HOUR,
    subject: 'Thanks again', body: 'Thanks for the quiz review today, it helped.' });
  const fx = oneMessage(NO_REPLY, [again]);
  assert.deepEqual([fx.result.waiting, fx.result.eyes], [2, 0]);
  assert.match(tiers(fx.text).waiting, /2nd contact this week/);
});

test('override: no classification (Flow down, or a bad answer) forces a reply', () => {
  const down = setUp([MAIL.student]);
  down.exported.scanFamilyMail();
  assert.equal(down.exported.writeFamilySignal().waiting, 1, 'still queued: the Flow has not answered');

  const bad = oneMessage('Sure! It is a thank-you note.');
  assert.deepEqual([bad.result.waiting, bad.result.eyes], [1, 0]);
  assert.match(tiers(bad.text).waiting, /couldn't classify/);
  // Even a stray FALSE in Needs_Reply can't hide an unclassified message.
  const LOG = bad.exported.FMS_LOG;
  bad.ss.getSheetByName('FamilyMailLog').getRange(2, LOG.NEEDS_REPLY + 1).setValue(false);
  assert.equal(bad.exported.writeFamilySignal().waiting, 1);
});

test('a needs-reply message in a FOR YOUR EYES thread moves it to WAITING ON YOU', () => {
  const fx = oneMessage(NO_REPLY);
  assert.equal(fx.result.eyes, 1);
  const follow = { id: 'm1n', threadId: 't1', internalDate: now - 1 * HOUR,
    from: 'Jordan Rivers <jrivers@student.ccpsnet.net>', subject: 'Re: Makeup test',
    body: 'Also, can I still turn in the quiz corrections?' };
  fx.gmail.Users.Messages.list = () => ({ messages: [{ id: 'm1n', threadId: 't1' }] });
  const getOrig = fx.gmail.Users.Messages.get;
  fx.gmail.Users.Messages.get = (u, id, o) => id === 'm1n'
    ? { id: 'm1n', threadId: 't1', internalDate: String(follow.internalDate), payload: { mimeType: 'text/plain',
      headers: [{ name: 'From', value: follow.from }, { name: 'Subject', value: follow.subject }],
      body: { data: Buffer.from(follow.body).toString('base64url') } } }
    : getOrig(u, id, o);
  assert.equal(fx.exported.scanFamilyMail().queued, 1);
  playFlow(fx.ss, () => ({ is_family: true, category: 'assignment_help', urgency: 2, safety: false,
    ask: 'The student asks to turn in quiz corrections.', due: '', needs_reply: true }));
  fx.exported.harvestFamilyMailReturns();
  // Isolate the needs-reply rule from the 2nd-contact rule.
  const LOG = fx.exported.FMS_LOG;
  const log = fx.ss.getSheetByName('FamilyMailLog');
  const all = rows(fx.ss, 'FamilyMailLog');
  log.getRange(all.findIndex((r) => r[LOG.MESSAGE_ID] === 'm1n') + 2, LOG.FAMILY_KEY + 1).setValue('another-key');
  const out = fx.exported.writeFamilySignal();
  assert.deepEqual([out.waiting, out.eyes], [1, 0]);
  assert.match(tiers(signalText(fx.sandbox, fx.props)).waiting, /#1 · 8175 P3 · from a student · assignment help/);
});

test('an archived thread (no message in INBOX) is in neither list', () => {
  // Both filed out of INBOX: one would be FOR YOUR EYES, the other WAITING.
  const archived = Object.assign({}, MAIL.student, { labelIds: ['Label_1'] });
  const waitingToo = setUp([Object.assign({}, MAIL.parent, { labelIds: [] }), archived],
    { contacts: [['pat.lopez@example.com', 'mlopez@student.ccpsnet.net', '']] });
  waitingToo.exported.scanFamilyMail();
  playFlow(waitingToo.ss, (itemId) => itemId === 'FMS-m1' ? NO_REPLY
    : { is_family: true, category: 'grade_question', urgency: 4, safety: false, ask: 'The parent asks to explain the rubric score.', due: '' });
  waitingToo.exported.harvestFamilyMailReturns();
  const out = waitingToo.exported.writeFamilySignal();
  assert.deepEqual([out.open, out.waiting, out.eyes, out.filed], [0, 0, 0, 2]);
  const text = signalText(waitingToo.sandbox, waitingToo.props);
  assert.match(text, /WAITING ON YOU: none\.\n\nFOR YOUR EYES: none\./);
  assert.match(text, /FILED WITHOUT A REPLY IN THE LAST 7 DAYS: 2 \(archived in Gmail/);
  assert.equal(oneMessage(NO_REPLY).result.eyes, 1, 'the same message left in INBOX is listed');
});

test('archiving a WAITING thread clears it at the next run and counts it as filed (L4)', () => {
  // The 2026-11-02 test case: a thread handled outside Gmail, then archived.
  const msg = Object.assign({}, MAIL.student);
  const fx = setUp([msg]);
  fx.exported.scanFamilyMail();
  playFlow(fx.ss, () => ({ is_family: true, category: 'grade_question', urgency: 4, safety: false,
    ask: 'The student asks to explain the rubric score.', due: '', needs_reply: true }));
  fx.exported.harvestFamilyMailReturns();
  const before = fx.exported.writeFamilySignal();
  assert.deepEqual([before.waiting, before.eyes, before.filed], [1, 0, 0]);
  assert.match(signalText(fx.sandbox, fx.props), /FILED WITHOUT A REPLY IN THE LAST 7 DAYS: 0 /);

  msg.labelIds = ['Label_1']; // archived in Gmail; the KOS/Family label stays
  const after = fx.exported.writeFamilySignal();
  assert.deepEqual([after.open, after.waiting, after.eyes, after.filed], [0, 0, 0, 1]);
  const text = signalText(fx.sandbox, fx.props);
  assert.match(text, /WAITING ON YOU: none\./);
  assert.match(text, /FILED WITHOUT A REPLY IN THE LAST 7 DAYS: 1 \(archived in Gmail: counted as handled, in neither list\)\./);
});

test('an existing 17-column FamilyMailLog gets the Needs_Reply header', () => {
  const fx = setUp([], { beforeSetup: (ss) => {
    ss.insertSheet('FamilyMailLog').appendRow(
      ['Message_ID', 'Thread_ID', 'Received_At', 'Source', 'Family_Key', 'Course', 'Period', 'Status', 'Category',
        'Urgency', 'Safety', 'Sensitive', 'Ask', 'Due', 'Classified_At', 'Note', 'Alerted_At']);
  } });
  const sh = fx.ss.getSheetByName('FamilyMailLog');
  assert.deepEqual(sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0], fx.exported.FMS_LOG_HEADERS);
});

// ── System senders ──────────────────────────────────────────────────────────

const SYSTEM = {
  docs: {
    id: 'g1', threadId: 'tg1', internalDate: now - 2 * HOUR,
    from: 'Jordan Rivers (Google Docs) <comments-noreply@docs.google.com>', subject: 'Jordan Rivers commented',
    body: 'Jordan Rivers replied to a comment on Marketing Plan.',
  },
  drive: {
    id: 'g2', threadId: 'tg2', internalDate: now - 2 * HOUR,
    from: 'Maya Lopez (via Google Drive) <drive-shares-dm-noreply@google.com>', subject: 'Document shared with you',
    body: 'Maya Lopez shared a document with you.',
  },
  classroom: {
    id: 'g3', threadId: 'tg3', internalDate: now - 2 * HOUR,
    from: 'Google Classroom <no-reply@classroom.google.com>', subject: 'New private comment',
    body: 'Jordan Rivers added a private comment.',
  },
};

test('Google system senders are never family mail, even naming a student or in a family thread', () => {
  const inThread = Object.assign({}, SYSTEM.docs, { id: 'g4', threadId: 't1' });
  const fx = setUp([MAIL.student, SYSTEM.docs, SYSTEM.drive, SYSTEM.classroom, inThread]);
  const out = fx.exported.scanFamilyMail();
  assert.equal(out.queued, 1, 'only the student\'s own message');
  ['tg1', 'tg2', 'tg3'].forEach((t) => assert.deepEqual(fx.gmail.labelNames(t), []));
  const LOG = fx.exported.FMS_LOG;
  ['g1', 'g2', 'g3', 'g4'].forEach((id) => assert.equal(logByMessage(fx.ss, LOG, id), undefined));
});

// A log written before system senders were excluded: rows for them, by hand.
function legacySetup() {
  const safetyDoc = Object.assign({}, SYSTEM.drive, { id: 'g5', threadId: 'tg5' });
  const mixedDoc = Object.assign({}, SYSTEM.classroom, { id: 'g6', threadId: 't1' });
  const fx = setUp([MAIL.student, SYSTEM.docs, safetyDoc, mixedDoc]);
  fx.exported.scanFamilyMail();
  const LOG = fx.exported.FMS_LOG;
  const labels = fx.gmail.Users.Labels.list().labels;
  const family = labels.find((l) => l.name === 'KOS/Family').id;
  const log = fx.ss.getSheetByName('FamilyMailLog');
  [[SYSTEM.docs, false], [safetyDoc, true], [mixedDoc, false]].forEach(([m, safety]) => {
    const row = new Array(fx.exported.FMS_LOG_HEADERS.length).fill('');
    row[LOG.MESSAGE_ID] = m.id; row[LOG.THREAD_ID] = m.threadId; row[LOG.RECEIVED_AT] = new Date(m.internalDate);
    row[LOG.SOURCE] = 'external'; row[LOG.FAMILY_KEY] = 'k-' + m.id; row[LOG.STATUS] = 'CLASSIFIED';
    row[LOG.CATEGORY] = 'other'; row[LOG.URGENCY] = 2; row[LOG.SAFETY] = safety; row[LOG.SENSITIVE] = safety;
    log.appendRow(row);
    fx.gmail.Users.Threads.modify({ addLabelIds: [family] }, 'me', m.threadId);
  });
  return fx;
}

test('the backfill dry run counts system-sender threads and changes nothing', () => {
  const fx = legacySetup();
  const before = JSON.stringify(rows(fx.ss, 'FamilyMailLog'));
  const logs = [];
  fx.sandbox.Logger.log = (m) => logs.push(String(m));
  const out = fx.exported.reclassifySystemSenderThreads();
  assert.equal(out.dryRun, true);
  assert.deepEqual([out.reclassified, out.threads, out.labelsRemoved, out.keptSafety, out.keptLabelMixed],
    [2, 2, 1, 1, 1]);
  assert.equal(JSON.stringify(rows(fx.ss, 'FamilyMailLog')), before);
  assert.deepEqual(fx.gmail.labelNames('tg1'), ['KOS/Family']);
  assert.ok(logs.length && logs.every((l) => !/@|jordan|rivers|maya|lopez/i.test(l)), 'counts only');
});

test('the backfill marks system-sender rows NOT_FAMILY and unlabels their threads, keeping safety and mixed threads', () => {
  const fx = legacySetup();
  const out = fx.exported.reclassifySystemSenderThreadsNow();
  assert.equal(out.dryRun, false);
  const LOG = fx.exported.FMS_LOG;
  assert.equal(logByMessage(fx.ss, LOG, 'g1')[LOG.STATUS], 'NOT_FAMILY');
  assert.deepEqual(fx.gmail.labelNames('tg1'), [], 'label removed');
  assert.equal(logByMessage(fx.ss, LOG, 'g5')[LOG.STATUS], 'CLASSIFIED', 'a safety flag is left for a person');
  assert.deepEqual(fx.gmail.labelNames('tg5'), ['KOS/Family']);
  assert.equal(logByMessage(fx.ss, LOG, 'g6')[LOG.STATUS], 'NOT_FAMILY');
  assert.deepEqual(fx.gmail.labelNames('t1'), ['KOS/Family'], 'the family message keeps its thread labeled');
  assert.equal(logByMessage(fx.ss, LOG, 'm1')[LOG.STATUS], 'QUEUED', 'real family mail untouched');
  assert.equal(fx.exported.reclassifySystemSenderThreadsNow().reclassified, 0, 'a second run finds nothing');
});

// ── Compound surnames ───────────────────────────────────────────────────────

test('full names with hyphenated and multi-word surnames match, in either order, and are redacted', () => {
  // Roster emails are only lookup keys here, so not student-domain addresses.
  const roster = [
    { email: 'avery.sj@example.test', name: 'Smith-Jones, Avery', course: '8175', period: '2' },
    { email: 'ana.dlc@example.test', name: 'De La Cruz, Ana', course: '8177', period: '4' },
    { email: 'riley.vd@example.test', name: 'Riley Van Dorn', course: '8175', period: '1' },
  ];
  const mail = [
    ['c1', 'Can we talk about Avery Smith-Jones this week?'],
    ['c2', 'Checking on Smith Jones, Avery and the project.'],
    ['c3', 'Ana De La Cruz was out today.'],
    ['c4', 'De La Cruz, Ana needs the makeup quiz.'],
    ['c5', 'Riley Van Dorn asked about the field trip.'],
  ].map(([id, body]) => ({ id, threadId: 't' + id, internalDate: now - 2 * HOUR,
    from: 'Counselor <counselor@ccpsnet.net>', subject: 'Checking in', body }));
  const fx = setUp(mail, { roster });
  assert.equal(fx.exported.scanFamilyMail().queued, 5);
  const LOG = fx.exported.FMS_LOG;
  assert.deepEqual(['c1', 'c2', 'c3', 'c4', 'c5'].map((id) => logByMessage(fx.ss, LOG, id)[LOG.PERIOD]),
    ['2', '2', '4', '4', '1']);
  rows(fx.ss, 'FamilyMailInput').forEach((r) => {
    const sent = String(r[3]).slice(fx.exported.FAMILY_MAIL_TRIAGE_PROMPT.length);
    assert.doesNotMatch(sent, /avery|smith|jones|cruz|riley|dorn/i);
  });
});


// ── The redaction rework (2026-11-01; the 2026-10-13 patch review) ───────────
// A synthetic roster that collides with ordinary words: a two-letter name, a
// surname that is a common word, a name inside another student's name, and
// two students who share a first name.
const COLLIDE = [
  { email: 'bo@example.org', name: 'Bo Park', course: '8175', period: '3' },
  { email: 'will@example.org', name: 'Will Hope', course: '8175', period: '3' },
  { email: 'ana1@example.org', name: "Ana O'Brien", course: '8177', period: '6' },
  { email: 'ana2@example.org', name: 'Ana Smith-Jones', course: '8177', period: '6' },
  { email: 'rob@example.org', name: 'Robert Dale', course: '8175', period: '4' },
];

function redactWith(fx, text, fromName) {
  const roster = fx.exported._fmsLoadRoster_();
  const ctx = fx.exported._fmsRedactionContext_({ fromName: fromName || '' }, roster);
  return { out: fx.exported._fmsRedact_(text, ctx), ctx, roster };
}

test('a possessive or a quote, straight or curly, does not hide a name', () => {
  const fx = setUp([], { roster: COLLIDE });
  const { out, ctx } = redactWith(fx, "Ana's essay, Ana’s draft, 'Park' and ‘Dale’, O'Brien and O’Brien, the Smith-Jones' plan.");
  assert.doesNotMatch(out, /ana|park|dale|brien|smith|jones/i);
  assert.match(out, /\[STUDENT\]'s essay/, 'the possessive is kept after the tag');
  assert.match(out, /\[STUDENT\]’s draft/);
  for (const t of ["Ana's", 'Ana’s', "'Park'", '‘Dale’', 'O’Brien']) {
    assert.equal(fx.exported._fmsLeaks_('Please see ' + t.toLowerCase() + ' work.', ctx), true, t);
  }
});

test('a two-letter name is redacted; a common two-letter word is not', () => {
  const fx = setUp([], { roster: COLLIDE });
  const { out } = redactWith(fx, 'Bo is on it, so we go to class.', 'Al Park');
  assert.equal(out, '[STUDENT] is on it, so we go to class.');
  const sender = redactWith(fx, 'Al wrote to me.', 'Al Smith').out;
  assert.equal(sender, '[SENDER] wrote to me.');
});

test('roster names that are ordinary words are redacted, and nothing else is', () => {
  const fx = setUp([], { roster: COLLIDE });
  // "Will" and "Hope" are a student's names, so the words are redacted too:
  // the cost the 10-13 review accepted, against leaking a name. No prefix
  // rule: "and", "die", "rob" (from Robert) are left alone unless a name.
  const { out } = redactWith(fx, 'I will hope Robert and Diego are fine; Rob said he would die laughing.');
  assert.equal(out, 'I [STUDENT] [STUDENT] [STUDENT] and Diego are fine; Rob said he would die laughing.');
});

test('two students with one first name: both surnames are found, and either full name matches its student', () => {
  const fx = setUp([], { roster: COLLIDE });
  const roster = fx.exported._fmsLoadRoster_();
  const a = fx.exported._fmsFindRosterName_("My daughter Ana O'Brien was out.", roster);
  const b = fx.exported._fmsFindRosterName_('Ana Smith Jones was out.', roster);
  assert.equal(a.full.email, 'ana1@example.org');
  assert.equal(b.full.email, 'ana2@example.org');
});

test('the Nicknames tab: each nickname is redacted, leak-checked and matched like a first name', () => {
  const fx = setUp([], { roster: COLLIDE });
  const tab = fx.ss.getSheetByName('Nicknames');
  assert.ok(tab, 'setup makes the Nicknames tab');
  assert.deepEqual(tab.getRange(1, 1, 1, 3).getValues()[0], ['Student_Email', 'Nicknames', 'Note']);
  tab.appendRow(['rob@example.org', 'Bobby, Rob', '']);
  tab.appendRow(['nobody@example.org', 'Ghost', 'not on the roster: ignored']);
  const { out, ctx, roster } = redactWith(fx, "Bobby's grade, and Rob was absent; Ghost too.");
  assert.equal(out, "[STUDENT]'s grade, and [STUDENT] was absent; Ghost too.");
  assert.equal(fx.exported._fmsLeaks_('ask about bobby', ctx), true);
  const found = fx.exported._fmsFindRosterName_('Bobby Dale missed class.', roster);
  assert.equal(found.full.email, 'rob@example.org');
  assert.equal(fx.exported._fmsFindRosterName_('my son Bobby', roster).first.email, 'rob@example.org');
});

test('the safety tripwire reads through quotes, straight or curly', () => {
  const fx = setUp([]);
  for (const t of ["She said 'suicide' in class.", 'She said ‘suicide’ in class.', 'He said "kill myself".',
    'He wrote “kill myself”.', "I'm being bullied.", 'It’s bullying.']) {
    assert.equal(fx.exported._fmsSafetyTripwire_(t), true, t);
  }
  assert.equal(fx.exported._fmsSafetyTripwire_("The project's suicide-squeeze play"), false, 'still whole words only');
});

// The family signal doc is replaced only when it is really gone: after a
// passing error a new doc would leave the RTP's link dead without a word,
// as KOS_CAS_SIGNAL's was on 11-11 (the silent-defaults audit, 2026-11-23).
test('_fmsSignalDoc_: a passing error throws and keeps the doc; a missing doc is made again', () => {
  const { loadGasFiles } = require('../harness/gas-sandbox');
  const { exported, sandbox } = loadGasFiles(PATHS, ['_fmsSignalDoc_']);
  const props = sandbox.PropertiesService.getScriptProperties();
  props.setProperty('FAMILY_SIGNAL_DOC_ID', 'old-doc');
  const realCreate = sandbox.DocumentApp.create.bind(sandbox.DocumentApp);
  let made = 0;
  sandbox.DocumentApp.create = (t) => { made++; return realCreate(t); };

  sandbox.DocumentApp.openById = () => { throw new Error('Service Documents failed while accessing document'); };
  assert.throws(() => exported._fmsSignalDoc_(), /Service Documents failed/);
  assert.equal(props.getProperty('FAMILY_SIGNAL_DOC_ID'), 'old-doc', 'the stored doc is kept');
  assert.equal(made, 0);

  sandbox.DocumentApp.openById = () => { throw new Error('Document is missing (perhaps it was deleted, or you don\'t have read access?)'); };
  exported._fmsSignalDoc_();
  assert.equal(made, 1, 'a deleted doc is made again');
  assert.notEqual(props.getProperty('FAMILY_SIGNAL_DOC_ID'), 'old-doc');
});


// ── Accented names (60b, 2026-11-28) ─────────────────────────────────────────
// Made-up names. Before folding, "José Peña" read as "jos", "pe", "a": a
// message saying "Jose" (or "José") went to Gemini unredacted, "Inés" and
// "Noé" left only short words that are never redacted, and the leak check's
// capital-word backstop couldn't see a name starting Á, Ó or É.
const ACCENTED = [
  { email: 'jp@example.org', name: 'José Peña', course: '8175', period: '2' },
  { email: 'ir@example.org', name: 'Inés Ruiz', course: '8175', period: '2' },
  { email: 'nd@example.org', name: 'Noé Díaz', course: '8177', period: '4' },
  { email: 'on@example.org', name: 'Oscar Nunez', course: '8177', period: '4' },
];

test('an accented name is redacted written with or without its accents, and the roster may have either', () => {
  const fx = setUp([], { roster: ACCENTED });
  const { out } = redactWith(fx, 'José and Jose Peña, Pena again, Inés, Ines, Noé, Noe Díaz, Óscar Núñez and Oscar Nunez.');
  assert.doesNotMatch(out, /jos|pe[nñ]a|in[eé]s|no[eé]|d[ií]az|[oó]scar|n[uú][nñ]ez/i);
  assert.doesNotMatch(out, /\]é|\]e\b/, 'no letter left behind a tag ("[STUDENT]é")');
  assert.equal((out.match(/\[STUDENT\]/g) || []).length, 13, 'every one of the 13 names');
});

test('the leak check catches an accented name in an ask, rostered or not', () => {
  const fx = setUp([], { roster: ACCENTED });
  const { ctx } = redactWith(fx, '');
  for (const ask of ['Reply about jose and the project.', 'Reply about José and the project.', 'Call ines today.',
    'Follow up with noé tomorrow.', 'Ask about the Pena family.']) {
    assert.equal(fx.exported._fmsLeaks_(ask, ctx), true, ask);
  }
  // A name the roster doesn't hold, capitalized mid-sentence with an accent.
  assert.equal(fx.exported._fmsLeaks_('Reply to the parent and Álvaro about it.', ctx), true);
  assert.equal(fx.exported._fmsLeaks_('Reply to the parent about the quiz.', ctx), false);
});

test('an accented first name with a parent word finds the student', () => {
  const fx = setUp([], { roster: ACCENTED });
  const roster = fx.exported._fmsLoadRoster_();
  assert.equal(fx.exported._fmsFindRosterName_('My son Jose missed class.', roster).first.email, 'jp@example.org');
  assert.equal(fx.exported._fmsFindRosterName_('Noé Díaz was out.', roster).full.email, 'nd@example.org');
  assert.equal(fx.exported._fmsFindRosterName_('Óscar Núñez was out.', roster).full.email, 'on@example.org');
});

test('the safety tripwire reads Spanish, with or without accents, as whole words', () => {
  const fx = setUp([], { roster: ACCENTED });
  for (const t of ['Mi hijo dice que quiere hacerse daño, no, que quiere dañarme.', 'Lo acosan: es acoso en la escuela.',
    'Me preocupa, habló de suicidio.', 'Dice que no está segura en casa.', 'Tenía un cuchillo en la mochila.']) {
    assert.equal(fx.exported._fmsSafetyTripwire_(t), true, t);
  }
  assert.equal(fx.exported._fmsSafetyTripwire_('La tarea de marketing sobre el abusolutamente nada.'), false, 'whole words only');
  assert.equal(fx.exported._fmsSafetyTripwire_('Gracias por la reunión del martes.'), false);
});

// ── Student accounts (Sprint 2.3) ───────────────────────────────────────────
// Students write from their account, a seven-digit ID at the district domain
// (the operator: ccpsnet.net is the only domain). That address also ends in
// the staff domain, so it is checked first, and a student who doesn't sign
// their name is still student mail. The student mail domain still counts.

test('a student account is a student sender; a staff address and lookalikes are not', () => {
  const { exported } = loadGasFiles(PATHS, ['_fmsIsStudentSender_']);
  const is = exported._fmsIsStudentSender_;
  const at = (local, domain) => [local, domain].join('@'); // built, so no address sits in the repo's text
  assert.equal(is(at('1234567', 'ccpsnet.net')), true);
  assert.equal(is(' ' + at('1234567', 'CCPSNET.NET') + ' '), true, 'case and spaces');
  assert.equal(is('jrivers@student.ccpsnet.net'), true, 'the student mail domain still counts');
  assert.equal(is(at('pat.lee', 'ccpsnet.net')), false, 'a staff address');
  assert.equal(is(at('123456', 'ccpsnet.net')), false, 'six digits');
  assert.equal(is(at('12345678', 'ccpsnet.net')), false, 'eight digits');
  assert.equal(is(at('1234567', 'example.com')), false, 'another domain');
  assert.equal(is(at('1234567', 'ccpsnet.net.example.com')), false);
  assert.equal(is(''), false);
});

test('mail from a student account is student mail, even unsigned', () => {
  const msg = {
    id: 'm-id', threadId: 't-id', internalDate: now - 1 * HOUR,
    from: ['7654321', 'ccpsnet.net'].join('@'), subject: 'quiz', body: 'When is the quiz due?',
  };
  const fx = setUp([msg]);
  fx.exported.scanFamilyMail();
  const LOG = fx.exported.FMS_LOG;
  assert.equal(logByMessage(fx.ss, LOG, 'm-id')[LOG.SOURCE], 'student');
  assert.deepEqual(fx.gmail.labelNames('t-id'), ['KOS/Family'], 'labeled, so the RTP never opens it');
});

// ── Waiting threads stay listed (Sprint 3.2) ────────────────────────────────
// Up to 30 days (the operator), the log's own limit; archiving or a contact
// the teacher logged with that family afterwards (the Teacher Dashboard's
// FamilyContactLog) closes a thread.

function agedStudentThread(days) {
  const msg = Object.assign({}, MAIL.student, { id: 'm-old', threadId: 't-old' });
  const fx = setUp([msg]);
  fx.exported.scanFamilyMail();
  playFlow(fx.ss, () => ({ is_family: true, category: 'assignment_help', urgency: 2, safety: false, ask: 'The student asks about a makeup quiz.', due: '', needs_reply: true }));
  fx.exported.harvestFamilyMailReturns();
  // Age the message: its log row and Gmail's copy.
  const LOG = fx.exported.FMS_LOG;
  const log = fx.ss.getSheetByName('FamilyMailLog');
  const r = rows(fx.ss, 'FamilyMailLog').findIndex((x) => String(x[LOG.MESSAGE_ID]) === 'm-old');
  const then = now - days * 24 * HOUR;
  log.getRange(r + 2, LOG.RECEIVED_AT + 1).setValue(new fx.sandbox.Date(then));
  msg.internalDate = then;
  return fx;
}

function logContact(fx, studentEmail, loggedAt, teacher) {
  const tab = fx.ledgerSs.getSheetByName('FamilyContactLog') || fx.ledgerSs.insertSheet('FamilyContactLog');
  if (tab.getLastRow() === 0) tab.appendRow(['ContactId', 'LoggedAt', 'ContactDate', 'StudentEmail', 'How', 'Guardian', 'Note', 'TeacherEmail']);
  tab.appendRow(['c' + tab.getLastRow(), new fx.sandbox.Date(loggedAt), new fx.sandbox.Date(loggedAt), studentEmail, 'Phone call', '', 'x', teacher || OPERATOR]);
}

test('a thread waiting 10 days is still listed, with its age', () => {
  const fx = agedStudentThread(10);
  const result = fx.exported.writeFamilySignal();
  assert.equal(result.waiting, 1);
  const text = signalText(fx.sandbox, fx.props);
  assert.match(text, /WAITING ON YOU: 1, oldest 10 days\./);
  assert.match(text, /waiting 10 days/);
  assert.match(text, /Threads stay listed up to 30 days, the log's limit; older mail is under KOS\/Family in Gmail\./);
  assert.doesNotMatch(text, /2nd contact this week/, 'a 10-day-old message is not a contact this week');
});

test('a thread waiting more than 30 days is not listed', () => {
  const fx = agedStudentThread(31);
  assert.equal(fx.exported.writeFamilySignal().open, 0);
});

test('a contact logged after the mail closes the thread; one before it, or by another teacher, does not', () => {
  const fx = agedStudentThread(10);
  const jordan = ROSTER[0].email;
  logContact(fx, jordan, now - 12 * 24 * HOUR);
  logContact(fx, jordan, now - 1 * 24 * HOUR, 'someone.else@ccpsnet.net');
  logContact(fx, ROSTER[1].email, now - 1 * 24 * HOUR);
  let result = fx.exported.writeFamilySignal();
  assert.equal(result.waiting, 1, 'an earlier contact, a colleague\'s, or another family\'s leave it waiting');
  assert.equal(result.handled, 0);
  logContact(fx, jordan.toUpperCase(), now - 1 * 24 * HOUR);
  result = fx.exported.writeFamilySignal();
  assert.equal(result.open, 0);
  assert.equal(result.handled, 1);
  const text = signalText(fx.sandbox, fx.props);
  assert.match(text, /WAITING ON YOU: none\./);
  assert.match(text, /CLOSED BY A LOGGED CONTACT: 1 \(Family contacts on the Teacher Dashboard; in neither list\)\./);
  assert.doesNotMatch(text, /@|Rivers|Jordan/, 'no names or addresses');
});
