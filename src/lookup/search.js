// search.js — ranked exam lookup. Pure functions, no React, no Firebase, so it
// can be unit-tested with `node --test`.
//
// Ranking (higher wins): exam name, then alias (protocol matching wording),
// then orderable (transcription name), then the same three with a typo. A
// query matches a field when every word typed appears in that one field.
//
// How two words are compared (wordMatches / wordsMatch):
//   - Order-style abbreviations and everyday wording mean the same thing, both
//     in what is typed and in the exam's own fields: "abd" = "abdomen",
//     "us" = "ultrasound" = "sono", "ext" = "extremity", "wo" = "without",
//     "con" = "contrast", "mr" = "mri", "lt" = "left" (see SYNONYMS).
//   - Plurals match the single word ("knees" finds "knee").
//   - Words of 3+ letters also match the start of a longer word ("extrem"
//     finds "extremity"). Shorter ones ("p", "ct", "us") must match a whole
//     word, so a stray letter can't hit an unrelated exam or protocol.
//   - One typo is forgiven in words of 5+ letters ("extremty"), and one missing
//     letter in 4-letter words ("lowr"). A typo match ranks below every
//     correctly spelled match.
//   - Filler words ("scan", "exam", "study", "test", "imaging") and order
//     modifiers ("w", "wo", "contrast", "left", "rt", "bilateral") may be left
//     unmatched as long as the other words match.
//
// Protocol safety rule: a special protocol (kind 'protocol') is only found when
// the query contains at least one word that belongs to the protocol and NOT to
// its parent exam. That word must be spelled right (no typo match) and can't be
// a filler word; abbreviations count as the parent's word too. So "CT lower
// extremity", "ct ext lower", "CT knee" or "ct lowr extremity" never surface
// MAKO, but "MAKO" does. Protocol orderables are never searched.

const STOP_WORDS = new Set(['and', 'or', 'of', 'the', 'a', 'an', 'with', 'for']);

// Words that describe the kind of request rather than the exam. They are
// optional: "ct head scan" still finds CT Head.
const FILLER_WORDS = new Set(['scan', 'scans', 'exam', 'exams', 'study', 'studies', 'test', 'imaging', 'procedure']);

// Each group lists spellings that mean the same thing; the first is the
// spelled-out form (used by liveExams.js to show readable wording).
const SYNONYM_GROUPS = [
  ['abdomen', 'abd', 'abdominal', 'abdo'],
  ['ultrasound', 'us', 'sono', 'sonogram', 'sonography', 'ultrasonography', 'ultrasounds'],
  ['extremity', 'ext', 'extremities', 'extrem'],
  ['mammogram', 'mammo', 'mammography', 'mammograms', 'mamm'],
  ['xray', 'xr', 'radiograph', 'radiographs', 'xrays'],
  ['without', 'wo'],
  ['contrast', 'con', 'cont', 'contr'],
  ['mri', 'mr'],
  ['left', 'lt'],
  ['right', 'rt'],
  ['bilateral', 'bilat', 'both'],
  ['doppler', 'dop', 'dopp'],
  ['joint', 'jnt'],
  ['tissue', 'tiss'],
  ['pelvis', 'pelvic', 'pel'],
  ['lower', 'lwr'],
  ['upper', 'upr'],
  ['complete', 'comp', 'compl'],
  ['limited', 'ltd'],
  ['nuclear', 'nm'],
  ['fluoroscopy', 'fl', 'fluoro'],
];

const CANONICAL = new Map(SYNONYM_GROUPS.flatMap((group) => group.map((w) => [w, group[0]])));

// The spelled-out form of an abbreviation ("abd" -> "abdomen"), or the word itself.
export const spellOut = (word) => CANONICAL.get(String(word).toLowerCase()) || word;

// Multi-word phrases written as one idea, rewritten before splitting into words.
const PHRASES = [
  [/\bw\/o\b/g, ' wo '], // "w/o" (without) is written "WO" on orders
  [/\bc\/a\/p\b/g, ' chest abdomen pelvis '],
  [/\ba\/p\b/g, ' abdomen pelvis '],
  [/\bx[\s-]?rays?\b/g, ' xray '],
  [/\bmagnetic resonance( imaging)?\b/g, ' mri '],
  [/\bcomputed tomography\b/g, ' ct '],
  [/\bcat scan\b/g, ' ct '],
];

export const tokenize = (text) => {
  let s = String(text || '').toLowerCase();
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

// One typo in a 5+ letter word; a 4-letter word may only be missing a letter.
const typoMatch = (q, f) => {
  if (q.length >= 5) return f.length >= 4 && withinOneEdit(q, f);
  if (q.length === 4) return f.length === 5 && withinOneEdit(q, f);
  return false;
};

// A field's words, each with its spellings. Memoized: the same field text is
// compared on every keystroke.
const fieldCache = new Map();
const fieldForms = (text) => {
  const key = String(text || '');
  let forms = fieldCache.get(key);
  if (!forms) {
    if (fieldCache.size > 20000) fieldCache.clear();
    forms = tokenize(key).map(formsOf);
    fieldCache.set(key, forms);
  }
  return forms;
};

// 'exact' when the query word matches a field word (abbreviations, plurals and
// prefixes included), 'typo' when it only matches with one typo, else null.
const wordsMatch = (queryWord, fieldWordForms) => {
  const qForms = formsOf(queryWord);
  if (qForms.some((q) => fieldWordForms.some((f) => prefixMatch(q, f)))) return 'exact';
  if (fieldWordForms.some((f) => typoMatch(queryWord, f))) return 'typo';
  return null;
};

const wordInField = (queryWord, forms) => {
  let best = null;
  for (const f of forms) {
    const m = wordsMatch(queryWord, f);
    if (m === 'exact') return 'exact';
    if (m) best = m;
  }
  return best;
};

// Order modifiers (contrast and side) are also optional, so "ct leg w/o
// contrast" finds CT Lower Extremity by its "ct leg" wording. They still count
// when they do match (they rank orderables with that wording) but never make a
// protocol distinctive.
const MODIFIER_KEYS = new Set(['w', 'without', 'contrast', 'left', 'right', 'bilateral']);

const isFiller = (w) => FILLER_WORDS.has(w) || MODIFIER_KEYS.has(keyOf(w));

// Filler and modifier words only count when something else was typed too.
const requiredWords = (queryWords) => {
  const real = queryWords.filter((q) => !isFiller(q));
  return real.length ? real : queryWords;
};

// 'exact' | 'typo' | null for the whole query against one field.
const fieldMatch = (queryWords, fieldText) => {
  const forms = fieldForms(fieldText);
  let quality = 'exact';
  for (const q of requiredWords(queryWords)) {
    const m = wordInField(q, forms);
    if (!m) return null;
    if (m === 'typo') quality = 'typo';
  }
  return quality;
};

// Same words (in any order, ignoring filler), compared by their shared key.
const sameWords = (queryWords, fieldText) => {
  const keys = (words) => words.filter((w) => !isFiller(w)).map(keyOf).sort().join(' ');
  return keys(queryWords) === keys(tokenize(fieldText));
};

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
  orderable: 40,
  // Typo matches always rank below correctly spelled ones.
  nameTypo: 30,
  aliasTypo: 25,
  orderableTypo: 15,
};

const scoreName = (queryWords, name) => {
  const m = fieldMatch(queryWords, name);
  if (!m) return 0;
  if (m === 'typo') return SCORE.nameTypo;
  if (sameWords(queryWords, name)) return SCORE.nameExact;
  if (startsWithWords(queryWords, name)) return SCORE.nameStart;
  return SCORE.name;
};

const scoreAlias = (queryWords, alias) => {
  const m = fieldMatch(queryWords, alias);
  if (!m) return 0;
  if (m === 'typo') return SCORE.aliasTypo;
  return sameWords(queryWords, alias) ? SCORE.aliasExact : SCORE.alias;
};

// Words that identify a protocol apart from its parent exam.
const parentForms = (parent) =>
  parent ? [parent.name, ...parent.aliases, ...parent.orderables].flatMap(fieldForms) : [];

// A query word is distinctive when it matches the protocol's own wording
// (spelled right) and nothing of the parent's, not even with a typo.
const hasDistinctiveWord = (queryWords, exam, byId) => {
  const parentVocab = parentForms(byId.get(exam.parentId));
  const ownVocab = [exam.name, ...exam.aliases].flatMap(fieldForms);
  return queryWords.some(
    (q) =>
      !isFiller(q) &&
      ownVocab.some((f) => wordsMatch(q, f) === 'exact') &&
      !parentVocab.some((f) => wordsMatch(q, f)),
  );
};

// Best match for one exam, or null. `typo: true` marks a match that needed a
// typo to be forgiven.
export const matchExam = (exam, queryWords, byId) => {
  const isProtocol = exam.kind === 'protocol';
  if (isProtocol && !hasDistinctiveWord(queryWords, exam, byId)) return null;

  let best = null;
  const consider = (score, matchedOn, matchedText) => {
    if (score > 0 && (!best || score > best.score)) {
      best = { score, matchedOn, matchedText, typo: score <= SCORE.nameTypo };
    }
  };

  consider(scoreName(queryWords, exam.name), 'name', exam.name);
  for (const alias of exam.aliases) consider(scoreAlias(queryWords, alias), 'alias', alias);
  if (!isProtocol) {
    for (const o of exam.orderables) {
      const m = fieldMatch(queryWords, o);
      if (m) consider(m === 'typo' ? SCORE.orderableTypo : SCORE.orderable, 'orderable', o);
    }
  }
  return best;
};

export const availabilityAt = (exam, facilityId) =>
  exam.facilities.find((f) => f.facilityId === facilityId) || {
    facilityId,
    availability: 'unknown',
    note: '',
  };

const isOffered = (exam, facilityId) =>
  ['yes', 'limited'].includes(availabilityAt(exam, facilityId).availability);

// Returns { results, notOfferedAtFacility }.
//   results: [{ exam, score, matchedOn, matchedText, typo }], best first
//   notOfferedAtFacility: matches hidden by the facility filter
export const searchExams = (exams, { query = '', facilityId = '', category = '' } = {}) => {
  const byId = new Map(exams.map((e) => [e.id, e]));
  const queryWords = tokenize(query);

  let matches;
  if (queryWords.length === 0) {
    matches = exams.map((exam) => ({ exam, score: 0, matchedOn: null, matchedText: null, typo: false }));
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

  const byRank = (a, b) => b.score - a.score || a.exam.name.localeCompare(b.exam.name);
  return {
    results: matches.sort(byRank),
    notOfferedAtFacility: notOfferedAtFacility.sort(byRank),
  };
};

// Special protocols that live under this exam (shown on the parent's page so
// supervisors know a separate set of rules exists).
export const protocolsFor = (exams, examId) =>
  exams.filter((e) => e.kind === 'protocol' && e.parentId === examId);

// Which exam the guidance panel shows. An exam the user picked (from the list,
// or from a parent/protocol link) is looked up by id across ALL exams, so it
// opens even when the current search doesn't include it. Otherwise the top
// result shows.
export const pickSelectedExam = (exams, selectedId, visibleMatches) =>
  exams.find((e) => e.id === selectedId) || visibleMatches[0]?.exam || null;
