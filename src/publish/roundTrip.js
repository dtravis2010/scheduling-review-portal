// roundTrip.js — the parse → rebuild path the old full export used, and the
// checks that decide when it is safe to use.
//
// The full export used to rebuild every card from its parsed fields so entity
// links picked up the latest URLs. Over the 368 real cards that rebuild drops
// visible text on one card (a free-text line the parser has no field for) and
// reformats the HTML of most others, so a rebuilt card never matches the hash of
// what was approved or published. Exports therefore send the STORED HTML, and
// only fall back to a rebuild when the rebuild changes entity links and nothing
// else a reader can see.
// Needs a DOM (cardParser uses document.createElement): the browser, jsdom in
// Vitest, or jsdom set up by a script.

import { parseCard, parseCRCard } from '../cardParser.js';
import { buildCardHTML, buildCRCardHTML } from '../cardBuilder.js';
import { canonicalHtml, canonicalText, portalCardHtml } from './canonical.js';

const isCRProc = (p) => String(p?.Procedure || '').endsWith('_CR');

/** Rebuild a procedure's card HTML through the editor's parser and builder. */
export const rebuildCardHtml = (p, entityLinks = {}) => {
  const html = portalCardHtml(p);
  return isCRProc(p)
    ? buildCRCardHTML(parseCRCard(html), entityLinks)
    : buildCardHTML(parseCard(html), entityLinks);
};

/** Sorted list of link targets in a card (canonical form). */
export const linkTargets = (html) =>
  [...canonicalHtml(html).matchAll(/<a\b[^>]*\shref="([^"]*)"/gi)].map((m) => m[1]).sort();

// Link targets other than the facility names' own links (the first cell of
// each facility table row, which a rebuild refreshes from the Facilities page).
let inertDoc = null;
const otherLinks = (html) => {
  inertDoc ||= document.implementation.createHTMLDocument('');
  const root = inertDoc.createElement('div');
  root.innerHTML = html || '';
  const table = [...root.querySelectorAll('table')]
    .find((t) => { const x = (t.textContent || '').toLowerCase(); return x.includes('entity') && x.includes('performs'); });
  if (table) {
    for (const tr of table.querySelectorAll('tr')) {
      const first = tr.querySelector('td');
      if (first) for (const a of first.querySelectorAll('a')) a.replaceWith(inertDoc.createTextNode(a.textContent || ''));
    }
  }
  return linkTargets(root.innerHTML).join('\n');
};

/**
 * Compare the stored card with its rebuild.
 * @returns {{ rebuilt: string|null, textChanged: boolean, linksChanged: boolean, error?: string }}
 */
export const compareRebuild = (p, entityLinks = {}) => {
  const stored = portalCardHtml(p);
  let rebuilt;
  try {
    rebuilt = rebuildCardHtml(p, entityLinks);
  } catch (e) {
    return { rebuilt: null, textChanged: true, linksChanged: false, error: e?.message || String(e) };
  }
  return {
    rebuilt,
    // A link outside the facility names (in an answer or a note) that the
    // rebuild would drop or change counts as changed content: only facility
    // links may differ for a rebuild to be sent.
    textChanged: canonicalText(stored) !== canonicalText(rebuilt)
      || otherLinks(stored) !== otherLinks(rebuilt),
    linksChanged: linkTargets(stored).join('\n') !== linkTargets(rebuilt).join('\n'),
  };
};

/**
 * HTML for the full (emergency) export: stored HTML, unless a rebuild only
 * refreshes entity links (same visible text). Always SharePoint-canonical.
 */
export const fullExportHtml = (p, entityLinks = {}) => {
  const stored = portalCardHtml(p);
  const hasLinks = entityLinks && Object.keys(entityLinks).length > 0;
  if (hasLinks) {
    const c = compareRebuild(p, entityLinks);
    if (c.rebuilt && c.linksChanged && !c.textChanged) return { html: canonicalHtml(c.rebuilt), source: 'rebuilt' };
  }
  return { html: canonicalHtml(stored), source: 'stored' };
};
