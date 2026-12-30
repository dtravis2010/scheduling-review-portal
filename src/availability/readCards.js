// src/availability/readCards.js: reads a stored card's facility answers with
// the site's own parser, once per card (cached by its HTML).
import { parseCard, parseCRCard, DEFAULT_ENTITIES } from '../cardParser';

let inertDoc = null;

// The parser answers "Offered everywhere" for a card that has no facility
// table. That is a safe starting point for its editor but not something the
// card says, so look for the table (the way the parser finds it) before
// believing that exact answer.
const hasFacilityTable = (html) => {
  inertDoc ||= document.implementation.createHTMLDocument('');
  const div = inertDoc.createElement('div');
  div.innerHTML = html;
  const table = [...div.querySelectorAll('table')].find((t) => {
    const text = t.textContent.toLowerCase();
    return text.includes('entity') && text.includes('performs');
  });
  return !!table && [...table.querySelectorAll('tr')].slice(1).some((tr) => tr.querySelectorAll('td').length >= 3);
};

const isParserDefault = (matrix) =>
  matrix.length === DEFAULT_ENTITIES.length
  && matrix.every((r, i) => r.entity === DEFAULT_ENTITIES[i] && r.performs === 'YES' && !r.notes);

const cachedReader = (parse) => {
  const cache = new Map();
  return (html) => {
    let card = cache.get(html);
    if (!card) {
      const { outOfScope, outOfScopeReason, entityMatrix } = parse(html);
      const assumed = !outOfScope && isParserDefault(entityMatrix) && !hasFacilityTable(html);
      card = { outOfScope: !!outOfScope, outOfScopeReason, entityMatrix: assumed ? null : entityMatrix };
      if (cache.size > 1500) cache.clear();
      cache.set(html, card);
    }
    return card;
  };
};

export const readSch = cachedReader(parseCard);
export const readCr = cachedReader(parseCRCard);
