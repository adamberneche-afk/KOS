// =============================================================================
// FILE: 60b_FamilyMailFold.js
// BOUND TO: Family Mail Sentinel (cas-ccps:family-sentinel)
// TRIGGERS: none.
//
// PURPOSE: The sentinel's helpers: accent folding, the safety words in English and Spanish, who counts as a student sender, and the contacts the teacher logged.
//
// 60's matchers compare lower-case a-z words. Without folding, an accented
// letter was dropped: "José Peña" read as "jos", "pe", "a", so the redactor
// and the leak check missed "Jose" (or "José") in a message, and "Inés" or
// "Noé" left only short words that are never redacted. Every comparison in
// 60 folds both sides with _fmsFold_: the roster's names, the sender's, the
// message's words, the keyword lists.
//
// DATA: the terms are fixed words; _fmsContactsLogged_ reads the Ledger's
// FamilyContactLog and keeps only a hash of each student's account and a time.
// =============================================================================

// Letters that don't decompose into a base letter and a mark.
const FMS_FOLD_SPECIAL = { "ß": "ss", "ø": "o", "æ": "ae", "œ": "oe", "ł": "l", "đ": "d", "ð": "d", "þ": "th", "ı": "i" };

// Lower case, accents removed: "José Peña" → "jose pena", "Øyvind" → "oyvind".
function _fmsFold_(s) {
  return String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[ßøæœłđðþı]/g, function (c) { return FMS_FOLD_SPECIAL[c]; });
}

// ── The safety words ────────────────────────────────────────────────────────
// Checked on the raw text, before redaction and before Gemini. Deliberately
// broad: a false alarm costs the teacher one look at a message; a miss costs
// far more. A parent writes about someone else ("she is cutting herself"),
// so the patterns cover any person and tense.
//
// Family mail (_fmsSafetyTripwire_): all four lists. Mail from a sender the
// sentinel doesn't recognize (_fmsUnlistedCrisis_): FMS_CRISIS_PATTERNS only,
// which need someone acting or wanting to, so a training notice that says
// "abuse" or "suicide prevention" does not match.
//
// All are stored folded (_fmsFold_) and match whole words in _fmsWordText_:
// lower case, no accents, no digits or punctuation, one space between words.
const FMS_SAFETY_TERMS = [
  "suicide", "suicidal", "kill myself", "killing myself", "end my life",
  "want to die", "self harm", "self-harm", "cutting myself", "hurt myself",
  "hurting myself", "abuse", "abused", "hits me", "hitting me", "unsafe at home",
  "not safe", "threatened", "threatening me", "threatening to", "weapon",
  "a gun", "bring a knife", "bullied", "bullying", "harass", "harassed",
  "overdose", "runaway", "ran away",
];
// Not "threat" on its own: "threat of new entrants" is coursework here.
const FMS_SAFETY_TERMS_ES = [
  "suicidio", "suicida", "suicidarme", "matarme", "quiero morir", "me quiero morir",
  "quitarme la vida", "hacerme dano", "danarme", "autolesion", "cortarme",
  "abuso", "abusado", "abusada", "abusan de", "me pega", "le pega", "nos pega",
  "no esta seguro", "no esta segura", "no estoy seguro", "no estoy segura",
  "amenazado", "amenazada", "lo amenazan", "la amenazan", "un arma", "una pistola",
  "un cuchillo", "acoso", "acosado", "acosada", "lo molestan", "la molestan",
  "sobredosis", "se escapo", "huyo de casa",
];
const FMS_CRISIS_PATTERNS = [
  // Hurting or killing themselves.
  "(?:kill|harm|hurt|cut|hang|shoot|stab|burn|choke|starve|poison|drown|unaliv)(?:e|s|es|ed|ing|ting|ning|bed|bing)? (?:to )?(?:myself|himself|herself|themself|themselves|theirself|theirselves|hisself)",
  "(?:shot|hung|starving|choking|danger to|risk to|harm to) (?:myself|himself|herself|themself|themselves)",
  "(?:end|ends|ending|ended|take|takes|taking|took|taken) (?:my|his|her|their) (?:own )?(?:life|lives)(?! seriously)",
  "(?:want|wants|wanted|wanting|ready|try|tries|tried|trying|hope|hopes|hoping) to (?:die(?! (?:my|his|her|their) hair)|be dead)", "wanna die", "feel(?:s|ing)? like dying",
  "wish(?:es|ed)? (?:that )?(?:i|he|she|they) (?:was|were|wasn't|weren't) (?:dead|never born|alive|not alive)",
  "better off (?:dead|without (?:me|him|her|them))",
  "(?:not|never|no longer|don't|dont|doesn't|doesnt|didn't|didnt) (?:really |even )?(?:want|wants|wanted|wanna) (?:to )?(?:live(?! (?:in|with|at|near|on|there|here)\\b)|live in this world|be alive|exist|be here anymore|be in this world|wake up(?! (?:in the|early|for|at|on)\\b))",
  "no reason to live", "nothing to live for", "no point in living", "tired of (?:living|being alive)", "end(?:ing)? it all",
  "(?:can't|cant|cannot) go on (?:anymore|any longer|living|like this)",
  "(?:am|is|are|was|were|been|being|feel|feels|feeling|felt|i'm|im|he's|hes|she's|shes|they're|theyre) (?:[a-z'-]+ )?suicidal",
  "(?:has|had|have|having|expressed|expressing|shared|reported|disclosed|voiced) (?:[a-z'-]+ )?suicidal (?:thoughts|ideations?|feelings)",
  "suicide (?:note|letter|plan|attempt)", "(?:attempt|commit|contemplat|consider)(?:s|e|es|ed|ted|ing|ting)? suicide",
  "(?:think|thinks|thinking|thoughts|thought|talk|talks|talking|talked|joked|joking|wrote|writes|writing|spoke) (?:about|of) (?:suicide|dying|killing)",
  "(?:want to|wanna|gonna|going to|might|about to|i'll|just) kms", "kys",
  // Too many pills.
  "(?:took|taken|swallowed) (?:[a-z'-]+ ){0,2}(?:too many|bunch of|lot of|lots of|handful of|bottle of|all) (?:[a-z'-]+ ){0,3}(?:pills?|tylenol|advil|ibuprofen|medications?|medicines?|meds|tablets)",
  "(?:took|taken|swallowed) pills", "overdos(?:ed|es|ing)",
  // Hurting others.
  "(?:kill|shoot|stab|hurt|attack)(?:ing)? (?:everyone|everybody|someone|somebody|people|(?:other |the |some )?(?:students|kids|teachers?|classmates))",
  "shoot(?:ing)? up (?:the|this|our|my|his|her|a) (?:school|class|classroom|building)",
  "(?:bring|bringing|brought|has|have|had|got|pulled) (?:a|the|his|her|my|their) (?:gun|handgun|pistol|knife|weapon) (?:to|at|in|into|on) (?:the |this |our |my )?(?:school|class|bus|building|campus)",
  // Spanish.
  "(?:matar|suicidar|ahorcar|lastimar)(?:se|me)", "se suicido", "pensamientos suicidas", "intento de suicidio",
  "(?:se|me) (?:quiere|quiero|queria|quisiera|va a|voy a|iba a|intento) (?:matar|morir|suicidar|lastimar|hacer dano|cortar(?! (?:el|la) (?:pelo|cabello|barba)))",
  "(?:quiere|quiero|queria|quisiera|desea|deseo) (?:morir(?:se|me)?|estar muert[oa])",
  "quitar(?:se|me)? la vida", "se quito la vida", "(?:acabar|terminar) con (?:su|mi) vida",
  "no (?:quiere|quiero|queria) (?:seguir viviendo|estar viv[oa]|vivir(?! (?:en|con|aqui|alli|alla)\\b))", "ganas de (?:morir|morirse)", "no (?:tiene|tengo) ganas de vivir",
  "hacer(?:se|me) dano", "se (?:hace|esta haciendo) dano", "se (?:lastima|esta lastimando)",
  "se (?:corta|corto|ha cortado|esta cortando) (?:los|las|el|la) (?:brazos?|munecas?|venas|piel|piernas?|muslos?)",
  "(?:tomo|tomado|trago) (?:[a-z]+ )?(?:muchas|demasiadas|todas las|un monton de|un frasco de) (?:[a-z]+ )?(?:pastillas|pildoras|medicinas)",
  "matar a (?:todos|alguien|sus companeros)",
];
const FMS_FAMILY_WORD = "(?:dad|daddy|father|stepdad|stepfather|mom|mommy|mother|stepmom|stepmother|boyfriend|girlfriend|husband|ex|uncle|aunt|brother|sister|stepbrother|grandfather|grandpa|cousin|coach|teacher|guardian|parents?)";
const FMS_SAFETY_PATTERNS = [
  // Someone hurting them.
  "(?:hit|hits|slap|slaps|slapped|slapping|punch|punches|punched|punching|chokes?|choked|choking|strangled|strangling|beating) me(?! (?:up|to)\\b)",
  "(?:kick|kicks|kicked|kicking) me(?! (?:out|off|from)\\b)", "beat(?:s|ing|en)? (?:me|him|her|them|us) up", "beat me(?! (?:to|at|in|by|on)\\b)",
  FMS_FAMILY_WORD + " (?:[a-z'-]+ ){0,2}(?:hit|hits|hitting|beat|beats|beating|slapped|slaps|punched|punches|choked|chokes|grabbed|threatened) (?:me|us|him|them|my (?:son|daughter|child|kid)|her(?! (?:head|hand|arm|leg|knee|foot|face|elbow|back|toe|finger|shoulder|ankle|nose)\\b))",
  FMS_FAMILY_WORD + " (?:[a-z'-]+ ){0,2}(?:hurt|hurts|hurting) (?:me|us|my (?:son|daughter|child|kid))",
  "abus(?:er|ers|es|ing|ive)", "molest(?:ed|s|ing|er)?", "rap(?:e|ed|es|ing|ist)", "sexual(?:ly)? (?:assault|assaulted|harassed|harassment)", "assault(?:ed|ing)",
  "touch(?:ed|es|ing) (?:me|him|her|them)", "touch(?:ed|es|ing)? (?:[a-z'-]+ ){1,3}inappropriately", "grop(?:ed|es|ing)",
  "nudes", "naked (?:pictures?|photos?|pics?|videos?)", "sextort(?:ed|ion|ing)", "(?:got|get|getting|was|were|being) jumped",
  "threaten(?:s|ing)? (?:me|him|her|them|us|my (?:son|daughter|child|kid)|to (?:kill|hurt|harm|hit|beat|shoot|run))", "bull(?:y|ies)", "harass(?:es|ing|ment)",
  // Hurting themselves, by a sign rather than the act.
  "self[ -](?:harm(?:s|ed|ing|er)?|injur(?:y|ies|ing|ed)|mutilat(?:e|es|ed|ing|ion))", "cut marks", "cuts (?:on|all over|up and down) (?:my|his|her|their) (?:arms?|wrists?|legs?|thighs?|stomach)",
  "(?:been|started|keeps|kept|is|was) cutting(?! (?:class|classes|school|it|back|down|corners|out|the|off|into)\\b)",
  // Home is not safe, or they are not there.
  "(?:don't|dont|doesn't|doesnt|didn't|didnt|not|never) (?:feel|feels|felt) (?:[a-z'-]+ )?safe", "(?:isn't|isnt|aren't|arent|wasn't|wasnt) safe", "unsafe (?:at|in) (?:the |our |my |his |her |their )?(?:home|house|school|class)", "feel(?:s|ing)? (?:[a-z'-]+ )?unsafe",
  "(?:afraid|scared|terrified) (?:to (?:go|come|be) (?:at |back )?home|of (?:my|his|her|their) " + FMS_FAMILY_WORD + ")", "(?:afraid|scared|fear|fears) for (?:my|his|her|their|our) (?:life|safety)",
  "(?:hasn't|hasnt|has not|haven't|havent|have not|didn't|didnt|did not|never) (?:come|came|returned|return) (?:back )?home", "went missing", "run(?:s|ning)? away", "kicked (?:me|him|her|them|us) out of (?:the|my|his|her|our|their) (?:house|home)",
  "(?:a|the|his|her|my|their) (?:knife|handgun|pistol)",
  // Spanish.
  "(?:me|le|lo|la|nos|les) (?:golpea|golpean|golpeo|golpearon|golpeaba|pego|pegan|pegaron|pegaba|maltrata|maltratan|maltrato|acosa|acosan)", "(?:me|le|lo|nos) amenaz(?:a|an|o|aron)", "la amenazaron",
  "(?:me|lo|la) viol(?:o|aron)", "violad[oa]", "abus(?:o|a|aron|aba|aban|ando) (?:sexual|de (?:el|ella|mi|mi hij[oa]))",
  "(?:tiene|tengo) miedo de (?:ir|volver|estar|llegar|regresar) (?:a|en) (?:la )?(?:casa|escuela)", "no (?:se siente|me siento) segur[oa] en", "no (?:ha )?(?:vuelto|volvio|regresado|regreso|llego) a (?:la )?casa", "autolesion(?:es|a|arse|arme|andose)", "una navaja", "arma de fuego",
];

// Text as the word checks read it: folded, curly apostrophes straight, quotes
// at a word's edges dropped (‘suicide’ → suicide), one space between words
// and at both ends.
function _fmsWordText_(text) {
  return (" " + _fmsFold_(text).replace(/[\u2018\u2019\u02BC]/g, "'").replace(/[^a-z'-]+/g, " ")
    .split(" ").map(function (w) { return w.replace(/^'+|'+$/g, ""); }).join(" ") + " ").replace(/ {2,}/g, " ");
}

function _fmsMatches_(text, patterns) {
  return new RegExp(" (?:" + patterns.join("|") + ") ").test(_fmsWordText_(text));
}

function _fmsSafetyTripwire_(text) {
  return _fmsHasAny_(text, FMS_SAFETY_TERMS.concat(FMS_SAFETY_TERMS_ES)) ||
    _fmsMatches_(text, FMS_CRISIS_PATTERNS.concat(FMS_SAFETY_PATTERNS));
}

// A tripped message's log note. FMS_QUOTED_NOTE when every match is in the
// history quoted under a reply ("> " lines, or a "Re:" subject): in a thread
// already alerted, 60d doesn't alert the same words twice. Quoting without
// "> " (Outlook) reads as the sender's own words, so it alerts again.
const FMS_TRIPWIRE_NOTE = "safety tripwire";
const FMS_QUOTED_NOTE = "safety words only in quoted text";
function _fmsTripwireNote_(msg) {
  const own = String(msg.body || "").split("\n").filter(function (l) { return !/^\s*>/.test(l); }).join("\n");
  const subject = /^\s*re\s*:/i.test(msg.subject || "") ? "" : msg.subject;
  return _fmsSafetyTripwire_(subject + "\n" + own) ? FMS_TRIPWIRE_NOTE : FMS_QUOTED_NOTE;
}

// ── Crisis words from a sender the sentinel doesn't recognize ───────────────
// A parent whose address isn't listed and who names no one, or a colleague
// who writes "one of your students". Not family mail by 60's rules, so
// without this it would pass unread. Its row says "unlisted"; the message
// never goes to Gemini. Newsletters and lists (isBulk) are skipped, Canvas's
// notices are not. In a thread already flagged this way, any safety word counts.
const FMS_UNLISTED = "unlisted";
function _fmsUnlistedCrisis_(msg, prior, operator) {
  const from = msg.fromEmail;
  if (!from || from === operator || _fmsIsSystemSender_(from)) return false;
  const text = msg.subject + "\n" + msg.body;
  if (prior) return _fmsSafetyTripwire_(text);
  if (msg.isBulk && !_fmsIsCanvasSender_(from)) return false;
  return _fmsMatches_(text, FMS_CRISIS_PATTERNS);
}

function _fmsUnlistedRow_(msg) {
  const row = _fmsBlankLogRow_();
  row[FMS_LOG.MESSAGE_ID] = msg.id;
  row[FMS_LOG.THREAD_ID] = msg.threadId;
  row[FMS_LOG.RECEIVED_AT] = new Date(msg.receivedAt);
  row[FMS_LOG.SOURCE] = FMS_UNLISTED;
  row[FMS_LOG.FAMILY_KEY] = _fmsFamilyKey_(msg.fromEmail);
  row[FMS_LOG.STATUS] = FMS_STATUS.UNCLASSIFIED;
  row[FMS_LOG.SAFETY] = true;
  row[FMS_LOG.SENSITIVE] = true;
  row[FMS_LOG.NOTE] = _fmsTripwireNote_(msg) + "; sender not recognized, not sent to Gemini";
  return row;
}

function _fmsIsCanvasSender_(from) {
  return _fmsEndsWith_(from, "." + FMS_CANVAS_DOMAIN) || _fmsEndsWith_(from, "@" + FMS_CANVAS_DOMAIN);
}


// Whether mail is from a student: a student account (STUDENT_ID_PATTERN at
// STUDENT_EMAIL_DOMAIN, "1234567@ccpsnet.net"), or the student mail domain
// when one is set (STUDENT_MAIL_DOMAIN). Checked before the staff domain,
// which a student account shares.
function _fmsIsStudentSender_(from) {
  const p = schoolProfile_();
  const f = String(from || "").trim().toLowerCase();
  const at = f.lastIndexOf("@");
  if (at < 1) return false;
  const domain = f.slice(at + 1);
  if (p.studentMailDomain && domain === p.studentMailDomain) return true;
  return domain === p.studentEmailDomain && new RegExp("^(?:" + p.studentIdPattern + ")$").test(f.slice(0, at));
}

// How far back a thread waiting on the teacher stays listed (the operator,
// 2026-11-28): the same 30 days FamilyMailLog keeps. The week's counts
// (repeat contact, replies, filed) stay on FMS_SIGNAL_DAYS.
const FMS_WAITING_DAYS = 30;

// The latest contact the teacher logged with each family, from the Central
// Ledger's FamilyContactLog (the Teacher Dashboard's 83, read by header: 83
// is in another project). { familyKey: loggedAtMs }, keyed like the log's
// FAMILY_KEY (_fmsFamilyKey_ of the student's account). Only the teacher's
// own rows (the sentinel runs as the teacher). {} when there is no tab.
function _fmsContactsLogged_(teacher) {
  const out = {};
  try {
    const cfg = getConfig_();
    const sheet = cfg.ledgerSsId && SpreadsheetApp.openById(cfg.ledgerSsId).getSheetByName("FamilyContactLog");
    if (!sheet || sheet.getLastRow() < 2) return out;
    const head = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(String);
    const si = head.indexOf("StudentEmail"), li = head.indexOf("LoggedAt"), ti = head.indexOf("TeacherEmail");
    if (si === -1 || li === -1 || ti === -1) return out;
    sheet.getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn()).getValues().forEach(function (r) {
      const email = String(r[si] || "").trim().toLowerCase();
      const at = new Date(r[li]).getTime();
      if (!email || isNaN(at) || String(r[ti] || "").trim().toLowerCase() !== teacher) return;
      const k = _fmsFamilyKey_(email);
      if (!(out[k] >= at)) out[k] = at;
    });
  } catch (e) {
    Logger.log("[S60] FamilyContactLog not read: " + e.message);
  }
  return out;
}
