// examCache.js — keeps the converted live exam list (the output of
// cardsToExams: short text, not the card HTML) in this browser between visits,
// so most visits read nothing from Firestore.
//
// Browser storage can be blocked, full or hold something old or broken, so every
// access is guarded and anything that doesn't look like a saved exam list is
// ignored. Bump the version in the key when the record shape changes in a way
// older saved lists can't be shown with.
// Bump the version whenever cardsToExams() changes what it returns, so browsers
// don't keep showing records converted the old way for up to 30 minutes.
export const CACHE_KEY = 'findExam.liveExams.v1';

// A saved list younger than this is used as is, with no Firestore reads.
export const FRESH_MS = 30 * 60 * 1000;

const looksLikeExam = (e) => !!e && typeof e === 'object' && typeof e.id === 'string' && typeof e.name === 'string';

// Returns { exams, savedAt } or null.
export const readExamCache = () => {
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    const { exams, savedAt } = data || {};
    if (!Array.isArray(exams) || exams.length === 0 || !exams.every(looksLikeExam)) return null;
    if (!Number.isFinite(savedAt) || savedAt <= 0) return null;
    return { exams, savedAt };
  } catch {
    return null;
  }
};

// Returns true when saved. A full or blocked storage just means the next visit
// fetches again.
export const writeExamCache = (exams, savedAt = Date.now()) => {
  try {
    window.localStorage.setItem(CACHE_KEY, JSON.stringify({ exams, savedAt }));
    return true;
  } catch {
    try {
      // Don't leave an older list behind that would look current.
      window.localStorage.removeItem(CACHE_KEY);
    } catch {
      // Storage is unusable; nothing more to do.
    }
    return false;
  }
};

// A saved time in the future (clock changed) counts as stale, not fresh.
export const isFresh = (savedAt, now = Date.now()) => now >= savedAt && now - savedAt < FRESH_MS;
