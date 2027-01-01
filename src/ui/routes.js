// src/ui/routes.js — the addresses of the Edit / Review pages, in one place.
//
//   #review                                  Scheduling cards (the default page)
//   #review/<section>                        one of the sections below
//   #review/<section>/<exam name>            that section, showing one exam
//   #review/<section>/<exam name>/edit       ... with its editor open
//   #review/compare/<exam name>              an exam's two cards side by side
//
// <exam name> is the card's base name (no _SCH / _CR), URI-encoded.
// Only the two card sections take an exam name.

export const REVIEW_HASH = '#review';

export const REVIEW_SECTIONS = [
  { page: 'SCH', slug: 'scheduling', label: 'Scheduling cards' },
  { page: 'CR', slug: 'clinical-review', label: 'Clinical review cards' },
  { page: 'OFFERED', slug: 'offered', label: 'Where exams are offered' },
  { page: 'OOS', slug: 'out-of-scope', label: 'Out of scope list' },
  { page: 'ENTITY_LINKS', slug: 'facilities', label: 'Facilities' },
  { page: 'HISTORY', slug: 'history', label: 'History' },
];

// Opened from a card (or the Where exams are offered grid), never a tab.
export const COMPARE_SECTION = { page: 'COMPARE', slug: 'compare', label: 'Compare the two cards' };

const ALL_SECTIONS = [...REVIEW_SECTIONS, COMPARE_SECTION];
const BY_PAGE = Object.fromEntries(ALL_SECTIONS.map((s) => [s.page, s]));
const BY_SLUG = Object.fromEntries(ALL_SECTIONS.map((s) => [s.slug, s]));
const CARD_PAGES = new Set(['SCH', 'CR']);
const NAMED_PAGES = new Set(['SCH', 'CR', 'COMPARE']);

/** Is this slug (as typed after "#review/") a page of Edit exams? */
export const isKnownSlug = (slug) => !slug || !!BY_SLUG[String(slug).toLowerCase()];

export const sectionLabel = (page) => BY_PAGE[page]?.label || page;

// True for "#review" and anything under it ("#review/...").
export const isReviewHash = (hash) => /^#review(\/.*)?$/i.test(String(hash || ''));

// The live site's other pages. Any other address that is not under #review
// (none, an old #find link, a typo) opens Edit exams on its first section.
const LIVE_OTHER_PAGES = new Set(['#help', '#change-review', '#change-review/cr']);
export const isLiveHomeAlias = (hash) =>
  !isReviewHash(hash) && !LIVE_OTHER_PAGES.has(String(hash || '').toLowerCase().replace(/\/+$/, ''));

// reviewHash('CR') -> "#review/clinical-review"
// reviewHash('SCH', 'CT ABD/PLV/CHEST', { edit: true }) -> "#review/scheduling/CT%20ABD%2FPLV%2FCHEST/edit"
// reviewHash('COMPARE', 'CT HEAD') -> "#review/compare/CT%20HEAD"
export const reviewHash = (page = 'SCH', examName = '', { edit = false } = {}) => {
  const section = BY_PAGE[page] || BY_PAGE.SCH;
  const name = NAMED_PAGES.has(section.page) ? String(examName || '').trim() : '';
  if (!name) return section.page === 'SCH' || section.page === 'COMPARE' ? REVIEW_HASH : `${REVIEW_HASH}/${section.slug}`;
  const editPart = edit && CARD_PAGES.has(section.page) ? '/edit' : '';
  return `${REVIEW_HASH}/${section.slug}/${encodeURIComponent(name)}${editPart}`;
};

// Returns null when the hash is not an Edit / Review address, otherwise
// { page, examName, edit }. An unknown section falls back to Scheduling cards.
export const parseReviewHash = (hash) => {
  if (!isReviewHash(hash)) return null;
  const parts = String(hash).replace(/^#review\/?/i, '').split('/').filter(Boolean);
  const section = BY_SLUG[(parts[0] || '').toLowerCase()] || BY_PAGE.SCH;
  let examName = '';
  let edit = false;
  if (NAMED_PAGES.has(section.page) && parts[1]) {
    try { examName = decodeURIComponent(parts[1]); } catch { examName = parts[1]; }
    edit = CARD_PAGES.has(section.page) && (parts[2] || '').toLowerCase() === 'edit';
  }
  // Compare with no exam named has nothing to show.
  if (section.page === 'COMPARE' && !examName.trim()) return { page: 'SCH', examName: '', edit: false };
  return { page: section.page, examName: examName.trim(), edit };
};
