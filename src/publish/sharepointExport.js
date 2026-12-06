// sharepointExport.js — read card HTML out of a Test Scheduling Reference export
// (the JSON the backup / REST read produces: { meta, items: [...] } or a bare
// array). Pure, shared by scripts/seedPublishedHashes.mjs and
// scripts/verifyPublished.mjs.

import { cleanProcedureName } from './canonical.js';

// Portal cards live on the "*" (all entities) rows: Entity0Id 24.
export const ALL_ENTITIES_ID = 24;

/**
 * Map procedure name (zero-width characters stripped) → stored HTML for the
 * all-entity _SCH / _CR rows. Names that appear on more than one such row are
 * reported in `duplicates` and left out, since the flow only updates the first.
 */
export const sharePointCards = (exported) => {
  const items = Array.isArray(exported) ? exported : (exported?.items || []);
  const seen = new Map();
  const duplicates = new Set();
  for (const it of items) {
    if (Number(it?.Entity0Id) !== ALL_ENTITIES_ID) continue;
    const name = cleanProcedureName(it.Procedure);
    if (!/_(SCH|CR)$/.test(name)) continue;
    if (seen.has(name)) duplicates.add(name);
    seen.set(name, { id: it.Id ?? it.ID ?? null, html: it.Scheduling_x0020_Instructions || '', modified: it.Modified || null });
  }
  for (const d of duplicates) seen.delete(d);
  return { cards: seen, duplicates: [...duplicates].sort() };
};
