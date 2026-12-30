// src/review/page/filters.js — which exams the list shows and the counts next
// to each filter. Pure, so it is unit-tested in filters.spec.js.
import { matchesPublishFilter, PUBLISH_FILTERS } from '../../reviewHelpers';
import { toDocId } from '../../docIds';
import { cardKey, visibleText } from './cardIndex';

export const DEFAULT_FILTERS = {
  search: '',
  examType: 'All',
  status: 'pending', // 'pending' (To review) | 'finished' (Reviewed) | 'all'
  sharepoint: 'all', // one of PUBLISH_FILTERS
  comment: false,
  disagree: false,
};

export const SHAREPOINT_VALUES = PUBLISH_FILTERS.map((f) => f.value).filter((v) => v !== 'all');

/** Everything about each exam on this page that a filter can ask for. */
export const examFacts = ({ groups, page, cardHashes, publishState, reviewsDB, mismatchesByBase }) => {
  const facts = [];
  for (const group of groups) {
    const item = page === 'SCH' ? group.schItem : group.crItem;
    if (!item) continue;
    const dbKey = cardKey(group.baseName, page);
    const id = toDocId(item.Procedure);
    const review = reviewsDB[dbKey];
    facts.push({
      group,
      dbKey,
      name: group.baseName.toLowerCase(),
      html: page === 'SCH' ? item.Scheduling_x0020_Instructions : item.Clinical_x0020_Review_x0020_Notes,
      examType: group.ModalityId?.toString(),
      finished: !!review?.isFinished,
      comment: !!(review?.comment || '').trim(),
      disagree: !!mismatchesByBase[group.baseName],
      sharepoint: new Set(SHAREPOINT_VALUES.filter((v) => matchesPublishFilter(v, cardHashes[id], publishState[id]))),
    });
  }
  return facts;
};

const TESTS = {
  examType: (f, v) => v === 'All' || f.examType === v,
  status: (f, v) => v === 'all' || f.finished === (v === 'finished'),
  sharepoint: (f, v) => v === 'all' || f.sharepoint.has(v),
  comment: (f, v) => !v || f.comment,
  disagree: (f, v) => !v || f.disagree,
};

/**
 * Apply the filters. Each count says how many exams the list would show if that
 * choice were on together with the other active filters.
 * @returns {{ matching, listed, counts }} matching ignores To review / Reviewed.
 */
export const applyFilters = (facts, filters) => {
  const term = filters.search.toLowerCase().replace(/\s+/g, ' ').trim();
  const counts = { pending: 0, finished: 0, all: 0, comment: 0, disagree: 0, sharepoint: Object.fromEntries(SHAREPOINT_VALUES.map((v) => [v, 0])) };
  const matching = [];
  const listed = [];
  for (const f of facts) {
    if (term && !f.name.includes(term) && !visibleText(f.html).includes(term)) continue;
    const failed = Object.keys(TESTS).filter((k) => !TESTS[k](f, filters[k]));
    if (failed.length > 1) continue;
    const passesOthers = (k) => failed.length === 0 || failed[0] === k;
    if (passesOthers('status')) {
      matching.push(f);
      counts.all++;
      counts[f.finished ? 'finished' : 'pending']++;
    }
    if (f.comment && passesOthers('comment')) counts.comment++;
    if (f.disagree && passesOthers('disagree')) counts.disagree++;
    if (passesOthers('sharepoint')) f.sharepoint.forEach((v) => { counts.sharepoint[v]++; });
    if (failed.length === 0) listed.push(f);
  }
  return { matching, listed, counts };
};

/** Whole-section numbers for the "At a glance" strip. */
export const sectionTotals = (facts) => {
  const count = (test) => facts.filter(test).length;
  return {
    total: facts.length,
    pending: count((f) => !f.finished),
    comment: count((f) => f.comment),
    disagree: count((f) => f.disagree),
    needsApproval: count((f) => f.sharepoint.has('needsApproval')),
    ready: count((f) => f.sharepoint.has('ready')),
  };
};

/** True when anything besides the To review / Reviewed choice narrows the list. */
export const isNarrowed = (f) =>
  !!f.search.trim() || f.examType !== 'All' || f.sharepoint !== 'all' || f.comment || f.disagree;

// ---- remembered for the browser session, per section -------------------------

const STORAGE_KEY = 'edit-exams-filters';
const STATUSES = ['pending', 'finished', 'all'];

const clean = (saved) => {
  const s = saved && typeof saved === 'object' ? saved : {};
  return {
    search: typeof s.search === 'string' ? s.search : '',
    examType: typeof s.examType === 'string' ? s.examType : 'All',
    status: STATUSES.includes(s.status) ? s.status : 'pending',
    sharepoint: SHAREPOINT_VALUES.includes(s.sharepoint) ? s.sharepoint : 'all',
    comment: s.comment === true,
    disagree: s.disagree === true,
  };
};

export const loadFilters = () => {
  let saved = {};
  try { saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY)) || {}; } catch { /* storage off or unreadable: start fresh */ }
  return { SCH: clean(saved.SCH), CR: clean(saved.CR) };
};

export const saveFilters = (all) => {
  try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(all)); } catch { /* storage off: filters just aren't remembered */ }
};
