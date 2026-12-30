// findings.js — the numbers and the "things to look at" on the first step.
//
// Everything here is read from what buildBotPayload returned (rows and stats)
// plus the card names; no rule is added that the export does not already apply.
import { reviewHash } from '../ui/routes.js';
import { plural } from './words.js';

const isExam = (row) => row.RecordType === 'Exam';
const hasOfferedAt = (row) => (row.OfferedAt || []).length > 0;

// The export names a card with "/" written as "-"; links need the real name.
export const exportBase = (procedure) => String(procedure).replace(/\/+/g, '-').replace(/_(SCH|CR)$/, '');

/**
 * export base name -> { name, hasScheduling, facilitiesAssumed } for every card.
 * `assumed` is what assumedFacilityCards() returned: cards with no facility table.
 */
export const indexCards = (dbProcedures, assumed = new Set()) => {
  const cards = new Map();
  for (const p of dbProcedures || []) {
    if (!/_(SCH|CR)$/.test(p?.Procedure || '')) continue;
    const base = exportBase(p.Procedure);
    const card = cards.get(base) || { name: p.Procedure.replace(/_(SCH|CR)$/, ''), hasScheduling: false, facilitiesAssumed: assumed.has(base) };
    if (p.Procedure.endsWith('_SCH')) {
      card.hasScheduling = true;
      card.name = p.Procedure.replace(/_SCH$/, '');
    }
    cards.set(base, card);
  }
  return cards;
};

/** The card a row was made from, or '' for an entry of the out of scope list. */
export const baseOfRow = (row) => {
  const source = String(row.SourceDocument || '');
  return /^Portal cards (.+?)_SCH \/ \1_CR\b/.exec(source)?.[1]
    || /^Portal card (.+) \(OOS banner, exported /.exec(source)?.[1]
    || '';
};

// An exam with only a clinical review card has no scheduling editor to open.
const cardLink = (base, cards) => {
  const card = cards.get(base);
  if (!card) return '';
  return reviewHash(card.hasScheduling ? 'SCH' : 'CR', card.name, { edit: true });
};

/** True when the row's facilities were filled in because its card lists none. */
export const facilitiesAssumed = (row, cards) =>
  isExam(row) && !!cards.get(baseOfRow(row))?.facilitiesAssumed;

export const rowLink = (row, cards) => {
  const base = baseOfRow(row);
  return base ? cardLink(base, cards) : reviewHash('OOS');
};

const cardItem = (base, cards, note = '') => ({
  key: base, name: cards.get(base)?.name || base, href: cardLink(base, cards), note,
});

const rowItem = (row, cards, note = '') => {
  const card = cards.get(baseOfRow(row))?.name;
  const cardNote = card && card.toUpperCase() !== row.Title ? `Card: ${card}.` : '';
  return { key: row.RowKey, name: row.Title, href: rowLink(row, cards), note: [note, cardNote].filter(Boolean).join(' ') };
};

// stats.skipped holds "<name>: <reason>". A card name can hold a colon itself,
// so the known names are tried before splitting on the first one.
const splitSkipped = (text, cards) => {
  const known = [...cards.keys()].filter((base) => text.startsWith(`${base}: `)).sort((a, b) => b.length - a.length)[0];
  const at = known ? known.length : text.indexOf(': ');
  return at < 0 ? { name: text, reason: '' } : { name: text.slice(0, at), reason: text.slice(at + 2) };
};

const skippedItem = (text, cards) => {
  const { name, reason } = splitSkipped(text, cards);
  if (reason === 'no SCH card') return cardItem(name, cards, 'It has no scheduling card to send.');
  if (reason === 'OOS duplicate of an exam row') {
    return {
      key: `oos-${name}`, name, href: reviewHash('OOS'),
      note: 'This out of scope entry is left out because the file already has an out of scope row with this name.',
    };
  }
  return cardItem(name, cards, `The card could not be read${reason ? ` (${reason})` : ''}.`);
};

// stats.merges / stats.separated hold "<card> -> <row name>".
const pairItem = (text, cards, describe) => {
  const at = text.lastIndexOf(' -> ');
  return cardItem(text.slice(0, at), cards, describe(text.slice(at + 4)));
};

/** The export's own review notes, in words a supervisor would use. */
export const plainReviewNote = (reviewNote) =>
  String(reviewNote || '').split('; ').map((part) => {
    const code = /^unknown entity code "(.*)"$/.exec(part);
    if (code) return code[1] ? `The card lists a facility the export doesn't recognise: "${code[1]}".` : 'The card has a facility row with no facility name.';
    if (part === 'no entity offers it and no exception lines') return 'No facility offers it and the card has no facility notes.';
    return '';
  }).filter(Boolean).join(' ');

const lists = ({ rows, stats }, cards) => ({
  exams: rows.filter(isExam).map((r) => rowItem(r, cards)),
  outOfScope: rows.filter((r) => !isExam(r)).map((r) => rowItem(r, cards)),
  needsReview: rows.filter((r) => r.Status === 'Needs review').map((r) => rowItem(r, cards, plainReviewNote(r.ReviewNote))),
  skipped: stats.skipped.map((t) => skippedItem(t, cards)),
  merges: stats.merges.map((t) => pairItem(t, cards, (title) => `Its other names were added to ${title}.`)),
  separated: stats.separated.map((t) => pairItem(t, cards, (title) => `Sent as its own row, named ${title}.`)),
});

/** Summary lines: { id, count, label, meaning, items }. The last three only when they happened. */
export const buildSummary = (built, cards) => {
  const { stats } = built;
  const items = lists(built, cards);
  return [
    { id: 'exams', count: stats.exams, label: 'Exams', meaning: 'One row for each exam card.', items: items.exams },
    { id: 'outOfScope', count: stats.outOfScope, label: 'Out of scope', meaning: 'The out of scope list, plus any exam card marked out of scope.', items: items.outOfScope },
    { id: 'needsReview', count: stats.needsReview, label: 'Marked “Needs review”', meaning: 'Sent with the others, but marked because something on the card looks incomplete.', items: items.needsReview },
    { id: 'skipped', count: stats.skipped.length, label: 'Left out', meaning: 'These are not in the file.', items: items.skipped, optional: true },
    { id: 'merges', count: stats.merges.length, label: 'Combined', meaning: 'Two cards share one name, so only the first card’s guidance is sent.', items: items.merges, optional: true },
    { id: 'separated', count: stats.separated.length, label: 'Kept separate', meaning: 'Different cards that share a name in the bot’s list. Each one gets its own row.', items: items.separated, optional: true },
  ].filter((line) => !line.optional || line.count > 0);
};

/** Things to look at: { id, tone, title, meaning, items }, only those with something in them. */
export const buildFindings = (built, cards) => {
  const { rows } = built;
  const items = lists(built, cards);
  const examRows = rows.filter(isExam);
  const outOfScopeTitles = new Set(rows.filter((r) => !isExam(r)).map((r) => r.Title));
  const nowhere = examRows.filter((r) => !hasOfferedAt(r));
  const assumed = examRows.filter((r) => facilitiesAssumed(r, cards));
  const both = examRows.filter((r) => outOfScopeTitles.has(r.Title));
  const longNotes = rows
    .map((r) => ({ row: r, codes: [...String(r.ReviewNote || '').matchAll(/([A-Z]+) note > 200 chars/g)].map((m) => m[1]) }))
    .filter(({ codes }) => codes.length);
  const noMatchNames = rows.filter((r) => !r.MatchKey);
  const fromList = rows.some((r) => !isExam(r) && !baseOfRow(r));
  const n = (list, one, many) => plural(list.length, one, many);

  return [
    !fromList && {
      id: 'noOutOfScopeList', tone: 'attention', title: 'No rows from the out of scope list',
      meaning: 'The list was empty, or had not loaded, when this was checked. If you expected entries, close this panel and look at the Out of scope list.',
      items: [], always: true,
    },
    { id: 'skipped', tone: 'problem', title: `${n(items.skipped, 'item is', 'items are')} left out of the file`, meaning: 'Each one says why. The rest of the file is not affected.', items: items.skipped },
    {
      id: 'assumed', tone: 'attention', title: `${n(assumed, 'exam has', 'exams have')} no facility table on the card`,
      meaning: `The file says ${assumed.length === 1 ? 'it is' : 'each one is'} offered at every facility. Open the card and set where it is offered.`,
      items: assumed.map((r) => rowItem(r, cards)),
    },
    { id: 'needsReview', tone: 'attention', title: `${n(items.needsReview, 'row is', 'rows are')} marked “Needs review”`, meaning: 'These are sent. Fix the card first if the answer matters now.', items: items.needsReview },
    { id: 'nowhere', tone: 'attention', title: `${n(nowhere, 'exam is', 'exams are')} not offered at any facility`, meaning: 'Check that this is right.', items: nowhere.map((r) => rowItem(r, cards)) },
    { id: 'both', tone: 'attention', title: `${n(both, 'exam is', 'exams are')} also listed as out of scope`, meaning: 'The file holds two rows for these: one as an exam, one as out of scope.', items: both.map((r) => rowItem(r, cards)) },
    { id: 'merges', tone: 'attention', title: `${n(items.merges, 'card was', 'cards were')} combined with another card`, meaning: 'Two cards have the same name. Only the first card’s guidance is sent.', items: items.merges },
    { id: 'longNotes', tone: 'info', title: `${n(longNotes, 'exam has', 'exams have')} a very long facility note`, meaning: 'Over 200 characters. The whole note is still sent.', items: longNotes.map(({ row, codes }) => rowItem(row, cards, `Facility: ${codes.join(', ')}.`)) },
    { id: 'noMatchNames', tone: 'info', title: `${n(noMatchNames, 'row has', 'rows have')} too many other names for the bot’s name-matching field`, meaning: 'That one field is left out of the file. The full list of names is still sent.', items: noMatchNames.map((r) => rowItem(r, cards)) },
  ].filter((f) => f && (f.always || f.items.length > 0));
};
