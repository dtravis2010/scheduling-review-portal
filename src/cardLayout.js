// src/cardLayout.js: what a stored card's HTML does and does not say about
// where the exam is offered.
//
// The parser (cardParser.js) answers "offered at every facility" for a card
// that has no facility table. That is a starting point for an editor, not
// something the card says. Any screen that shows, saves or exports facility
// answers asks here first whether they were read from the card or filled in.
import { DEFAULT_ENTITIES } from './cardParser';
import { OOS_PRESERVED_MARKER } from './cardBuilder';

let inertDoc = null;

const inert = (html) => {
  inertDoc ||= document.implementation.createHTMLDocument('');
  const div = inertDoc.createElement('div');
  div.innerHTML = html;
  return div;
};

// Looks for the facility table the way the parser finds it.
export const hasFacilityTable = (html) => {
  if (!html) return false;
  const table = [...inert(html).querySelectorAll('table')].find((t) => {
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

// A card that is out of scope everywhere shows no facility table, but the
// builder keeps the rest of the card (its facility answers too) in a hidden
// block, and the parser reads them from there.
const hasKeptContents = (html) =>
  !!html && html.includes(OOS_PRESERVED_MARKER) && !!inert(html).querySelector(`[${OOS_PRESERVED_MARKER}]`);

// Marking a card without a facility table out of scope would keep the filled-in
// answers in that hidden block, where they later pass for the card's own. So the
// block also keeps a mark that nobody set them. The builder stores any extra key
// of an out of scope card there, and the parser hands it back.
export const markFacilitiesNotSet = (data, notSet) => {
  const keep = !!data?.outOfScope && !!notSet;
  if (!data || !!data.facilitiesNotSet === keep) return data;
  const marked = { ...data };
  delete marked.facilitiesNotSet;
  if (keep) marked.facilitiesNotSet = true;
  return marked;
};

// True when nothing in the stored card gives its facility answers, so the ones
// in `parsed` (what parseCard / parseCRCard returned for `html`) were filled in
// by the parser, or kept with the mark above. Also true for an out of scope card with no kept contents: its
// editor would show every facility as Offered once out of scope is turned off.
export const facilityAnswersNotOnCard = (html, parsed) =>
  !!parsed && (parsed.facilitiesNotSet === true
    || (isParserDefaultMatrix(parsed.entityMatrix) && !hasFacilityTable(html) && !hasKeptContents(html)));

// True when the card, as it stands, would be shown, saved or exported with
// facility answers it does not give. An out of scope card is shown as out of
// scope, so it is not counted here.
export const facilityAnswersAssumed = (html, parsed) =>
  !!parsed && !parsed.outOfScope && facilityAnswersNotOnCard(html, parsed);
