// src/review/page/resultText.js — small wording helpers for dialogs and results.

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The first `max` items, then "…and N more". */
export const shortList = (items, max) =>
  (items.length > max ? [...items.slice(0, max), `…and ${items.length - max} more`] : items);

export const PAGE_CARD = { SCH: 'scheduling', CR: 'clinical review' };

/** "CT HEAD_SCH" → "CT HEAD (scheduling)" */
export const cardLabel = (procedure) => {
  const m = /^(.*)_(SCH|CR)$/.exec(String(procedure ?? ''));
  return m ? `${m[1]} (${PAGE_CARD[m[2]]})` : String(procedure ?? '');
};
