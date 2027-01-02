'use strict';
// The week's Canvas assignments with due dates (79, 2026-11-19, the
// operator: lessons opened before they were on Canvas; no Canvas API). Pins:
// 79b is the builder's output, each assignment byte for byte the full
// cartridge's with the same identifiers; the due date is 11:59 p.m. on the
// school day before the course's next lesson, in UTC; a run puts each
// upcoming lesson in its course's cartridge with Canvas's settings block
// (due date, published, submission type, points), leaves out one already in
// the course's Canvas export (its due date listed to set by hand), a held one
// and the course's last dated lesson's due date; a preview writes nothing.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadGasFiles, FakeDriveFolder } = require('../harness/gas-sandbox');
const cartridge = require('../../tools/cas-ccps/build-canvas-cartridge.js');

const ROOT = path.join(__dirname, '..', '..');
const PROJECT = require('../../tools/gas-lint/project-map.json')['cas-ccps:central-ledger'];
const FILES = PROJECT.files.map((f) => path.join(ROOT, f));
const plain = (o) => JSON.parse(JSON.stringify(o));

function load(opts = {}) {
  const env = loadGasFiles(FILES, ['weeklyCanvasCartridge_', 'previewWeeklyCanvasCartridge', 'buildWeeklyCanvasCartridge',
    'weeklyCanvasCartridgeFriday_', 'runLessonRollout', 'lessonDueDay_', 'cwcUtcStamp_', 'cwcAssignmentXml_', 'CANVAS_CARTRIDGE_LESSONS',
    'LESSON_ORDER', 'CANVAS_CARTRIDGE_DASHBOARD_URL', 'cwcLessonData_', 'cwcCourseIds_', 'CANVAS_CARTRIDGE_COURSES',
    'LESSON_ASSIGNMENTS', 'LESSON_PARTS', 'LESSONS_TAB_HEADERS', 'COURSES_TAB_HEADERS']);
  const { sandbox } = env;
  const ss = sandbox.SpreadsheetApp.create('Central Ledger');
  sandbox.SpreadsheetApp._registry.set(ss.getId(), ss);
  const props = sandbox.PropertiesService.getScriptProperties();
  props.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  props.setProperty('TEACHER_EMAIL', 'teacher@ccpsnet.net');
  const folder = new FakeDriveFolder('Teacher', 'teacher-folder-1');
  sandbox.DriveApp._registerFolder(folder);
  props.setProperty('TEACHER_FOLDER_ID', folder.getId());
  if (opts.turnIn !== undefined) props.setProperty('TURN_IN_CODE_COURSES', opts.turnIn);
  if (opts.schedule) sandbox._lsRows_ = () => opts.schedule;
  sandbox._criFindExports_ = () => opts.exports || [];
  return Object.assign(env, { ss, folder, props });
}

const exportOf = (course, titles) => ({ getName: () => '2026-11-19_Grades-' + course + '.csv',
  getLastUpdated: () => new Date('2026-11-19T12:00:00Z'),
  getBlob: () => ({ getDataAsString: () => '"Student","ID","SIS User ID","SIS Login ID","Section",' +
    titles.map((t, i) => '"' + t.replace(/"/g, '""') + ' (' + (100 + i) + ')"').join(',') + '\n' }) });

test('79b is the builder\'s output; each assignment is the full cartridge\'s, with the same identifiers', () => {
  assert.equal(fs.readFileSync(cartridge.GAS_DATA_PATH, 'utf8'), cartridge.gasData(),
    'run: node tools/cas-ccps/build-canvas-cartridge.js');
  const { exported } = load();
  const L = exported.CANVAS_CARTRIDGE_LESSONS;
  const full = {}, url = {};
  cartridge.build().forEach((c) => c.entries.forEach(([p, v]) => { full[p] = String(v); }));
  cartridge.build({ url: true }).forEach((c) => c.entries.forEach(([p, v]) => { url[p] = String(v); }));
  const keys = Object.keys(L);
  assert.ok(keys.length > 50);
  keys.forEach((k) => assert.equal(L[k].text, full[L[k].assignmentId + '/assignment.xml'], k + ': the full cartridge\'s XML'));
  keys.forEach((k) => assert.equal(L[k].url, url[L[k].assignmentId + '/assignment.xml'], k + ': the Website URL build\'s XML'));
  const k = keys[0];
  assert.match(L[k].text, /<format type="text"\/>/);
  assert.match(L[k].text, /To turn this in:/);
  assert.match(L[k].url, /<format type="url"\/>/);
});

test('the due date: 11:59 p.m. on the school day before the next lesson; none for the last; UTC for Canvas', () => {
  const { exported, props } = load();
  // Read once per run (00's schoolDaysOff_), so set before the first call.
  props.setProperty('SCHOOL_DAYS_OFF', '2026-11-30,2026-11-27,2026-11-26,2026-11-25');
  const rows = [{ key: 'a', start: '2026-11-16' }, { key: 'b', start: '2026-11-23' }, { key: 'c', start: '2026-12-01' }];
  assert.equal(exported.lessonDueDay_(rows, rows[0]), '2026-11-20', 'Monday the 23rd: due the Friday before');
  assert.equal(exported.lessonDueDay_(rows, rows[1]), '2026-11-24', 'days off skipped back to Tuesday');
  assert.equal(exported.lessonDueDay_(rows, rows[2]), '', 'the course\'s last dated lesson');
  assert.equal(exported.cwcUtcStamp_('2026-11-20', '23:59', 'America/New_York'), '2026-11-21T04:59:00', 'EST is UTC-5');
  assert.equal(exported.cwcUtcStamp_('2026-09-18', '23:59', 'America/New_York'), '2026-09-19T03:59:00', 'EDT is UTC-4');
});

test('a run: upcoming lessons in their course\'s cartridge with Canvas\'s settings; on-Canvas and held ones left out', () => {
  const probe = load();
  const order = probe.exported.LESSON_ORDER;
  const L = probe.exported.CANVAS_CARTRIDGE_LESSONS;
  const [a, b, c, d] = order['8177'].filter((k) => L[k]).slice(0, 4);
  const [e] = order['8175'].filter((k) => L[k]);
  // Run on Thu Nov 19: the next 7 days are Nov 20-26.
  const schedule = {
    '8177': [{ key: a, start: '2026-11-16' }, { key: b, start: '2026-11-20' }, { key: c, start: '2026-11-23' },
      { key: d, start: '2026-11-25', hold: true }],
    '8175': [{ key: e, start: '2026-11-24' }],
  };
  const env = load({ schedule, turnIn: '8177', exports: [exportOf('8177', ['L00 ' + L[c].title])] });
  const now = new Date('2026-11-19T15:00:00-05:00');
  const res = plain(env.exported.weeklyCanvasCartridge_({ apply: true, now }));
  assert.equal(res.from, '2026-11-20');
  assert.equal(res.to, '2026-11-26');
  const s77 = Object.fromEntries(res.courses['8177'].lessons.map((l) => [l.key, l]));
  assert.equal(s77[b].status, 'IN');
  assert.equal(s77[b].due, '2026-11-20', 'due the school day before the next lesson (Mon 23rd): Friday');
  assert.equal(s77[c].status, 'ON_CANVAS', 'already in the export: left out');
  assert.equal(s77[d].status, 'HELD');
  assert.ok(!(a in s77), 'started before the week');
  assert.equal(res.courses['8175'].lessons[0].due, '', 'its last dated lesson: no due date');

  const files = env.folder.files.filter((f) => /\.imscc$/.test(f.getName()));
  assert.deepEqual(files.map((f) => f.getName()).sort(), ['Canvas 8175 week of 2026-11-20.imscc', 'Canvas 8177 week of 2026-11-20.imscc']);
  const entries = Object.fromEntries(files.find((f) => /8177/.test(f.getName()))._zipEntries.map((x) => [x.name, x.text]));
  assert.deepEqual(Object.keys(entries).sort(), [L[b].assignmentId + '/assignment.xml', 'imsmanifest.xml'].sort(),
    'only the lesson that goes in');
  const xml = entries[L[b].assignmentId + '/assignment.xml'];
  assert.ok(xml.startsWith(L[b].text.replace(/<\/assignment>\s*$/, '')), 'the full cartridge\'s turn-in XML, unchanged');
  assert.match(xml, /<extensions>\n {4}<assignment identifier="g[0-9a-f]{32}_canvas" xmlns="http:\/\/canvas\.instructure\.com\/xsd\/cccv1p0">/);
  assert.match(xml, /<due_at>2026-11-21T04:59:00<\/due_at>/, 'Fri Nov 20, 11:59 p.m. Eastern, in UTC');
  assert.match(xml, /<workflow_state>published<\/workflow_state>/);
  assert.match(xml, /<submission_types>online_text_entry<\/submission_types>/, 'the turn-in switch covers 8177');
  assert.match(xml, /<points_possible>100<\/points_possible>/);
  assert.match(xml, /<\/extensions>\n<\/assignment>\n$/);
  const manifest = entries['imsmanifest.xml'];
  assert.match(manifest, new RegExp('identifierref="' + L[b].assignmentId + '"'));
  assert.doesNotMatch(manifest, new RegExp(L[c].assignmentId), 'the on-Canvas lesson is not in it');
  // 8175 isn't covered by the switch: the Website URL, and no due date for its last lesson.
  const e75 = files.find((f) => /8175/.test(f.getName()))._zipEntries.find((x) => /assignment\.xml$/.test(x.name)).text;
  assert.match(e75, /<submission_types>online_url<\/submission_types>/);
  assert.doesNotMatch(e75, /<due_at>/);
});

test('a preview writes nothing; a week with no lesson says so; the editor\'s build runs today', () => {
  const probe = load();
  const L = probe.exported.CANVAS_CARTRIDGE_LESSONS;
  const k = probe.exported.LESSON_ORDER['8177'].filter((x) => L[x])[0];
  const env = load({ schedule: { '8177': [{ key: k, start: '2026-11-20' }], '8175': [] } });
  const res = plain(env.exported.weeklyCanvasCartridge_({ apply: false, now: new Date('2026-11-19T15:00:00-05:00') }));
  assert.equal(res.courses['8177'].lessons[0].status, 'IN');
  assert.equal(env.folder.files.length, 0, 'nothing written');
  assert.match(res.message, /would go in a cartridge/);
  const none = load({ schedule: { '8177': [{ key: k, start: '2026-10-01' }], '8175': [] } });
  assert.match(plain(none.exported.weeklyCanvasCartridge_({ apply: true, now: new Date('2026-11-19T15:00:00-05:00') })).message,
    /^No lesson from 2026-11-20 to 2026-11-26 needs a cartridge\./);
  // The trigger's handler, run as the Friday trigger runs it (today's date).
  const friday = plain(none.exported.buildWeeklyCanvasCartridge());
  assert.equal(friday.apply, true);
  assert.match(friday.message, /^No lesson from /);
});

// ⚙ Settings' "Canvas cartridge on Fridays" (CANVAS_WEEKLY_CARTRIDGE, per
// course): the nightly rollout builds it on Fridays, so nothing is installed
// in the Ledger for it (the operator, 12-20: a teacher never opens the sheet).
test('Fridays, the nightly rollout builds a cartridge for each course with the setting on; other days and off, none', () => {
  const probe = load();
  const L = probe.exported.CANVAS_CARTRIDGE_LESSONS;
  const k77 = probe.exported.LESSON_ORDER['8177'].filter((x) => L[x])[0];
  const k75 = probe.exported.LESSON_ORDER['8175'].filter((x) => L[x])[0];
  const schedule = { '8177': [{ key: k77, start: '2026-11-23' }], '8175': [{ key: k75, start: '2026-11-23' }] };
  const friday = new Date('2026-11-20T21:00:00-05:00');
  const names = (env) => env.folder.files.map((f) => f.getName()).filter((n) => /\.imscc$/.test(n)).sort();

  const off = load({ schedule });
  off.sandbox.ScriptApp.newTrigger('buildWeeklyCanvasCartridge').timeBased().create();
  assert.equal(off.exported.weeklyCanvasCartridgeFriday_(friday), null, 'unset: off');
  assert.equal(off.sandbox.ScriptApp.getProjectTriggers().length, 0, 'the old installer\'s Friday trigger is removed');
  off.props.setProperty('CANVAS_WEEKLY_CARTRIDGE', 'off');
  assert.equal(off.exported.weeklyCanvasCartridgeFriday_(friday), null);
  assert.deepEqual(names(off), []);

  const one = load({ schedule });
  one.props.setProperty('CANVAS_WEEKLY_CARTRIDGE', '8177');
  assert.equal(one.exported.weeklyCanvasCartridgeFriday_(new Date('2026-11-19T21:00:00-05:00')), null, 'a Thursday: none');
  assert.deepEqual(names(one), []);
  const res = plain(one.exported.weeklyCanvasCartridgeFriday_(friday));
  assert.deepEqual(Object.keys(res.courses), ['8177'], 'only the course it is on for');
  assert.deepEqual(names(one), ['Canvas 8177 week of 2026-11-21.imscc']);

  const all = load({ schedule });
  all.props.setProperty('CANVAS_WEEKLY_CARTRIDGE', 'all');
  all.exported.weeklyCanvasCartridgeFriday_(friday);
  assert.deepEqual(names(all), ['Canvas 8175 week of 2026-11-21.imscc', 'Canvas 8177 week of 2026-11-21.imscc']);
});

test('the nightly rollout calls the Friday cartridge first, and a failure there doesn\'t stop the rollout', () => {
  const env = load();
  const calls = [];
  env.sandbox.weeklyCanvasCartridgeFriday_ = () => { calls.push('cartridge'); throw new Error('Drive said no'); };
  env.sandbox._lrRunAndCatchUp_ = () => { calls.push('rollout'); return { rows: [] }; };
  assert.deepEqual(plain(env.exported.runLessonRollout()), { rows: [] });
  assert.deepEqual(calls, ['cartridge', 'rollout']);
  const src = fs.readFileSync(path.join(ROOT, 'cas-ccps/scripts/79_CanvasWeeklyCartridge.js'), 'utf8');
  assert.doesNotMatch(src, /newTrigger/, 'nothing to install');
});

test('another install\'s cartridge links its own Student Dashboard (STUDENT_DASHBOARD_URL); unset, the built one, said', () => {
  const OTHER = 'https://script.google.com/macros/s/AKfy_other-1/exec';
  const probe = load();
  const L = probe.exported.CANVAS_CARTRIDGE_LESSONS;
  const [b] = probe.exported.LESSON_ORDER['8177'].filter((k) => L[k]);
  const schedule = { '8177': [{ key: b, start: '2026-11-20' }] };
  const now = new Date('2026-11-19T15:00:00-05:00');
  const built = probe.exported.CANVAS_CARTRIDGE_DASHBOARD_URL;
  // Counted by split, not includes(): a test, not a URL check (CodeQL reads includes() of a URL as one).
  const holds = (text, part) => String(text).split(part).length > 1;
  assert.ok(holds(L[b].url, built), '79b links the URL it was built with');

  const env = load({ schedule });
  env.props.setProperty('STUDENT_DASHBOARD_URL', OTHER);
  const logged = [];
  env.sandbox.Logger.log = (m) => logged.push(String(m));
  env.exported.weeklyCanvasCartridge_({ apply: true, now });
  const xml = env.folder.files[0]._zipEntries.find((x) => /assignment\.xml$/.test(x.name)).text;
  assert.ok(holds(xml, 'href=&quot;' + OTHER + '&quot;'), 'this install\'s dashboard');
  assert.ok(!holds(xml, built), 'not the one 79b was built with');
  assert.ok(!logged.some((l) => /STUDENT_DASHBOARD_URL isn't set/.test(l)));
  assert.ok(!holds(logged.join('\n'), OTHER), 'the log names no URL');

  const unset = load({ schedule });
  const said = [];
  unset.sandbox.Logger.log = (m) => said.push(String(m));
  unset.exported.weeklyCanvasCartridge_({ apply: true, now });
  const xml2 = unset.folder.files[0]._zipEntries.find((x) => /assignment\.xml$/.test(x.name)).text;
  assert.ok(holds(xml2, built), 'unset: the built link stays');
  assert.ok(said.some((l) => /STUDENT_DASHBOARD_URL isn't set/.test(l)), 'and the run says so');
});

// The Ledger's Lessons tab with a LIVE row per [key, course, record, parts].
function lessonsTab(env, rows) {
  const tab = env.ss.insertSheet('Lessons');
  tab.appendRow(env.exported.LESSONS_TAB_HEADERS.slice());
  const H = env.exported.LESSONS_TAB_HEADERS;
  rows.forEach(([key, course, record, parts]) => {
    const r = H.map(() => '');
    r[H.indexOf('key')] = key; r[H.indexOf('course')] = course; r[H.indexOf('status')] = 'LIVE';
    r[H.indexOf('record_json')] = JSON.stringify(record);
    if (parts) r[H.indexOf('parts_json')] = JSON.stringify(parts);
    tab.appendRow(r);
  });
}

test('a lesson from the Lessons tab is written here exactly as the build writes it, with the same identifiers', () => {
  const env = load();
  const x = env.exported;
  const keys = Object.keys(x.CANVAS_CARTRIDGE_LESSONS);
  lessonsTab(env, keys.map((k) => [k, x.CANVAS_CARTRIDGE_LESSONS[k].course, x.LESSON_ASSIGNMENTS[k], x.LESSON_PARTS[k]]));
  keys.forEach((k) => assert.equal(JSON.stringify(x.cwcLessonData_(k)), JSON.stringify(x.CANVAS_CARTRIDGE_LESSONS[k]), k));
  Object.keys(x.CANVAS_CARTRIDGE_COURSES).forEach((c) => {
    const built = Object.assign({}, x.CANVAS_CARTRIDGE_COURSES[c]);
    delete x.CANVAS_CARTRIDGE_COURSES[c];
    assert.equal(JSON.stringify(x.cwcCourseIds_(c)), JSON.stringify(built), c + ': the build\'s identifiers and title');
    x.CANVAS_CARTRIDGE_COURSES[c] = built;
  });
});

test('a lesson made in the Ledger, in a course started there, goes in that course\'s weekly cartridge', () => {
  const record = { key: '8199-L01', code: '8199', lessonId: 'L01', unitName: 'Store Layouts', promptText:
    'Assignment: Store Layouts\n\nSketch a store layout that leads a shopper past three displays.', milestones: [],
    milestoneCompetencyIds: [] };
  const env = load({ schedule: { '8199': [{ key: '8199-L01', start: '2026-11-20' }, { key: '8199-L02', start: '2026-11-23' }] } });
  env.sandbox.lessonGet_ = (k) => (k === '8199-L01' ? record : undefined);
  lessonsTab(env, [['8199-L01', '8199', record]]);
  const courses = env.ss.insertSheet('Courses');
  courses.appendRow(env.exported.COURSES_TAB_HEADERS.slice());
  courses.appendRow(['8199', 'retail', 'Retail Marketing', '', '', '', 'x.imscc', 'LIVE', 3]);
  const res = plain(env.exported.weeklyCanvasCartridge_({ apply: true, now: new Date('2026-11-19T15:00:00-05:00') }));
  assert.equal(JSON.stringify(res.courses['8199'].lessons.map((l) => [l.key, l.status])),
    JSON.stringify([['8199-L01', 'IN'], ['8199-L02', 'NO_DATA']]));
  const file = env.folder.files.find((f) => f.getName() === 'Canvas 8199 week of 2026-11-20.imscc');
  const entries = Object.fromEntries(file._zipEntries.map((e) => [e.name, e.text]));
  assert.match(entries['imsmanifest.xml'], /<lomimscc:string>8199 Retail Marketing<\/lomimscc:string>/);
  const xml = Object.keys(entries).filter((n) => /assignment\.xml$/.test(n)).map((n) => entries[n])[0];
  assert.match(xml, /<title>Store Layouts<\/title>/);
  assert.match(xml, /Sketch a store layout that leads a shopper past three displays\./);
  assert.match(xml, /<due_at>2026-11-21T04:59:00<\/due_at>/);
});

test('a lesson paired by its Canvas ID stays out after a rename; a title Canvas has twice is left out, not guessed', () => {
  const probe = load();
  const L = probe.exported.CANVAS_CARTRIDGE_LESSONS;
  const [b, c] = probe.exported.LESSON_ORDER['8177'].filter((k) => L[k]).slice(1, 3);
  const schedule = { '8177': [{ key: b, start: '2026-11-20' }, { key: c, start: '2026-11-23' }], '8175': [] };
  // Export columns get IDs 100, 101, ...: b was renamed in Canvas (ID 100); c is there twice.
  const env = load({ schedule, exports: [exportOf('8177', ['Week 12 Project', L[c].title, L[c].title])] });
  const pairs = env.ss.insertSheet('CanvasAssignments');
  pairs.appendRow(['LessonKey', 'Course', 'CanvasId', 'CanvasTitle', 'PairedBy', 'PairedAt', 'Note']);
  pairs.appendRow([b, '8177', '100', L[b].title, 'AUTO', '', '']);
  const res = plain(env.exported.weeklyCanvasCartridge_({ apply: true, now: new Date('2026-11-19T15:00:00-05:00') }));
  const s77 = Object.fromEntries(res.courses['8177'].lessons.map((l) => [l.key, l]));
  assert.equal(s77[b].status, 'ON_CANVAS');
  assert.equal(s77[b].canvasTitle, 'Week 12 Project', 'by its ID, under its new title');
  assert.equal(s77[c].status, 'UNSURE', 'two Canvas assignments with its title: no guess, and no third copy');
  assert.ok(!env.folder.files.some((f) => /8177/.test(f.getName())), 'nothing left to put in a cartridge');
  assert.equal(pairs.getLastRow(), 2, 'the weekly cartridge only reads the pairs; the nightly rollout records them');
});
