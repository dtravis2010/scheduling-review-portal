// liveExams.js — turns the portal's real exam cards (Firestore `procedures`
// SCH/CR pairs + `oosProcedures`) into the records Find an exam searches.
//
// It reuses the "Export for bot" conversion (botExport.js), so the lookup and
// the THR Scheduling Knowledge list always read a card the same way. It only
// reads data; nothing here writes to Firestore or changes the bot export.
import { buildBotPayload, CODES, mapCode } from '../botExport.js';
import { parseCRCard } from '../cardParser.js';
import { spellOut } from './search.js';

// Facility names, taken only from the place names botExport.js already uses to
// read the cards' entity column (its ENTITY_ALIASES map, which is not exported).
// Keep in step with that map. A code with no name there (THB) shows as the code.
export const FACILITY_NAMES = {
  THA: 'Allen',
  THAL: 'Alliance',
  THAMH: 'Arlington Memorial',
  THAZ: 'Azle',
  THC: 'Cleburne',
  THD: 'Presby Dallas',
  THDN: 'Denton',
  THF: 'Frisco',
  THFM: 'Flower Mound',
  THFW: 'Fort Worth',
  THHEB: 'Bedford',
  THK: 'Kaufman',
  THP: 'Presby Plano',
  THPS: 'Presby Southlake',
  THRW: 'Rockwall',
  THS: 'Stephenville',
  THSW: 'Southwest',
  THWP: 'West Plano',
  THPPIC: 'Plano PIC',
};

// "Arlington Memorial (THAMH)", or the code alone when no name is known.
export const facilityLabel = (code) => (FACILITY_NAMES[code] ? `${FACILITY_NAMES[code]} (${code})` : code);

export const LIVE_FACILITIES = CODES.map((code) => ({ id: code, name: facilityLabel(code) }));

export const LIVE_CATEGORIES = [
  'CT', 'CTA', 'MRI', 'MRA', 'US General', 'US Vascular', 'Mammo/Breast', 'NM', 'PET',
  'Fluoro/GI', 'X-ray', 'DEXA', 'IR', 'Cardiac', 'Other',
];

// The exam types that hold at least one exam, in LIVE_CATEGORIES order (a type
// not in that list goes at the end), so the "Exam type" menu never offers an
// empty choice.
export const categoriesFor = (exams) => {
  const used = new Set(exams.map((e) => e.category).filter(Boolean));
  return [
    ...LIVE_CATEGORIES.filter((c) => used.has(c)),
    ...[...used].filter((c) => !LIVE_CATEGORIES.includes(c)).sort(),
  ];
};

// Note on a facility the entity schedules for itself (badge: "Transfer").
export const TRANSFER_NOTE = 'Transfer the call to the entity schedulers.';

// Display-only tidying of card text (the bot export is left as it is): literal
// **bold** markers are dropped, and an empty "CPT No" / "CPT N/A" left where a
// card had no CPT code is removed. The wording itself is not changed.
export const tidy = (text) =>
  String(text || '')
    .replace(/\*\*/g, '')
    .replace(/\s*\bCPT\s*#?\s*(?:No|N\/?A|None)\b\.?\s*(?=$|[—–])/gi, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim()
    .replace(/^[—–-]$/, '');

const lines = (text) => [
  ...new Set(String(text || '').split('\n').map((l) => tidy(l.trim().replace(/^-\s+/, ''))).filter(Boolean)),
];

// "THF: RESTRICTED - detail", "THD: ENTITY SCHEDULES - detail -> transfer…",
// "THK: NOT OFFERED -> referral" (grammar from botExport.js). The detail part
// starts with "-" but never "->", so a referral after "->" is kept whole.
const parseException = (line) => {
  const m = /^([A-Z]+):\s*(RESTRICTED|ENTITY SCHEDULES|NOT OFFERED)(?:\s*-(?!>)\s*(.*?))?(?:\s*->\s*(.*?))?\s*$/.exec(line);
  if (!m) return null;
  const [, code, verb, detail = '', referral = ''] = m;
  // RESTRICTED is how the export writes "Performs: YES" with a note.
  if (verb === 'RESTRICTED') return { code, availability: 'yes', note: tidy(detail) };
  // Entity schedules it: the action is to transfer the call, not "not offered".
  if (verb === 'ENTITY SCHEDULES') {
    return { code, availability: 'transfer', note: [TRANSFER_NOTE, tidy(detail)].filter(Boolean).join(' ') };
  }
  return { code, availability: 'no', note: tidy(referral || detail) };
};

const facilitiesFor = (row) => {
  const offered = new Set(row.OfferedAt || []);
  const exceptions = new Map();
  for (const l of String(row.EntityExceptions || '').split('\n')) {
    const e = parseException(l.trim());
    if (e) exceptions.set(e.code, e);
  }
  return CODES.map((code) => {
    const e = exceptions.get(code);
    // The card's own "Performs" answer: YES is Offered (with its note, if any).
    if (offered.has(code)) return { facilityId: code, availability: 'yes', note: e?.availability === 'yes' ? e.note : '' };
    if (e?.availability === 'transfer') return { facilityId: code, availability: 'transfer', note: e.note };
    return { facilityId: code, availability: 'no', note: e?.note || '' };
  });
};

// Card names use order-style abbreviations. Search already treats "EXT" and
// "extremity" (and the rest of search.js SYNONYM_GROUPS) as the same word; the
// spelled-out wording is added as a search-wording chip so supervisors can read
// it ("CT EXT LOWER" -> "ct extremity lower").
const expandWords = (name) => name.split(/\s+/).map(spellOut).join(' ');

// One bot-export row -> one Find an exam record (exported for tests).
export const rowToExam = (row) => {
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
    // Out of scope: the entities schedule it themselves, so at every facility
    // the action is to transfer the call (not "not offered").
    facilities: outOfScope
      ? CODES.map((code) => ({ facilityId: code, availability: 'transfer', note: lines(row.Answer).join(' ') || TRANSFER_NOTE }))
      : facilitiesFor(row),
    needsReview: row.Status === 'Needs review',
    ...(outOfScope ? { outOfScope: true } : {}),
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

// Each exam has a Scheduling card and a Clinical Review card, and both carry a
// Performs YES / NO / OOS per entity. Lookups (and the bot export) use the
// Scheduling card's answer; where the Clinical Review card says something
// different, the facility gets `crAvailability` so the page can flag it.
const PERFORMS = { YES: 'yes', NO: 'no', OOS: 'transfer' };
const crAnswers = (procedures) => {
  const byBase = new Map();
  for (const p of procedures || []) {
    const m = /^(.*)_CR$/.exec(p?.Procedure || '');
    if (!m) continue;
    try {
      const cr = parseCRCard(p.Clinical_x0020_Review_x0020_Notes || p.Scheduling_x0020_Instructions || '');
      const answers = new Map();
      for (const r of cr.entityMatrix || []) {
        const code = mapCode(r.entity);
        if (code && PERFORMS[r.performs]) answers.set(code, PERFORMS[r.performs]);
      }
      byBase.set(m[1], answers);
    } catch {
      // A CR card that can't be read just isn't compared.
    }
  }
  return byBase;
};

export const flagDisagreements = (exams, rows, procedures) => {
  const answers = crAnswers(procedures);
  rows.forEach((row, i) => {
    const exam = exams[i];
    const base = /^Portal cards (.+)_SCH \//.exec(row.SourceDocument || '')?.[1];
    const cr = base && answers.get(base);
    if (!cr || exam.outOfScope) return;
    for (const f of exam.facilities) {
      const crAvailability = cr.get(f.facilityId);
      if (crAvailability && crAvailability !== f.availability) f.crAvailability = crAvailability;
    }
  });
  return exams;
};

export const cardsToExams = ({ procedures, oosProcedures }) => {
  const { rows } = buildBotPayload({ dbProcedures: procedures, oosProcedures });
  const exams = flagDisagreements(rows.map(rowToExam), rows, procedures);
  return markKnownProtocols(markProtocols(exams)).sort((a, b) => a.name.localeCompare(b.name));
};
