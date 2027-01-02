'use strict';
// One student's records (57b_StudentRecords.js, audit finding 6): how many
// records and files the system holds on a student, and where. Two things
// matter: every tab that holds a student is counted, and nothing it couldn't
// read is shown as none. Made-up students and text only.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { loadGasFiles } = require('../harness/gas-sandbox');

const ROOT = path.join(__dirname, '..', '..');
const S = (f) => path.join(ROOT, 'cas-ccps', 'scripts', f);
const MAP = require('../../tools/gas-lint/project-map.json');
const filesOf = (p) => MAP[p].files.filter((f) => f.endsWith('.js')).map((f) => path.join(ROOT, f));
const DASHBOARD = ['00_SharedConfig.js', '00c_CentralLedgerShared.js', '00d_TeacherDashboardShared.js', '00e_StudentDashboardShared.js',
  '80_WarmUpPoints.js', '07_TeacherDashboard.js', '29_StudentContextAggregator.js', '22_LessonContextHandler.js', '57b_StudentRecords.js'].map(S);
const TEACHER = 'teacher@example.com'; // the sandbox's signed-in user
const AMY = ['1234567', 'example.invalid'].join('@');
const BEN = ['7654321', 'example.invalid'].join('@');
const listed = (records) => records.flatMap((g) => g.list);

// A Ledger with two students. `tabs`: { name: [headers, ...rows] }.
function setUp(tabs, viewer) {
  const extra = viewer ? { Session: { getActiveUser: () => ({ getEmail: () => viewer }), getEffectiveUser: () => ({ getEmail: () => TEACHER }), getScriptTimeZone: () => 'America/New_York' } } : {};
  const env = loadGasFiles(DASHBOARD, ['getStudentRecords', 'SR_RECORDS', 'LEDGER_HEADERS', 'LEDGER', 'SR_BUDGET_MS'], extra);
  const ss = env.sandbox.SpreadsheetApp.create('Central Ledger');
  const props = env.sandbox.PropertiesService.getScriptProperties();
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  props.setProperty('ADMIN_SS_ID', ss.getId());
  props.setProperty('TEACHER_EMAIL', TEACHER);
  const L = env.exported.LEDGER;
  const row = (email, teacher, configId, fileId, when) => {
    const r = env.exported.LEDGER_HEADERS.map(() => '');
    r[L.TIMESTAMP] = new env.sandbox.Date(when); r[L.GOOGLE_ID] = email; r[L.CONFIG_ID] = configId; r[L.FILE_ID] = fileId;
    r[L.STUDENT_NAME] = 'Made Up'; r[L.TEACHER_EMAIL] = teacher; r[L.ADMIN_FILE_URL] = 'https://docs.google.com/document/d/' + fileId + '/edit';
    return r;
  };
  const all = Object.assign({ Ledger: [env.exported.LEDGER_HEADERS,
    row(AMY.toUpperCase(), TEACHER, 'VDOE-A1', 'docA1', '2025-10-01T15:00:00Z'), row(AMY, TEACHER, 'VDOE-A2', 'docA2', '2026-11-02T15:00:00Z'),
    row(BEN, TEACHER, 'VDOE-B1', 'docB1', '2026-11-02T15:00:00Z')] }, tabs);
  Object.entries(all).forEach(([name, rows]) => { const sh = ss.insertSheet(name); rows.forEach((r) => sh.appendRow(r)); });
  return Object.assign(env, { ss, row });
}
const recordsOf = (d) => Object.fromEntries(d.groups.flatMap((g) => g.records).map((r) => [r.tab, r]));

test('counts the student\'s own rows, by account and by the IDs that lead back to them', () => {
  const { exported } = setUp({
    StudentAssignments: [['StudentConfigID', 'GoogleID', 'AssignmentConfigID', 'RecordedAt'], ['VDOE-A1', AMY, 'CAS-8175-L01', '2025-10-01'], ['VDOE-B1', BEN, 'CAS-8175-L01', '2026-11-02']],
    LessonSchedule: [['course', 'lesson_key', 'lesson', 'start_date', 'config_id', 'notes', 'release'], ['8175', '8175-L01', 'Target markets', '2025-10-01', 'CAS-8175-L01', '', '']],
    EvaluationLog: [['EvaluatedAt', 'ConfigID'], ['2026-11-03', 'VDOE-A2'], ['2026-11-05', 'VDOE-A2'], ['2026-11-03', 'VDOE-B1'], ['2026-11-03', '']],
    WarmUpQueue: [['queue_id', 'lesson_id', 'student_email', 'lesson_date', 'doc_id', 'doc_url'], ['q1', 'l', AMY, '2026-11-04', 'wu1', 'https://docs.google.com/document/d/wu1/edit'], ['q2', 'l', BEN, '2026-11-04', '', '']],
    WarmUpRegistry: [['warmup_id', 'queue_id', 'student_email', 'lesson_date', 'doc_id', 'doc_url'], ['w1', 'q1', AMY, '2026-11-04', 'wu1', ''], ['w0', 'q0', AMY, '2026-10-04', '', '']],
    WarmUpTextBox: [['queue_id', 'lesson_date'], ['q1', '2026-11-04'], ['q0', '2026-10-04'], ['q2', '2026-11-04'], ['', '']],
    TurnInChecks: [['CheckID', 'SubmittedAt', 'GoogleID'], ['c1', '2026-11-06', AMY], ['c2', '2026-11-06', BEN]],
    TurnInCheckReturn: [['ReturnedAt', 'CheckID'], ['2026-11-06', 'c1'], ['2026-11-06', 'c2']],
    FormSnapshots: [['MadeAt', 'StudentConfigID', 'FormFileID', 'SnapshotDocID'], ['2025-10-01', 'VDOE-A1', 'docA1', 'pageA1']],
    PeriodOverride: [['student_account', 'period'], [AMY, '3-Odd']],
  });
  const d = exported.getStudentRecords(' ' + AMY.toUpperCase() + ' ');
  assert.equal(d.success, true, d.error);
  const r = recordsOf(d);
  assert.deepEqual(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v.count])), { Ledger: 2, StudentAssignments: 1, FormSnapshots: 1,
    EvaluationLog: 2, TurnInChecks: 1, WarmUpQueue: 1, WarmUpRegistry: 2, WarmUpTextBox: 2, PeriodOverride: 1, TurnInCheckReturn: 1 });
  assert.equal(d.total, 14);
  assert.deepEqual([r.Ledger.from, r.Ledger.to], ['Oct 1, 2025', 'Nov 2, 2026'], 'every year, not this one only');
  assert.deepEqual([r.WarmUpTextBox.from, r.WarmUpTextBox.to], ['Oct 4, 2026', 'Nov 4, 2026'], 'a yyyy-MM-dd cell keeps its day');
  assert.deepEqual([r.PeriodOverride.from, r.PeriodOverride.to], ['', ''], 'a tab without dates');
  const files = Object.fromEntries(d.files.map((f) => [f.kind, f.items.map((x) => [x.label, x.url])]));
  const url = (id) => 'https://docs.google.com/document/d/' + id + '/edit';
  assert.deepEqual(JSON.parse(JSON.stringify(files)), { 'Work files': [['Target markets', url('docA1')], ['VDOE-A2', url('docA2')]],
    'Feedback pages': [['Target markets', url('pageA1')]], 'Warm-up documents': [['Nov 4, 2026', url('wu1')]] }, 'a document in two tabs is one file');
  assert.ok(d.none.includes('Turn-in codes'), 'a tab that was never made holds none');
  assert.deepEqual([...d.notCounted], []);
  assert.doesNotMatch(JSON.stringify(d), new RegExp(BEN), 'no one else');
});

test('the ID number alone finds the student; only an account with this teacher\'s work is counted', () => {
  const { exported, ss, row } = setUp({});
  assert.equal(exported.getStudentRecords('1234567').account, AMY);
  ss.getSheetByName('Ledger').appendRow(row(['5555555', 'example.invalid'].join('@'), 'someone.else@example.com', 'VDOE-C1', 'docC1', '2026-11-02T15:00:00Z'));
  for (const who of ['5555555', '123456', 'nobody@example.invalid']) {
    const d = exported.getStudentRecords(who);
    assert.equal(d.success, false, who);
    assert.match(d.error, /No work of yours is on record/);
  }
  assert.match(exported.getStudentRecords('  ').error, /Type the student/);
  const student = setUp({}, AMY);
  assert.deepEqual({ ...student.exported.getStudentRecords(AMY) }, { success: false, error: 'Not authorized.' }, 'a student can\'t call it, for themselves either');
});

test('a tab it can\'t read is named as not counted, never shown as none', () => {
  const { exported, ss } = setUp({
    ReflectionLog: [['SubmittedAt', 'Account'], ['2026-11-02', AMY]], // the column it needs is gone
    TurnInCodes: [['Code', 'GoogleID'], ['X', AMY]],
  });
  ss.getSheetByName('TurnInCodes').getLastRow = () => { throw new Error('Service timed out'); };
  const d = exported.getStudentRecords(AMY);
  assert.deepEqual([...d.notCounted.map((x) => x.tab)].sort(), ['ReflectionLog', 'TurnInCodes']);
  assert.ok(!d.none.some((x) => /Reflection|Turn-in codes/.test(x)));
});

test('a tab found by an ID is not counted when a tab that gives those IDs could not be read', () => {
  const tabs = {
    WarmUpQueue: [['queue_id', 'student_email', 'lesson_date', 'doc_id'], ['q1', AMY, '2026-11-04', '']],
    WarmUpRegistry: [['queue_id', 'student_email', 'lesson_date', 'doc_id'], ['q1', AMY, '2026-11-04', '']],
    WarmUpTextBox: [['queue_id', 'lesson_date'], ['q1', '2026-11-04']],
    TurnInChecks: [['CheckID', 'SubmittedAt', 'GoogleID'], ['c1', '2026-11-06', AMY]],
    TurnInCheckReturn: [['ReturnedAt', 'CheckID'], ['2026-11-06', 'c1']],
  };
  const { exported, ss } = setUp(tabs);
  ['WarmUpQueue', 'TurnInChecks'].forEach((t) => { ss.getSheetByName(t).getLastRow = () => { throw new Error('Service timed out'); }; });
  const d = exported.getStudentRecords(AMY);
  assert.deepEqual([...d.notCounted.map((x) => x.tab)].sort(), ['Flow3Input', 'Flow4Input', 'Flow5Input', 'TurnInCheckInput', 'TurnInCheckReturn',
    'TurnInChecks', 'WarmUpFlowReturn', 'WarmUpQueue', 'WarmUpReadingLevel', 'WarmUpTextBox']);
  assert.ok(!d.none.some((x) => /typed on their dashboard|Turn-in answers|grade levels/.test(x)), d.none.join('; '));
  assert.deepEqual(Object.keys(recordsOf(d)).sort(), ['Ledger', 'WarmUpRegistry'], 'what could be read is still counted');

  // The column of IDs, or of files, is gone: the same.
  const gone = setUp({ ...tabs, WarmUpQueue: [['student_email', 'lesson_date'], [AMY, '2026-11-04']] }).exported.getStudentRecords(AMY);
  assert.ok(['WarmUpTextBox', 'Flow4Input'].every((t) => gone.notCounted.some((x) => x.tab === t)));
  assert.ok(gone.notCounted.some((x) => x.label === 'Warm-up documents' && x.tab === 'WarmUpQueue'));
  assert.equal(recordsOf(gone).WarmUpQueue.count, 1);

  // The tab itself isn't there, though one it leads to has rows.
  const { TurnInChecks, ...without } = tabs;
  const renamed = setUp({ ...without, 'TurnInChecks old': TurnInChecks }).exported.getStudentRecords(AMY);
  assert.deepEqual([...renamed.notCounted.map((x) => x.tab)], ['TurnInCheckReturn']);
  assert.ok(renamed.none.includes('Turn-in answers to check'), 'one never made, whose own tab was never made either, holds none');
});

test('the old warm-up form\'s rows are found, the account or the ID number alone', () => {
  const { exported } = setUp({ WarmUpResponses: [['timestamp', 'student_email', 'lesson_unit_id', 'response'],
    ['2025-10-01', '1234567', 'l', 'a'], ['2025-10-02', AMY, 'l', 'b'], ['2025-10-03', '7654321', 'l', 'c'], ['2025-10-03', '', 'l', 'd']] });
  assert.equal(recordsOf(exported.getStudentRecords(AMY)).WarmUpResponses.count, 2);
});

test('an ID that starts with 0 is found where a sheet dropped the zero, and the ID alone is found in a tab not listed', () => {
  const ZOE = ['0123456', 'example.invalid'].join('@');
  const env = setUp({ WarmUpResponses: [['timestamp', 'student_email'], ['2025-10-01', 123456], ['2025-10-02', '0123456'], ['2025-10-02', 1234567]],
    'Old form copy': [['student_email'], ['0123456'], [ZOE], ['x0123456x'], [1234567]] });
  env.ss.getSheetByName('Ledger').appendRow(env.row(ZOE, TEACHER, 'VDOE-Z1', 'docZ1', '2026-11-02T15:00:00Z'));
  const d = env.exported.getStudentRecords(ZOE);
  assert.equal(recordsOf(d).WarmUpResponses.count, 2);
  assert.deepEqual(JSON.parse(JSON.stringify(d.elsewhere)), [{ tab: 'Old form copy', count: 2 }]);
  assert.equal(recordsOf(env.exported.getStudentRecords(AMY)).WarmUpResponses.count, 1, 'another student\'s ID, whole');
});

test('time running out is said, for each list left', () => {
  const env = setUp({});
  const RealDate = env.sandbox.Date;
  let calls = 0;
  const realNow = RealDate.now;
  RealDate.now = () => realNow.call(RealDate) + (++calls > 3 ? env.exported.SR_BUDGET_MS + 1 : 0);
  let d;
  try { d = env.exported.getStudentRecords(AMY); } finally { RealDate.now = realNow; }
  assert.ok(d.notCounted.length > 25, String(d.notCounted.length));
  assert.equal(d.none.length + d.notCounted.filter((x) => x.label !== 'Any other mention of the account').length +
    d.groups.flatMap((g) => g.records).length, listed(env.exported.SR_RECORDS).length, 'every list is in one of the three');
});

test('any other tab holding the account is found; an alert about their writing is never counted or hinted at', () => {
  const { exported } = setUp({
    'Ledger BACKUP 1': [['GoogleID'], [AMY], [AMY.toUpperCase()], [BEN]],
    _CONFIG: [['Key', 'Value'], ['X', BEN + ', ' + AMY]],
    RolloutLog: [['Timestamp'], ['2026-11-02']],
    WritingAlerts: [['AlertID', 'StudentEmail'], ['a1', AMY]],
  });
  const d = exported.getStudentRecords(AMY);
  assert.deepEqual(JSON.parse(JSON.stringify(d.elsewhere)), [{ tab: 'Ledger BACKUP 1', count: 2 }, { tab: '_CONFIG', count: 1 }]);
  assert.doesNotMatch(JSON.stringify(d), /WritingAlerts|alert/i);
});

test('it changes nothing, and its log names no one', () => {
  const env = setUp({ TurnInCodes: [['Code', 'GoogleID', 'IssuedAt'], ['CODE-1', AMY, '2026-11-02']], StudentHomeLanguage: [['Student', 'Language'], [AMY, 'es']] });
  const before = JSON.stringify(env.ss.getSheets().map((s) => [s.getName(), s.rows]));
  const said = [];
  env.sandbox.Logger.log = (m) => said.push(String(m));
  assert.equal(env.exported.getStudentRecords(AMY).success, true);
  assert.equal(JSON.stringify(env.ss.getSheets().map((s) => [s.getName(), s.rows])), before);
  const log = said.join('\n');
  assert.match(log, /StudentHomeLanguage could not be counted: no StudentEmail column/);
  assert.match(log, /records were counted: 3 record\(s\), 1 list\(s\) not counted/);
  const src = fs.readFileSync(S('57b_StudentRecords.js'), 'utf8').replace(/^\s*\/\/.*$/gm, '');
  assert.doesNotMatch(log, /1234567|Made Up|CODE-1/);
  assert.doesNotMatch(src, /setValue|appendRow|insertSheet|deleteRow|DriveApp|DocumentApp|MailApp|GmailApp|UrlFetchApp/);
});

// ── Nothing left out ────────────────────────────────────────────────────────
// Tabs of the retention schedule and the shared list that hold no student.
const NO_STUDENT = ['TurnInOverrides', 'TurnInCanvasRuns', 'RubricQueue', 'TeacherMatrix', 'DraftUnits', 'MatrixRegistry', 'SubmitFailures',
  'LessonContext', 'CompetencyRegistry', 'AlignmentLog', 'ReportRegistry', 'ClassSchedule', 'PacingGuide', 'CompetencyRubrics', 'NoSchoolDays',
  'LessonSchedule', 'AgendaAnnouncements', 'RolloutLog', 'Flow2Duplicates', '_CONFIG', 'CanvasSectionMap'];

test('every tab of the retention schedule and of the shared list is counted, or is one that holds no student', () => {
  const { exported, sandbox } = loadGasFiles(filesOf('cas-ccps:central-ledger').concat(S('57b_StudentRecords.js')),
    ['SR_RECORDS', 'TABS', 'getConfig_']);
  sandbox.PropertiesService.getScriptProperties().setProperty('CENTRAL_LEDGER_SS_ID', 'x');
  const cfg = exported.getConfig_();
  const counted = listed(exported.SR_RECORDS).map((r) => r.tab);
  assert.equal(new Set(counted).size, counted.length, 'each once');
  const scheduled = sandbox._retentionSchedule_().map((e) => [typeof e.where.tabName === 'function' ? e.where.tabName(cfg) : e.where.tabName, e.where.ss]);
  assert.ok(scheduled.length > 25);
  const missing = scheduled.map((x) => x[0]).concat(Object.values(exported.TABS)).filter((t) => !counted.includes(t) && !NO_STUDENT.includes(t));
  assert.deepEqual([...missing], [], 'a new tab: add it to SR_RECORDS (57b), or to NO_STUDENT here if it holds no student');
  assert.deepEqual([...counted.filter((t) => NO_STUDENT.includes(t))], []);
  for (const [tab, where] of scheduled) {
    const rec = listed(exported.SR_RECORDS).find((r) => r.tab === tab);
    if (rec) assert.equal(!!rec.admin, where === 'admin', tab + ' is looked for in its own spreadsheet');
  }
});

test('every student tab in the data map is counted, or the panel says to look there', () => {
  const doc = fs.readFileSync(path.join(ROOT, 'cas-ccps/docs/FERPA_DATA_MAP.md'), 'utf8');
  const from = doc.indexOf('## Student-identifiable tabs'), to = doc.indexOf('### Tabs that hold no student');
  assert.ok(from > 0 && to > from);
  const heads = doc.slice(from, to).split('\n').filter((l) => l.startsWith('### ')).map((l) => l.slice(4));
  const { exported } = loadGasFiles(DASHBOARD, ['SR_RECORDS']);
  const counted = listed(exported.SR_RECORDS).map((r) => r.tab);
  // Not a tab of student rows here, with why.
  const elsewhere = [
    [/^(Measures|FlowMeasures|WarmUpGoals|LessonContext \/ AlignmentLog|Lesson Frame Document|RubricQueue|NoSchoolDays|LessonDrafts|LessonDocs|AgendaDecks|Lessons|Courses|LessonMap|SafetyAlertRecord|GuardrailScreen|The guardrails report|CAS attention signal|Unit rubrics|Run results Docs)/, 'counts, curriculum or settings: no student'],
    [/^(Canvas submissions ZIP|Canvas gradebook exports|Family Mail Sentinel tabs|WritingAlerts)/, 'the panel\'s "Not in this count"'],
    [/^Student work (forms|decks|sheets)/, 'files, found through the Ledger and FormSnapshots'],
  ];
  const unknown = heads.filter((h) => !counted.some((t) => new RegExp('\\b' + t + '\\b').test(h)) && !elsewhere.some(([re]) => re.test(h)));
  assert.deepEqual(unknown, []);
  const panel = fs.readFileSync(S('57c_StudentRecordsPanel.html'), 'utf8');
  for (const words of [/safety alerts/, /Family Mail Sentinel/, /gradebooks/, /LeaderHub/, /Comments inside the files/]) assert.match(panel, words);
});

test('each column it reads is one the tab is made with', () => {
  const { exported } = loadGasFiles(DASHBOARD, ['SR_RECORDS']);
  const code = [...new Set(filesOf('cas-ccps:central-ledger').concat(filesOf('cas-ccps:teacher-dashboard'), filesOf('cas-ccps:unified-manual')))]
    .filter((f) => !f.endsWith('57b_StudentRecords.js')).map((f) => fs.readFileSync(f, 'utf8')).join('\n');
  for (const r of listed(exported.SR_RECORDS)) {
    const cols = [r.key, r.date].concat(Object.values(r.gives || {}), r.file ? [r.file.id, r.file.url, r.file.lesson, r.file.day] : []).filter(Boolean);
    const rowWith = [...code.matchAll(/\[[^\[\]]{10,2500}\]/g)].some((m) => cols.every((c) => m[0].includes('"' + c + '"')));
    assert.ok(rowWith, r.tab + ': no header row in the code has ' + cols.join(', '));
  }
});

test('the panel is on the page, under More ▾ and on a student\'s page', () => {
  const page = fs.readFileSync(S('07_TeacherDashboardPage.html'), 'utf8');
  assert.match(page, /homeLanguageHtml\(data\) \+ studentRecordsHtml\(data\)/);
  assert.match(fs.readFileSync(S('07_TeacherDashboard.js'), 'utf8'), /studentRecordsMenuItemHtml_\(\)[\s\S]*studentRecordsPanelHtml_\(\)/);
});

test('the panel says first what it could not read, escapes what it shows, and names the alerts alike for every student', () => {
  const src = fs.readFileSync(S('57c_StudentRecordsPanel.html'), 'utf8');
  const { exported } = loadGasFiles(DASHBOARD, ['CLIENT_ESC_JS', 'CLIENT_SAFE_DOC_URL_JS']);
  const ctx = { escNum: (n) => String(n) };
  vm.runInNewContext(exported.CLIENT_ESC_JS + exported.CLIENT_SAFE_DOC_URL_JS + src.slice(src.indexOf('<script>') + 8, src.lastIndexOf('</script>')), ctx);
  const d = { account: AMY, name: '<b>Made Up</b>', total: 1200, countedAt: '', none: ['Home language'], elsewhere: [{ tab: 'Old', count: 1 }],
    notCounted: [{ label: 'Turn-in codes', tab: 'TurnInCodes' }], files: [{ kind: 'Work files', items: [{ label: 'A <i>', url: 'javascript:alert(1)' }] }],
    groups: [{ title: 'Work and feedback', records: [{ label: 'Assignments', tab: 'Ledger', count: 1200, from: 'Oct 1, 2025', to: 'Nov 2, 2026' }] }] };
  const h = ctx.studentRecordsBodyHtml(d);
  assert.match(h, /&lt;b&gt;Made Up/);
  assert.match(h, /1,200 records and 1 file</);
  assert.ok(h.indexOf('Turn-in codes') < h.indexOf('Files</h4>'), 'what is missing comes before the counts');
  assert.match(h, /<li>A &lt;i&gt;<\/li>/, 'an address that is not a Google file is not a link');
  assert.match(h, /Oct 1, 2025 to Nov 2, 2026/);
  const alerts = /<li><b>Student-writing safety alerts[\s\S]*?<\/li>/;
  const none = ctx.studentRecordsBodyHtml({ account: BEN, name: '', total: 0, none: [], elsewhere: [], notCounted: [], files: [], groups: [] });
  assert.equal(alerts.exec(h)[0], alerts.exec(none)[0]);
});
