'use strict';
// The LessonMap tab (55f): every lesson of a course from wherever it started
// (a CAS lesson, a teacher's draft, an assignment only in Canvas), each stage
// filled or blank, and the next step for the first blank; then the Canvas
// assignments no lesson is paired with and the competencies no lesson lists.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const ROOT = path.join(__dirname, '..', '..');
const PROJECT = require('../../tools/gas-lint/project-map.json')['cas-ccps:central-ledger'];
const FILES = PROJECT.files.map((f) => path.join(ROOT, f));
const plain = (o) => JSON.parse(JSON.stringify(o));

function load() {
  const env = loadGasFiles(FILES, ['lessonMapCourse_', 'lessonMapWrite_', 'refreshLessonMap', 'LESSON_MAP_HEADERS', 'lessonMapCanvasFromTab_',
    'LESSON_MAP_NEXT', 'LESSON_ORDER', 'LESSON_ASSIGNMENTS']);
  const { sandbox } = env;
  const ss = sandbox.SpreadsheetApp.create('Central Ledger');
  sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  sandbox.PropertiesService.getScriptProperties().setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  sandbox._criFindExports_ = () => [];
  return Object.assign(env, { ss });
}

const record = (over) => Object.assign({ unitName: 'Store Layouts', objective: 'Plan a layout.', warmupAnchor: 'A store you like.',
  vocabulary: 'planogram', promptText: 'Sketch a layout.', competencyIds: ['8175-3', '8175-4', '8175-9'],
  milestoneCompetencyIds: ['8175-3', '8175-4', ''], tertiaryCompetencyIds: ['8175-9'] }, over || {});
const col = (rows, name, headers) => rows.map((r) => r[headers.indexOf(name)]);

test('a lesson\'s stages, and the next step is the first blank one', () => {
  const { exported: x } = load();
  const H = x.LESSON_MAP_HEADERS, N = x.LESSON_MAP_NEXT;
  const paired = { status: 'PAIRED', how: 'RECORDED', id: '901', title: 'Store Layouts' };
  const rows = plain(x.lessonMapCourse_('8175', {
    lessons: [
      { key: '8175-L01', record: record() },
      { key: '8175-L02', record: record({ vocabulary: '' }) },
      { key: '8175-L03', record: record({ milestoneCompetencyIds: [] }) },
      { key: '8175-L04', record: record() },
      { key: '8175-L05', record: record(), fromTab: true },
      { key: '8175-L06', record: record() },
      { key: '8175-L07', record: record() },
    ],
    schedule: [{ key: '8175-L01', start: '2026-12-01' }, { key: '8175-L05', start: '2027-01-11' },
      { key: '8175-L06', start: '2026-12-02', hold: true }, { key: '8175-L07', start: '2026-12-03' }],
    canvas: { pairs: { '8175-L01': paired, '8175-L07': { status: 'UNSURE', titles: ['A', 'B'] } }, unpaired: [] },
    tasks: [], today: '2026-12-20',
  }));
  assert.deepEqual(rows[0], ['8175', '8175-L01', 'Store Layouts', 'built in', 'filled', 'P 8175-3; S 8175-4; T 8175-9',
    'LIVE', '2026-12-01', 'on Canvas: Store Layouts', '']);
  assert.equal(rows.length, 7);
  assert.deepEqual(col(rows, 'Next step', H), [N.done, N.text + ' (vocabulary)', N.competencies, N.schedule, N.cartridge,
    N.held, N.unsure]);
  assert.equal(rows[1][H.indexOf('Text')], 'missing: vocabulary');
  assert.equal(rows[2][H.indexOf('Competencies')], 'none');
  assert.equal(rows[4][H.indexOf('Source')], 'Ledger lesson');
  assert.equal(rows[5][H.indexOf('Scheduled')], 'HELD 2026-12-02');
  assert.equal(rows[6][H.indexOf('Canvas')], 'can\'t tell: A or B');

  // Opened already and not on Canvas: the cartridge is too late for it.
  const late = plain(x.lessonMapCourse_('8175', { lessons: [{ key: 'k', record: record() }],
    schedule: [{ key: 'k', start: '2026-12-01' }], canvas: { pairs: {}, unpaired: [] }, tasks: [], today: '2026-12-20' }));
  assert.equal(late[0][H.indexOf('Next step')], N.notOnCanvas);
  // No export at all: said, rather than "not on Canvas".
  const none = plain(x.lessonMapCourse_('8175', { lessons: [{ key: 'k', record: record() }],
    schedule: [{ key: 'k', start: '2026-12-01' }], canvas: null, tasks: [], today: '2026-12-20' }));
  assert.equal(none[0][H.indexOf('Canvas')], 'no export');
  assert.equal(none[0][H.indexOf('Next step')], N.noExport);
});

test('drafts, Canvas-only assignments and uncovered competencies get rows of their own', () => {
  const { exported: x } = load();
  const H = x.LESSON_MAP_HEADERS, N = x.LESSON_MAP_NEXT;
  const rows = plain(x.lessonMapCourse_('8175', {
    lessons: [{ key: '8175-L01', record: record() }],
    drafts: [
      { draftId: 'd1', kind: 'EDIT', key: '8175-L01', status: 'SUBMITTED', fields: {} },
      { draftId: 'd2', kind: 'NEW', key: '8175-L40', status: 'DRAFT', fields: { title: 'Pop-up Shops', objective: 'x',
        activity: 'y', warmupAnchor: 'z', vocabulary: 'v', brief: 'b', primary: '', secondary: [], tertiary: [] } },
      { draftId: 'd3', kind: 'NEW', key: '8175-L41', status: 'PROPOSED', fields: { title: 'Window Displays', objective: 'x',
        activity: 'y', warmupAnchor: 'z', vocabulary: 'v', promptText: 't', primary: '8175-7', secondary: ['8175-8'], tertiary: [] } },
      { draftId: 'd4', kind: 'NEW', key: '8175-L42', status: 'DRAFT', fields: { title: 'Loyalty Programs' } },
    ],
    schedule: [{ key: '8175-L01', start: '2027-01-04' }],
    canvas: { pairs: {}, unpaired: [{ id: '955', title: 'Mall Walk Reflection' }] },
    tasks: [{ id: '8175-3', text: 'Explain layouts.' }, { id: '8175-12', text: 'Describe loyalty programs.' }],
    today: '2026-12-20',
  }));
  assert.equal(rows[0][H.indexOf('In CAS')], 'LIVE; edit SUBMITTED', 'a live lesson\'s open edit is named');
  const by = (src) => rows.find((r) => r[H.indexOf('Source')] === src);
  assert.equal(by('draft d2')[H.indexOf('Next step')], N.competencies);
  assert.equal(by('draft d3')[H.indexOf('Next step')], N.PROPOSED);
  assert.equal(by('draft d3')[H.indexOf('Competencies')], 'P 8175-7; S 8175-8');
  assert.equal(by('draft d4')[H.indexOf('Text')], 'missing: objective, activity, warm-up anchor, vocabulary, student task');
  const canvasOnly = by('Canvas only (ID 955)');
  assert.equal(canvasOnly[H.indexOf('Title')], 'Mall Walk Reflection');
  assert.equal(canvasOnly[H.indexOf('Next step')], N.canvasOnly);
  const uncovered = rows.filter((r) => r[H.indexOf('Source')] === 'uncovered competency');
  assert.deepEqual(col(uncovered, 'Title', H), ['8175-12 Describe loyalty programs.'], '8175-3 is the live lesson\'s');
  assert.equal(uncovered[0][H.indexOf('Next step')], N.uncovered);
});

test('the tab: every course, rebuilt from the Ledger\'s own tabs and the Canvas export; nothing else written', () => {
  const env = load();
  const { exported: x, sandbox, ss } = env;
  const H = x.LESSON_MAP_HEADERS;
  const order = x.LESSON_ORDER['8177'];
  const [a, b] = order;
  const L = x.LESSON_ASSIGNMENTS;
  sandbox._lsRows_ = () => ({ '8177': [{ key: a, start: '2026-12-01' }], '8175': [], '8110': [] });
  sandbox._criFindExports_ = () => [{ getName: () => '2026-12-19_Grades-8177.csv', getLastUpdated: () => new Date(),
    getBlob: () => ({ getDataAsString: () => '"Student","ID","SIS User ID","SIS Login ID","Section","' + L[a].unitName +
      ' (500)","Field Trip Permission (501)"\n' }) }];
  const drafts = ss.insertSheet('LessonDrafts');
  drafts.appendRow(['draft_id', 'kind', 'course', 'lesson_key', 'status', 'submitted_by', 'created_at', 'updated_at', 'fields_json']);
  drafts.appendRow(['d9', 'NEW', '8177', '8177-pop-up', 'RETURNED', '', '', '', JSON.stringify({ title: 'Pop-up' })]);
  drafts.appendRow(['d8', 'NEW', '8177', '8177-old', 'WITHDRAWN', '', '', '', '{}']);
  const before = ss.getSheets().map((s) => s.getName()).sort();
  const res = x.lessonMapWrite_(ss, new Date('2026-12-20T12:00:00-05:00'));
  const after = ss.getSheets().map((s) => s.getName()).sort();
  assert.deepEqual(after, before.concat('LessonMap').sort(), 'only its own tab is added');
  const rows = ss.getSheetByName('LessonMap').getDataRange().getValues();
  assert.deepEqual(rows[0], H);
  assert.equal(res.rows, rows.length - 1);
  const of = (k) => rows.find((r) => r[1] === k);
  assert.equal(of(a)[H.indexOf('Canvas')], 'on Canvas: ' + L[a].unitName);
  assert.equal(of(a)[H.indexOf('Scheduled')], '2026-12-01');
  assert.equal(of(b)[H.indexOf('Canvas')], 'not yet');
  assert.ok(rows.some((r) => r[3] === 'draft d9'), 'an open draft');
  assert.ok(!rows.some((r) => r[3] === 'draft d8'), 'a withdrawn one is not');
  assert.ok(rows.some((r) => r[2] === 'Field Trip Permission' && r[3] === 'Canvas only (ID 501)'));
  assert.ok(!rows.some((r) => r[3] === 'Canvas only (ID 500)'), 'the paired assignment is the lesson\'s row, not its own');
  const courses = Array.from(new Set(rows.slice(1).map((r) => r[0])));
  assert.deepEqual(courses.sort(), ['8110', '8175', '8177'], 'every course this install teaches');
  // The 8175 and 8110 lessons have no export: their Canvas column says so.
  assert.equal(rows.find((r) => r[0] === '8175' && r[1])[H.indexOf('Canvas')], 'no export');

  // Rewritten whole: a second run leaves no stale rows.
  drafts.getRange(2, 5).setValue('WITHDRAWN');
  x.lessonMapWrite_(ss, new Date('2026-12-21T12:00:00-05:00'));
  const again = ss.getSheetByName('LessonMap').getDataRange().getValues().filter((r) => r.join(''));
  assert.equal(again.length, rows.length - 1);
  assert.ok(!again.some((r) => r[3] === 'draft d9'));
});

test('the Canvas column read back from the tab (what the dashboard uses) rebuilds the same rows', () => {
  const { exported: x, sandbox, ss } = load();
  const L = x.LESSON_ASSIGNMENTS;
  const [a] = x.LESSON_ORDER['8177'];
  sandbox._lsRows_ = () => ({ '8177': [{ key: a, start: '2026-12-01' }], '8175': [], '8110': [] });
  // a paired by title, the others not yet on Canvas, one assignment only on Canvas.
  sandbox._criFindExports_ = () => [{ getName: () => '2026-12-19_Grades-8177.csv', getLastUpdated: () => new Date(),
    getBlob: () => ({ getDataAsString: () => '"Student","ID","SIS User ID","SIS Login ID","Section","' + L[a].unitName +
      ' (500)","Field Trip Permission (501)"\n' }) }];
  x.lessonMapWrite_(ss, new Date('2026-12-20T12:00:00-05:00'));
  const written = ss.getSheetByName('LessonMap').getDataRange().getValues().slice(1).filter((r) => r.join(''));
  const fromTab = x.lessonMapCanvasFromTab_(ss);
  assert.equal(fromTab['8175'], null, 'a course with no export');
  assert.deepEqual(plain(fromTab['8177'].unpaired), [{ id: '501', title: 'Field Trip Permission' }]);
  assert.equal(fromTab['8177'].pairs[a].status, 'PAIRED');
  // Rebuilt with the tab's Canvas in place of the export: row for row the same.
  sandbox._criFindExports_ = () => { throw new Error('the dashboard never reads the exports'); };
  const rebuilt = [];
  ['8110', '8175', '8177'].forEach((course) => {
    const keys = x.LESSON_ORDER[course] || [];
    x.lessonMapCourse_(course, {
      lessons: keys.map((k) => ({ key: k, record: L[k] })), drafts: [],
      schedule: course === '8177' ? [{ key: a, start: '2026-12-01' }] : [],
      canvas: fromTab[course] || null, tasks: [], today: '2026-12-20',
    }).forEach((r) => rebuilt.push(r));
  });
  const lessonRows = (rows) => rows.filter((r) => r[1] || /^Canvas only/.test(r[3])).map((r) => r.map(String));
  assert.deepEqual(plain(lessonRows(rebuilt)), lessonRows(written));
});
