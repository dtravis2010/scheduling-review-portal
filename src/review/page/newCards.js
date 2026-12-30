// src/review/page/newCards.js — builds and saves the starting cards of a
// brand-new exam.
import { doc, writeBatch } from 'firebase/firestore';
import { db } from '../../firebase';
import { logEvent } from '../../audit';
import { buildCardHTML, buildCRCardHTML } from '../../cardBuilder';
import { DEFAULT_ENTITIES } from '../../cardParser';
import { toDocId } from '../../docIds';
import { STANDARD_ASAP_BULLETS, STANDARD_SPECIAL_NEEDS_BULLETS, STANDARD_STAT_BULLETS } from '../../standardCallouts';

// ModalityId → the modality text written on a new card (stored, so unchanged).
const MODALITY_ON_CARD = { 1: 'CT', 2: 'MRI', 3: 'GI / Fluoro', 4: 'Vascular Ultrasound', 5: 'Ultrasound' };

export const buildNewCards = ({ baseName, modalityId, makeSCH, makeCR }, entityLinks) => {
  const common = {
    outOfScope: false,
    outOfScopeReason: '',
    procedureName: baseName,
    modality: MODALITY_ON_CARD[modalityId] || 'CT',
    modalityDescription: '',
    headerImage: '',
    entityMatrix: DEFAULT_ENTITIES.map((entity) => ({ entity, performs: 'YES', notes: '' })),
  };
  const record = (suffix, sch, cr) => {
    const proc = `${baseName}${suffix}`;
    return {
      id: toDocId(proc),
      proc,
      data: {
        Entity0Id: 24,
        ModalityId: modalityId,
        Procedure: proc,
        Scheduling_x0020_Instructions: sch,
        Clinical_x0020_Review_x0020_Notes: cr,
      },
    };
  };
  const writes = [];
  if (makeSCH) {
    writes.push(record('_SCH', buildCardHTML({
      ...common,
      orderOptions: [],
      sharedEntityNotes: [],
      stat: [...STANDARD_STAT_BULLETS],
      asap: [...STANDARD_ASAP_BULLETS],
      specialNeeds: [...STANDARD_SPECIAL_NEEDS_BULLETS],
    }, entityLinks), ''));
  }
  if (makeCR) {
    writes.push(record('_CR', '', buildCRCardHTML({
      ...common,
      description: '',
      epicOrderables: [],
      tipSheets: [],
      standardCRNotes: '',
    }, entityLinks)));
  }
  return writes;
};

export const saveNewCards = async (writes, dbProcedures) => {
  const batch = writeBatch(db);
  for (const w of writes) {
    batch.set(doc(db, 'procedures', w.id), w.data, { merge: true });
    batch.set(doc(db, 'reviews', w.id), { comment: '', isFinished: false }, { merge: true });
  }
  await batch.commit();
  // The merge above can land on an existing card (a name that turns into the
  // same id, or a stale duplicate check): History records that as the update it
  // really is, with the old card as `before`. logEvent never throws.
  await Promise.all(writes.map((w) => {
    const existing = dbProcedures.find((p) => p.Procedure && toDocId(p.Procedure) === w.id);
    const before = existing
      ? Object.fromEntries(Object.keys(w.data).filter((k) => k in existing).map((k) => [k, existing[k]]))
      : null;
    return logEvent({
      coll: 'procedures', docId: w.id, label: w.proc,
      action: existing ? 'update' : 'create',
      before, after: w.data,
    });
  }));
};
