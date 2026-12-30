// rebuildRun.js — rebuild every scheduling and clinical review card with the
// current facility list, so that:
//   1. Newly added facilities appear as offered (YES) on every card.
//   2. Removed facilities are dropped from every card.
//   3. Changed links reach the facility names on the cards.
//   4. Facilities end up in alphabetical order.
// Left exactly as stored: cards marked out of scope (they show no facility
// table) and cards that have no facility table at all. For the second kind the
// parser fills in "offered at every facility", which nobody has said.

import { doc, setDoc, collection, getDocs } from 'firebase/firestore';
import { db } from '../firebase';
import { logEvent, logBulk } from '../audit';
import { facilityAnswersNotOnCard } from '../cardLayout';
import { readCard } from '../cardRead';
import { buildCardHTML, buildCRCardHTML } from '../cardBuilder';
import { plainError } from './plainError';

// This many failed saves in a row means the connection or the database is the
// problem, not one card: stop instead of failing several hundred times.
export const MAX_FAILURES_IN_A_ROW = 5;

const readCards = async () => {
  const snap = await getDocs(collection(db, 'procedures'));
  const all = [];
  snap.forEach((d) => all.push({ id: d.id, data: d.data() }));
  return all;
};

// Lets the page draw and answer clicks between cards.
const breathe = () => new Promise((resolve) => setTimeout(resolve, 0));

// { result: 'empty' | 'olderForm' | 'outOfScope' | 'noFacilities' | 'same' } or { result: 'changed', fieldName, html, newHTML }
const rebuildOne = ({ id, data }, entityLinks) => {
  const isSCH = id.endsWith('_SCH');
  const fieldName = isSCH ? 'Scheduling_x0020_Instructions' : 'Clinical_x0020_Review_x0020_Notes';
  const html = data[fieldName] || '';
  // Some clinical review cards still hold their text in the scheduling field.
  // A rebuild has never touched those; count them apart so the summary does
  // not call them empty.
  if (!html) return { result: !isSCH && data.Scheduling_x0020_Instructions ? 'olderForm' : 'empty' };
  const parsed = readCard(isSCH ? 'SCH' : 'CR', html);
  if (parsed.outOfScope) return { result: 'outOfScope' };
  // Also an out of scope card with no kept contents: rebuilding it would write
  // "Offered everywhere" into the contents it keeps for later.
  if (facilityAnswersNotOnCard(html, parsed)) return { result: 'noFacilities' };
  const newHTML = isSCH ? buildCardHTML(parsed, entityLinks) : buildCRCardHTML(parsed, entityLinks);
  return newHTML === html ? { result: 'same' } : { result: 'changed', fieldName, html, newHTML };
};

// `noFacilities` lists names, because someone has to open each of those cards.
const newCounts = (total) => ({ total, done: 0, changed: 0, same: 0, outOfScope: 0, olderForm: 0, empty: 0, noFacilities: [], failed: [] });
const tally = (counts, result, name) => {
  if (result === 'noFacilities') counts.noFacilities.push(name);
  else counts[result] += 1;
};

// Reads only: how many cards a rebuild would change. Asked before the question
// so the person knows the size of what they are agreeing to.
export const previewRebuild = async (entityLinks) => {
  const all = await readCards();
  const counts = newCounts(all.length);
  for (const card of all) {
    try {
      tally(counts, rebuildOne(card, entityLinks).result, card.data.Procedure || card.id);
    } catch {
      counts.failed.push({ name: card.data.Procedure || card.id, reason: 'The card could not be read.' });
    }
    counts.done += 1;
    if (counts.done % 20 === 0) await breathe();
  }
  return counts;
};

// Writes. Reads the cards again first: someone may have saved one while the
// question was open. onProgress gets the running counts.
export const runRebuild = async (entityLinks, onProgress = () => {}) => {
  const all = await readCards();
  const counts = newCounts(all.length);
  const report = () => onProgress({ ...counts, failed: [...counts.failed] });
  report();
  let failuresInARow = 0;
  for (const card of all) {
    const { id, data } = card;
    const name = data.Procedure || id;
    let step = null;
    try {
      step = rebuildOne(card, entityLinks);
    } catch (e) {
      console.error(`Rebuild could not read ${id}:`, e);
      counts.failed.push({ name, reason: 'The card could not be read.' });
    }
    if (step?.result === 'changed') {
      const { fieldName, html, newHTML } = step;
      try {
        await setDoc(doc(db, 'procedures', id), { [fieldName]: newHTML }, { merge: true });
        // One record per card, with the text it had before: these records are
        // the only way History can put a card back. logEvent never throws, and
        // the saves above, one at a time, set the pace.
        void logEvent({
          coll: 'procedures', docId: id, label: name,
          action: 'update',
          before: { [fieldName]: html },
          after: { [fieldName]: newHTML },
        });
        counts.changed += 1;
        failuresInARow = 0;
      } catch (e) {
        console.error(`Rebuild could not save ${id}:`, e);
        counts.failed.push({ name, reason: plainError(e) });
        failuresInARow += 1;
      }
    } else if (step) {
      tally(counts, step.result, name);
    }
    counts.done += 1;
    if (counts.done % 10 === 0 || counts.done === counts.total) {
      report();
      await breathe();
    }
    if (failuresInARow >= MAX_FAILURES_IN_A_ROW) {
      report();
      return { ...counts, stopped: counts.done < counts.total };
    }
  }
  await logBulk('procedures', 'Regenerate all cards', {
    updated: counts.changed,
    skipped: counts.same + counts.outOfScope + counts.olderForm + counts.empty + counts.noFacilities.length,
    total: counts.total,
  });
  return { ...counts, stopped: false };
};
