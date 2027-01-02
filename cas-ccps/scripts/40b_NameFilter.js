// =============================================================================
// FILE: 40b_NameFilter.js
// BOUND TO: Central Ledger spreadsheet (cas-ccps:central-ledger)
// TRIGGERS: none (37, 37d, 41 and 72 call it as they build what an AI step reads).
//
// PURPOSE: The name filter: takes names, email addresses, phone numbers and student numbers out of a student's own words before an AI step reads them.
//
// GUARDRAIL: name-filter (93b names it; 93 shows it)
// WHY. The division's list of approved AI tools (read 2026-12-28) says no
// name, employee number or student number goes into any generative AI tool.
// CAS puts none in a prompt itself; this takes out the ones a student types.
//
// WHAT IT TAKES OUT, each replaced with a tag that says so ("[name removed]"):
//   - any two parts of one name on the Ledger, side by side, in any class;
//   - the student's own first and last name;
//   - a classmate's, or the teacher's, when it is written with a capital and
//     isn't part of someone else's longer name ("Michael Jordan" stays);
//   - email addresses, phone numbers, and the student numbers on the Ledger.
// A name that is also a word the coursework capitalizes (Price, Will, Chase)
// goes only beside the rest of the name or after words like "my name is", so
// the four Ps survive. It is a filter, not a guarantee.
//
// IF THE NAMES CAN'T BE READ it throws: the caller sends nothing and tries
// again on its next run. AI_NAME_FILTER = "off" (a _CONFIG row or a Script
// Property) turns it and the reading copy (37d) off.
//
// DATA BOUNDARY: reads the Ledger's names in memory for one run. Nothing is
// stored or logged, and the student's own document is never changed.
// =============================================================================

const NF_NAME_TAG = "[name removed]";
const NF_EMAIL_TAG = "[email removed]";
const NF_PHONE_TAG = "[phone number removed]";
const NF_NUMBER_TAG = "[student number removed]";

const NF_EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
// Three groups with a mark between them, so "250 300 1000" in a table stays.
const NF_PHONE_RE = /(?<!\d)(?:\+?1[\s.-]?)?(?:\(\d{3}\)\s?\d{3}[\s.-]?\d{4}|\d{3}-\d{3}-\d{4}|\d{3}\.\d{3}\.\d{4}|\d{3} \d{3}-\d{4})(?!\d)/g;
// A run of digits that isn't money or part of a larger number.
const NF_NUMBER_RE = /(?<![\d$.,])\d{5,}(?!\d|[.,]\d)/g;
const NF_WORD_RE = /[\p{L}\p{M}]+(?:['\u2018\u2019\u02BC][\p{L}\p{M}]+)*/gu;

// Names that are also words this coursework writes with a capital.
const NF_COURSE_WORDS = new Set(("ad ads an april art as august back banks best bill black brand brown can cash chase china coke day do ford fox go gold golden good " +
  "grant gray green guy hall high in is it july june key king law legend light long love low major mark market marketing may money my new no north on page park " +
  "post power price rich sales sharp short smart so south sport spring star street strong summer sun swift target team to us way west white will winter wise wood " +
  "work worth young").split(" "));
// Names that are ordinary words in lower case only ("a jack of all trades").
const NF_LOWER_WORDS = new Set(("ace amber angel ash autumn baker bass bay bell bishop bond brook brooks bush carter case chance charity christian clay cliff cole " +
  "cook cooper cross crystal daisy dawn dean destiny diamond don drew duke early faith field fields fisher forest frank gene genesis glass grace harmony he heart " +
  "heaven hill holiday holly honor hope house hunt hunter ivy jack jade joy justice keys knight lake lane lee liberty lily little mason melody mercy miles miller " +
  "mills miracle moon nation noble norm olive parker parks pat patience pearl penny pepper pierce pope porter prince promise queen ray ring river rivers rob robin " +
  "rock rose royal ruby sage sandy savannah serenity sky small stone storm sue tanner taylor temple treasure trinity true victor victory violet wade walker ward " +
  "weaver woods").split(" "));
// Parts of a surname that are too common to mean a person on their own.
const NF_SMALL_PARTS = new Set("de la del der den van von di da dos das du le el al bin ben san st los las mc mac jr sr ii iii iv".split(" "));
// Words that introduce a name: one of these just before a course word makes it one.
const NF_CUES = new Set("name named am im by partner teammate classmate friend hi hello hey dear".split(" "));
// Words that start a sentence or a heading, so a capital there says nothing
// about whether the next word is part of a longer name.
const NF_PLAIN = new Set(("a about after all also an and as ask asked at because before being block both but by can class coach could date dear did do does each even " +
  "every finally first for from grade group had has have hello her here hey hi his how however i if im in is ive last later let like made make many maybe me " +
  "members miss mr mrs ms mx my name names next no now of ok okay on once one or other our partner partners period plus second she he since so some student " +
  "students teacher team thank thanks that the their then there these they this those to today told tomorrow two us was we well were what when where which " +
  "while who why will with without would written yes yesterday you your").split(" "));

function nameFilterOn_() {
  let v = "";
  try { v = _resolveConfigValues_().values.AI_NAME_FILTER; } catch (e) { v = ""; }
  return String(v === undefined || v === null ? "" : v).trim().toLowerCase() !== "off";
}

// A word as it is compared: folded (00s), its apostrophes gone.
function _nfFold_(word) {
  return _fmsFold_(word).replace(/['\u2018\u2019\u02BC]/g, "");
}

// The parts of a name that can stand for a person: "De La Cruz, Ana" → de, la, cruz, ana.
function _nfParts_(name) {
  return (String(name || "").match(NF_WORD_RE) || []).map(_nfFold_).filter(function (p) { return p.length >= 2; });
}

// The people on the Ledger, read once per run: { pairs: Set of "ana cruz",
// numbers: Set, students: { email: { words: Set, classes: [key] } },
// classes: { key: Set of words } }.
let _nfPeopleRead_ = null;
function _nfPeople_() {
  if (_nfPeopleRead_) return _nfPeopleRead_;
  const cfg = getConfig_();
  const sheet = SpreadsheetApp.openById(cfg.ledgerSsId).getSheetByName(cfg.tabs.ledger);
  if (!sheet) throw new Error("the name filter found no " + cfg.tabs.ledger + " tab to read the names from");
  const out = { pairs: new Set(), numbers: new Set(), students: {}, classes: {} };
  const seen = {};
  const rows = sheet.getLastRow() < 2 ? [] : sheet.getRange(2, 1, sheet.getLastRow() - 1, LEDGER.PERIOD + 1).getValues();
  rows.forEach(function (r) {
    const email = String(r[LEDGER.GOOGLE_ID] || "").trim().toLowerCase();
    const period = String(r[LEDGER.PERIOD] || "").trim();
    const cls = period ? String(r[LEDGER.TEACHER_EMAIL] || "").trim().toLowerCase() + "|" + period : "";
    const key = [email, r[LEDGER.STUDENT_NAME], cls].join("\n");
    if (!email || seen[key]) return; // one row per student, assignment and class
    seen[key] = true;
    const own = _nfParts_(r[LEDGER.STUDENT_NAME]), teacher = _nfParts_(r[LEDGER.TEACHER_NAME]);
    [own, teacher].forEach(function (parts) {
      parts.forEach(function (a) {
        parts.forEach(function (b) {
          if (a !== b && !(NF_SMALL_PARTS.has(a) && NF_SMALL_PARTS.has(b))) out.pairs.add(a + " " + b);
        });
      });
    });
    const s = out.students[email] || (out.students[email] = { words: new Set(), classes: [] });
    const single = function (p) { return !NF_SMALL_PARTS.has(p); };
    own.filter(single).forEach(function (p) { s.words.add(p); });
    if (cls) {
      if (s.classes.indexOf(cls) === -1) s.classes.push(cls);
      const words = out.classes[cls] || (out.classes[cls] = new Set());
      own.concat(teacher).filter(single).forEach(function (p) { words.add(p); });
    }
    const login = email.split("@")[0];
    if (/^\d{5,}$/.test(login)) out.numbers.add(login);
  });
  _nfPeopleRead_ = out;
  return out;
}

// The student's words with names and numbers taken out. `email`: whose words
// they are. Text with none comes back exactly as given.
function withoutNames_(text, email) {
  const raw = String(text === undefined || text === null ? "" : text);
  if (!raw.trim() || !nameFilterOn_()) return raw;
  const people = _nfPeople_();
  const t = raw.replace(NF_EMAIL_RE, NF_EMAIL_TAG).replace(NF_PHONE_RE, NF_PHONE_TAG)
    .replace(NF_NUMBER_RE, function (n) { return people.numbers.has(n) ? NF_NUMBER_TAG : n; });
  return _nfNames_(t, people, people.students[String(email || "").trim().toLowerCase()] || { words: new Set(), classes: [] });
}

function _nfNames_(t, people, me) {
  const toks = [];
  t.replace(NF_WORD_RE, function (w, at) {
    const word = w.replace(/['\u2018\u2019\u02BC][sS]$/, ""); // "Ana's" is Ana
    toks.push({ at: at, end: at + word.length, f: _nfFold_(word), cap: /^\p{Lu}/u.test(word) });
    return w;
  });
  const between = function (i, j) { return t.slice(toks[i].end, toks[j].at); };
  const classmate = function (f) { return me.classes.some(function (c) { return people.classes[c].has(f); }); };
  const hit = toks.map(function () { return false; });

  toks.forEach(function (a, i) {
    // Two parts of one name side by side, an initial between them allowed.
    [1, 2].forEach(function (step) {
      const b = toks[i + step];
      if (!b || (step === 2 && toks[i + 1].f.length !== 1)) return;
      if (!(step === 1 ? /^[ \t,.\u2010-\u2015-]{1,3}$/ : /^[^\n]{1,6}$/).test(between(i, i + step)) || !people.pairs.has(a.f + " " + b.f)) return;
      if ((NF_COURSE_WORDS.has(a.f) || NF_COURSE_WORDS.has(b.f)) && !(a.cap && b.cap)) return;
      for (let k = i; k <= i + step; k++) hit[k] = true;
    });
    const mine = me.words.has(a.f);
    if (!mine && !(a.cap && classmate(a.f))) return;
    if (!a.cap && (NF_COURSE_WORDS.has(a.f) || NF_LOWER_WORDS.has(a.f))) return;
    if (NF_COURSE_WORDS.has(a.f)) { if (_nfIntroduced_(toks, i, between)) hit[i] = true; return; }
    if (mine ? a.cap || a.f.length >= 3 : !_nfInLongerName_(toks, i, between, function (f) { return classmate(f) || me.words.has(f); })) hit[i] = true;
  });

  let out = "", at = 0;
  toks.forEach(function (a, i) {
    if (!hit[i]) return;
    const joins = i > 0 && hit[i - 1] && /^[ \t,.\u2010-\u2015-]{1,3}$/.test(between(i - 1, i));
    if (!joins) out += t.slice(at, a.at) + NF_NAME_TAG;
    at = a.end;
  });
  return out + t.slice(at);
}

// "My name is Will", "by Grace", "my partner Mark".
function _nfIntroduced_(toks, i, between) {
  const prev = toks[i - 1];
  if (!prev || !/^[ \t:,]{1,3}$/.test(between(i - 1, i))) return false;
  return NF_CUES.has(prev.f) || (prev.f === "is" && i > 1 && NF_CUES.has(toks[i - 2].f));
}

// Whether the word beside this one makes it part of someone else's name:
// capitalized, one space away, not a sentence's plain word and not a classmate.
function _nfInLongerName_(toks, i, between, known) {
  return [i - 1, i + 1].some(function (j) {
    const n = toks[j];
    if (!n || !n.cap || n.f.length < 2 || NF_PLAIN.has(n.f) || known(n.f)) return false;
    return between(Math.min(i, j), Math.max(i, j)) === " ";
  });
}
