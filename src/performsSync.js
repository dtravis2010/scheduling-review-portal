// performsSync.js — keeps one shared "Performs" answer (YES / NO / OOS) per
// entity across an exam's Scheduling and Clinical Review cards.
//
// When someone changes an entity's Performs on one card in Edit / Review, the
// same entity on the other card gets the same answer. Only the entities that
// were changed in this edit are copied, so differences nobody touched stay as
// they are (Find an exam flags them) and notes stay with their own card.

import { keptWording } from './performsText.js';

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
// { matrix, updated: [entity…], wordsDropped: [{ entity, words }] };
// `updated` is empty when nothing differed. A changed facility whose answer
// cell had extra words ("NO - except weekends") loses them, because they went
// with the old answer: `wordsDropped` lists those so the save question can say so.
export const applyPerforms = (matrix = [], changes = new Map()) => {
  const updated = [];
  const wordsDropped = [];
  const seen = new Set();
  const next = matrix.map((r) => {
    const k = key(r.entity);
    seen.add(k);
    const c = changes.get(k);
    if (!c || c.performs === r.performs) return r;
    updated.push(r.entity);
    const words = keptWording(r);
    if (words) wordsDropped.push({ entity: r.entity, words });
    const { performsText: _dropped, wordsFor: _for, ...rest } = r;
    return { ...rest, performs: c.performs };
  });
  for (const [k, c] of changes) {
    if (seen.has(k)) continue;
    next.push({ entity: c.entity, performs: c.performs, notes: '' });
    updated.push(c.entity);
  }
  return { matrix: next, updated, wordsDropped };
};
