/**
 * 28_GeminiBrief.gs
 *
 * PURPOSE: KOS_GEMINI_BRIEF, a short doc of exactly what the thinking
 * partner's `start` reports, for a harness with a small working memory
 * (the Gemini harness, Stage 1; archive/2026-27-Q2/meta/PLAN_2026-11.md, G1).
 *
 * WHY: `start` reads seven live docs (~43,000 characters) to quote about a
 * dozen lines. Apps Script picks those lines out here, exactly, so the
 * harness quotes one short doc instead of searching seven. The full docs
 * stay where they are for deeper questions.
 *
 * THE CHECK WORDS: three plain words, picked at random once a day, sit at
 * the start, the middle and the end of the doc, and the doc ends with
 * "END KOS_GEMINI_BRIEF" and the stamp's time. A harness that repeats all
 * three read the whole of today's brief: it can't guess a random word the
 * way it can make up a plausible stamp. Missing end words mean the doc was
 * read in part; a missing start word, not read at all.
 *
 * LAST SESSION: a harness with no memory between chats (Gemini on a
 * school account) learns what the last session left open from the brief's
 * Last session block. Ingestion (2) calls recordLastSession_ with each
 * log; the newest is kept in a script property.
 *
 * TRIGGER: none of its own. generateDailyPrimer() (6) writes it after the
 * other briefing docs, from the same primer blocks; a failure is reported
 * and never holds back the primer.
 *
 * DATA: no student data. The primer's lines, the open decisions, and the
 * newest session log's header, Source line and Next steps (logs are
 * name-free by their format); the CAS and family signals stay in their own
 * docs, named here.
 */

const GB_DOC_NAME = 'KOS_GEMINI_BRIEF';
const GB_MAX_CHARS = 4000;          // the brief's budget; over it, decisions are shortened
const GB_DECISION_CHARS = 160;      // a decision's text when the brief runs over
const GB_TOP_DECISIONS = 5;
// The Last session block: the newest ingested log's header, harness and
// Next steps (recordLastSession_, called at ingestion).
const GB_LAST_SESSION_PROP = 'KOS_LAST_SESSION';
const GB_LAST_STEPS = 6;
const GB_STEP_CHARS = 160;
const GB_WORDS_PROP = 'KOS_GEMINI_CHECK_WORDS';
// Plain, unrelated words: none is a KOS term, so none can be guessed from context.
const GB_WORDS = ('amber anchor apron atlas badge bamboo banjo barley beacon bison blanket bonnet ' +
  'bramble bridle bucket cabin cactus canoe canvas carrot cedar cello chalk cherry cider clover ' +
  'cobalt comet copper cotton crayon cricket dahlia denim dolphin domino donkey falcon fennel ' +
  'ferret fiddle flannel fossil garnet gazebo ginger glacier goblet granite hammock harbor hazel ' +
  'helmet heron hickory igloo indigo ivory jasper juniper kayak kettle kiwi ladder lagoon lantern ' +
  'lemon lilac linen lobster locket maple marble meadow melon mitten mosaic muffin nectar nickel ' +
  'nutmeg oatmeal octave olive orchid otter paddle pebble pepper pickle pigeon pillow pinecone ' +
  'plum pretzel puffin quarry quilt radish raven ribbon saddle saffron salmon satchel sequin ' +
  'shovel spruce squash teapot thimble thistle tulip tunnel turnip velvet violet walnut willow ' +
  'yarrow zephyr zinnia').split(' ');

/**
 * Today's three check words, picked once a day and kept for re-runs.
 * @returns {string[]}
 */
function geminiCheckWords_(props, dateStr) {
  try {
    const kept = JSON.parse(props.getProperty(GB_WORDS_PROP) || 'null');
    if (kept && kept.day === dateStr && kept.words && kept.words.length === 3) return kept.words;
  } catch (e) { /* picked fresh below */ }
  const pool = GB_WORDS.slice();
  const words = [];
  while (words.length < 3) words.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  props.setProperty(GB_WORDS_PROP, JSON.stringify({ day: dateStr, words: words }));
  return words;
}

/**
 * The brief's blocks, from the primer's blocks (6's _primerBlocks_ plus its
 * moral debt and fidelity lines) and the open decisions, oldest first.
 * Each line is copied as the primer has it; nothing is reworded.
 *
 * @param {Object[]} primerBlocks
 * @param {{id: string, owner: string, decision: string}[]} decisions
 * @param {string[]} words  the three check words
 * @param {string} stampTime "yyyy-MM-dd HH:mm"
 * @returns {Object[]}
 */
function geminiBriefBlocks_(primerBlocks, decisions, words, stampTime, lastSession) {
  const text = (b) => String((b && b.text) || '');
  // The blocks under a heading, up to the next heading.
  const after = (heading) => {
    const i = primerBlocks.findIndex((b) => b.kind === 'h2' && text(b).indexOf(heading) === 0);
    if (i < 0) return [];
    const rest = primerBlocks.slice(i + 1);
    const j = rest.findIndex((b) => b.kind === 'h2');
    return j < 0 ? rest : rest.slice(0, j);
  };
  const find = (re) => primerBlocks.find((b) => re.test(text(b)));
  const vectorHeading = primerBlocks.find((b) => b.kind === 'h2' && /^Vector State/.test(text(b)));
  const quality = after('Data Quality').find((b) => /Status:/.test(text(b)));
  const engine = find(/^Engine mode:/);

  const out = [{ kind: 'p', text: 'Check word (start): ' + words[0] }];
  out.push({ kind: 'p', text: 'What start reports, copied from KOS_LATEST_PRIMER and KOS_OPEN_DECISIONS. Quote these lines as written.' });
  out.push({ kind: 'h2', text: '90-Day Vision' });
  after('90-Day Vision').forEach((b) => out.push({ kind: 'p', text: text(b) }));
  const onboarding = find(/^Onboarding( Day|:)/);
  if (onboarding) out.push({ kind: 'p', text: text(onboarding) });
  const debt = find(/^Moral debt:/);
  out.push({ kind: 'p', text: debt ? text(debt) : 'Moral debt: unknown (not in the primer).' });
  const streak = find(/^Relational streak:/);
  if (streak) out.push({ kind: 'p', text: text(streak) });
  out.push({ kind: 'h2', text: vectorHeading ? text(vectorHeading) : 'Vector State (unknown)' });
  after('Vector State').forEach((b) => out.push({ kind: b.kind === 'li' ? 'li' : 'p', text: text(b) }));
  out.push({ kind: 'p', text: quality ? text(quality) : 'Data Quality Status: unknown (not in the primer).' });
  out.push({ kind: 'p', text: engine ? text(engine) : 'Engine mode: unknown (not in the primer).' });
  out.push({ kind: 'p', text: 'Check word (middle): ' + words[1] });
  out.push({ kind: 'h2', text: 'Open decisions: ' + decisions.length + ' (the first ' + Math.min(GB_TOP_DECISIONS, decisions.length) + ', oldest first)' });
  if (!decisions.length) out.push({ kind: 'p', text: 'None open.' });
  decisions.slice(0, GB_TOP_DECISIONS).forEach((d) => out.push({ kind: 'li', text: d.id + ' [' + d.owner + ']: ' + d.decision }));
  if (lastSession && lastSession.date) {
    out.push({ kind: 'h2', text: 'Last session: ' + lastSession.date + ' — ' + lastSession.title +
      (lastSession.harness ? ' (' + lastSession.harness + ')' : '') });
    if (!lastSession.steps.length) out.push({ kind: 'p', text: 'Next steps: none listed.' });
    lastSession.steps.forEach((st) => out.push({ kind: 'li', text: st }));
  } else {
    out.push({ kind: 'h2', text: 'Last session: none ingested yet' });
  }
  out.push({ kind: 'p', text: 'Not in this brief, each in its own doc: last night and CAS (KOS_CAS_SIGNAL), students and families (KOS_FAMILY_SIGNAL), Claude Code\'s reply (KOS_CODE_REPLY).' });
  out.push({ kind: 'p', text: 'Check word (end): ' + words[2] });
  out.push({ kind: 'p', text: 'END ' + GB_DOC_NAME + ' — generated ' + stampTime });
  return geminiBriefFit_(out);
}

/** Over GB_MAX_CHARS, each decision is cut to GB_DECISION_CHARS. */
function geminiBriefFit_(blocks) {
  const size = () => blocks.reduce((n, b) => n + String(b.text).length + 1, 0);
  if (size() <= GB_MAX_CHARS) return blocks;
  blocks.forEach((b) => {
    if (b.kind === 'li' && /^\S+ \[[^\]]*\]: /.test(b.text) && b.text.length > GB_DECISION_CHARS) {
      b.text = b.text.slice(0, GB_DECISION_CHARS - 1) + '…';
    }
  });
  if (size() > GB_MAX_CHARS) console.warn('[' + GB_DOC_NAME + '] ' + size() + ' characters, over ' + GB_MAX_CHARS);
  return blocks;
}

/**
 * Writes KOS_GEMINI_BRIEF into `folder` (a stable doc, 6's _writeStableDoc_).
 * @returns {string} the doc's ID
 */
function writeGeminiBrief_(folder, now, primerBlocks) {
  const props = PropertiesService.getScriptProperties();
  const tz = Session.getScriptTimeZone();
  const dateStr = Utilities.formatDate(now, tz, 'yyyy-MM-dd');
  const ss = _getSystemAsset(CFG.INDEX_NAME, 'INDEX_ID', false);
  let last = null;
  try { last = JSON.parse(props.getProperty(GB_LAST_SESSION_PROP) || 'null'); } catch (e) { last = null; }
  const blocks = geminiBriefBlocks_(primerBlocks, _bdOpenDecisions_(ss), geminiCheckWords_(props, dateStr),
    Utilities.formatDate(now, tz, 'yyyy-MM-dd HH:mm'), last);
  return _writeStableDoc_(folder, CFG.PROP.GEMINI_BRIEF_DOC_ID, GB_DOC_NAME, 'GEMINI BRIEF — ' + dateStr,
    _briefingStamp_(now, 'generateDailyPrimer'), blocks);
}

/**
 * The Last session block's facts from one session log: its header (the last
 * "KOS SESSION LOG — <date> — <title>" line, as 27's _fsSplit_ reads it),
 * its Source line, and the closeout's Next steps (at most GB_LAST_STEPS,
 * each cut to GB_STEP_CHARS). null for a paste with no closeout.
 * @returns {{date:string, title:string, harness:string, steps:string[]}|null}
 */
function lastSessionFromLog_(rawText) {
  const text = String(rawText || '');
  const p = _fsSplit_(text);
  if (!p.date) return null;
  const re = /^[ \t]*KOS SESSION LOG\s*[—-]/gm;
  let m, at = 0;
  while ((m = re.exec(text)) !== null) at = m.index;
  const log = text.slice(at);
  const src = /^[ \t]*(?:Source|Harness)\s*:\s*(.+)$/im.exec(log);
  const steps = [];
  const from = log.search(/^[ \t]*Next steps\s*:/im);
  if (from >= 0) {
    const lines = log.slice(from).split('\n').slice(1);
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i].trim();
      if (/^[A-Z][A-Za-z ()]*:\s*$/.test(l) || /^\[🧠/.test(l)) break; // the next section
      if (!/^[-•*]\s+/.test(l)) continue;
      const step = l.replace(/^[-•*]\s+/, '');
      if (steps.length < GB_LAST_STEPS) steps.push(step.length > GB_STEP_CHARS ? step.slice(0, GB_STEP_CHARS - 1) + '…' : step);
    }
  }
  return { date: p.date, title: p.title.slice(0, 120), harness: src ? src[1].trim().slice(0, 80) : '', steps: steps };
}

/**
 * Called at ingestion (2, after the fidelity draw): keeps the newest log's
 * Last session facts, so a log ingested late never replaces a newer one.
 * @returns {boolean} whether it was kept
 */
function recordLastSession_(rawText) {
  const s = lastSessionFromLog_(rawText);
  if (!s) return false;
  const props = PropertiesService.getScriptProperties();
  let kept = null;
  try { kept = JSON.parse(props.getProperty(GB_LAST_SESSION_PROP) || 'null'); } catch (e) { kept = null; }
  if (kept && kept.date && kept.date > s.date) return false;
  props.setProperty(GB_LAST_SESSION_PROP, JSON.stringify(s));
  return true;
}
