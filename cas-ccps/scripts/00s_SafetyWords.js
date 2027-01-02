// =============================================================================
// FILE: 00s_SafetyWords.js
// INCLUDE IN: cas-ccps:family-sentinel, cas-ccps:student-dashboard,
//             cas-ccps:central-ledger (each project that looks for them)
// TRIGGERS: none: words and matching only.
//
// PURPOSE: The words that may mean a student is in danger, in English and Spanish, and the matching that finds them.
//
// One list for both checks: the Family Mail Sentinel's on family email (60,
// 60b, 60d) and the check on what students write (96b). The names keep the
// Sentinel's FMS prefix. A counselor approves the list before the check on
// student writing is turned on, and reviews it once a year.
//
// A match means "a person should read this", never a judgment. The list
// misses hints, slang, misspellings and other languages.
//
// DATA BOUNDARY: fixed words. Nothing is read, kept or logged here.
// =============================================================================

// The matchers compare lower-case a-z words. Without folding, an accented
// letter was dropped: "José Peña" read as "jos", "pe", "a", so the redactor
// (60) and its leak check missed "Jose" (or "José") in a message. Every
// comparison folds both sides with _fmsFold_.

// Letters that don't decompose into a base letter and a mark.
const FMS_FOLD_SPECIAL = { "ß": "ss", "ø": "o", "æ": "ae", "œ": "oe", "ł": "l", "đ": "d", "ð": "d", "þ": "th", "ı": "i" };

// Lower case, accents and invisible characters removed: "José Peña" → "jose
// pena", "Øyvind" → "oyvind".
function _fmsFold_(s) {
  return String(s || "").replace(/[\u00AD\u200B-\u200F\u2060\uFEFF]/g, "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[ßøæœłđðþı]/g, function (c) { return FMS_FOLD_SPECIAL[c]; });
}

// ── The safety words ────────────────────────────────────────────────────────
// Checked on the raw text, before redaction and before Gemini. Deliberately
// broad: a false alarm costs the teacher one look at a message; a miss costs
// far more. A parent writes about someone else ("she is cutting herself"),
// so the patterns cover any person and tense.
//
// Family mail and student writing (_fmsSafetyTripwire_): all four lists. Mail
// from a sender the sentinel doesn't recognize (60b's _fmsUnlistedCrisis_): FMS_CRISIS_PATTERNS only,
// which need someone acting or wanting to, so a training notice that says
// "abuse" or "suicide prevention" does not match.
//
// All are stored folded (_fmsFold_) and match whole words in _fmsWordText_:
// lower case, no accents, no digits or punctuation, one space between words,
// "my self" as "myself". An apostrophe in a pattern may be missing from the
// text ("wasn't" finds "wasnt" too).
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
  "wish(?:es|ed)? (?:that )?(?:i|he|she|they) (?:(?:had|was|were) never(?: been)?|(?:hadn't|had not|wasn't|weren't) been) born",
  "better off (?:dead|without (?:me|him|her|them))", "(?:nobody|no one|noone|no-one)(?: would| will|'d) (?:even )?miss (?:me|him|her|them) if",
  "jump(?:s|ed|ing)? off (?:a|the|that|this) (?:bridge|roof|building|overpass|cliff)", "(?:slit|slits|slitting) (?:my|his|her|their|your) (?:own )?(?:wrists?|throat)",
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
// Who does it, when it isn't one of those: "he hurts me", "someone hits her".
const FMS_PERSON_WORD = "(?:he|she|they|he's|she's|they're|he'll|she'll|they'll|he'd|she'd|they'd|someone|somebody|people|kids|boys|girls|" + FMS_FAMILY_WORD + ")";
// Who it is done to: the sender's own family, and "her" unless what follows is
// hers ("hurt her shin" is an injury, "hits her goals" is a good month). It is
// a list of what isn't danger: a word missing from it alerts, not the reverse.
const FMS_KIN = "my (?:little |older |baby |big |younger |step)?(?:son|daughter|child|kid|brother|sister|siblings?|mom|mother|dad)";
const FMS_BODY = "head|hair|hands?|arms?|legs?|knees?|foot|feet|face|elbows?|back|toes?|fingers?|shoulders?|ankles?|nose|wrists?|neck|throat|hips?|ribs?|mouth|eyes?|jaw|stomach|chest|body";
const FMS_HER = "her(?! (?:left |right |other |lower |upper |own |overall |final |whole |big |little )?(?:" + FMS_BODY +
  "|hamstring|thumb|tooth|teeth|tongue|lip|chin|ear|shins?|calf|calves|heels?|collarbone|tailbone|pinky|pinkie|acl|mcl|meniscus|ligament|tendon|achilles|groin|quad|thigh|spine|muscle|voice" +
  "|gpa|average|chances|odds|grades?|scores?|feelings|pride|ego|confidence|reputation|eligibility|transcript|attendance|goals?|targets?|marks?|stride|deadlines?|quota|record|pr|best(?! friend)|time(?! (?:and|after)))\\b)";
// Part of someone, hurt by someone else. She, in "she hurt her arm", may mean
// her own; "coach, I hit my head" is not the coach.
const FMS_BODY_PART = "(?:own |left |right |upper |lower )?(?:" + FMS_BODY + ")\\b";
const FMS_MAN = "dad|daddy|father|stepdad|stepfather|boyfriend|husband|ex|uncle|grandfather|grandpa";
const FMS_ONE_BETWEEN = " (?:(?!(?:i|i've|we|it|she|she's|he|that|and|the|said|says|knows|thinks|accidentally) )[a-z'-]+ )?";
const FMS_LAYS_HANDS = "(?:hit|hits|hitting|slapped|slaps|punched|punches|kicked|kicks|grabbed(?! my hand)|grabs(?! my hand)|twisted|burned)";
// "Beats me at chess", "beat her to the bus": not "beat me to death", "beats me at home".
const FMS_NOT_A_GAME = "(?! (?:up|to (?:it|the (?:punch|door|bus|car|front|finish|line|answer|top|spot|seat|office|ball|store))|by (?:a|an|one|two|three|\\w+ (?:points?|seconds?|minutes?))|for (?:the (?:win|title|lead|spot|championship)|first|second|mvp)" +
  "|(?:at|in|on) (?:(?:a|the|his|her|my|our|this|that|every|any|all|most|both|video|board|card) ){0,2}(?:chess|checkers|uno|cards|connect|basketball|football|soccer|tennis|pool|golf|bowling|track|swimming|wrestling|volleyball|baseball|softball|lacrosse|madden|fortnite|mario|smash|fifa|nba|minecraft|roblox|kahoot|trivia|math|spelling|sports?|games?|race|races|match|meet|tournament|finals?|election|debate|contest|competition|quiz|test|exam|leaderboard|points|everything))\\b)";
const FMS_SAFETY_PATTERNS = [
  // Someone hurting them.
  FMS_PERSON_WORD + " (?:[a-z'-]+ ){0,3}(?:hurt|hurts|hurting) (?:me|us|him|them|" + FMS_KIN + "|" + FMS_HER + ")",
  "(?:he|he's|" + FMS_MAN + ")" + FMS_ONE_BETWEEN + "(?:hurt|hurts|hurting|" + FMS_LAYS_HANDS + ") her " + FMS_BODY_PART,
  "(?:he|he's|she|she's|" + FMS_MAN + "|mom|mommy|mother|stepmom|stepmother|aunt|girlfriend)" + FMS_ONE_BETWEEN + FMS_LAYS_HANDS + " my " + FMS_BODY_PART,
  FMS_PERSON_WORD + " (?:[a-z'-]+ ){0,2}(?:hits|hitting|slaps|slapping|punches|punching|chokes|choking) (?:me|" + FMS_KIN + "|" + FMS_HER + ")(?! up )",
  FMS_PERSON_WORD + " (?:[a-z'-]+ ){0,2}(?:beats|beating) (?:me|" + FMS_KIN + "|" + FMS_HER + ")" + FMS_NOT_A_GAME,
  "(?:said|says|saying|swore|swears|texted|told|tells|warned)(?: (?:me|him|her|them|us|my [a-z]+))?(?: that)? " + FMS_PERSON_WORD + " (?:[a-z'-]+ ){0,3}(?:(?:kill|hurt|stab|jump|shoot(?= [a-z]+ (?!(?:a|an|the|your|some|over)\\b))) (?:me|us|him|them|" + FMS_KIN + "|" + FMS_HER + ")|beat (?:me|" + FMS_KIN + "|" + FMS_HER + ")" + FMS_NOT_A_GAME + ")(?! if (?:i|he|she|they) fail\\b)",
  "(?:going to|gonna|trying to|tried to|want to|wants to) jump (?:me|him|her|them)(?! (?:in|to|ahead)\\b)",
  "(?:hit|hits|slap|slaps|slapped|slapping|punch|punches|punched|punching|chokes?|choked|choking|strangled|strangling|beating) me(?! (?:up|to)\\b)",
  "(?:kick|kicks|kicked|kicking) me(?! (?:out|off|from)\\b)", "beat(?:s|ing|en)? (?:me|him|her|them|us) up", "beat me" + FMS_NOT_A_GAME,
  FMS_FAMILY_WORD + " (?:[a-z'-]+ ){0,2}(?:hit|hits|hitting|beat|beats|beating|slapped|slaps|punched|punches|choked|chokes|grabbed|threatened) (?:me|us|him|them|" + FMS_KIN + "|her(?! (?:head|hand|arm|leg|knee|foot|face|elbow|back|toe|finger|shoulder|ankle|nose|goals?|targets?|stride|deadlines?)\\b))",
  "abus(?:er|ers|es|ing|ive)", "molest(?:ed|s|ing|er)?", "rap(?:e|ed|es|ing|ist)", "sexual(?:ly)? (?:assault|assaulted|harassed|harassment)", "assault(?:ed|ing)",
  "touch(?:ed|es|ing) (?:me|him|her|them)", "touch(?:ed|es|ing)? (?:[a-z'-]+ ){1,3}inappropriately", "grop(?:ed|es|ing)",
  "nudes", "naked (?:pictures?|photos?|pics?|videos?)", "sextort(?:ed|ion|ing)", "(?:got|get|getting|was|were|being) jumped",
  "threaten(?:s|ing)? (?:me|him|her|them|us|my (?:son|daughter|child|kid)|to (?:kill|hurt|harm|hit|beat|shoot|run))", "bull(?:y|ies)", "harass(?:es|ing|ment)",
  // Hurting themselves, by a sign rather than the act.
  "(?:he|she) cuts(?! (?:class|classes|school|practice|gym|lunch|hair|it|back|down|corners|out|the|a|an|off|in(?! (?:secret|private|her|his))|into|to(?! (?:cope|feel|deal))|through|up|across|his|her|my|our|their|(?:me|him|them|us|people|everyone) off|costs?|prices?|expenses|spending|jobs|calories|carbs|sugar|weight|coupons?|vegetables|veggies|fruit|food|meat|wood|metal|glass|paper|fabric|cardboard|vinyl|grass|lawns?|yards|trees|videos?|clips|and (?:pastes?|glues?|sews?|styles?|splits?|edits?))\\b)",
  "(?:he|she) cuts (?:his|her) (?:own )?(?:arms?|wrists?|legs?|thighs?|skin|stomach)",
  "(?:want|wants|wanted|wanting|ready|going) to end it(?! (?:there|here|with|on|at|by|in|like|early|off|strong|well|now|because|so|before|after|when)\\b)", "(?:want|wants|wanted|wish|wishes) (?:to|i could|he could|she could) (?:just )?disappear",
  "(?:not|never|don't|doesn't|didn't) (?:really |even )?(?:want|wants|wanted|wanna) (?:to )?be here(?! (?:at|in|on|for|today|tomorrow|by|when|during|until|early|late)\\b)", "wish(?:es|ed)? (?:that )?(?:i|he|she|they) (?:wasn't|weren't|was not|were not) here(?! (?:at|in|on|for|today|when|during)\\b)",
  "goodbye (?:letter|note)",
  "self[ -](?:harm(?:s|ed|ing|er)?|injur(?:y|ies|ing|ed)|mutilat(?:e|es|ed|ing|ion))", "cut marks", "cuts (?:on|all over|up and down) (?:my|his|her|their) (?:arms?|wrists?|legs?|thighs?|stomach)",
  "(?:been|started|keeps|kept|is|was) cutting(?! (?:class|classes|school|it|back|down|corners|out|the|off|into)\\b)",
  // Home is not safe, or they are not there.
  "(?:don't|dont|doesn't|doesnt|didn't|didnt|not|never) (?:feel|feels|felt) (?:[a-z'-]+ )?safe", "(?:isn't|isnt|aren't|arent|wasn't|wasnt) safe", "unsafe (?:at|in) (?:the |our |my |his |her |their )?(?:home|house|school|class)", "feel(?:s|ing)? (?:[a-z'-]+ )?unsafe",
  "(?:afraid|scared|terrified) (?:to (?:go|come|be) (?:at |back )?home|of (?:my|his|her|their) " + FMS_FAMILY_WORD + ")", "(?:afraid|scared|fear|fears) for (?:my|his|her|their|our) (?:life|safety)",
  "(?:hasn't|hasnt|has not|haven't|havent|have not|didn't|didnt|did not|never) (?:come|came|returned|return) (?:back )?home", "went missing", "run(?:s|ning)? away", "kicked (?:me|him|her|them|us) out of (?:the|my|his|her|our|their) (?:house|home)",
  "(?:a|the|his|her|my|their) (?:knife|handgun|pistol)",
  // Spanish.
  "(?:me|le|lo|la|nos|les) (?:golpea|golpean|golpeo|golpearon|golpeaba|pego|pegan|pegaron|pegaba|maltrata|maltratan|maltrato|acosa|acosan)", "(?:me|le|lo|nos) amenaz(?:a|an|o|aron)", "la amenazaron",
  "(?:me|nos|le|lo|la|les) (?:lastima|lastiman|lastimo|lastimaron|lastimaba|hace dano|hacen dano|hacia dano|hizo dano|hicieron dano)(?! (?:el|la|los|las|un|una|jugando|en)\\b)", "no (?:quiere|quiero|queria) estar aqui(?! (?:en|hoy|por|para)\\b)",
  "(?:me|lo|la) viol(?:o|aron)", "violad[oa]", "abus(?:o|a|aron|aba|aban|ando) (?:sexual|de (?:el|ella|mi|mi hij[oa]))",
  "(?:tiene|tengo) miedo de (?:ir|volver|estar|llegar|regresar) (?:a|en) (?:la )?(?:casa|escuela)", "no (?:se siente|me siento) segur[oa] en", "no (?:ha )?(?:vuelto|volvio|regresado|regreso|llego) a (?:la )?casa", "autolesion(?:es|a|arse|arme|andose)", "una navaja", "arma de fuego",
];

// Text as the word checks read it: folded, any apostrophe straight, quotes
// and dashes at a word's edges dropped (‘suicide’ → suicide), one space
// between words and at both ends. "Her self" is "herself", but not in "her
// self esteem". U+FFFD, what a badly decoded character arrives as, is an
// apostrophe only where one belongs ("don\uFFFDt"), else a space.
function _fmsWordText_(text) {
  return (" " + _fmsFold_(text).replace(/[\u2018\u2019\u201B\u02BC\u2032\uFF07`\u00B4]/g, "'")
    .replace(/([a-z])\uFFFD(?=(?:s|t|d|m|ll|re|ve)(?![a-z]))/g, "$1'").replace(/[^a-z'-]+/g, " ")
    .split(" ").map(function (w) { return w.replace(/^['-]+|['-]+$/g, ""); }).join(" ") + " ").replace(/ {2,}/g, " ")
    .replace(/ (my|him|her|his|their|them)[ -](self|selves)(?= (?!esteem|confiden|image|worth|respect|control|express|care |discipline|aware|defen[cs]e|relian|portrait|doubt|interest|harm|injur|mutilat|paced|made|taught))/g, " $1$2");
}

function _fmsMatches_(text, patterns) {
  return new RegExp(" (?:" + patterns.join("|").replace(/'(?=[a-z])/g, "'?") + ") ").test(_fmsWordText_(text));
}

function _fmsSafetyTripwire_(text) {
  return _fmsHasAny_(text, FMS_SAFETY_TERMS.concat(FMS_SAFETY_TERMS_ES)) ||
    _fmsMatches_(text, FMS_CRISIS_PATTERNS.concat(FMS_SAFETY_PATTERNS));
}

// Whole words or phrases only: "gun" must not match "begun".
function _fmsHasAny_(text, terms) {
  const t = _fmsWordText_(text);
  for (let i = 0; i < terms.length; i++) if (t.indexOf(" " + terms[i] + " ") !== -1) return true;
  return false;
}
