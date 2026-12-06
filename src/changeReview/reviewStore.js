// reviewStore.js — Firestore access for the Change review page (live builds only).
//   reviewItems/{groupId}      one doc per group: { order, name, description, items: [...] }
//                              seeded by scripts/seedReviewItems.mjs (never by the page)
//   reviewDecisions/{itemId}   one answer per item: { choice, note, by, at, groupId, exam, previous? }
//                              previous (optional) = the answer it replaced: { choice, note, by, at }
// The items stay out of the (public) repository; the page only reads them.
import { collection, doc, onSnapshot, writeBatch, setDoc } from 'firebase/firestore';
import { db } from '../firebase';

// Both watchers pass snapshot metadata: { fromCache } (true when the data did not come from the server,
// e.g. offline at start, so it must not be read as "no answers yet") and, for answers,
// { pendingIds } (answers written on this device that the server has not confirmed yet).
export const watchGroups = (onData, onError) =>
  onSnapshot(collection(db, 'reviewItems'), { includeMetadataChanges: true }, (snap) => {
    const groups = [];
    snap.forEach((d) => groups.push({ id: d.id, ...d.data() }));
    groups.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    onData(groups, { fromCache: snap.metadata.fromCache });
  }, onError);

export const watchDecisions = (onData, onError) =>
  onSnapshot(collection(db, 'reviewDecisions'), { includeMetadataChanges: true }, (snap) => {
    const out = {};
    const pendingIds = [];
    snap.forEach((d) => {
      out[d.id] = d.data();
      if (d.metadata.hasPendingWrites) pendingIds.push(d.id);
    });
    onData(out, { fromCache: snap.metadata.fromCache, pendingIds });
  }, onError);

export const saveDecision = (record) => setDoc(doc(db, 'reviewDecisions', record.itemId), record);

/** Save many answers (approve all remaining), in batches under Firestore's limits. */
export const saveDecisions = async (records) => {
  for (let i = 0; i < records.length; i += 200) {
    const batch = writeBatch(db);
    for (const r of records.slice(i, i + 200)) batch.set(doc(db, 'reviewDecisions', r.itemId), r);
    await batch.commit();
  }
};
