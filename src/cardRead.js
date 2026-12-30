// src/cardRead.js: reads a stored card for anything that will build it again
// (the editor, the copy to the matching card, "Rebuild every card").
//
// The parser (cardParser.js) looks for a box's bullets by walking outwards
// from the box's heading. A box the builder wrote with no bullets holds the
// text "N/A" and no list, so the walk carries on and comes back with the next
// list it meets: another box's bullets. Building the card again would then
// store those bullets in the empty box. Here an empty box reads back empty.
import { parseCard, parseCRCard } from './cardParser';

const BULLET_BOXES = [
  ['stat', 'STAT Orders'],
  ['asap', 'ASAP / Same Day / Next Day (Non-STAT)'],
  ['specialNeeds', 'Special Needs'],
];

const squash = (text) => (text || '').replace(/\s+/g, ' ').trim().toLowerCase();

let inertDoc = null;

// The boxes in `html` that the builder wrote empty: a heading, then "N/A", and
// no list. Anything else (an older layout, a box with bullets) is left to the
// parser.
export const emptyBulletBoxes = (html) => {
  if (!html || !html.includes('N/A')) return [];
  inertDoc ||= document.implementation.createHTMLDocument('');
  const root = inertDoc.createElement('div');
  root.innerHTML = html;
  const leaves = [...root.querySelectorAll('div')].filter((d) => d.childElementCount === 0);
  return BULLET_BOXES.filter(([, heading]) => {
    const wanted = squash(heading);
    return leaves.some((leaf) => {
      const box = leaf.parentElement;
      if (squash(leaf.textContent) !== wanted || !box || box === root || box.querySelector('ul')) return false;
      return squash(box.textContent) === `${wanted}n/a`;
    });
  }).map(([key]) => key);
};

export const readSchCard = (html) => {
  const parsed = parseCard(html || '');
  const empty = emptyBulletBoxes(html);
  if (!empty.length) return parsed;
  const fixed = { ...parsed };
  empty.forEach((key) => { fixed[key] = []; });
  return fixed;
};

// Clinical review cards have no bullet boxes; this is here so callers have one
// way in for both cards.
export const readCrCard = (html) => parseCRCard(html || '');

// `page` is 'SCH' or 'CR'.
export const readCard = (page, html) => (page === 'SCH' ? readSchCard(html) : readCrCard(html));
