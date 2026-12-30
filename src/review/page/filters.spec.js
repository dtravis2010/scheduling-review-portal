// @vitest-environment jsdom
import { beforeEach, describe, expect, test } from 'vitest';
import { groupExams } from './cardIndex';
import { applyFilters, DEFAULT_FILTERS, examFacts, isNarrowed, loadFilters, saveFilters, sectionTotals } from './filters';

const card = (name, ModalityId, html = '') => ({ Procedure: `${name}_SCH`, ModalityId, Scheduling_x0020_Instructions: html });
const facts = examFacts({
  groups: groupExams([
    card('CT HEAD', 1, '<p>Call &amp; book</p>'),
    card('CT CHEST', 1),
    card('MRI BRAIN', 2),
    { Procedure: 'CR ONLY_CR', ModalityId: 1 },
  ]),
  page: 'SCH',
  cardHashes: { 'CT HEAD_SCH': 'a', 'CT CHEST_SCH': 'b', 'MRI BRAIN_SCH': 'c' },
  publishState: { 'CT HEAD_SCH': { publishedHash: 'old', approvedHash: 'a' }, 'MRI BRAIN_SCH': { publishedHash: 'c' } },
  reviewsDB: { 'CT CHEST_SCH': { isFinished: true, comment: 'x' }, 'MRI BRAIN_SCH': { comment: '  ' } },
  mismatchesByBase: { 'CT CHEST': [{}] },
});
const names = (list) => list.map((f) => f.group.baseName);
const run = (patch) => applyFilters(facts, { ...DEFAULT_FILTERS, ...patch });

describe('exam list filters', () => {
  test('only exams with a card in this section, split by Review done', () => {
    expect(names(run({ status: 'all' }).listed)).toEqual(['CT HEAD', 'CT CHEST', 'MRI BRAIN']);
    expect(names(run({}).listed)).toEqual(['CT HEAD', 'MRI BRAIN']);
    expect(names(run({ status: 'finished' }).listed)).toEqual(['CT CHEST']);
  });

  test('a count is what the list shows once that choice is on', () => {
    const patches = { comment: { comment: true }, disagree: { disagree: true }, pending: { status: 'pending' }, finished: { status: 'finished' }, all: { status: 'all' } };
    for (const base of [{}, { status: 'all' }, { status: 'all', examType: '1' }, { status: 'all', sharepoint: 'changed' }, { search: 'ct', status: 'finished' }]) {
      const { counts } = run(base);
      for (const [key, patch] of Object.entries(patches)) expect(counts[key]).toBe(run({ ...base, ...patch }).listed.length);
      for (const [value, n] of Object.entries(counts.sharepoint)) expect(n).toBe(run({ ...base, sharepoint: value }).listed.length);
    }
  });

  test('search matches the name or visible text; matching ignores the review status', () => {
    expect(names(run({ search: 'call &  book' }).listed)).toEqual(['CT HEAD']);
    expect(names(run({ search: 'ct' }).matching)).toEqual(['CT HEAD', 'CT CHEST']);
  });

  test('section totals', () => {
    expect(sectionTotals(facts)).toEqual({ total: 3, pending: 2, comment: 1, disagree: 1, needsApproval: 1, ready: 1 });
  });
});

describe('remembered filters', () => {
  beforeEach(() => sessionStorage.clear());

  test('are kept per section, and bad saved values fall back to the defaults', () => {
    saveFilters({ SCH: { ...DEFAULT_FILTERS, search: 'ct' }, CR: { status: 'nope', sharepoint: 'gone', comment: 'yes' } });
    expect(loadFilters()).toEqual({ SCH: { ...DEFAULT_FILTERS, search: 'ct' }, CR: DEFAULT_FILTERS });
    sessionStorage.setItem('edit-exams-filters', '{broken');
    expect(loadFilters().SCH).toEqual(DEFAULT_FILTERS);
  });

  test('To review / Reviewed is a view, not a narrowing filter', () => {
    expect(isNarrowed({ ...DEFAULT_FILTERS, status: 'finished' })).toBe(false);
    expect(isNarrowed({ ...DEFAULT_FILTERS, comment: true })).toBe(true);
  });
});
