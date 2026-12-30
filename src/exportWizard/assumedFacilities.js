// assumedFacilities.js — which cards have no facility table of their own.
//
// The card reader answers "offered at every facility" for such a card and the
// export carries that answer. The file stays as it is; the panel points it out.
// Needs a browser (it reads card HTML), so findings.js only sees the result.
import { facilityAnswersAssumed, hasFacilityTable } from '../cardLayout';
import { parseCard } from '../cardParser';
import { exportBase } from './findings';

const isAssumed = (html) => {
  // Most cards have the list; only the others are read in full.
  if (!html || hasFacilityTable(html)) return false;
  try {
    return facilityAnswersAssumed(html, parseCard(html));
  } catch {
    return false; // the export leaves this card out and says so itself
  }
};

/** Export base names of the scheduling cards whose facility answers were filled in. */
export const assumedFacilityCards = (dbProcedures) => {
  const assumed = new Set();
  for (const p of dbProcedures || []) {
    if (!/_SCH$/.test(p?.Procedure || '')) continue;
    const base = exportBase(p.Procedure);
    // Two cards can share an export name; the export uses the last one.
    if (isAssumed(p.Scheduling_x0020_Instructions)) assumed.add(base);
    else assumed.delete(base);
  }
  return assumed;
};
