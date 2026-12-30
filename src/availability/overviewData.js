// src/availability/overviewData.js: turns the stored cards into the rows of
// "Where exams are offered". Pure (no DOM, no React), so it runs under
// node:test; reading a card's HTML is passed in (see readCards.js).
import { matrixMismatches } from '../matrixMismatches.js';
import { MODALITY_NAME } from '../modalities.js';

export const PAGES = {
  SCH: { label: 'Scheduling', card: 'scheduling card' },
  CR: { label: 'Clinical review', card: 'clinical review card' },
};
export const otherCard = (page) => (page === 'SCH' ? 'CR' : 'SCH');

// Stored answer -> what people read. A facility missing from a card's table is
// neither offered nor refused, so it gets words of its own.
export const ANSWERS = {
  YES: { word: 'Offered', symbol: '✓', tone: 'ok' },
  NO: { word: 'Not offered', symbol: '✕', tone: 'problem' },
  OOS: { word: 'Out of scope', symbol: 'OOS', tone: 'neutral' },
  NONE: { word: 'Not listed on this card', symbol: '?', tone: 'attention' },
};
export const answerWord = (answer) => (ANSWERS[answer] || ANSWERS.NONE).word;

export const TYPE_UNKNOWN = 'Type not set';

const codeKey = (code) => String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/** The facilities to show, by name: [{ code, name, label }]. Label is "Allen (THA)", or the code alone. */
export const facilityList = (entityLinks, names = {}) =>
  Object.keys(entityLinks || {})
    .map((code) => ({ code, name: names[code] || code, label: names[code] ? `${names[code]} (${code})` : code }))
    .sort((a, b) => a.name.localeCompare(b.name));

// The banner text the card builder writes when nobody typed a reason says
// nothing the row doesn't already say.
const BLANK_REASON = /^this procedure is out of scope for all entities\b/i;

// One stored card, read for the listed facilities.
//   status 'ok' | 'oos' (whole card out of scope) | 'unreadable'
const readOne = (read, html, facilities) => {
  let parsed;
  try {
    parsed = read(html);
  } catch {
    return { status: 'unreadable' };
  }
  if (parsed?.outOfScope) {
    const reason = String(parsed.outOfScopeReason || '').trim();
    return { status: 'oos', reason: BLANK_REASON.test(reason) ? '' : reason };
  }
  if (!parsed || !Array.isArray(parsed.entityMatrix)) return { status: 'unreadable' };

  const known = new Map(facilities.map((f) => [codeKey(f.code), f.code]));
  const answers = {};
  const unlisted = [];
  for (const row of parsed.entityMatrix) {
    const code = known.get(codeKey(row?.entity));
    if (!code) {
      if (row?.entity) unlisted.push(String(row.entity));
      continue;
    }
    answers[code] = { answer: ANSWERS[row.performs] ? row.performs : 'NONE', note: String(row.notes || '').trim() };
  }
  // No row for any facility we know: that was not a facility table.
  if (Object.keys(answers).length === 0) return { status: 'unreadable' };
  return { status: 'ok', answers, unlisted, matrix: parsed.entityMatrix };
};

const compare = (sch, cr) => {
  if (sch?.status !== 'ok' || cr?.status !== 'ok') return null;
  const list = matrixMismatches(sch.matrix, cr.matrix);
  if (list.length === 0) return null;
  return Object.fromEntries(list.map((m) => [codeKey(m.entity), { SCH: m.sch, CR: m.cr }]));
};

const searchText = (text) => String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * Returns derive(dbProcedures, facilities) -> rows, one per exam, by name:
 *   { baseName, type, search, SCH, CR, disagree }
 * SCH / CR: the card as read above, or null when the exam has no such card.
 * disagree: null, or { facility code: { SCH, CR } } (stored answers).
 *
 * An exam whose cards did not change keeps the same row object, so the grid
 * only redraws the rows a database update really touched.
 */
export const createDeriver = ({ readSch, readCr }) => {
  let previous = new Map();
  return (dbProcedures, facilities) => {
    const pairs = new Map();
    for (const p of dbProcedures || []) {
      if (typeof p?.Procedure !== 'string') continue;
      const isCR = p.Procedure.endsWith('_CR');
      const baseName = p.Procedure.replace(/_CR$|_SCH$/, '');
      // The folded out-of-scope list is stored like a card but is not an exam.
      if (!baseName || baseName === 'OUT_OF_SCOPE_PROCEDURES') continue;
      const pair = pairs.get(baseName) || { type: null, sch: null, cr: null };
      pair.type ??= p.ModalityId ?? null;
      if (isCR) pair.cr = p.Clinical_x0020_Review_x0020_Notes || p.Scheduling_x0020_Instructions || '';
      else pair.sch = p.Scheduling_x0020_Instructions || '';
      pairs.set(baseName, pair);
    }

    const codes = facilities.map((f) => f.code).join('|');
    const next = new Map();
    for (const [baseName, { type, sch, cr }] of pairs) {
      const old = previous.get(baseName);
      if (old && old.sch === sch && old.cr === cr && old.type === type && old.codes === codes) {
        next.set(baseName, old);
        continue;
      }
      const SCH = sch === null ? null : readOne(readSch, sch, facilities);
      const CR = cr === null ? null : readOne(readCr, cr, facilities);
      next.set(baseName, {
        sch, cr, type, codes,
        row: {
          baseName,
          type: MODALITY_NAME[type] || TYPE_UNKNOWN,
          search: searchText(baseName),
          SCH, CR,
          disagree: compare(SCH, CR),
        },
      });
    }
    previous = next;
    return [...next.values()].map((e) => e.row).sort((a, b) => a.baseName.localeCompare(b.baseName));
  };
};

export const examTypes = (rows) => [...new Set(rows.map((r) => r.type))].sort((a, b) => a.localeCompare(b));

export const disagreeTotal = (rows) => rows.filter((r) => r.disagree).length;

// "Some facility does not offer it": any answer other than Offered, whether
// the card says Not offered or Out of scope.
const notEverywhere = (card, facilities) =>
  card.status === 'oos' || facilities.some((f) => ['NO', 'OOS'].includes(card.answers[f.code]?.answer));

export const NO_FILTERS = { query: '', type: '', onlyDisagree: false, onlyNotOffered: false };
export const filtersOn = (f) => !!(searchText(f.query) || f.type || f.onlyDisagree || f.onlyNotOffered);

/**
 * The rows to show for one card (page), plus what must never vanish silently:
 * exams whose card can't be read and exams that have no such card. Those two
 * lists ignore the filters.
 */
export const selectRows = (rows, facilities, page, filters = NO_FILTERS) => {
  const words = searchText(filters.query).split(' ').filter(Boolean);
  const readable = rows.filter((r) => r[page] && r[page].status !== 'unreadable');
  return {
    total: readable.length,
    unreadable: rows.filter((r) => r[page]?.status === 'unreadable'),
    missing: rows.filter((r) => !r[page]),
    shown: readable.filter((r) =>
      words.every((w) => r.search.includes(w))
      && (!filters.type || r.type === filters.type)
      && (!filters.onlyDisagree || r.disagree)
      && (!filters.onlyNotOffered || notEverywhere(r[page], facilities))),
  };
};

/** What one card says about one facility: { answer, word, note, both }. */
export const readCell = (row, code, page) => {
  const card = row[page];
  const entry = card.status === 'oos' ? { answer: 'OOS', note: '' } : card.answers[code] || { answer: 'NONE', note: '' };
  const d = row.disagree?.[codeKey(code)];
  return {
    ...entry,
    word: answerWord(entry.answer),
    both: d ? `Scheduling: ${answerWord(d.SCH)}. Clinical review: ${answerWord(d.CR)}.` : '',
  };
};

/** How many of these exams each facility offers: { code: number }. */
export const offeredTotals = (rows, facilities, page) =>
  Object.fromEntries(facilities.map((f) => [
    f.code, rows.filter((r) => r[page].status === 'ok' && r[page].answers[f.code]?.answer === 'YES').length,
  ]));

/** One facility's exams by answer: { YES, NO, OOS, NONE }, each [{ row, cell }]. */
export const facilityStory = (rows, code, page) => {
  const story = { YES: [], NO: [], OOS: [], NONE: [] };
  for (const row of rows) {
    const cell = readCell(row, code, page);
    story[cell.answer].push({ row, cell });
  }
  return story;
};

// Notes keep links as [label](address). Split them so a view can draw the link.
const NOTE_LINK = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g;
export const noteParts = (note) => {
  const parts = [];
  let last = 0;
  for (const m of String(note || '').matchAll(NOTE_LINK)) {
    if (m.index > last) parts.push({ text: note.slice(last, m.index) });
    parts.push({ text: m[1], href: m[2] });
    last = m.index + m[0].length;
  }
  if (last < String(note || '').length) parts.push({ text: note.slice(last) });
  return parts;
};
