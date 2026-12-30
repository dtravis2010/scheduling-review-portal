// src/cardLayout.js: what a stored card's HTML does and does not say about
// where the exam is offered.
//
// The parser (cardParser.js) answers "offered at every facility" for a card
// that has no facility table. That is a starting point for an editor, not
// something the card says. Any screen that shows, saves or exports facility
// answers asks here first whether they were read from the card or filled in.
import { DEFAULT_ENTITIES } from './cardParser';

let inertDoc = null;

// Looks for the facility table the way the parser finds it.
export const hasFacilityTable = (html) => {
  if (!html) return false;
  inertDoc ||= document.implementation.createHTMLDocument('');
  const div = inertDoc.createElement('div');
  div.innerHTML = html;
  const table = [...div.querySelectorAll('table')].find((t) => {
    const text = t.textContent.toLowerCase();
    return text.includes('entity') && text.includes('performs');
  });
  return !!table && [...table.querySelectorAll('tr')].slice(1).some((tr) => tr.querySelectorAll('td').length >= 3);
};

// The exact answer the parser gives when it finds no facility table.
export const isParserDefaultMatrix = (matrix) =>
  Array.isArray(matrix)
  && matrix.length === DEFAULT_ENTITIES.length
  && matrix.every((r, i) => r.entity === DEFAULT_ENTITIES[i] && r.performs === 'YES' && !r.notes);

// True when the facility answers in `parsed` (what parseCard / parseCRCard
// returned for `html`) were filled in by the parser and not read from the card.
export const facilityAnswersAssumed = (html, parsed) =>
  !!parsed && !parsed.outOfScope && isParserDefaultMatrix(parsed.entityMatrix) && !hasFacilityTable(html);
