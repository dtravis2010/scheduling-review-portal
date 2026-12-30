// src/availability/readCards.js: reads a stored card's facility answers with
// the site's own parser, once per card (cached by its HTML).
import { parseCard, parseCRCard } from '../cardParser';
import { facilityAnswersAssumed } from '../cardLayout';

// The parser answers "Offered everywhere" for a card that has no facility
// table. That is a safe starting point for its editor but not something the
// card says, so such a card is treated as unreadable here (see cardLayout.js).
const cachedReader = (parse) => {
  const cache = new Map();
  return (html) => {
    let card = cache.get(html);
    if (!card) {
      const parsed = parse(html);
      const { outOfScope, outOfScopeReason, entityMatrix } = parsed;
      const assumed = facilityAnswersAssumed(html, parsed);
      card = { outOfScope: !!outOfScope, outOfScopeReason, entityMatrix: assumed ? null : entityMatrix };
      if (cache.size > 1500) cache.clear();
      cache.set(html, card);
    }
    return card;
  };
};

export const readSch = cachedReader(parseCard);
export const readCr = cachedReader(parseCRCard);
