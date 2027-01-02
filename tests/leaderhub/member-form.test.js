'use strict';
// The member form (audit finding 38): it told the advisor not to store medical
// information and then had boxes for allergies and a home address, and
// Organization Sync copied both to a co-advisor. Pins: neither is asked for,
// saved, exported or sent; a co-advisor's sheet written by an older copy still
// reads column for column; what was saved before is shown until the advisor
// deletes it. Functions are cut from leader-hub/src by name and run in a vm.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { cutDeclarations } = require('../harness/cut-declarations');

const SRC = (f) => path.join(__dirname, '..', '..', 'leader-hub', 'src', f);
const F05 = SRC('05-data-helpers-dashboard.html');
const F07 = SRC('07-events-email-members-goals.html');
const F11 = SRC('11-journal-cron-settings-and-sync.html');
const read = (f) => fs.readFileSync(f, 'utf8');
const plain = (x) => JSON.parse(JSON.stringify(x));

const KEPT = { id: 4, org: 'deca', first: 'Jo', last: 'Example', grade: 11, position: 'Member', competEvent: 'Event A', memberStatus: 'active', paid: true,
  duesDate: '2026-10-01', email: 'jo@example.test', phone: '1', parentEmail: 'p@example.test', parentPhone: '2', shirtSize: 'M', ev: 5, notes: 'Runs the store' };
const OLD = Object.assign({}, KEPT, { address: '1 Made Up Ln', dietaryNeeds: 'nuts <b>' });

function load(students, opts = {}) {
  const els = {};
  const el = (id) => (/address|dietary/.test(id) ? null : els[id] || (els[id] = { id, value: '', textContent: '', classList: { contains: () => false } }));
  const sent = { saved: [], confirms: [], copied: [], mail: null, pulled: null };
  const ctx = vm.createContext({
    console, setTimeout: (f) => f(), students, nextId: { st: 90 }, activeOrgId: 'deca', memberTab: 'officers', ORG_SYNC: {}, ORG_RESULTS: {}, CUSTOM_ORGS: {},
    ORGANIZATIONS: { deca: { name: 'DECA' } }, PROFILE: {}, LS: { get: (k, d) => d, set() {} },
    document: { getElementById: el }, navigator: { clipboard: { writeText: async (t) => { sent.copied.push(t); } } },
    persistStudents: () => sent.saved.push(plain(ctx.students)), _showConfirm: (m, ok) => { sent.confirms.push(m); ok(); },
    _lhBridgeAvailable_: () => true, _orgSyncCall_: async () => opts.pull, setEmailTab() {}, _emailSetRecipients() {},
    ...Object.fromEntries(['persistNextId', 'closeModal', 'openModal', 'updateMemberStats', 'isOfficer', 'renderOfficerGrid', '_orgSyncStatusLine_', '_showToast', 'openModal_addStudent', '_populateMemberFormForOrg',
      'persistOrgSync', 'renderOrgTabs', '_applyOrgNavLabels', 'renderOrgCatalogSettings'].map((n) => [n, () => {}])),
  });
  vm.runInContext(cutDeclarations(F05, ['escH']) + ';' +
    cutDeclarations(F07, ['renderStudents', 'saveStudent', 'updateStudent', 'openEditMember', 'exportMemberCSV', 'openEmailComposerForMember', 'oldMemberDetailsHtml', 'deleteOldMemberDetails']) + ';' +
    cutDeclarations(F11, ['ORG_ROSTER_SYNC_FIELDS', 'ORG_ROSTER_BLANK_FIELDS', 'ORG_RESULT_SYNC_FIELDS', '_orgRosterRows', '_orgResultRows', '_orgSyncSnapshot_', '_doPullOrgSync']) +
    ';this.FIELDS = ORG_ROSTER_SYNC_FIELDS;', ctx);
  return { ctx, el, sent };
}

test('the form and the registration emails ask for neither', () => {
  assert.doesNotMatch(read(SRC('04-markup-modals-and-feature-views.html')), /home address|dietary|allerg/i);
  assert.doesNotMatch(read(F07), /□ (?:Home address|Dietary)|\+ home address|'Home address/i);
  assert.doesNotMatch(read(SRC('09-wbl-lessonplans-procurement-finance-esports.html')), /'Home address'|'Dietary/);
  const { ctx, el } = load([plain(OLD)]);
  ctx.openEmailComposerForMember(ctx.students[0]);
  assert.doesNotMatch(el('email-body').value, /Made Up Ln|nuts|Home address/);
  assert.match(el('email-body').value, /list them on the trip permission form, not in a reply/);
});

test('a new member is saved without them, and the CSV leaves them out', () => {
  const { ctx, el, sent } = load([plain(OLD)]);
  Object.entries({ 'st-first': 'New', 'st-last': 'Member', 'st-role': 'Member' }).forEach(([id, v]) => { el(id).value = v; });
  ctx.saveStudent();
  assert.deepEqual(['address', 'dietaryNeeds'].filter((k) => k in sent.saved[0][1]), []);
  ctx.exportMemberCSV();
  assert.doesNotMatch(sent.copied[0], /Made Up Ln|nuts|Dietary/);
});

test('what was saved before is shown, escaped, until the advisor deletes it; an edit changes nothing else', () => {
  const { ctx, el, sent } = load([plain(OLD), Object.assign(plain(KEPT), { id: 5 })]);
  ctx.openEditMember(4);
  ctx.updateStudent(4);
  assert.equal(sent.saved[0][0].dietaryNeeds, 'nuts <b>', 'not dropped without a word');
  assert.deepEqual([sent.saved[0][0].first, sent.saved[0][0].ev, sent.saved[0][0].shirtSize], ['Jo', 5, 'M'], 'the edit form still fills the rest');
  const html = el('member-old-details').innerHTML; // above the tabs: Members opens on Officers
  assert.match(html, /1 member still has a home address or allergy note/);
  assert.match(html, /<li>Jo Example: 1 Made Up Ln · nuts &lt;b&gt;<\/li>/);
  ctx.deleteOldMemberDetails();
  assert.match(sent.confirms[0], /can't be undone/);
  assert.deepEqual(sent.saved.at(-1)[1], Object.assign(plain(KEPT), { id: 5 }));
  assert.doesNotMatch(JSON.stringify(sent.saved.at(-1)), /address|dietaryNeeds/);
  assert.equal(el('member-old-details').innerHTML, '');
});

test('a push sends both columns blank and the rest in place', () => {
  const { ctx } = load([plain(OLD)]);
  const [row] = ctx._orgRosterRows('deca');
  const sentAs = Object.fromEntries([...ctx.FIELDS].map((f, i) => [f, row[i]]));
  assert.deepEqual([sentAs.address, sentAs.dietaryNeeds, sentAs.shirtSize, sentAs.ev, sentAs.notes], ['', '', 'M', 5, 'Runs the store']);
});

test('a pull from a sheet an older copy wrote takes the rest and leaves both behind', async () => {
  const older = ['id', 'first', 'last', 'grade', 'position', 'competEvent', 'memberStatus', 'paid', 'duesDate', 'email', 'phone', 'parentEmail', 'parentPhone',
    'address', 'shirtSize', 'dietaryNeeds', 'ev', 'notes', 'alumniYear', 'alumniPref'];
  const pull = { ok: true, found: true, updatedAt: 'x', rosterRows: [older.map((f) => (f in OLD ? OLD[f] : ''))], resultRows: [] };
  const { ctx } = load([], { pull });
  assert.equal(await ctx._doPullOrgSync('deca', ''), true);
  assert.deepEqual(plain(ctx.students[0]), Object.assign(plain(KEPT), { id: 90, alumniYear: '', alumniPref: '' }));
});

test('the page has the place for the notice, and the substitute note no longer suggests an accommodation', () => {
  assert.doesNotMatch(read(SRC('11b-sub-plan.html')), /extended time/i);
  assert.match(read(SRC('03-markup-nav-dashboard-trips.html')), /id="member-old-details"/);
  assert.match(read(SRC('13-markup-modals-tail.html')), /Leave out IEP, 504 and medical details/);
});
