// performsSync.js — keeps one shared "Performs" answer (YES / NO / OOS) per
// entity across an exam's Scheduling and Clinical Review cards.
//
// When someone changes an entity's Performs on one card in Edit / Review, the
// same entity on the other card gets the same answer. Only the entities that
// were changed in this edit are copied, so differences nobody touched stay as
// they are (Find an exam flags them) and notes stay with their own card.

const key = (entity) => String(entity || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

// Entities whose Performs changed between two versions of one card's matrix
// (including entities added in this edit). Returns Map(entityKey -> { entity, performs }).
export const changedPerforms = (before = [], after = []) => {
  const was = new Map(before.map((r) => [key(r.entity), r.performs]));
  const changes = new Map();
  for (const r of after) {
    const k = key(r.entity);
    if (k && was.get(k) !== r.performs) changes.set(k, { entity: r.entity, performs: r.performs });
  }
  return changes;
};

// The other card's matrix with those changes applied. Returns
// { matrix, updated: [entity…] }; `updated` is empty when nothing differed.
export const applyPerforms = (matrix = [], changes = new Map()) => {
  const updated = [];
  const seen = new Set();
  const next = matrix.map((r) => {
    const k = key(r.entity);
    seen.add(k);
    const c = changes.get(k);
    if (!c || c.performs === r.performs) return r;
    updated.push(r.entity);
    return { ...r, performs: c.performs };
  });
  for (const [k, c] of changes) {
    if (seen.has(k)) continue;
    next.push({ entity: c.entity, performs: c.performs, notes: '' });
    updated.push(c.entity);
  }
  return { matrix: next, updated };
};
