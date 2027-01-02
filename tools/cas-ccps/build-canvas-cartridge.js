#!/usr/bin/env node
'use strict';
/**
 * Writes one Canvas course cartridge (IMS Common Cartridge 1.3, .imscc) per
 * course into cas-ccps/curriculum/canvas-cartridges/. Import one into a
 * Canvas course with Settings → Import Course Content → Common Cartridge
 * 1.x Package.
 *
 * Each cartridge holds, in pacing-guide order, one module per unit the
 * course takes:
 *   - a "Stage N overview" page at the start of each stage (from the deck's
 *     opening section),
 *   - the unit's lesson page (from its lesson card), and
 *   - the unit's assignment (the prompt from build-unit-rubrics.js).
 *
 * Lesson pages are filtered to the course: the other course's objective,
 * task numbers, WBL role, "goes deeper on" list and competency rows are
 * left out, as is the blank SCR column.
 *
 * Assignments keep CAS as the place students work: each one tells the
 * student to write in their assignment doc for the unit (made by the intake
 * form or the Canvas roster import, script 52), links their assignment
 * dashboard for feedback, and asks them to submit that document's link. No
 * Canvas rubric or outcome is included; CAS evaluates against the
 * competencies.
 *
 * The dashboard link is the Student Dashboard's one stable deployment URL,
 * from cas-ccps/data/deployment-urls.json (P0-06,
 * archive/2026-27-Q2/meta/PRD_CAS_RESEARCH_PIVOT.md). It is committed so --check stays
 * deterministic; it changes only if the web app is redeployed as a new
 * deployment, which every student doc already forbids.
 *
 * Sources: curriculum/PacingGuide_CAS_Context.json, curriculum/lesson-cards/
 * Stage<N>_Lesson_Cards.docx, data/CompetencyRubrics.json (through
 * build-unit-rubrics.js) and data/deployment-urls.json. The output is byte-for-byte reproducible.
 *
 * Turn-in codes (archive/2026-27-Q2/meta/TURN_IN_CODE_PLAN_2026-11.md, stage 4; D17). Every
 * course's committed cartridge takes a text entry instead of a Website URL,
 * its description opening with the turn-in instruction (the student pastes
 * the turn-in code the assignment dashboard issues), since this install's
 * TURN_IN_CODE_COURSES is "all". With --turn-in, a cartridge for only the
 * selected lessons is written instead (the rest Website URL). The
 * selector is a comma-separated list of course codes (8177: every lesson the
 * course has) and lesson ConfigIDs as StudentAssignments records them
 * (CAS-8175-L05, CAS-8177-THE-HYPE-MACHINE; the CAS- prefix and case are
 * optional). The lesson data has no unit field, so there is no unit
 * selector, and a lesson in parts is named by its lesson, never a part:
 * Canvas keeps one assignment per lesson. A --turn-in cartridge is written
 * to canvas-cartridges/turn-in/ (git-ignored), never over the committed
 * ones. Another install's cartridges (--student-url) stay Website URL even
 * though Finish Setup turns codes on: that install's own weekly cartridges (79)
 * follow the setting. Points stay 100 (completion credit comes from the
 * teacher's upload file, stage 3); the cartridge sets no assignment group, so
 * the teacher moves a turn-in assignment into the formative group by hand.
 *
 * For an assignment already in a Canvas course, a re-import is not the way to
 * switch it (cas-ccps/docs/features/canvas-cartridges.md): --print lists
 * the selected assignments and the text to paste, for switching each one by
 * hand in Canvas.
 *
 *   node tools/cas-ccps/build-canvas-cartridge.js          write the cartridges
 *   node tools/cas-ccps/build-canvas-cartridge.js --check  exit 1 if either is out of date
 *   node tools/cas-ccps/build-canvas-cartridge.js --turn-in <selector>          write turn-in/<course>.imscc
 *   node tools/cas-ccps/build-canvas-cartridge.js --turn-in <selector> --print  print the hand-switch steps; write nothing
 *   node tools/cas-ccps/build-canvas-cartridge.js --student-url <url> --out <folder>
 *       another install's cartridges (packaging), Website URL: every assignment links that
 *       install's Student Dashboard; written to the folder, outside the
 *       committed ones. The install's weekly cartridges need nothing: its
 *       Ledger puts its own STUDENT_DASHBOARD_URL in (79).
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { writeZip } = require('../lib/zip.js');
const { runGasScript } = require('../lib/gas-script');
const { textOf, loadDecks, findCard } = require('./lesson-cards.js');
const rubrics = require('./build-unit-rubrics.js');

const ROOT = path.join(__dirname, '..', '..');
const CURRICULUM = path.join(ROOT, 'cas-ccps', 'curriculum');
const OUT_DIR = path.join(CURRICULUM, 'canvas-cartridges');
const TURN_IN_OUT_DIR = path.join(OUT_DIR, 'turn-in');
// The weekly cartridge's data (2026-11-19): every lesson's assignment, both
// ways (Website URL, and the turn-in text entry), for 79_CanvasWeeklyCartridge.js
// to assemble with the LessonSchedule's dates. Generated; --check covers it.
const GAS_DATA_PATH = path.join(ROOT, 'cas-ccps', 'scripts', '79b_CanvasCartridgeData.js');
const DEPLOYMENT_URLS = path.join(ROOT, 'cas-ccps', 'data', 'deployment-urls.json');
// A web app's /exec URL, with or without the domain (/a/macros/<domain>/) segment.
const WEB_APP_URL_RE = /^https:\/\/script\.google\.com\/(a\/macros\/[^/]+|macros)\/s\/[A-Za-z0-9_-]+\/exec$/;

/** The Student Dashboard URL from data/deployment-urls.json; throws if it isn't a web app URL. */
function studentDashboardUrl(file = DEPLOYMENT_URLS) {
  const url = String(JSON.parse(fs.readFileSync(file, 'utf8')).studentDashboardUrl || '').trim();
  return checkedWebAppUrl(url, path.relative(ROOT, file) + ': studentDashboardUrl');
}

function checkedWebAppUrl(value, what) {
  const url = String(value || '').trim();
  if (!WEB_APP_URL_RE.test(url)) {
    throw new Error(what + ' must be the Student Dashboard web app\'s /exec URL (its existing deployment), got ' +
      JSON.stringify(url));
  }
  return url;
}
// The assignment rules are the Ledger's own (79c), run here so there is one copy.
const CA = runGasScript('79c_CanvasAssignment.js', ['ccaTurnInHowToSubmit_', 'ccaEsc_', 'ccaInline_', 'ccaFmtDate_',
  'canvasAssignmentXml_']);

// The turn-in instruction (stage 4), word for word. In the cartridge the
// "assignment dashboard" words link the dashboard, as the Get feedback
// section does; --print gives it as plain text.
const TURN_IN_INSTRUCTION = 'To turn this in: open your assignment dashboard, answer the question about your feedback, ' +
  'then copy your turn-in code and paste it here.';
const turnInHowToSubmit = CA.ccaTurnInHowToSubmit_;

/**
 * The lesson keys (8175-L05, 8177-the-hype-machine) a --turn-in selector names.
 * Throws with a message for the operator on anything it can't place.
 */
function parseTurnIn(spec, lessons) {
  const tokens = String(spec == null ? '' : spec).split(/[\s,]+/).filter(Boolean);
  const usage = 'Name course codes (' + Object.keys(rubrics.COURSES).join(', ') + ') or lesson ConfigIDs ' +
    '(CAS-8175-L05, CAS-8177-THE-HYPE-MACHINE), comma-separated.';
  if (!tokens.length) throw new Error('--turn-in needs a selector. ' + usage);
  const byUpper = {};
  Object.keys(lessons.order).forEach((code) => lessons.order[code].forEach((k) => { byUpper[k.toUpperCase()] = k; }));
  const partOf = {};
  Object.keys(lessons.parts || {}).forEach((k) => (lessons.parts[k] || []).forEach((p) => { partOf[String(p.key).toUpperCase()] = k; }));
  const keys = new Set();
  tokens.forEach((t) => {
    const u = t.toUpperCase().replace(/^CAS-/, '');
    if (/^\d{4}$/.test(u)) {
      if (!rubrics.COURSES[u]) throw new Error('--turn-in: no course ' + t + '. ' + usage);
      (lessons.order[u] || []).forEach((k) => keys.add(k));
      return;
    }
    if (/^\d{4}:/.test(u)) {
      throw new Error('--turn-in: ' + t + ' names a unit, and the lesson data has no unit field. ' + usage);
    }
    if (byUpper[u]) { keys.add(byUpper[u]); return; }
    if (partOf[u]) {
      throw new Error('--turn-in: ' + t + ' is a part of CAS-' + partOf[u].toUpperCase() + '; Canvas has one ' +
        'assignment per lesson, so name the lesson.');
    }
    throw new Error('--turn-in: no lesson ' + t + ' (a lesson needs an approved prompt to be in a cartridge). ' + usage);
  });
  return keys;
}

const esc = CA.ccaEsc_;
const inline = CA.ccaInline_;
const ident = (...parts) => 'g' + crypto.createHash('md5').update(parts.join('|')).digest('hex');
const isHeading = (b) => b.type === 'p' && b.runs.some((r) => r.text.trim()) &&
  b.runs.every((r) => r.bold || !r.text.trim()) && textOf(b) === textOf(b).toUpperCase();

/** Drops the other course's parts of a lesson card. */
function filterForCourse(blocks, code) {
  const other = code === '8175' ? '8177' : '8175';
  const out = [];
  let skippingList = false;
  for (const b of blocks) {
    const t = b.type === 'p' ? textOf(b) : '';
    if (b.type === 'p' && skippingList) {
      if (b.list || !t) continue;
      skippingList = false;
    }
    if (b.type === 'p' && new RegExp('^' + other + ' (Marketing|Management)\\b').test(t)) {
      if (/goes deeper on:?$/.test(t)) skippingList = true;
      continue;
    }
    if (b.type === 'table') {
      const header = b.rows[0].map(textOf);
      const courseCol = header.indexOf('Course');
      const scrCol = header.indexOf('SCR');
      let rows = b.rows.filter((r) => {
        const first = textOf(r[0]);
        if (first.startsWith('Tasks — ' + other) || first.startsWith(other + ' role')) return false;
        return courseCol === -1 || textOf(r[courseCol] || []) !== other;
      });
      if (scrCol !== -1) rows = rows.map((r) => r.filter((c, i) => i !== scrCol));
      out.push(Object.assign({}, b, { rows, header: courseCol !== -1 }));
      continue;
    }
    out.push(b);
  }
  return out;
}

function runsHtml(p) {
  // Merge adjacent runs of the same weight, then wrap the bold ones.
  const merged = [];
  p.runs.forEach((r) => {
    const last = merged[merged.length - 1];
    if (last && last.bold === r.bold) last.text += r.text; else merged.push({ text: r.text, bold: r.bold });
  });
  return merged.map((r) => {
    const h = esc(r.text).replace(/\n/g, '<br>').replace(/\t/g, ' ');
    return r.bold && r.text.trim() ? '<strong>' + h + '</strong>' : h;
  }).join('').trim();
}

/** HTML for a list of blocks. Section headings become <h3>, list paragraphs <ul>. */
function blocksHtml(blocks) {
  const out = [];
  let list = [];
  const flush = () => { if (list.length) { out.push('<ul>\n' + list.join('\n') + '\n</ul>'); list = []; } };
  blocks.forEach((b) => {
    if (b.type === 'p') {
      if (!textOf(b)) return;
      if (b.list) { list.push('<li>' + runsHtml(b) + '</li>'); return; }
      flush();
      out.push(isHeading(b) ? '<h3>' + esc(textOf(b)) + '</h3>' : '<p>' + runsHtml(b) + '</p>');
      return;
    }
    flush();
    if (!b.rows.length) return;
    if (b.rows.length === 1 && b.rows[0].length === 1) {
      out.push('<blockquote>\n' + blocksHtml(b.rows[0][0]) + '\n</blockquote>');
      return;
    }
    const rows = b.rows.map((r, ri) => '<tr>' + r.map((c, ci) => {
      const th = b.header ? ri === 0 : ci === 0 && r.length === 2;
      const inner = c.filter((x) => x.type === 'p' && textOf(x)).length <= 1 && c.every((x) => x.type === 'p')
        ? esc(textOf(c)).replace(/\n/g, '<br>') : blocksHtml(c);
      return (th ? '<th style="text-align:left">' : '<td>') + inner + (th ? '</th>' : '</td>');
    }).join('') + '</tr>');
    out.push('<table border="1" cellpadding="6" style="border-collapse:collapse">\n' + rows.join('\n') + '\n</table>');
  });
  flush();
  return out.join('\n');
}

function page(title, body) {
  return '<html>\n<head>\n<meta http-equiv="Content-Type" content="text/html; charset=utf-8">\n<title>' + esc(title) +
    '</title>\n</head>\n<body>\n' + body + '\n</body>\n</html>\n';
}

const fmtDate = CA.ccaFmtDate_;
const assignmentXml = CA.canvasAssignmentXml_;

/** [[path, content], ...] for one course's cartridge. */
function buildCourse(code, decks, data, dashboardUrl) {
  const courseTitle = code + ' ' + rubrics.COURSES[code];
  const files = [];
  const resources = [];
  const modules = [];
  let lastStage = null;

  data.pacing.forEach((unit) => {
    const r = rubrics.unitRubric(unit, code, data.rubrics, decks);
    if (!r) return;
    const deck = decks[unit.stage];
    const card = findCard(decks, unit);

    const items = [];
    if (unit.stage !== lastStage) {
      lastStage = unit.stage;
      const banner = 'Stage ' + unit.stage + ' overview';
      const id = ident(code, 'stage', unit.stage);
      const href = 'wiki_content/stage-' + unit.stage + '-overview.html';
      files.push([href, page(banner, blocksHtml(deck.intro))]);
      resources.push({ id, type: 'webcontent', href });
      items.push({ id: ident(code, 'item', 'stage', unit.stage), ref: id, title: banner });
    }

    const pageTitle = unit.lesson_unit_id + ' ' + unit.lesson_unit_name + ': lesson';
    const pageId = ident(code, 'page', unit.lesson_unit_id);
    const pageHref = 'wiki_content/' + unit.lesson_unit_id.toLowerCase() + '-lesson.html';
    const summary = '<p><em>Stage ' + unit.stage + ' · ' + esc(card.badge) + ' · ' + esc(fmtDate(unit.approx_start)) +
      ' to ' + esc(fmtDate(unit.approx_end)) + '</em></p>';
    files.push([pageHref, page(pageTitle, summary + '\n' + blocksHtml(filterForCourse(card.blocks, code)))]);
    resources.push({ id: pageId, type: 'webcontent', href: pageHref });
    items.push({ id: ident(code, 'item', 'page', unit.lesson_unit_id), ref: pageId, title: pageTitle });

    const asgTitle = unit.lesson_unit_id + ' ' + unit.lesson_unit_name;
    const asgId = ident(code, 'assignment', unit.lesson_unit_id);
    const asgHref = asgId + '/assignment.xml';
    files.push([asgHref, assignmentXml(asgId, asgTitle, r.promptText, unit, dashboardUrl)]);
    resources.push({ id: asgId, type: 'assignment_xmlv1p0', href: asgHref });
    items.push({ id: ident(code, 'item', 'assignment', unit.lesson_unit_id), ref: asgId, title: asgTitle });

    modules.push({ id: ident(code, 'module', unit.lesson_unit_id),
      title: unit.lesson_unit_id + ' · ' + unit.lesson_unit_name + ' (' + fmtDate(unit.approx_start) + ' – ' + fmtDate(unit.approx_end) + ')',
      items });
  });

  return { name: code + '.imscc', entries: [['imsmanifest.xml', manifestXml(code, courseTitle, modules, resources)], ...files], modules };
}

// The courses whose cartridge has one module per unit (each lesson file's
// "**Unit:**" line, in teaching order), each lesson a page and then its
// assignment. The others keep one module per lesson: their units are not
// real units, and their courses were imported that way.
const UNIT_MODULE_COURSES = ['8110'];

/** The lesson file's "**Unit:**" line, or '' when it has none. */
function lessonUnit(source) {
  const text = fs.readFileSync(path.join(CURRICULUM, source), 'utf8');
  const m = /^\*\*Unit:\*\*\s*(.+?)\s*$/m.exec(text);
  return m ? m[1] : '';
}

/**
 * A lesson's student page: its learning objectives and its vocabulary. The
 * background, key terms and videos are in the assignment, the next item, so
 * the page doesn't repeat them; the teacher's plan is not for students.
 */
function lessonPageHtml(a) {
  const text = fs.readFileSync(path.join(CURRICULUM, a.source), 'utf8');
  const lines = text.split('\n');
  const at = lines.findIndex((l) => /^#+.*Learning Objectives/i.test(l));
  const goals = [];
  for (let i = at + 1; at !== -1 && i < lines.length && !/^#/.test(lines[i]); i++) {
    const m = /^\s*(?:\d+\.|-)\s+(.+)$/.exec(lines[i]);
    // Written for the teacher ("students will be able to"); the page speaks to the student.
    if (m) goals.push(m[1].replace(/\*\*/g, '').replace(/\btheir own\b/g, 'your own').replace(/\bfit them\b/g, 'fit you').trim());
  }
  const vocab = String(a.vocabulary || '').split(',').map((w) => w.trim()).filter(Boolean);
  return [
    ...(goals.length ? ['<h3>In this lesson you will</h3>', '<ol>\n' + goals.map((g) => '<li>' + inline(g) + '</li>').join('\n') + '\n</ol>'] : []),
    ...(vocab.length ? ['<h3>Vocabulary</h3>', '<p>' + vocab.map(esc).join(', ') + '</p>'] : []),
    '<p>The assignment for this lesson is the next item in this module.</p>',
  ].join('\n');
}

/**
 * [[path, content], ...] for one course's cartridge from the teacher's own
 * lessons (build-lesson-assignments.js), in teaching order. A course in
 * UNIT_MODULE_COURSES gets one module per unit, each lesson a page and its
 * assignment; any other, one module per lesson holding its assignment. Dates
 * live in the LessonSchedule tab, so none are printed.
 */
function buildLessonCourse(code, lessons, dashboardUrl, turnIn) {
  const courseTitle = code + ' ' + rubrics.COURSES[code];
  const byUnit = UNIT_MODULE_COURSES.includes(code);
  const files = [];
  const resources = [];
  const modules = [];
  (lessons.order[code] || []).forEach((key) => {
    const a = lessons.assignments[key];
    const asgId = ident(code, 'lesson-assignment', key);
    const asgHref = asgId + '/assignment.xml';
    const parts = (lessons.parts || {})[key];
    files.push([asgHref, turnIn && turnIn.has(key)
      ? assignmentXml(asgId, a.unitName, a.promptText, null, dashboardUrl, parts, { turnIn: true })
      : assignmentXml(asgId, a.unitName, a.promptText, null, dashboardUrl, parts)]);
    resources.push({ id: asgId, type: 'assignment_xmlv1p0', href: asgHref });
    const asgItem = { id: ident(code, 'lesson-item', key), ref: asgId, title: a.unitName };
    if (!byUnit) {
      modules.push({ id: ident(code, 'lesson-module', key), title: a.unitName, items: [asgItem] });
      return;
    }
    const unit = lessonUnit(a.source);
    if (!unit) throw new Error(a.source + ': no **Unit:** line, which ' + code + "'s unit modules need");
    const last = modules[modules.length - 1];
    const mod = last && last.title === unit ? last
      : modules[modules.push({ id: ident(code, 'unit-module', modules.length + 1), title: unit, items: [] }) - 1];
    const pageTitle = a.unitName + ': overview';
    const pageId = ident(code, 'lesson-page', key);
    const pageHref = 'wiki_content/' + key + '-overview.html';
    files.push([pageHref, page(pageTitle, lessonPageHtml(a))]);
    resources.push({ id: pageId, type: 'webcontent', href: pageHref });
    mod.items.push({ id: ident(code, 'lesson-page-item', key), ref: pageId, title: pageTitle }, asgItem);
  });
  return { name: code + '.imscc', entries: [['imsmanifest.xml', manifestXml(code, courseTitle, modules, resources)], ...files], modules };
}

function manifestXml(code, courseTitle, modules, resources) {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<manifest identifier="' + ident(code, 'manifest') + '" xmlns="http://www.imsglobal.org/xsd/imsccv1p3/imscp_v1p1" ' +
      'xmlns:lom="http://ltsc.ieee.org/xsd/imsccv1p3/LOM/resource" xmlns:lomimscc="http://ltsc.ieee.org/xsd/imsccv1p3/LOM/manifest" ' +
      'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" ' +
      'xsi:schemaLocation="http://www.imsglobal.org/xsd/imsccv1p3/imscp_v1p1 http://www.imsglobal.org/profile/cc/ccv1p3/ccv1p3_imscp_v1p2_v1p0.xsd">',
    '  <metadata>',
    '    <schema>IMS Common Cartridge</schema>',
    '    <schemaversion>1.3.0</schemaversion>',
    '    <lomimscc:lom>',
    '      <lomimscc:general>',
    '        <lomimscc:title><lomimscc:string>' + esc(courseTitle) + '</lomimscc:string></lomimscc:title>',
    '      </lomimscc:general>',
    '    </lomimscc:lom>',
    '  </metadata>',
    '  <organizations>',
    '    <organization identifier="' + ident(code, 'org') + '" structure="rooted-hierarchy">',
    '      <item identifier="LearningModules">',
    ...modules.flatMap((m) => [
      '        <item identifier="' + m.id + '">',
      '          <title>' + esc(m.title) + '</title>',
      ...m.items.map((it) => '          <item identifier="' + it.id + '" identifierref="' + it.ref + '">\n' +
        '            <title>' + esc(it.title) + '</title>\n          </item>'),
      '        </item>',
    ]),
    '      </item>',
    '    </organization>',
    '  </organizations>',
    '  <resources>',
    ...resources.map((r) => r.type === 'webcontent'
      ? '    <resource identifier="' + r.id + '" type="webcontent" href="' + r.href + '">\n      <file href="' + r.href + '"/>\n    </resource>'
      : '    <resource identifier="' + r.id + '" type="' + r.type + '">\n      <file href="' + r.href + '"/>\n    </resource>'),
    '  </resources>',
    '</manifest>',
    '',
  ].join('\n');
}

// Since 2026-10-07 the courses run on the teacher's own lessons
// (cas-ccps/curriculum/lessons/), so the cartridges carry those. buildCourse
// (the pacing-guide units) is kept for reference and its tests.
// The courses in the course table with at least one lesson: a course whose
// lessons aren't written yet gets no cartridge.
function withLessons(lessons) {
  return Object.keys(rubrics.COURSES).filter((code) => (lessons.order[code] || []).length);
}

// opts.turnIn: a --turn-in selector (parseTurnIn); none: every course, the
// committed cartridges. opts.url: every assignment Website URL (another install's).
// opts.dashboardUrl: another install's Student Dashboard URL (--student-url).
function build(opts) {
  opts = opts || {};
  const lessons = require('./build-lesson-assignments.js').build();
  const dashboardUrl = opts.dashboardUrl ? checkedWebAppUrl(opts.dashboardUrl, '--student-url') : studentDashboardUrl();
  const turnIn = opts.url ? null : parseTurnIn(opts.turnIn != null ? opts.turnIn : withLessons(lessons).join(','), lessons);
  return withLessons(lessons).map((code) => buildLessonCourse(code, lessons, dashboardUrl, turnIn));
}

/** The selected assignments, in teaching order: [{ code, configId, title, parts }]. */
function turnInAssignments(spec, lessons) {
  const keys = parseTurnIn(spec, lessons);
  return Object.keys(rubrics.COURSES).flatMap((code) => (lessons.order[code] || []).filter((k) => keys.has(k))
    .map((k) => ({ code, configId: 'CAS-' + k.toUpperCase(), title: lessons.assignments[k].unitName,
      parts: ((lessons.parts || {})[k] || []).length > 1 ? lessons.parts[k].length : 0 })));
}

/** --print: the hand switch in Canvas for each selected assignment, and the text to paste. Plain text. */
function turnInSteps(spec, lessons) {
  const list = turnInAssignments(spec, lessons);
  const anyParts = list.some((a) => a.parts);
  return [
    'Turn-in code, the Canvas side: ' + list.length + ' assignment(s) to switch by hand (no re-import).',
    '',
    'Assignments (course, CAS ConfigID, Canvas assignment title):',
    ...list.map((a) => '  ' + a.code + '  ' + a.configId + '  ' + a.title + (a.parts ? '  [' + a.parts + ' parts]' : '')),
    '',
    'In Canvas, for each one: Assignments, open it, Edit.',
    '  1. Description: put the turn-in instruction (A) at the very top. Under "How to submit", replace the',
    '     Website URL paragraph with (B)' + (anyParts ? ' (or (C), for a lesson in parts)' : '') + '. Leave the rest as it is.',
    '  2. Submission Type: Online, with Text Entry checked and Website URL unchecked.',
    '  3. Assignment Group: the formative group. Points: leave them (completion comes from the upload file).',
    '  4. Anonymous grading stays off. Save.',
    '',
    '(A) ' + TURN_IN_INSTRUCTION,
    '(B) ' + turnInHowToSubmit(false),
    ...(anyParts ? ['(C) ' + turnInHowToSubmit(true)] : []),
    '',
  ].join('\n');
}

function main() {
  const argv = process.argv.slice(2);
  const at = argv.indexOf('--turn-in');
  const su = argv.indexOf('--student-url');
  if (su !== -1) return mainInstall(argv[su + 1], argv[argv.indexOf('--out') + 1], argv);
  if (at !== -1) return mainTurnIn(argv[at + 1], argv.includes('--print'), argv.includes('--check'));
  const check = argv.includes('--check');
  const stale = [];
  if (!check) fs.mkdirSync(OUT_DIR, { recursive: true });
  build().forEach((c) => {
    const bytes = writeZip(c.entries);
    const p = path.join(OUT_DIR, c.name);
    if (fs.existsSync(p) && fs.readFileSync(p).equals(bytes)) return;
    if (check) stale.push(c.name); else fs.writeFileSync(p, bytes);
    if (!check) console.log('Wrote ' + path.relative(ROOT, p) + ': ' + c.modules.length + ' modules.');
  });
  const data = gasData();
  if (!fs.existsSync(GAS_DATA_PATH) || fs.readFileSync(GAS_DATA_PATH, 'utf8') !== data) {
    if (check) stale.push(path.basename(GAS_DATA_PATH));
    else { fs.writeFileSync(GAS_DATA_PATH, data); console.log('Wrote ' + path.relative(ROOT, GAS_DATA_PATH) + '.'); }
  }
  if (check) {
    if (stale.length) {
      console.error('canvas cartridges out of date: ' + stale.join(', '));
      console.error('Run: node tools/cas-ccps/build-canvas-cartridge.js');
      process.exit(1);
    }
    console.log('canvas cartridges up to date.');
  }
}

// The Apps Script data file for the weekly cartridge: per lesson key, its
// course, title, the identifiers the full cartridge uses and its
// assignment.xml both ways. The weekly cartridge adds Canvas's due date
// and settings to the XML (79); everything else is this text, unchanged.
function gasData() {
  const lessons = require('./build-lesson-assignments.js').build();
  const dashboardUrl = studentDashboardUrl();
  const out = {};
  Object.keys(rubrics.COURSES).forEach((code) => (lessons.order[code] || []).forEach((key) => {
    const a = lessons.assignments[key];
    const asgId = ident(code, 'lesson-assignment', key);
    const parts = (lessons.parts || {})[key];
    out[key] = { course: code, title: a.unitName, assignmentId: asgId,
      moduleId: ident(code, 'lesson-module', key), itemId: ident(code, 'lesson-item', key),
      url: assignmentXml(asgId, a.unitName, a.promptText, null, dashboardUrl, parts),
      text: assignmentXml(asgId, a.unitName, a.promptText, null, dashboardUrl, parts, { turnIn: true }) };
  }));
  const ids = {};
  withLessons(lessons).forEach((code) => {
    ids[code] = { manifest: ident(code, 'manifest'), org: ident(code, 'org'), title: code + ' ' + rubrics.COURSES[code] };
  });
  return [
    '// =============================================================================',
    '// FILE: 79b_CanvasCartridgeData.js',
    '// BOUND TO: Central Ledger spreadsheet (cas-ccps:central-ledger)',
    '// PURPOSE: Every lesson\'s Canvas assignment, for the weekly cartridge (79).',
    '// GENERATED by tools/cas-ccps/build-canvas-cartridge.js. Do not edit by hand:',
    '// change the lessons (cas-ccps/curriculum/lessons/) and run the builder.',
    '// Every lesson\'s Canvas assignment, for the weekly cartridge (79).',
    '// =============================================================================',
    '// The Student Dashboard URL the assignments below link; 79 puts the',
    '// install\'s own STUDENT_DASHBOARD_URL in its place when that is set.',
    'const CANVAS_CARTRIDGE_DASHBOARD_URL = ' + JSON.stringify(dashboardUrl) + ';',
    'const CANVAS_CARTRIDGE_COURSES = ' + JSON.stringify(ids, null, 2) + ';',
    'const CANVAS_CARTRIDGE_LESSONS = ' + JSON.stringify(out, null, 1) + ';',
    '',
  ].join('\n');
}

// --student-url <url> --out <folder>: another install's full cartridges, its
// dashboard linked, into a folder outside the committed cartridges. 79b is
// not written: an install's Ledger links its own dashboard at run time.
function mainInstall(url, out, argv) {
  try {
    if (argv.includes('--check') || argv.includes('--turn-in')) {
      throw new Error('--student-url builds another install\'s cartridges; it takes neither --check nor --turn-in.');
    }
    if (argv.indexOf('--out') === -1 || !out || /^--/.test(out)) throw new Error('--student-url needs --out <folder>.');
    const dir = path.resolve(out);
    if (dir === OUT_DIR || dir.startsWith(OUT_DIR + path.sep)) {
      throw new Error('--out must be outside ' + path.relative(ROOT, OUT_DIR) + ': those are the committed cartridges.');
    }
    const courses = build({ dashboardUrl: url, url: true });
    fs.mkdirSync(dir, { recursive: true });
    courses.forEach((c) => {
      fs.writeFileSync(path.join(dir, c.name), writeZip(c.entries));
      console.log('Wrote ' + path.join(dir, c.name) + ': ' + c.modules.length + ' modules, linking the given Student Dashboard.');
    });
  } catch (e) {
    console.error(e.message);
    process.exit(2);
  }
}

// --turn-in: the selected courses' cartridges into turn-in/ (git-ignored), or with --print the hand-switch steps.
function mainTurnIn(spec, print, check) {
  try {
    if (check) throw new Error('--check reads the committed cartridges; it does not take --turn-in.');
    if (spec == null || /^--/.test(spec)) throw new Error('--turn-in needs a selector, e.g. --turn-in CAS-8177-THE-HYPE-MACHINE');
    const lessons = require('./build-lesson-assignments.js').build();
    if (print) { process.stdout.write(turnInSteps(spec, lessons)); return; }
    const codes = new Set(turnInAssignments(spec, lessons).map((a) => a.code));
    fs.mkdirSync(TURN_IN_OUT_DIR, { recursive: true });
    build({ turnIn: spec }).filter((c) => codes.has(c.name.replace('.imscc', ''))).forEach((c) => {
      const p = path.join(TURN_IN_OUT_DIR, c.name);
      fs.writeFileSync(p, writeZip(c.entries));
      console.log('Wrote ' + path.relative(ROOT, p) + ' (turn-in: ' + spec + '; not committed).');
    });
  } catch (e) {
    console.error(e.message);
    process.exit(2);
  }
}

if (require.main === module) main();
module.exports = { build, gasData, UNIT_MODULE_COURSES, checkedWebAppUrl, mainInstall, GAS_DATA_PATH, buildCourse, buildLessonCourse, filterForCourse, blocksHtml, studentDashboardUrl, assignmentXml,
  parseTurnIn, turnInAssignments, turnInSteps, TURN_IN_INSTRUCTION };
