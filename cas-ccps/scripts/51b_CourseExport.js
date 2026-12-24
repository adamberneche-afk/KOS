// =============================================================================
// FILE: 51b_CourseExport.js
// BOUND TO: Central Ledger (cas-ccps:central-ledger) and the Teacher
//           Dashboard (cas-ccps:teacher-dashboard: 65e reads a Canvas course
//           export's pages with its page reader). Also run by
//           tools/cas-ccps/import-cartridge-rubrics.js (tools/lib/gas-script.js),
//           so the Ledger and the repo read an export by one set of rules.
// TRIGGERS: none.
//
// PURPOSE: A course's competency rubrics from the CTE Resource Center's Canvas
// export of it (an .imscc): one page per task, grouped into VDOE's duty-area
// modules, in task order. Each page gives the task, what a demonstration
// should include (a bulleted list, or a paragraph) and VDOE's Process/Skill
// Questions. The rows are in CompetencyRubrics.json's schema, so 32 reads
// them the same way. Pure functions: the export's files come in as
// { path: text }; 51c finds and unzips the export, the Node tool reads it
// from disk. Calls no Apps Script service.
//
// DATA BOUNDARY: curriculum data only, no student data.
// =============================================================================

const CX_BLOCK_TAGS = ['p', 'div', 'li', 'br', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'tr', 'td'];
const CX_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '–', mdash: '—', hellip: '…', eacute: 'é' };

/** Entities to characters: named, decimal and hex. */
function cxDecodeEntities_(s) {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const semi = s[i] === '&' ? s.indexOf(';', i) : -1;
    if (semi === -1 || semi - i > 10) { out += s[i]; continue; }
    const name = s.slice(i + 1, semi);
    let ch = null;
    if (name[0] === '#') {
      const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      if (!isNaN(code)) ch = String.fromCodePoint(code);
    } else if (Object.prototype.hasOwnProperty.call(CX_ENTITIES, name)) ch = CX_ENTITIES[name];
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
function cxPageLines_(html) {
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
    if (CX_BLOCK_TAGS.indexOf(name) !== -1) text += !closing && name === 'li' ? '\n- ' : '\n';
    i = gt + 1;
  }
  return cxDecodeEntities_(text).split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => l && l !== '-');
}

/** A page's <title> text, or "". */
function cxPageTitle_(html) {
  const lower = html.toLowerCase();
  const at = lower.indexOf('<title');
  if (at === -1) return '';
  const start = lower.indexOf('>', at) + 1;
  const end = lower.indexOf('</title', start);
  return end === -1 ? '' : cxDecodeEntities_(html.slice(start, end)).replace(/\s+/g, ' ').trim();
}

/**
 * One task page: { text, optional, definition, indicators, questions }. The
 * task is the page's <title> (the export's form); a body line repeating it is
 * dropped, and a page with no title takes its first body line.
 */
function cxParsePage_(html) {
  let lines = cxPageLines_(html);
  const norm = (t) => t.replace(/^\(optional\)\s*/i, '').replace(/[.\s]+$/, '').toLowerCase();
  let title = cxPageTitle_(html);
  if (!title) { title = lines[0] || ''; lines = lines.slice(1); }
  else if (lines.length && norm(lines[0]) === norm(title)) lines = lines.slice(1);
  lines = [title].concat(lines);
  const optional = /^\(optional\)\s*/i.test(lines[0] || '');
  const text = (lines[0] || '').replace(/^\(optional\)\s*/i, '').trim();
  const qAt = lines.findIndex((l) => /^process\/skill questions/i.test(l));
  // A page's other sections (Suggested Learning Activities, Teacher Resource,
  // Suggested Resources…) follow the questions; one before them ends the
  // definition too.
  const section = (l) => /^(teacher resources?|suggested[ ](learning activities|resources)|instructional resources)\b/i.test(l);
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
function cxModules_(manifestXml, files) {
  const resources = {};
  let at = 0;
  while ((at = manifestXml.indexOf('<resource ', at)) !== -1) {
    const end = manifestXml.indexOf('>', at);
    const tag = manifestXml.slice(at, end);
    const id = (/identifier="([^"]+)"/.exec(tag) || [])[1];
    const href = (/href="([^"]+)"/.exec(tag) || [])[1];
    if (id && href) resources[id] = cxDecodeEntities_(href);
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
      if (lastOpenDepth === 2 && current && current.title === null) current.title = cxDecodeEntities_(m[3]).trim();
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
      if (href && /\.html?$/i.test(href) && files[href] !== undefined) current.pages.push(href);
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
function cxFillQuestions_(rubrics, others) {
  const norm = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  rubrics.forEach((r) => {
    if (r.skill_questions.length) return;
    const same = (others || []).find((o) => o.skill_questions && o.skill_questions.length && norm(o.competency_text) === norm(r.competency_text));
    if (same) { r.skill_questions = same.skill_questions.slice(); r.skill_questions_from = same.competency_id; }
  });
  return rubrics;
}

/** The rubrics of one course from an export's files ({ path: text }). */
function courseRubricsFromExport_(files, course) {
  const manifest = files['imsmanifest.xml'];
  if (!manifest) throw new Error('no imsmanifest.xml: not a Canvas export');
  const rubrics = [];
  cxModules_(manifest, files).forEach((mod) => {
    mod.pages.forEach((href) => {
      const p = cxParsePage_(files[href]);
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

/** A course's CompetencyRegistry row for one rubric: the registry's column order (22). title: the course's subject there. */
function courseRegistryRow_(r, title) {
  return [r.competency_id, r.demonstration_standard, title, '9-12', r.duty_area, '', 'TRUE'];
}
