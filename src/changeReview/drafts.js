// drafts.js — typed Change / Comment text that is not saved yet, per item.
// Kept in memory and in sessionStorage (this tab only), keyed by item id and stored with the exam name;
// a draft whose exam name no longer matches the item is ignored (the items were re-seeded).
export const DRAFT_MODES = ['change', 'comment'];
const KEY = 'changeReviewDrafts';

export const loadDrafts = () => {
  try {
    const v = JSON.parse(window.sessionStorage.getItem(KEY) || '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
};

export const storeDrafts = (drafts) => {
  try {
    if (Object.keys(drafts).length) window.sessionStorage.setItem(KEY, JSON.stringify(drafts));
    else window.sessionStorage.removeItem(KEY);
  } catch { /* private mode or full: drafts stay in memory only */ }
};

/** The draft for this item, or null (none, or stored for a different exam). */
export const draftFor = (drafts, item) => {
  const d = drafts?.[item?.id];
  return d && typeof d === 'object' && d.exam === item.exam ? d : null;
};

/** Typed text for one mode, or null when nothing was typed for it. */
export const draftText = (drafts, item, mode) => {
  const t = draftFor(drafts, item)?.[mode];
  return typeof t === 'string' ? t : null;
};

export const withDraft = (drafts, item, mode, text) => ({
  ...drafts,
  [item.id]: { ...(draftFor(drafts, item) || {}), exam: item.exam, [mode]: text },
});

/** Drops one mode's draft (or the whole item's when mode is left out). */
export const withoutDraft = (drafts, itemId, mode) => {
  if (!drafts?.[itemId]) return drafts;
  const out = { ...drafts };
  const rest = mode ? { ...out[itemId] } : {};
  if (mode) delete rest[mode];
  if (DRAFT_MODES.some((m) => typeof rest[m] === 'string')) out[itemId] = rest;
  else delete out[itemId];
  return out;
};
