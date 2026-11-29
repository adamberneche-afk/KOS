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
 *       writes cas-ccps/data/courses/<course>/CompetencyRubrics.json (or --out)
 *       and prints the count, the optional tasks and the paragraph-only ones
 *
 * Read only from the export; nothing is fetched. Curriculum data, no student data.
 */

const fs = require('fs');
const path = require('path');
const { readZip } = require('../lib/zip');

const ROOT = path.join(__dirname, '..', '..');
const BLOCK_TAGS = ['p', 'div', 'li', 'br', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'tr', 'td'];
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '–', mdash: '—', hellip: '…', eacute: 'é' };

/** Entities to characters: named, decimal and hex. */
function decodeEntities(s) {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const semi = s[i] === '&' ? s.indexOf(';', i) : -1;
    if (semi === -1 || semi - i > 10) { out += s[i]; continue; }
    const name = s.slice(i + 1, semi);
    let ch = null;
    if (name[0] === '#') {
      const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      if (!isNaN(code)) ch = String.fromCodePoint(code);
    } else if (Object.prototype.hasOwnProperty.call(ENTITIES, name)) ch = ENTITIES[name];
    if (ch === null) { out += s[i]; continue; }
    out += ch;
    i = semi;
  }
  return out;
}

/**
 * A page's visible text as lines: tags are cut by scanning for < and >, a
 * block tag ends a line, and a list item's line starts with "- ". The head,
 * title, script and style contents are dropped.
 */
function pageLines(html) {
  let text = '';
  let i = 0;
  while (i < html.length) {
    const lt = html.indexOf('<', i);
    if (lt === -1) { text += html.slice(i); break; }
    text += html.slice(i, lt);
    const gt = html.indexOf('>', lt);
    if (gt === -1) break;
    const tag = html.slice(lt + 1, gt).trim().toLowerCase();
    const closing = tag[0] === '/';
    const name = (closing ? tag.slice(1) : tag).split(/[\s/]/)[0];
    if (!closing && (name === 'script' || name === 'style' || name === 'head' || name === 'title')) {
      const end = html.toLowerCase().indexOf('</' + name, gt);
      i = end === -1 ? html.length : end;
      continue;
    }
    if (BLOCK_TAGS.indexOf(name) !== -1) text += !closing && name === 'li' ? '\n- ' : '\n';
    i = gt + 1;
  }
  return decodeEntities(text).split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => l && l !== '-');
}

/** A page's <title> text, or "". */
function pageTitle(html) {
  const lower = html.toLowerCase();
  const at = lower.indexOf('<title');
  if (at === -1) return '';
  const start = lower.indexOf('>', at) + 1;
  const end = lower.indexOf('</title', start);
  return end === -1 ? '' : decodeEntities(html.slice(start, end)).replace(/\s+/g, ' ').trim();
}

/**
 * One task page: { text, optional, definition, indicators, questions }. The
 * task is the page's <title> (the export's form); a body line repeating it is
 * dropped, and a page with no title takes its first body line.
 */
function parsePage(html) {
  let lines = pageLines(html);
  const norm = (t) => t.replace(/^\(optional\)\s*/i, '').replace(/[.\s]+$/, '').toLowerCase();
  let title = pageTitle(html);
  if (!title) { title = lines[0] || ''; lines = lines.slice(1); }
  else if (lines.length && norm(lines[0]) === norm(title)) lines = lines.slice(1);
  lines = [title].concat(lines);
  const optional = /^\(optional\)\s*/i.test(lines[0] || '');
  const text = (lines[0] || '').replace(/^\(optional\)\s*/i, '').trim();
  const qAt = lines.findIndex((l) => /^process\/skill questions/i.test(l));
  // A page's other sections (Suggested Learning Activities, Teacher Resource,
  // Suggested Resources…) follow the questions; one before them ends the
  // definition too.
  const section = (l) => /^(teacher resources?|suggested (learning activities|resources)|instructional resources)\b/i.test(l);
  const defEnd = lines.findIndex((l, j) => j > 0 && (j === qAt || section(l)));
  const defLines = lines.slice(1, defEnd === -1 ? lines.length : defEnd);
  const bullets = defLines.filter((l) => l.startsWith('- ')).map((l) => l.slice(2).trim());
  const lead = defLines.filter((l) => !l.startsWith('- ')).join(' ').trim();
  // The questions are the list right under their heading, up to the first line that isn't an item.
  const questions = [];
  for (let j = qAt + 1; qAt !== -1 && j < lines.length && lines[j].startsWith('- '); j++) questions.push(lines[j].slice(2).trim());
  return {
    text, optional,
    definition: [lead].concat(bullets).filter(Boolean).join('\n'),
    indicators: (bullets.length ? bullets : (lead ? [lead] : [])).map((x) => x.replace(/\.$/, '')),
    questions,
  };
}

/** The manifest's modules in order: [{ title, pages: [href] }]; non-page items are skipped. */
function modules(manifestXml, files) {
  const resources = {};
  let at = 0;
  while ((at = manifestXml.indexOf('<resource ', at)) !== -1) {
    const end = manifestXml.indexOf('>', at);
    const tag = manifestXml.slice(at, end);
    const id = (/identifier="([^"]+)"/.exec(tag) || [])[1];
    const href = (/href="([^"]+)"/.exec(tag) || [])[1];
    if (id && href) resources[id] = decodeEntities(href);
    at = end;
  }
  const out = [];
  const org = manifestXml.indexOf('<organization');
  const body = manifestXml.slice(org, manifestXml.indexOf('</organizations>'));
  // Depth-2 items are modules, depth-3 their pages.
  let depth = 0;
  let pos = 0;
  let current = null;
  const re = /<(\/?)item\b([^>]*)>|<title>([\s\S]*?)<\/title>/g;
  let m;
  let lastOpenDepth = 0;
  while ((m = re.exec(body)) !== null) {
    if (m[3] !== undefined) {
      if (lastOpenDepth === 2 && current && current.title === null) current.title = decodeEntities(m[3]).trim();
      continue;
    }
    if (m[1] === '/') { depth--; continue; }
    const selfClosing = /\/\s*$/.test(m[2]);
    depth++;
    lastOpenDepth = depth;
    if (depth === 2) { current = { title: null, pages: [] }; out.push(current); }
    if (depth === 3 && current) {
      const ref = (/identifierref="([^"]+)"/.exec(m[2]) || [])[1];
      const href = ref && resources[ref];
      if (href && /\.html?$/i.test(href) && files[href]) current.pages.push(href);
    }
    if (selfClosing) depth--;
    pos = re.lastIndex;
  }
  void pos;
  return out.filter((mod) => mod.pages.length);
}

/**
 * A task the export gives no Process/Skill Questions takes the questions of
 * the same VDOE task (identical text) in another course's rubrics, marked
 * with where they came from. others: competency_rubrics rows.
 */
function fillQuestions(rubrics, others) {
  const norm = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  rubrics.forEach((r) => {
    if (r.skill_questions.length) return;
    const same = (others || []).find((o) => o.skill_questions && o.skill_questions.length && norm(o.competency_text) === norm(r.competency_text));
    if (same) { r.skill_questions = same.skill_questions.slice(); r.skill_questions_from = same.competency_id; }
  });
  return rubrics;
}

/** The rubrics of one course from an export's files ({ path: Buffer }). */
function rubricsFromExport(files, course) {
  const manifest = files['imsmanifest.xml'];
  if (!manifest) throw new Error('no imsmanifest.xml: not a Canvas export');
  const rubrics = [];
  modules(manifest.toString('utf8'), files).forEach((mod) => {
    mod.pages.forEach((href) => {
      const p = parsePage(files[href].toString('utf8'));
      const n = rubrics.length + 1;
      rubrics.push({
        competency_id: course + '-' + n, course: String(course), task_number: n,
        duty_area: mod.title, competency_text: p.text.replace(/\.\s*$/, ''),
        required: p.optional ? 'O' : 'R',
        demonstration_standard: /\.$/.test(p.text) ? p.text : p.text + '.',
        definition: p.definition, demonstration_indicators: p.indicators,
        skill_questions: p.questions,
      });
    });
  });
  return rubrics;
}

function main() {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--course' && args[args.indexOf(a) - 1] !== '--out');
  const course = args[args.indexOf('--course') + 1];
  if (!file || args.indexOf('--course') === -1 || !/^\d{4}$/.test(course || '')) {
    console.error('Usage: node tools/cas-ccps/import-cartridge-rubrics.js <export.imscc> --course 8110 [--out file]');
    process.exit(2);
  }
  const files = readZip(fs.readFileSync(file));
  const existing = JSON.parse(fs.readFileSync(path.join(ROOT, 'cas-ccps', 'data', 'CompetencyRubrics.json'), 'utf8')).competency_rubrics;
  const rubrics = fillQuestions(rubricsFromExport(files, course), existing);
  const out = args.indexOf('--out') !== -1 ? args[args.indexOf('--out') + 1]
    : path.join(ROOT, 'cas-ccps', 'data', 'courses', course, 'CompetencyRubrics.json');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const optional = rubrics.filter((r) => r.required === 'O').map((r) => r.task_number);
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

module.exports = { pageLines, pageTitle, parsePage, modules, rubricsFromExport, fillQuestions, decodeEntities };
