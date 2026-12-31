// liveExams.js — turns the portal's real exam cards (Firestore `procedures`
// SCH/CR pairs + `oosProcedures`) into the records Find an exam searches.
//
// It reuses the "Export for bot" conversion (botExport.js), so the lookup and
// the THR Scheduling Knowledge list always read a card the same way. It only
// reads data; nothing here writes to Firestore or changes the bot export.
import { buildBotPayload, cleanText, CODES, mapCode } from '../botExport.js';
import { facilityAnswersAssumed } from '../cardLayout.js';
import { parseCard, parseCRCard } from '../cardParser.js';
import { MODALITY_WARNINGS, MODALITY_WARNING_MARKER } from '../cardBuilder.js';
import { sameNameWords, spellOut } from './search.js';

// Facility names, taken only from the place names botExport.js already uses to
// read the cards' entity column (its ENTITY_ALIASES map, which is not exported).
// Keep in step with that map. A code with no name there shows as the code.
export const FACILITY_NAMES = {
  THA: 'Allen',
  THAL: 'Alliance',
  THAMH: 'Arlington Memorial',
  THAZ: 'Azle',
  THB: 'Burleson',
  THC: 'Cleburne',
  THD: 'Presby Dallas',
  THDN: 'Denton',
  THF: 'Frisco',
  THFM: 'Flower Mound',
  THFW: 'Fort Worth',
  THHEB: 'HEB',
  THK: 'Kaufman',
  THP: 'Presby Plano',
  THPS: 'Prosper',
  THRW: 'Rockwall',
  THS: 'Stephenville',
  THSW: 'Southwest',
  THWP: 'Willow Park',
  THPPIC: 'Plano Pediatric Imaging Center',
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
// **bold** markers are dropped, an empty "CPT No" / "CPT N/A" left where a card
// had no CPT code is removed, and HTML codes some cards hold as text ("&quot;")
// are shown as the character. The wording itself is not changed.
export const tidy = (text) =>
  String(text || '')
    .replace(/\*\*/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&#(?:x27|39);/gi, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\s*\bCPT\s*#?\s*(?:No|N\/?A|None)\b\.?\s*(?=$|[—–])/gi, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim()
    .replace(/^[—–-]$/, '');

// "- item", "* item", "• item" (and the "▎" quote bars some notes were pasted with).
const BULLET = /^(?:[-–•]|\*(?!\*))\s*/;
const LEAD = /^[\s\u258E\u2502]+/;
const ENDS_SENTENCE = /[.!?:;]$/;

// Card text -> display items, keeping the card's structure:
//   - bullet and paragraph lines are items (bullet marks dropped);
//   - a short line with no bullet and no end punctuation, not starting in lower
//     case, followed by bullets, is a subheading and ends with ":" (the page
//     shows "…:" items as headings);
//   - a line wrapped onto the next one is joined back: a line right after a
//     bullet that doesn't end a sentence, or one starting in lower case;
//   - nothing is dropped as a repeat (a list can appear twice on purpose).
export const structureText = (text) => {
  const raw = String(text || '').replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(LEAD, '').trim());
  const items = [];
  let lastKind = null;
  let blankBefore = true;
  raw.forEach((line, i) => {
    if (!line) {
      blankBefore = true;
      return;
    }
    const bullet = BULLET.test(line);
    const body = tidy(bullet ? line.replace(BULLET, '') : line);
    if (!body) return;
    const last = items[items.length - 1];
    const next = raw.slice(i + 1).find(Boolean);
    const heading = !bullet && !!next && BULLET.test(next) && body.length <= 60 && !/[.!?;,]$/.test(body)
      && !/^[a-z]/.test(body);
    if (
      !bullet && !heading && !body.endsWith(':') && !blankBefore && last && !ENDS_SENTENCE.test(last)
      && (lastKind === 'bullet' || (lastKind === 'para' && /^[a-z(]/.test(body)))
    ) {
      items[items.length - 1] = `${last} ${body}`;
      return;
    }
    blankBefore = false;
    if (heading) {
      items.push(body.endsWith(':') ? body : `${body}:`);
      lastKind = 'heading';
      return;
    }
    items.push(body);
    lastKind = bullet ? 'bullet' : 'para';
  });
  return items;
};

// Links shown on the page must be web links.
const webUrl = (url) => (/^https?:\/\//i.test(String(url || '').trim()) ? String(url).trim() : '');

// A "[label](url)" link whose url isn't a web link keeps only its label.
const safeLinks = (text) => String(text || '').replace(/\[([^\]]*)\]\(((?:[^()\s]|\([^()\s]*\))*)\)/g, (m, label, url) => (webUrl(url) ? m : label));

// A note the card itself cuts off ("…Stealth, Bra...").
export const isCutOff = (note) => /(?:\.\.\.|…)\s*$/.test(String(note || ''));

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

// The bot export's ClinicalReviewNotes text, split back into the card's notes,
// Epic orderables and tip sheets (used when the CR card itself isn't at hand).
const crSectionsFromText = (text) => {
  const notes = [];
  const epic = [];
  const tips = [];
  let into = notes;
  for (const line of String(text || '').split('\n')) {
    const t = line.trim();
    if (/^Epic orderables:$/i.test(t)) into = epic;
    else if (/^Pertinent tip sheets:$/i.test(t)) into = tips;
    else into.push(line);
  }
  const listed = (arr) => arr.map((l) => tidy(l.trim().replace(BULLET, ''))).filter(Boolean);
  return {
    notes: notes.join('\n'),
    epicOrderables: listed(epic).map((name) => ({ name, contrast: '', epicId: '' })),
    tipSheets: listed(tips).map((title) => ({ title, url: '' })),
  };
};

// The Clinical Review card's own sections: Standard CR Notes, its overview
// (the paragraph under the modality, and the description block when there is
// one; shown as "About this exam"), Epic orderables and tip sheets with their
// links.
const crSectionsFromCard = (cr) => ({
  notes: cleanText(cr.standardCRNotes || ''),
  about: [
    cr.modalityDescription,
    String(cr.description || '').replace(/^\s*Description\s*\/\s*Overview\s*/i, ''),
  ].map((t) => tidy(cleanText(t || ''))).filter(Boolean),
  epicOrderables: (cr.epicOrderables || [])
    .map((o) => ({ name: tidy(cleanText(o.orderableName)), contrast: tidy(cleanText(o.contrast)), epicId: tidy(cleanText(o.epicId)) }))
    .filter((o) => o.name || o.epicId),
  tipSheets: (cr.tipSheets || [])
    .map((t) => ({ title: tidy(cleanText(t.title)), url: webUrl(t.link) }))
    .filter((t) => t.title),
});

// Text compared loosely: "[label](url)" as its label, letters and digits only.
const loose = (text) => String(text || '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').toLowerCase().replace(/[^a-z0-9]+/g, '');

// Adds what the cards say per facility beyond the Scheduling answer:
//   crNote: the Clinical Review card's note for that facility ('' if none, or
//     if the Scheduling note already says it);
//   noteUrl: the facility page the card links to, when a note is cut off;
//   crAvailability: the CR card's Performs answer, only where it differs.
const addCardFacilityDetails = (facilities, card) =>
  facilities.map((f) => {
    const cr = card?.crMatrix?.get(f.facilityId);
    const crNoteText = cr?.note || '';
    const crNote = crNoteText && loose(f.note).includes(loose(crNoteText)) ? '' : crNoteText;
    const cutOff = isCutOff(f.note) || isCutOff(crNote);
    const noteUrl = cutOff ? card?.schLinks?.get(f.facilityId) || card?.crLinks?.get(f.facilityId) || '' : '';
    const out = { ...f, crNote, noteUrl };
    if (cr?.availability && cr.availability !== f.availability) out.crAvailability = cr.availability;
    return out;
  });

// The modality warning a card shows in its banner (cardBuilder.js builds the
// banner from MODALITY_WARNINGS; the parser drops it, so the bot text lacks it).
const modalityWarningFor = (row) => {
  const words = `${row.Modality || ''} ${row.Title || ''}`.toUpperCase();
  return (MODALITY_WARNINGS.find((w) => w.match.some((m) => words.includes(m))) || MODALITY_WARNINGS[0])?.text || '';
};

// A visit type whose code cell holds a CPT code ("CT HEAD (70450) CPT WO …"):
// the card's visit-type columns are shifted by one, so the CPT, contrast and
// instruction shown under it are probably in the wrong place.
const CPT_IN_CODE = /\((?:CPT\s*#?\s*)?\d{5}\b[^()]*\)/i;
export const hasShiftedColumns = (schedulingText) => {
  let inVisitTypes = false;
  for (const line of String(schedulingText || '').split('\n')) {
    const t = line.trim();
    if (/^Visit types:$/i.test(t)) inVisitTypes = true;
    else if (/:$/.test(t) && !t.startsWith('-')) inVisitTypes = false;
    else if (inVisitTypes && t.startsWith('-') && CPT_IN_CODE.test(t)) return true;
  }
  return false;
};

// One bot-export row -> one Find an exam record (exported for tests). `card`
// holds what was read from the exam's own cards (see readCards); without it
// the record is built from the row's text alone.
export const rowToExam = (row, card = null) => {
  const outOfScope = row.RecordType === 'Out of scope';
  // Aliases from the bot row are the card's own name plus its visit-type and Epic
  // orderable names. The name variants are search wording; the rest are order names.
  const names = (row.Aliases || '').split('|').map((s) => s.trim()).filter(Boolean);
  const title = row.Title;
  const orderables = names.filter((n) => n !== title);
  const cr = card?.cr ? crSectionsFromCard(card.cr) : crSectionsFromText(row.ClinicalReviewNotes);
  // The card's own name (before the bot export's name map) and the Clinical
  // Review card's heading are search wording too ("CCTA-CT HEART ANGIO-CT CARDIAC").
  const cardNames = outOfScope ? [] : [card?.base, card?.cr?.procedureName].map((n) => tidy(cleanText(n || '')));
  // The MRI/MRA contrast warning the card shows in its banner.
  const notes = structureText(cr.notes);
  const cardWarning = !outOfScope && card?.modalityWarning ? modalityWarningFor(row) : '';
  const warning = cardWarning && !loose(notes.join(' ')).includes(loose(cardWarning)) ? cardWarning : '';
  // Some overviews hold only the banner's text, which the warning already shows.
  const about = outOfScope ? [] : [...new Set(cr.about || [])]
    .filter((t) => !(cardWarning && loose(t).includes(loose(cardWarning))));
  const shifted = !outOfScope && hasShiftedColumns(row.SchedulingInstructions);
  const notSet = !outOfScope && !!card?.facilitiesNotSet;
  return {
    id: String(row.RowKey).toLowerCase(),
    kind: 'exam',
    name: title,
    category: row.Modality || 'Other',
    aliases: [...new Set([title, expandWords(title), ...cardNames].filter(Boolean).map((n) => n.toLowerCase()))],
    orderables,
    scheduling: outOfScope ? structureText(row.Answer) : structureText(row.SchedulingInstructions),
    // Only the card's clinical review notes (led by the card's modality
    // warning, when it shows one); Epic orderables and tip sheets have their
    // own fields, so an exam without notes shows none.
    clinicalReview: outOfScope ? [] : [...(warning ? [warning] : []), ...notes],
    ...(about.length ? { about } : {}),
    ...(shifted ? { columnsShifted: true } : {}),
    ...(notSet ? { facilitiesNotSet: true } : {}),
    tipSheets: outOfScope ? [] : cr.tipSheets,
    epicOrderables: outOfScope ? [] : cr.epicOrderables,
    // Out of scope: the entities schedule it themselves, so at every facility
    // the action is to transfer the call (not "not offered").
    facilities: outOfScope
      ? CODES.map((code) => ({
        facilityId: code, availability: 'transfer', note: structureText(row.Answer).join(' ') || TRANSFER_NOTE, crNote: '', noteUrl: '',
      }))
      : notSet
        ? CODES.map((code) => ({ facilityId: code, availability: 'unknown', note: '', crNote: '', noteUrl: '' }))
        : addCardFacilityDetails(facilitiesFor(row), card),
    needsReview: row.Status === 'Needs review',
    ...(outOfScope ? { outOfScope: true } : {}),
    // The stored card names (no _SCH / _CR), for the "Edit this exam" links.
    ...(!outOfScope && card?.names ? { cards: card.names } : {}),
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
  'CT NECK PARATHYROID 4D': ['CT NECK SOFT TISS'],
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
// Performs YES / NO / OOS and a note per entity. Lookups (and the bot export)
// use the Scheduling card's answer; the Clinical Review card's note is shown
// beside it, and where its answer differs the facility gets `crAvailability`.
const PERFORMS = { YES: 'yes', NO: 'no', OOS: 'transfer' };

// The entity matrix's facility links (the first column links each entity to its
// SharePoint page). `hasTable` is false when the card has no matrix at all, in
// which case the parser's all-YES default is not a real answer.
const readEntityLinks = (html) => {
  const links = new Map();
  if (typeof DOMParser === 'undefined') return { links, hasTable: false };
  const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
  const table = [...doc.querySelectorAll('table')].find((t) => {
    const text = (t.textContent || '').toLowerCase();
    return text.includes('entity') && text.includes('performs');
  });
  if (!table) return { links, hasTable: false };
  [...table.querySelectorAll('tr')].slice(1).forEach((tr) => {
    const td = tr.querySelector('td');
    const code = td && mapCode((td.textContent || '').toUpperCase().replace(/[^A-Z0-9]/g, ''));
    const url = webUrl(td?.querySelector('a[href]')?.getAttribute('href'));
    if (code && url && !links.has(code)) links.set(code, url);
  });
  return { links, hasTable: true };
};

// Same grouping as botExport.js (baseNameOf): "/" in a card name becomes "-".
const baseName = (procedure) => String(procedure || '').replace(/\/+/g, '-').replace(/_(SCH|CR)$/, '');

// Reads one stored card into its exam's entry in `byBase` (by card base name):
// the parsed CR card, its per-entity answers and notes, each card's facility
// links, and whether either card shows the modality warning banner.
const readCard = (byBase, p) => {
  const kind = /_(SCH|CR)$/.exec(p?.Procedure || '')?.[1];
  if (!kind) return;
  const base = baseName(p.Procedure);
  const card = byBase.get(base) || { base };
  byBase.set(base, card);
  card.names = { ...card.names, [kind]: p.Procedure.replace(/_(SCH|CR)$/, '') };
  const stored = `${p.Scheduling_x0020_Instructions || ''}${p.Clinical_x0020_Review_x0020_Notes || ''}`;
  if (stored.includes(MODALITY_WARNING_MARKER)) card.modalityWarning = true;
  try {
    if (kind === 'SCH') {
      const html = p.Scheduling_x0020_Instructions || '';
      const { links, hasTable } = readEntityLinks(html);
      card.schLinks = links;
      // No facility table: the bot row says "offered everywhere", but the card
      // does not. Only these cards are read a second time.
      card.facilitiesNotSet = !hasTable && facilityAnswersAssumed(html, parseCard(html));
      return;
    }
    const html = p.Clinical_x0020_Review_x0020_Notes || p.Scheduling_x0020_Instructions || '';
    const cr = parseCRCard(html);
    const { links, hasTable } = readEntityLinks(html);
    const crMatrix = new Map();
    if (hasTable || cr.outOfScope) {
      for (const r of cr.entityMatrix || []) {
        const code = mapCode(r.entity);
        if (!code || crMatrix.has(code)) continue;
        crMatrix.set(code, { availability: PERFORMS[r.performs] || '', note: safeLinks(tidy(r.notes)) });
      }
    }
    Object.assign(card, { cr, crMatrix, crLinks: links });
  } catch {
    // A card that can't be read just adds nothing; the bot row still shows.
  }
};

export const readCards = (procedures) => {
  const byBase = new Map();
  for (const p of procedures || []) readCard(byBase, p);
  return byBase;
};

// "Portal cards CT HEAD_SCH / CT HEAD_CR (exported …)[; also …]" -> "CT HEAD".
const baseOfRow = (row) => /^Portal cards (.+?)_SCH \/ \1_CR\b/.exec(row.SourceDocument || '')?.[1] || '';

// Out-of-scope scans that are nuclear medicine but filed under CT in the
// out-of-scope list (GALLIUM SCAN, MUGA, SPECT SCAN…) are shown as NM, so
// "nm gallium" and the NM exam type find them. Display only: the bot export
// keeps the list's own modality.
const NM_NAME = /\b(?:SCAN|MUGA|SPECT|SESTAMIBI|GALLIUM|INDIUM|CERETEC|OCTREOTIDE|HIDA)\b/i;
const fixOosCategory = (exam) => {
  if (exam.outOfScope && exam.category === 'CT' && !/^CTA?\b/i.test(exam.name) && NM_NAME.test(exam.name)) {
    exam.category = 'NM';
  }
  return exam;
};

// An out-of-scope name that is also an exam card ("US RECTAL" on both, "ANAL
// ULTRASOUND" and "US ANAL/ANAL ULTRASOUND"): both records get
// `scopeConflict`, so each page says to check with a supervisor.
const markScopeConflicts = (exams) => {
  const cards = exams.filter((e) => !e.outOfScope);
  for (const oos of exams.filter((e) => e.outOfScope)) {
    for (const exam of cards) {
      const names = [exam.name, ...exam.name.split('/'), ...(exam.aliases || [])];
      if (names.some((n) => sameNameWords(oos.name, n))) {
        exam.scopeConflict = true;
        oos.scopeConflict = true;
      }
    }
  }
  return exams;
};

// The conversion in steps, so the browser can run it in slices (see
// cardsToExamsAsync). Each `yield` is a point where the page may draw.
const SLICE = 25;
function* conversionSteps({ procedures, oosProcedures }) {
  const { rows, stats } = buildBotPayload({ dbProcedures: procedures, oosProcedures });
  if (stats?.skipped?.length && typeof console !== 'undefined') {
    console.warn(`Find an exam: ${stats.skipped.length} card(s) can't be shown:`, stats.skipped);
  }
  yield;
  const cards = new Map();
  const list = procedures || [];
  for (let i = 0; i < list.length; i += 1) {
    readCard(cards, list[i]);
    if (i % SLICE === SLICE - 1) yield;
  }
  const exams = [];
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    exams.push(fixOosCategory(rowToExam(row, row.RecordType === 'Exam' ? cards.get(baseOfRow(row)) : null)));
    if (i % SLICE === SLICE - 1) yield;
  }
  return markScopeConflicts(markKnownProtocols(markProtocols(exams))).sort((a, b) => a.name.localeCompare(b.name));
}

export const cardsToExams = (data) => {
  const steps = conversionSteps(data);
  for (;;) {
    const { done, value } = steps.next();
    if (done) return value;
  }
};

// Same result as cardsToExams, but lets the page draw between slices, so a
// slow computer doesn't freeze for seconds while the cards are read. (The bot
// export's own conversion is one step; it can't be split without changing it.)
const pause = () => new Promise((resolve) => setTimeout(resolve, 0));
export const cardsToExamsAsync = async (data) => {
  const steps = conversionSteps(data);
  await pause();
  for (;;) {
    const { done, value } = steps.next();
    if (done) return value;
    await pause();
  }
};
