// search.js — ranked exam lookup. Pure functions, no React, no Firebase, so it
// can be unit-tested with `node --test`.
//
// Ranking (higher wins): exam name, then alias (protocol matching wording),
// then orderable (transcription name); then the same three found through a
// body part or shorthand (CONCEPTS); then the same three with a typo. A query
// matches a field when every word typed appears in that one field.
//
// How a typed word is compared with a field word:
//   - Order-style abbreviations and everyday wording mean the same thing, both
//     in what is typed and in the exam's own fields: "abd" = "abdomen",
//     "us" = "ultrasound" = "sono", "ext" = "extremity", "wo" = "without",
//     "con" = "contrast", "mr" = "mri", "lt" = "left" (see SYNONYM_GROUPS).
//   - Plurals match the single word ("knees" finds "knee").
//   - Words of 3+ letters also match the start of a longer word ("extrem"
//     finds "extremity"). Shorter ones ("p", "pe", "ct", "us") must match a
//     whole word, so a stray letter can't hit an unrelated exam or protocol.
//   - Body parts and shorthand find the card wording they belong to: "knee"
//     finds a field with "lower extremity", "head" finds "brain", "ap" finds
//     "abdomen pelvis", "pe" finds "cta chest" (see CONCEPTS).
//   - A card word of 4+ letters that is the start of a longer typed word
//     matches it, ranked like a body part ("elastography" finds "US
//     ELASTOGRAPH", "biophysical" finds "BIOPHYS").
//   - "ct" also finds a CTA card, ranked like a body part, so a CT card with the
//     same words still comes first.
//   - "lower" / "upper" typed with "extremity" also find an extremity card that
//     names no side (US DOP VEIN EXT BIL), as "le" / "ue" do.
//   - One typo is forgiven in words of 5+ letters ("extremty", or a misspelled
//     card word like "IMPEDENCE" found by "impedance"), and one missing
//     letter in 4-letter words ("lowr", "mamo"). Typo matches rank below
//     every correctly spelled match.
//   - A typo in a body part still finds the cards it belongs to ("mri sholder",
//     "ct anckle"), ranked as a typo.
//   - Filler words ("scan", "exam", "study", "test", "imaging", "protocol")
//     and order modifiers ("w", "wo", "wwo", "non con", "contrast", "gad", "iv",
//     "oral", "left", "r", "bilateral") may be left unmatched as long as the
//     other words match. A 4-5 digit code typed with other words ("ct head
//     70450") is ignored.
//   - "nm" / "nuclear" and "pet" may be left unmatched on an exam of that type
//     ("nm hida" finds HEPATOBILIARY SCAN (HIDA), an NM card).
//   - Accents and pasted characters are folded ("ÇT héad", full-width letters,
//     zero-width spaces), so text pasted from Epic or email still matches.
//
// Protocol safety rule: a special protocol (kind 'protocol') is only found when
// the query contains at least one word that belongs to the protocol and NOT to
// its parent exam. That word must be spelled right and match the protocol's
// own wording directly (not by typo or body part), and can't be a filler or
// modifier word. A word that matches the parent in ANY way (abbreviation, body
// part, typo) is the parent's. So "CT lower extremity", "ct ext lower", "CT
// knee", "ct ankle" or "ct lowr extremity" never surface MAKO or another
// protocol, but "MAKO" does. Protocol orderables are never searched. Once a
// distinctive word is there, words that only fit the parent may be left
// unmatched ("ct lumbar mazor" finds CT SPINE MAZOR).
//
// Ties (same score) go to in-scope exams first, then to the exam whose name
// has the fewest words the query didn't match, then by name.

const STOP_WORDS = new Set(['and', 'or', 'of', 'the', 'a', 'an', 'with', 'for']);

// Words that describe the kind of request rather than the exam. They are
// optional: "ct head scan" still finds CT Head.
const FILLER_WORDS = new Set(['scan', 'scans', 'exam', 'exams', 'study', 'studies', 'test', 'imaging', 'procedure', 'protocol']);

// Each group lists spellings that mean the same thing; the first is the
// spelled-out form (used by liveExams.js to show readable wording).
const SYNONYM_GROUPS = [
  ['abdomen', 'abd', 'abdominal', 'abdo'],
  ['ultrasound', 'us', 'sono', 'sonogram', 'sonography', 'ultrasonography'],
  ['extremity', 'ext', 'extremities', 'extrem'],
  ['mammogram', 'mammo', 'mammography', 'mamm'],
  ['xray', 'xr', 'radiograph'],
  ['without', 'wo'],
  ['contrast', 'con', 'cont', 'contr', 'gad', 'gadolinium'],
  ['mri', 'mr'],
  ['left', 'lt', 'l'],
  ['right', 'rt', 'r'],
  ['intravenous', 'iv'],
  ['oral'],
  ['bilateral', 'bilat', 'bil', 'both'],
  ['unilateral', 'uni'],
  ['doppler', 'dop', 'dopp', 'doplr', 'dolpr', 'duplex'],
  ['joint', 'jnt'],
  ['tissue', 'tiss'],
  ['pelvis', 'pelvic', 'pel', 'pelv', 'plv'],
  ['lower', 'low', 'lw', 'lwr'],
  ['upper', 'up', 'upr'],
  ['complete', 'comp', 'compl'],
  ['limited', 'ltd'],
  ['nuclear', 'nm'],
  ['fluoroscopy', 'fl', 'fluoro'],
  ['venous', 'vein', 'veins'],
  ['arterial', 'art', 'artery', 'arteries'],
  ['vascular', 'vasc'],
  ['screening', 'scrn', 'screen'],
  ['diagnostic', 'diag', 'dx'],
  ['pregnancy', 'preg', 'pregnant'],
  ['function', 'funct', 'functional'],
  ['chest', 'thorax'],
  ['kidney', 'renal'],
  ['transvaginal', 'tv', 'transvag', 'endovaginal'],
  ['scrotum', 'scrotal'],
  ['testicle', 'testicular', 'testis', 'testes'],
  ['esophagus', 'esophagram', 'esophagogram'],
  ['gallbladder', 'gb'],
  ['dexa', 'dxa'],
  // Everyday wording with one meaning on these cards.
  ['heart', 'cardiac'],
  ['colonoscopy', 'colonography'],
  ['echogram', 'echocardiogram'],
  ['density', 'densitometry'],
  ['map', 'mapping'],
  ['barium', 'ba'],
  ['lumbar', 'lumbosacral'],
  ['bronchoscopy', 'bronch'],
  ['navigation', 'nav', 'navigational'],
  ['biophysical', 'biophys', 'bpp'],
  ['determination', 'determ'],
];

const CANONICAL = new Map(SYNONYM_GROUPS.flatMap((group) => group.map((w) => [w, group[0]])));
const GROUP_OF = new Map(SYNONYM_GROUPS.map((group) => [group[0], group]));

// The spelled-out form of an abbreviation ("abd" -> "abdomen"), or the word itself.
export const spellOut = (word) => CANONICAL.get(String(word).toLowerCase()) || word;

const LOWER_EXT = [['lower', 'extremity']];
const UPPER_EXT = [['upper', 'extremity']];
// "le" / "leg" also find an extremity card that names no side, as long as it
// isn't the other limb (US DOP VEIN EXT BIL covers legs). A word starting with
// "!" must NOT be in the field.
const LOWER_EXT_ANY = [...LOWER_EXT, ['extremity', '!upper']];
const UPPER_EXT_ANY = [...UPPER_EXT, ['extremity', '!lower']];

// A typed body part or shorthand also finds a field that has ALL the words of
// one of its alternatives (compared by spelled-out form). Used for typed words
// only, and ranked below a direct word match.
const CONCEPTS = new Map([
  ...['knee', 'hip', 'ankle', 'foot', 'feet', 'thigh', 'femur', 'tibia', 'fibula', 'calf', 'toe', 'heel']
    .map((w) => [w, LOWER_EXT]),
  ...['shoulder', 'elbow', 'wrist', 'hand', 'forearm', 'finger', 'humerus', 'thumb']
    .map((w) => [w, UPPER_EXT]),
  // le / lle / rle / ble = (left, right, both) lower extremity; same for ue.
  ...['leg', 'le', 'lle', 'rle', 'ble'].map((w) => [w, LOWER_EXT_ANY]),
  ...['arm', 'ue', 'lue', 'rue', 'bue'].map((w) => [w, UPPER_EXT_ANY]),
  ['head', [['brain']]],
  ['brain', [['head']]],
  ['ap', [['abdomen', 'pelvis']]],
  ['cap', [['chest', 'abdomen', 'pelvis']]],
  ['pe', [['cta', 'chest']]],
  ['dvt', [['venous', 'doppler'], ['venous', 'ultrasound']]],
  ['cac', [['calcium', 'score']]],
  // Right upper quadrant ultrasound is booked as a gallbladder or limited abdomen.
  ['ruq', [['gallbladder'], ['abdomen', 'limited']]],
  ['ldct', [['lung', 'screening']]],
  // Kidney stone / KUB: the CT A/P card says to schedule CT A/P (WO).
  ['kub', [['ct', 'abdomen', 'pelvis', '!chest']]],
  ['stone', [['ct', 'abdomen', 'pelvis', '!chest']]],
  ['sbft', [['small', 'bowel']]],
  ['vcug', [['cystourethrogram', 'voiding']]],
  ['lp', [['lumbar', 'puncture']]],
  ['ges', [['gastric', 'emptying']]],
]);

// Body parts long enough to forgive a typo in ("sholder", "anckle", "knnee").
const TYPO_CONCEPTS = [...CONCEPTS.keys()].filter((w) => w.length >= 4);

// "lower" / "upper" typed together with "extremity" also find an extremity
// card that names no side, the way "le" / "ue" do.
const SIDE_WITH_EXTREMITY = new Map([
  ['lower', LOWER_EXT_ANY],
  ['upper', UPPER_EXT_ANY],
]);

// Multi-word phrases written as one idea, rewritten before splitting into words.
const PHRASES = [
  [/\bw\/o\b/g, ' wo '], // "w/o" (without) is written "WO" on orders
  [/\bwwo\b/g, ' w wo '],
  [/\bnon[\s-]?con(?:trast)?\b/g, ' wo contrast '],
  [/\bh\/n\b/g, ' head neck '],
  [/\bv\/q\b/g, ' vq '],
  [/\bl\/?s[\s-]+spine\b/g, ' lumbar spine '],
  [/\bctpa\b/g, ' cta chest pe '],
  [/\bfmri\b/g, ' functional mri '],
  [/\bbrainlab\b/g, ' brain lab '],
  [/\bsuper[\s-]?dimension\b/g, ' super d '],
  [/\bc\/a\/p\b/g, ' chest abdomen pelvis '],
  [/\ba\/p\b/g, ' abdomen pelvis '],
  [/\bx[\s-]?rays?\b/g, ' xray '],
  [/\bmagnetic resonance( imaging)?\b/g, ' mri '],
  [/\bcomputed tomography\b/g, ' ct '],
  [/\bcat scan\b/g, ' ct '],
  [/\bct[\s-]?angio(gram|graphy)?\b/g, ' cta '],
  [/\bmri?[\s-]?angio(gram|graphy)?\b/g, ' mra '],
  // PET/CT is booked as a PET exam.
  [/\bpet[\s/-]?ct\b/g, ' pet '],
  [/\bcxr\b/g, ' xray chest '],
  [/\blow[\s-]?dose(?:[\s-]?ct)?\b/g, ' ldct '],
  [/\bkidney stones?\b/g, ' stone '],
  [/\bbonescan\b/g, ' bone scan '],
  [/\btvus\b/g, ' transvaginal ultrasound '],
  [/\bpulmonary embol(ism|us|i)\b/g, ' pe '],
  [/\bl[\s-]?spine\b/g, ' lumbar spine '],
  [/\bc[\s-]?spine\b/g, ' cervical spine '],
  [/\bt[\s-]?spine\b/g, ' thoracic spine '],
];

// Accents and pasted characters: "ÇT héad" -> "ct head"; full-width letters and
// ligatures fold to plain ones; zero-width spaces and soft hyphens are dropped.
export const foldText = (text) =>
  String(text || '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[\u00AD\u200B-\u200D\u2060\uFEFF]/g, '')
    .toLowerCase();

export const tokenize = (text) => {
  let s = foldText(text);
  for (const [re, to] of PHRASES) s = s.replace(re, to);
  return s.split(/[^a-z0-9]+/).filter((t) => t && !STOP_WORDS.has(t));
};

// "knees" -> "knee", "ovaries" -> "ovary". Words ending in ss/us/is (pelvis,
// venous) are left alone. Applied the same way to both sides, so it only has
// to be consistent, not perfect English.
const singular = (w) => {
  if (w.length < 4 || !w.endsWith('s') || /(ss|us|is)$/.test(w)) return w;
  if (w.endsWith('ies') && w.length > 4) return `${w.slice(0, -3)}y`;
  return w.slice(0, -1);
};

// The spellings a word stands for: as typed, its plural-free form, and the
// shared spelled-out form of either.
const formsOf = (w) => {
  const one = singular(w);
  return [...new Set([w, one, CANONICAL.get(w) || w, CANONICAL.get(one) || one])];
};

// The single comparable key of a word (used for "same words" exact matches).
const keyOf = (w) => {
  const one = singular(w);
  return CANONICAL.get(w) || CANONICAL.get(one) || one;
};

const prefixMatch = (q, f) => (q.length < 3 ? f === q : f.startsWith(q));

// At most one insert, delete, substitution or swap of neighbouring letters.
const withinOneEdit = (a, b) => {
  if (a === b) return true;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > 1) return false;
  let i = 0;
  while (i < la && i < lb && a[i] === b[i]) i += 1;
  if (la === lb) {
    if (a.slice(i + 1) === b.slice(i + 1)) return true; // substitution
    return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2); // swap
  }
  return la < lb ? a.slice(i) === b.slice(i + 1) : a.slice(i + 1) === b.slice(i);
};

// One typo in a 5+ letter word; a 4-letter word may only miss one letter.
const typoMatch = (q, f) => {
  if (q.length >= 5) return f.length >= 4 && withinOneEdit(q, f);
  if (q.length === 4) return f.length === 5 && withinOneEdit(q, f);
  return false;
};

// A field: its words (each with its spellings), every spelling as one set (for
// CONCEPTS), and per word the spellings a typo is checked against (including
// the rest of its synonym group, so "mamo" finds "MAMMOGRAM" via "mammo").
// Memoized: the same field text is compared on every keystroke.
const fieldCache = new Map();
const fieldInfo = (text) => {
  const key = String(text || '');
  let info = fieldCache.get(key);
  if (!info) {
    if (fieldCache.size > 20000) fieldCache.clear();
    const words = tokenize(key).map(formsOf);
    info = {
      words,
      all: new Set(words.flat()),
      typo: words.map((forms) => [...new Set(forms.flatMap((f) => GROUP_OF.get(f) || [f]))]),
    };
    fieldCache.set(key, info);
  }
  return info;
};

const QUALITY = { exact: 3, concept: 2, typo: 1 };

// A card word of 4+ letters that starts a longer typed word: card "ELASTOGRAPH"
// for "elastography", "BIOPHYS" for "biophysical".
// The card word must be most of the typed word, so a whole short word ("COLON")
// doesn't catch a longer misspelled one ("colonscopy").
const cardWordStarts = (q, f) =>
  f.length >= 4 && q.length > f.length && (q.length - f.length <= 3 || f.length >= q.length * 0.6) && q.startsWith(f);

// The body-part alternatives a typed word stands for (see CONCEPTS), with the
// words typed alongside it as context (`queryKeys`, for "lower extremity").
const conceptsOf = (queryWord, queryKeys) => {
  const own = CONCEPTS.get(singular(queryWord)) || CONCEPTS.get(queryWord);
  const side = queryKeys?.has('extremity') ? SIDE_WITH_EXTREMITY.get(keyOf(queryWord)) : null;
  if (own && side) return [...own, ...side];
  return own || side || null;
};

const hasAll = (info) => (words) =>
  words.every((w) => (w.startsWith('!') ? !info.all.has(w.slice(1)) : info.all.has(w)));

// 'exact' | 'concept' | 'typo' | null for one typed word against one field.
// `queryKeys` holds the key of every word typed (context for some concepts).
const wordInField = (queryWord, info, queryKeys = null) => {
  const qForms = formsOf(queryWord);
  if (info.words.some((forms) => qForms.some((q) => forms.some((f) => prefixMatch(q, f))))) return 'exact';
  if (conceptsOf(queryWord, queryKeys)?.some(hasAll(info))) return 'concept';
  const typed = [queryWord, singular(queryWord)];
  if (info.words.some((forms) => typed.some((q) => forms.some((f) => cardWordStarts(q, f))))) return 'concept';
  // A CT order can be booked as a CTA card; ranked below the CT cards.
  if (keyOf(queryWord) === 'ct' && info.all.has('cta')) return 'concept';
  if (info.typo.some((forms) => forms.some((f) => typed.some((q) => typoMatch(q, f))))) return 'typo';
  // A misspelled body part ("sholder") still finds the cards it belongs to.
  const near = TYPO_CONCEPTS.filter((c) => typed.some((q) => typoMatch(q, c)));
  if (near.some((c) => CONCEPTS.get(c).some(hasAll(info)))) return 'typo';
  return null;
};

// Order modifiers (contrast and side) are also optional, so "ct leg w/o
// contrast" finds CT Lower Extremity by its "ct leg" wording. They still count
// when they do match but never make a protocol distinctive.
const MODIFIER_KEYS = new Set([
  'w', 'without', 'contrast', 'left', 'right', 'bilateral', 'unilateral', 'intravenous', 'oral',
]);

const isFiller = (w) => FILLER_WORDS.has(w) || MODIFIER_KEYS.has(keyOf(w));

// Filler and modifier words only count when something else was typed too.
const requiredWords = (queryWords) => {
  const real = queryWords.filter((q) => !isFiller(q));
  return real.length ? real : queryWords;
};

// The weakest word match for the whole query against one field, or null.
const fieldMatch = (queryWords, fieldText) => {
  const info = fieldInfo(fieldText);
  const queryKeys = new Set(queryWords.map(keyOf));
  let quality = 'exact';
  for (const q of requiredWords(queryWords)) {
    const m = wordInField(q, info, queryKeys);
    if (!m) return null;
    if (QUALITY[m] < QUALITY[quality]) quality = m;
  }
  return quality;
};

// Same words (in any order, ignoring filler), compared by their shared key.
const sameWords = (queryWords, fieldText) => {
  const keys = (words) => words.filter((w) => !isFiller(w)).map(keyOf).sort().join(' ');
  return keys(queryWords) === keys(tokenize(fieldText));
};

// Whole words only: "ct p" does not "start" CT PELVIS.
const startsWithWords = (queryWords, fieldText) => {
  const q = queryWords.map(keyOf);
  const f = tokenize(fieldText).map(keyOf);
  return q.length <= f.length && q.every((w, i) => w === f[i]);
};

const SCORE = {
  nameExact: 100,
  nameStart: 90,
  name: 80,
  aliasExact: 70,
  alias: 60,
  // Found through a body part or shorthand ("ct knee" -> CT EXT LOWER).
  nameConcept: 55,
  aliasConcept: 50,
  orderable: 40,
  orderableConcept: 35,
  // Typo matches always rank below correctly spelled ones; a typo match with
  // every name word matched ("ct pelivs" -> CT PELVIS) leads them.
  nameTypoExact: 32,
  nameTypo: 30,
  aliasTypo: 25,
  orderableTypo: 15,
};

// How many of a field's words (filler, modifiers and words in brackets aside)
// no typed word matches in any way. Fewer means a closer match ("ct neck" is
// closer to CT NECK SOFT TISS than to CT NECK PARATHYROID 4D).
export const extraWordCount = (queryWords, fieldText) => {
  const info = fieldInfo(String(fieldText || '').replace(/\([^()]*\)/g, ' '));
  const queryKeys = new Set(queryWords.map(keyOf));
  const conceptWords = new Set(
    queryWords.flatMap((q) => [
      ...(conceptsOf(q, queryKeys) || []).flat(),
      ...TYPO_CONCEPTS.filter((c) => typoMatch(q, c) || typoMatch(singular(q), c)).flatMap((c) => CONCEPTS.get(c).flat()),
    ]),
  );
  let extra = 0;
  info.words.forEach((forms, i) => {
    if (forms.some((f) => FILLER_WORDS.has(f) || MODIFIER_KEYS.has(f) || conceptWords.has(f))) return;
    const one = { words: [forms], all: new Set(forms), typo: [info.typo[i]] };
    if (!queryWords.some((q) => wordInField(q, one, queryKeys))) extra += 1;
  });
  return extra;
};

const scoreName = (queryWords, name) => {
  const m = fieldMatch(queryWords, name);
  if (!m) return 0;
  if (m === 'typo') return extraWordCount(queryWords, name) === 0 ? SCORE.nameTypoExact : SCORE.nameTypo;
  if (m === 'concept') return SCORE.nameConcept;
  if (sameWords(queryWords, name)) return SCORE.nameExact;
  if (startsWithWords(queryWords, name)) return SCORE.nameStart;
  return SCORE.name;
};

const scoreAlias = (queryWords, alias) => {
  const m = fieldMatch(queryWords, alias);
  if (!m) return 0;
  if (m === 'typo') return SCORE.aliasTypo;
  if (m === 'concept') return SCORE.aliasConcept;
  return sameWords(queryWords, alias) ? SCORE.aliasExact : SCORE.alias;
};

const scoreOrderable = (queryWords, orderable) => {
  const m = fieldMatch(queryWords, orderable);
  if (!m) return 0;
  return { exact: SCORE.orderable, concept: SCORE.orderableConcept, typo: SCORE.orderableTypo }[m];
};

// A query word is distinctive when it matches the protocol's own wording
// directly (spelled right) and nothing of the parent's in any way.
// `alsoUnder` lists other routine exams the protocol can be ordered under
// (CT SPINE MAZOR under each CT SPINE card); their wording is generic too.
const protocolFields = (exam, byId) => {
  const parents = [exam.parentId, ...(exam.alsoUnder || [])].map((id) => byId.get(id)).filter(Boolean);
  return {
    parentFields: parents.flatMap((p) => [p.name, ...(p.aliases || []), ...(p.orderables || [])]).map(fieldInfo),
    ownFields: [exam.name, ...(exam.aliases || [])].map(fieldInfo),
  };
};

const hasDistinctiveWord = (queryWords, exam, byId) => {
  const { parentFields, ownFields } = protocolFields(exam, byId);
  const queryKeys = new Set(queryWords.map(keyOf));
  return queryWords.some(
    (q) =>
      !isFiller(q) &&
      ownFields.some((info) => wordInField(q, info, queryKeys) === 'exact') &&
      !parentFields.some((info) => wordInField(q, info, queryKeys)),
  );
};

// "nm" / "pet" typed for an exam of that type that doesn't say so in its own
// wording ("nm hida" -> HEPATOBILIARY SCAN (HIDA), category NM) may be left out.
const IMPLIED_BY_CATEGORY = { NM: 'nuclear', PET: 'pet' };
const withoutImpliedModality = (queryWords, exam) => {
  const implied = IMPLIED_BY_CATEGORY[exam.category];
  if (!implied || queryWords.length < 2) return queryWords;
  const fields = [exam.name, ...(exam.aliases || []), ...(exam.orderables || [])].map(fieldInfo);
  const kept = queryWords.filter((q) => keyOf(q) !== implied || fields.some((info) => wordInField(q, info)));
  return kept.length ? kept : queryWords;
};

// A CPT-style code typed along with words ("ct head 70450"): the words are
// searched and the code left out. A code alone is kept (it finds nothing, and
// the page says codes aren't searchable).
const CODE_WORD = /^\d{4,5}$/;
const withoutCodes = (words) => {
  const kept = words.filter((w) => !CODE_WORD.test(w) && w !== 'cpt');
  return kept.length ? kept : words;
};

// Words typed in the search box, as compared. A PE study is a CTA, so "ct chest
// pe" also finds CTA CHEST ("ct" alone is a whole word and misses "cta").
export const queryWordsOf = (query) => {
  const words = withoutCodes(tokenize(query));
  return words.includes('pe') ? words.map((w) => (w === 'ct' ? 'cta' : w)) : words;
};

// Two names with the same words, in any order, compared the way search compares
// them ("RECTAL US" and "US RECTAL"; "ANAL ULTRASOUND" and "US ANAL").
export const sameNameWords = (a, b) => {
  const keys = (text) => tokenize(text).filter((w) => !FILLER_WORDS.has(w)).map(keyOf).sort().join(' ');
  const ka = keys(a);
  return !!ka && ka === keys(b);
};

// Best match for one exam, or null. `typo: true` marks a match that needed a
// typo to be forgiven.
export const matchExam = (exam, typedWords, byId) => {
  let queryWords = withoutImpliedModality(typedWords, exam);
  const isProtocol = exam.kind === 'protocol';
  if (isProtocol) {
    if (!hasDistinctiveWord(queryWords, exam, byId)) return null;
    // Words that only fit the routine exam ("lumbar" in "ct lumbar mazor") may
    // be left unmatched on the protocol.
    const { parentFields, ownFields } = protocolFields(exam, byId);
    const queryKeys = new Set(queryWords.map(keyOf));
    const fits = (q, fields) => fields.some((info) => wordInField(q, info, queryKeys));
    queryWords = queryWords.filter((q) => fits(q, ownFields) || !fits(q, parentFields));
  }

  let best = null;
  const consider = (score, matchedOn, matchedText) => {
    if (score > 0 && (!best || score > best.score)) {
      best = { score, matchedOn, matchedText, typo: score <= SCORE.nameTypoExact };
    }
  };

  consider(scoreName(queryWords, exam.name), 'name', exam.name);
  for (const alias of exam.aliases || []) consider(scoreAlias(queryWords, alias), 'alias', alias);
  if (!isProtocol) {
    for (const o of exam.orderables || []) {
      consider(scoreOrderable(queryWords, o), 'orderable', o);
    }
  }
  if (best) best.extra = extraWordCount(queryWords, exam.name);
  return best;
};

export const availabilityAt = (exam, facilityId) =>
  exam.facilities.find((f) => f.facilityId === facilityId) || {
    facilityId,
    availability: 'unknown',
    note: '',
  };

// 'transfer' (the entity schedules it) stays in the list for that facility:
// the supervisor still needs the exam's page to know to transfer the call.
// So does an exam whose card has no facility table: nobody has said it isn't offered.
const isOffered = (exam, facilityId) =>
  !!exam.facilitiesNotSet || ['yes', 'limited', 'transfer'].includes(availabilityAt(exam, facilityId).availability);

// Returns { results, notOfferedAtFacility }.
//   results: [{ exam, score, matchedOn, matchedText, typo }], best first
//   notOfferedAtFacility: matches hidden by the facility filter
export const searchExams = (exams, { query = '', facilityId = '', category = '' } = {}) => {
  const byId = new Map(exams.map((e) => [e.id, e]));
  const queryWords = queryWordsOf(query);

  let matches;
  if (queryWords.length === 0) {
    matches = exams.map((exam) => ({ exam, score: 0, matchedOn: null, matchedText: null, typo: false, extra: 0 }));
  } else {
    matches = [];
    for (const exam of exams) {
      const m = matchExam(exam, queryWords, byId);
      if (m) matches.push({ exam, ...m });
    }
  }

  if (category) matches = matches.filter((m) => m.exam.category === category);

  let notOfferedAtFacility = [];
  if (facilityId) {
    notOfferedAtFacility = matches.filter((m) => !isOffered(m.exam, facilityId));
    matches = matches.filter((m) => isOffered(m.exam, facilityId));
  }

  // Same score: in-scope exams first, then the name with the fewest words the
  // query didn't match, then by name. With no search words the list stays in
  // name order.
  const outOfScope = (m) => (queryWords.length && m.exam.outOfScope ? 1 : 0);
  const byRank = (a, b) =>
    b.score - a.score || a.extra - b.extra || outOfScope(a) - outOfScope(b) || a.exam.name.localeCompare(b.exam.name);
  return {
    results: matches.sort(byRank),
    notOfferedAtFacility: notOfferedAtFacility.sort(byRank),
  };
};

// Special protocols that live under this exam (shown on the parent's page so
// supervisors know a separate set of rules exists).
export const protocolsFor = (exams, examId) =>
  exams.filter((e) => e.kind === 'protocol' && (e.parentId === examId || e.alsoUnder?.includes(examId)));

// Which exam the guidance panel shows. An exam the user picked (from the list,
// or from a parent/protocol link) is looked up by id across ALL exams, so it
// opens even when the current search doesn't include it. Otherwise the top
// result shows.
export const pickSelectedExam = (exams, selectedId, visibleMatches) =>
  exams.find((e) => e.id === selectedId) || visibleMatches[0]?.exam || null;
