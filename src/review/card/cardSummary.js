// cardSummary.js — the one-line summary on a collapsed exam card, read from the
// card itself. Parsing is the slow part, so each card HTML is parsed only once.
import { parseCard, parseCRCard } from '../../cardParser';
import { FACILITY_NAMES } from '../../lookup/liveExams';

const MAX_CACHED = 1500;
const MAX_NAMED = 4; // more facilities than this and the line gives the count only
// The heading of the facility table's answer column (not the word in a note).
const PERFORMS_HEADING = /<t[hd]\b[^>]*>(?:\s|<[^>]+>|&nbsp;)*performs\b/i;
const cache = new Map();

const names = (rows) => rows.map((r) => FACILITY_NAMES[r.entity] || r.entity).join(', ');

const summarize = (html, page) => {
  if (!html) return 'This card is empty';
  let card;
  try {
    card = page === 'SCH' ? parseCard(html) : parseCRCard(html);
  } catch {
    return 'No summary for this card. Open it to read it';
  }
  if (card.outOfScope) return 'Out of scope for every facility';
  // The parser fills in "offered everywhere" when a card has no facility table (an
  // older layout); saying that here would state something the card doesn't.
  if (!PERFORMS_HEADING.test(html)) return 'No facility list on this card. Open it to see where it is offered';

  const rows = card.entityMatrix || [];
  const offered = rows.filter((r) => r.performs === 'YES');
  const no = rows.filter((r) => r.performs === 'NO');
  const oos = rows.filter((r) => r.performs === 'OOS');
  const total = `${rows.length} ${rows.length === 1 ? 'facility' : 'facilities'}`;
  if (offered.length === rows.length) return `Offered at all ${total}`;
  if (offered.length === 0) return `Not offered at any of ${total}`;
  const parts = [`Offered at ${offered.length} of ${total}`];
  if (no.length + oos.length <= MAX_NAMED) {
    if (no.length) parts.push(`Not at ${names(no)}`);
    if (oos.length) parts.push(`Out of scope at ${names(oos)}`);
  } else if (offered.length <= MAX_NAMED) {
    parts.push(`Only at ${names(offered)}`);
  }
  return parts.join('. ');
};

export const cardSummary = (html, page) => {
  const key = `${page}:${html || ''}`;
  const known = cache.get(key);
  if (known !== undefined) return known;
  // Every save adds an entry; start over rather than grow without end.
  if (cache.size >= MAX_CACHED) cache.clear();
  const line = summarize(html, page);
  cache.set(key, line);
  return line;
};
