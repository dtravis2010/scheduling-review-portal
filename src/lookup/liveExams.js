// liveExams.js — turns the portal's real exam cards (Firestore `procedures`
// SCH/CR pairs + `oosProcedures`) into the records Find an exam searches.
//
// It reuses the "Export for bot" conversion (botExport.js), so the lookup and
// the THR Scheduling Knowledge list always read a card the same way. It only
// reads data; nothing here writes to Firestore or changes the bot export.
import { buildBotPayload, CODES } from '../botExport.js';
import { spellOut } from './search.js';

export const LIVE_FACILITIES = CODES.map((code) => ({ id: code, name: code }));

export const LIVE_CATEGORIES = [
  'CT', 'CTA', 'MRI', 'MRA', 'US General', 'US Vascular', 'Mammo/Breast', 'NM', 'PET',
  'Fluoro/GI', 'X-ray', 'DEXA', 'IR', 'Cardiac', 'Other',
];

const lines = (text) => [...new Set(String(text || '').split('\n').map((l) => l.trim().replace(/^-\s+/, '')).filter(Boolean))];

// "THF: RESTRICTED - detail", "THD: ENTITY SCHEDULES - detail -> transfer…",
// "THK: NOT OFFERED -> referral" (grammar from botExport.js).
const parseException = (line) => {
  const m = /^([A-Z]+):\s*(RESTRICTED|ENTITY SCHEDULES|NOT OFFERED)\s*(?:-\s*(.*?))?\s*(?:->\s*(.*))?$/.exec(line);
  if (!m) return null;
  const [, code, verb, detail = '', referral = ''] = m;
  if (verb === 'RESTRICTED') return { code, availability: 'limited', note: detail };
  if (verb === 'ENTITY SCHEDULES') {
    return { code, availability: 'no', note: ['Entity schedules this exam; transfer to the entity schedulers.', detail].filter(Boolean).join(' ') };
  }
  return { code, availability: 'no', note: referral || detail };
};

const facilitiesFor = (row) => {
  const offered = new Set(row.OfferedAt || []);
  const exceptions = new Map();
  for (const l of lines(row.EntityExceptions)) {
    const e = parseException(l);
    if (e) exceptions.set(e.code, e);
  }
  return CODES.map((code) => {
    const e = exceptions.get(code);
    if (offered.has(code)) {
      return e?.availability === 'limited'
        ? { facilityId: code, availability: 'limited', note: e.note }
        : { facilityId: code, availability: 'yes', note: '' };
    }
    return { facilityId: code, availability: 'no', note: e?.note || '' };
  });
};

// Card names use order-style abbreviations. Search already treats "EXT" and
// "extremity" (and the rest of search.js SYNONYM_GROUPS) as the same word; the
// spelled-out wording is added as a search-wording chip so supervisors can read
// it ("CT EXT LOWER" -> "ct extremity lower").
const expandWords = (name) => name.split(/\s+/).map(spellOut).join(' ');

const toRecord = (row) => {
  const outOfScope = row.RecordType === 'Out of scope';
  // Aliases from the bot row are the card's own name plus its visit-type and Epic
  // orderable names. The name variants are search wording; the rest are order names.
  const names = (row.Aliases || '').split('|').map((s) => s.trim()).filter(Boolean);
  const title = row.Title;
  const orderables = names.filter((n) => n !== title);
  return {
    id: String(row.RowKey).toLowerCase(),
    kind: 'exam',
    name: title,
    category: row.Modality || 'Other',
    aliases: [...new Set([title, expandWords(title)].map((n) => n.toLowerCase()))],
    orderables,
    scheduling: outOfScope ? lines(row.Answer) : lines(row.SchedulingInstructions),
    clinicalReview: outOfScope ? [] : lines(row.ClinicalReviewNotes),
    facilities: outOfScope
      ? CODES.map((code) => ({ facilityId: code, availability: 'no', note: 'Out of scope for Enterprise Scheduling.' }))
      : facilitiesFor(row),
    needsReview: row.Status === 'Needs review',
  };
};

// A card is a special protocol of another card (for example CT EXT LOWER MAKO
// BOLLINGER under CT EXT LOWER) when its name starts with the other card's name
// and every order name it lists is also one of that card's order names. Marking
// it as a protocol keeps the shared order names from pulling it up in search.
const markProtocols = (exams) => {
  for (const exam of exams) {
    if (!exam.orderables.length) continue;
    let parent = null;
    for (const other of exams) {
      if (other === exam || !other.orderables.length) continue;
      if (!exam.name.startsWith(`${other.name} `)) continue;
      if (!exam.orderables.every((o) => other.orderables.includes(o))) continue;
      if (!parent || other.name.length > parent.name.length) parent = other;
    }
    if (parent) {
      exam.kind = 'protocol';
      exam.parentId = parent.id;
    }
  }
  return exams;
};

// Special protocols the rule above can't see, because their order names differ
// from the routine card's or there is no single routine card (CT SPINE MAZOR).
// Card name -> the routine cards it is ordered under (first one is the main one).
// Entries whose cards don't exist are ignored. Add new device/navigation
// protocols here so routine wording ("ct shoulder") never opens them.
export const KNOWN_PROTOCOLS = {
  'CT HEAD BRAIN LAB': ['CT HEAD'],
  'CT EXT UPPER BLUEPRINT SHOULDER': ['CT EXT UPPER'],
  'CT CHEST ION SUPER D BRONCH NAV': ['CT CHEST'],
  'CT SPINE MAZOR': ['CT SPINE LUMBAR', 'CT SPINE THORACIC', 'CT SPINE CERVICAL'],
  'CT CHEST ZEPHYR VALVE': ['CT CHEST'],
  'CT EXT LOWER MAKO BOLLINGER': ['CT EXT LOWER'],
  'CT EXT LOWER PROPHECY ANKLE': ['CT EXT LOWER'],
  'MRI BRAIN DTI': ['MRI BRAIN'],
  'MRI BRAIN NEURO SPECIAL': ['MRI BRAIN'],
};

const markKnownProtocols = (exams) => {
  const byName = new Map(exams.map((e) => [e.name.toUpperCase(), e]));
  for (const [name, parentNames] of Object.entries(KNOWN_PROTOCOLS)) {
    const exam = byName.get(name);
    const parents = parentNames.map((n) => byName.get(n)).filter((p) => p && p !== exam);
    if (!exam || !parents.length) continue;
    exam.kind = 'protocol';
    exam.parentId = parents[0].id;
    if (parents.length > 1) exam.alsoUnder = parents.slice(1).map((p) => p.id);
  }
  return exams;
};

export const cardsToExams = ({ procedures, oosProcedures }) => {
  const { rows } = buildBotPayload({ dbProcedures: procedures, oosProcedures });
  return markKnownProtocols(markProtocols(rows.map(toRecord))).sort((a, b) => a.name.localeCompare(b.name));
};
