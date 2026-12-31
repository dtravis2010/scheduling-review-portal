// The Edit / Review addresses: what reviewHash writes, parseReviewHash reads.
import { describe, expect, it } from 'vitest';
import { isReviewHash, parseReviewHash, REVIEW_SECTIONS, reviewHash, sectionLabel } from './routes';

describe('review addresses', () => {
  it.each(REVIEW_SECTIONS.map((s) => s.page))('round-trips the %s section', (page) => {
    expect(parseReviewHash(reviewHash(page))).toEqual({ page, examName: '', edit: false });
  });

  it.each(['CT HEAD', 'CT ABD/PLV/CHEST', 'MRI 50% #2 & more?', 'Exam “é” – 日本'])('round-trips the exam name %s', (name) => {
    for (const page of ['SCH', 'CR']) {
      for (const edit of [true, false]) {
        const hash = reviewHash(page, name, { edit });
        expect(isReviewHash(hash)).toBe(true);
        expect(parseReviewHash(hash)).toEqual({ page, examName: name, edit });
      }
    }
  });

  it('keeps an exam name out of sections that don’t show one exam', () => {
    expect(reviewHash('OOS', 'CT HEAD', { edit: true })).toBe('#review/out-of-scope');
    expect(parseReviewHash('#review/history/CT%20HEAD/edit')).toEqual({ page: 'HISTORY', examName: '', edit: false });
  });

  it('uses a badly encoded name as typed instead of failing', () => {
    expect(parseReviewHash('#review/scheduling/%E0%A4%A/edit')).toEqual({ page: 'SCH', examName: '%E0%A4%A', edit: true });
  });

  it('opens Scheduling cards for an unknown section, in any letter case', () => {
    expect(parseReviewHash('#review/nope').page).toBe('SCH');
    expect(reviewHash('NOPE')).toBe('#review');
    expect(parseReviewHash('#REVIEW/Clinical-Review/').page).toBe('CR');
  });

  it('is only for review addresses', () => {
    for (const hash of ['', null, undefined, '#find', '#reviewer', '#change-review', 'review']) {
      expect(isReviewHash(hash)).toBe(false);
      expect(parseReviewHash(hash)).toBeNull();
    }
  });

  it('names a section, or gives back what it doesn’t know', () => {
    expect(sectionLabel('CR')).toBe('Clinical review cards');
    expect(sectionLabel('NOPE')).toBe('NOPE');
  });
});

describe('compare address', () => {
  it('round-trips an exam name and never opens an editor', () => {
    expect(reviewHash('COMPARE', 'CT ABD/PLV', { edit: true })).toBe('#review/compare/CT%20ABD%2FPLV');
    expect(parseReviewHash('#review/compare/CT%20ABD%2FPLV/edit')).toEqual({ page: 'COMPARE', examName: 'CT ABD/PLV', edit: false });
  });
  it('with no exam is the Scheduling cards', () => {
    expect(reviewHash('COMPARE')).toBe('#review');
    expect(parseReviewHash('#review/compare').page).toBe('SCH');
  });
});
