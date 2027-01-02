#!/usr/bin/env node
'use strict';
/**
 * A course's competency rubrics from the CTE Resource Center's Canvas export
 * of it (an .imscc): one page per task, grouped into VDOE's duty-area
 * modules, in task order. Each page gives the task, what a demonstration
 * should include (a bulleted list, or a paragraph) and VDOE's Process/Skill
 * Questions. The 8175 and 8177 rubrics (cas-ccps/data/CompetencyRubrics.json)
 * came from the same kind of export; this writes a course's rubrics in that
 * schema, so 32's importer reads them the same way.
 *
 *   node tools/cas-ccps/import-cartridge-rubrics.js <export.imscc> --course 8110 [--out file]
 *       writes the course into the library CAS imports: its rubrics into
 *       cas-ccps/data/CompetencyRubrics.json and its rows into
 *       CompetencyRegistry.csv, replacing the course's rows there (or, with
 *       --out, only its rubrics to that file, for review); prints the count,
 *       the optional tasks and the paragraph-only ones
 *   node tools/cas-ccps/import-cartridge-rubrics.js --from-json <file> --course 8110
 *       the same, from rubrics this tool wrote with --out
 *
 * Read only from the export; nothing is fetched. Curriculum data, no student data.
 */

const fs = require('fs');
const path = require('path');
const { readZip } = require('../lib/zip');
const { runGasScript } = require('../lib/gas-script');

const ROOT = path.join(__dirname, '..', '..');
const LIBRARY = path.join(ROOT, 'cas-ccps', 'data', 'CompetencyRubrics.json');
const REGISTRY = path.join(ROOT, 'cas-ccps', 'data', 'CompetencyRegistry.csv');
// The parsing rules are the Ledger's own (51b), run here so there is one copy.
const X = runGasScript('51b_CourseExport.js', ['cxDecodeEntities_', 'cxPageLines_', 'cxPageTitle_', 'cxParsePage_',
  'cxModules_', 'cxFillQuestions_', 'courseRubricsFromExport_', 'courseRegistryRow_']);
const decodeEntities = X.cxDecodeEntities_;
const pageLines = X.cxPageLines_;
const pageTitle = X.cxPageTitle_;
const parsePage = X.cxParsePage_;
const fillQuestions = X.cxFillQuestions_;

/** An export's files as { path: text }. */
function asText(files) {
  const out = {};
  Object.keys(files).forEach((k) => { out[k] = Buffer.isBuffer(files[k]) ? files[k].toString('utf8') : files[k]; });
  return out;
}

/** The manifest's modules in order: [{ title, pages: [href] }]; non-page items are skipped. */
function modules(manifestXml, files) { return X.cxModules_(manifestXml, asText(files)); }

/** The rubrics of one course from an export's files ({ path: Buffer or text }). */
function rubricsFromExport(files, course) { return X.courseRubricsFromExport_(asText(files), course); }

/** A JSON value as the library writes it, indented to sit at depth levels. */
function jsonAt(value, depth) {
  return JSON.stringify(value, null, 2).split('\n').join('\n' + '  '.repeat(depth));
}

/**
 * The rubric library's text with one course's rows replaced by rows (added at
 * the end) and its metadata (sources, courses, total, <course>_count,
 * note_<course>) brought up to date. Edited as text, not re-serialized: the
 * metadata has keys like "8177" that JSON.parse would reorder.
 */
function mergeLibrary(text, course, rows, source, note) {
  const lib = JSON.parse(text);
  const at = text.indexOf('\n  "competency_rubrics": [');
  if (at === -1) throw new Error('no "competency_rubrics" array in the library');
  const all = lib.competency_rubrics.filter((r) => String(r.course) !== String(course)).concat(rows);
  let meta = text.slice(0, at);
  const m = lib.metadata;
  const courses = (m.courses || []).filter((c) => c !== String(course)).concat([String(course)]).sort();
  const sources = (m.sources || []).filter((x) => x.indexOf('Course ' + course + ' ') === -1).concat([source]);
  meta = meta.replace(/\n {4}"sources": \[[\s\S]*?\n {4}\]/, '\n    "sources": ' + jsonAt(sources, 2))
    .replace(/\n {4}"courses": \[[\s\S]*?\n {4}\]/, '\n    "courses": ' + jsonAt(courses, 2))
    .replace(/\n {4}"total": \d+/, '\n    "total": ' + all.length);
  const count = '"' + course + '_count": ' + rows.length;
  const noteLine = '"note_' + course + '": ' + JSON.stringify(note);
  // A metadata line for this course: replaced up to its trailing comma, or added before anchor.
  const setLine = (text, key, line, anchor, after) => {
    const at = text.indexOf('\n    "' + key + '": ');
    if (at !== -1) {
      const end = text.indexOf(',\n', at + 1);
      return text.slice(0, at) + '\n    ' + line + text.slice(end);
    }
    const a = text.indexOf(anchor);
    const cut = after ? text.indexOf('\n', a + 1) : a;
    return text.slice(0, cut) + (after ? '\n    ' + line + ',' : '\n    ' + line + ',') + text.slice(cut);
  };
  meta = setLine(meta, course + '_count', count, '\n    "total": ', true);
  meta = setLine(meta, 'note_' + course, noteLine, '\n    "note_fixes":', false);
  return meta + '\n  "competency_rubrics": ' + jsonAt(all, 1) + '\n}\n';
}

/** The registry CSV's text with one course's rows replaced (added at the end). title: the course's registry subject. */
function mergeRegistry(text, course, rows, title) {
  const { parseCsv, writeCsv } = require('./sync-pacing-vocabulary');
  const eol = text.indexOf('\r\n') !== -1 ? '\r\n' : '\n';
  const table = parseCsv(text).filter((r) => r.some((c) => c.trim()));
  const keep = table.slice(1).filter((r) => String(r[0]).split('-')[0] !== String(course));
  const add = rows.map((r) => X.courseRegistryRow_(r, title));
  return writeCsv([table[0]].concat(keep, add), eol);
}

function main() {
  const args = process.argv.slice(2);
  const flagged = ['--course', '--out', '--from-json'];
  const file = args.find((a) => !a.startsWith('--') && flagged.indexOf(args[args.indexOf(a) - 1]) === -1);
  const course = args[args.indexOf('--course') + 1];
  const fromJson = args.indexOf('--from-json') !== -1 ? args[args.indexOf('--from-json') + 1] : '';
  if ((!file && !fromJson) || args.indexOf('--course') === -1 || !/^\d{4}$/.test(course || '')) {
    console.error('Usage: node tools/cas-ccps/import-cartridge-rubrics.js <export.imscc> --course 8110 [--out file]\n' +
      '       node tools/cas-ccps/import-cartridge-rubrics.js --from-json <file> --course 8110');
    process.exit(2);
  }
  const libText = fs.readFileSync(LIBRARY, 'utf8');
  const rubrics = fromJson
    ? JSON.parse(fs.readFileSync(fromJson, 'utf8')).competency_rubrics.filter((r) => String(r.course) === String(course))
    : fillQuestions(rubricsFromExport(readZip(fs.readFileSync(file)), course), JSON.parse(libText).competency_rubrics);
  const optional = rubrics.filter((r) => r.required === 'O').map((r) => r.task_number);
  if (args.indexOf('--out') === -1) {
    const row = require('./sync-course-table.js').courses().find((c) => c.code === String(course));
    if (!row) throw new Error('course ' + course + ' is not in the course table (cas-ccps/data/courses/courses.json)');
    fs.writeFileSync(LIBRARY, mergeLibrary(libText, course, rubrics, "Canvas export of the CTE Resource Center's " + course + ' course (Course ' + course + ' ' + row.title + ')',
      rubrics.length + ' competencies (' + optional.length + ' optional) from the export, one page per task; questions the export lacks borrowed from the same VDOE task in another course (skill_questions_from)'));
    fs.writeFileSync(REGISTRY, mergeRegistry(fs.readFileSync(REGISTRY, 'utf8'), course, rubrics, row.title));
    console.log('Merged ' + course + ' into ' + path.relative(ROOT, LIBRARY) + ' and ' + path.relative(ROOT, REGISTRY) + ': ' + rubrics.length + ' competencies.');
    return;
  }
  const out = args[args.indexOf('--out') + 1];
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify({
    metadata: {
      source: "Canvas export of the CTE Resource Center's " + course + ' course (tools/cas-ccps/import-cartridge-rubrics.js)',
      course: String(course), total: rubrics.length, required: rubrics.length - optional.length, optional: optional,
      note: 'demonstration_indicators: the page\'s bulleted list, or its paragraph when it has none; skill_questions: VDOE\'s Process/Skill Questions, or, where the export has none, the same VDOE task\'s questions in another course (skill_questions_from).',
    },
    competency_rubrics: rubrics,
  }, null, 2) + '\n');
  const paragraph = rubrics.filter((r) => r.demonstration_indicators.length === 1 && r.definition.replace(/\.$/, '') === r.demonstration_indicators[0]).map((r) => r.task_number);
  const noQ = rubrics.filter((r) => !r.skill_questions.length).map((r) => r.task_number);
  const borrowed = rubrics.filter((r) => r.skill_questions_from).map((r) => r.task_number + ' (from ' + r.skill_questions_from + ')');
  console.log('Wrote ' + path.relative(ROOT, out) + ': ' + rubrics.length + ' competencies (' + optional.length + ' optional: ' + optional.join(', ') + ').');
  console.log('Indicators from a paragraph: ' + (paragraph.join(', ') || 'none') + '. Questions from another course: ' + (borrowed.join(', ') || 'none') + '. No skill questions: ' + (noQ.join(', ') || 'none') + '.');
}

if (require.main === module) main();

module.exports = { pageLines, pageTitle, parsePage, modules, rubricsFromExport, fillQuestions, decodeEntities, mergeLibrary, mergeRegistry };
