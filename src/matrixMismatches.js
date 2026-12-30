// matrixMismatches.js — where an exam's two cards disagree about a facility.
// No imports on purpose: this is used by plain Node tests as well as the site.

const entityKey = (entity) => String(entity || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const answer = (p) => String(p || '').trim().toUpperCase();

/**
 * Entities whose YES / NO / OOS answer differs between an exam's Scheduling
 * and Clinical Review cards. An entity listed on only one card is not a
 * disagreement. Returns [{ entity, sch, cr }].
 */
export const matrixMismatches = (schMatrix = [], crMatrix = []) => {
  const cr = new Map((crMatrix || []).map((r) => [entityKey(r.entity), r]));
  const out = [];
  for (const r of schMatrix || []) {
    const k = entityKey(r.entity);
    const other = cr.get(k);
    if (!k || !other) continue;
    if (answer(r.performs) !== answer(other.performs)) {
      out.push({ entity: r.entity, sch: answer(r.performs) || '—', cr: answer(other.performs) || '—' });
    }
  }
  return out;
};
