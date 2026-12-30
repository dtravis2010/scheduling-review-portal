// examCache.js — keeps the converted live exam list (the output of
// cardsToExams: short text, not the card HTML) in this browser between visits,
// so most visits read nothing from Firestore.
//
// Browser storage can be blocked, full or hold something old or broken, so every
// access is guarded and anything that doesn't look like a saved exam list is
// ignored. Bump the version in the key when the record shape changes in a way
// older saved lists can't be shown with.
// v2: facilities carry crNote / noteUrl; exams carry tipSheets / epicOrderables,
// and clinicalReview holds only the card's notes.
// v3: exams carry about / columnsShifted / scopeConflict and the modality
// warning; each saved list also records the build that converted it.
// v4: exams carry facilitiesNotSet (a card with no facility table).
export const CACHE_KEY = 'findExam.liveExams.v4';
const OLD_KEYS = ['findExam.liveExams.v1', 'findExam.liveExams.v2', 'findExam.liveExams.v3'];

// A saved list younger than this is used as is, with no Firestore reads.
export const FRESH_MS = 30 * 60 * 1000;

const isText = (v) => typeof v === 'string';
const isTextList = (v) => Array.isArray(v) && v.every(isText);
const isFacility = (f) => !!f && typeof f === 'object' && isText(f.facilityId) && isText(f.availability)
  && (f.note === undefined || isText(f.note));

// A saved exam has everything the page reads without checking: a broken or
// hand-edited record would otherwise break the page or show half a card.
export const looksLikeExam = (e) => !!e && typeof e === 'object'
  && isText(e.id) && !!e.id && isText(e.name) && !!e.name
  && isTextList(e.aliases) && isTextList(e.orderables)
  && isTextList(e.scheduling) && isTextList(e.clinicalReview)
  && Array.isArray(e.facilities) && e.facilities.every(isFacility)
  && (e.category === undefined || isText(e.category))
  && (e.about === undefined || isTextList(e.about));

// Which build of the page converted a saved list. A list saved by another build
// may lack what this one shows (a new warning, a fixed reading of the cards),
// so it is read again instead of shown. In a production build this module's
// address carries a content hash, so it changes whenever the page is updated.
export const BUILD_ID = String(import.meta.url || '');

// Returns { exams, savedAt } or null.
export const readExamCache = (build = BUILD_ID) => {
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    const { exams, savedAt, build: savedBuild = '' } = data || {};
    if (savedBuild !== build) return null;
    if (!Array.isArray(exams) || exams.length === 0 || !exams.every(looksLikeExam)) return null;
    if (!Number.isFinite(savedAt) || savedAt <= 0) return null;
    return { exams, savedAt };
  } catch {
    return null;
  }
};

// Returns true when saved. A full or blocked storage just means the next visit
// fetches again.
export const writeExamCache = (exams, savedAt = Date.now(), build = BUILD_ID) => {
  try {
    // Older saved lists are never read again; free their space first.
    for (const key of OLD_KEYS) window.localStorage.removeItem(key);
  } catch {
    // Storage is blocked; the write below fails the same way.
  }
  try {
    window.localStorage.setItem(CACHE_KEY, JSON.stringify({ exams, savedAt, build }));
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

// Over a day old: the page says so plainly (the list may be missing changes).
export const OLD_MS = 24 * 60 * 60 * 1000;
export const isOld = (savedAt, now = Date.now()) => now - savedAt > OLD_MS;
