// @vitest-environment jsdom
// Find an exam on real cards: a few production cards (CT EXT LOWER, its MAKO
// protocol, MRI BRAIN) plus one out-of-scope entry.
import { describe, expect, test } from 'vitest';
import fixture from './test/liveCards.fixture.json';
import { cardsToExams, LIVE_FACILITIES } from './liveExams';
import { searchExams } from './search';
import { buildBotPayload } from '../botExport';

const exams = cardsToExams(fixture);
const byName = (name) => exams.find((e) => e.name === name);
const names = (query, opts = {}) => searchExams(exams, { query, ...opts }).results.map((m) => m.exam.name);

describe('real cards in Find an exam', () => {
  test('one record per card pair plus the out-of-scope entry', () => {
    expect(exams.map((e) => e.name).sort()).toEqual(
      ['ANAL ULTRASOUND', 'CT EXT LOWER', 'CT EXT LOWER MAKO BOLLINGER', 'MRI BRAIN'],
    );
  });

  test('MAKO is a special protocol under CT EXT LOWER', () => {
    const mako = byName('CT EXT LOWER MAKO BOLLINGER');
    expect(mako.kind).toBe('protocol');
    expect(mako.parentId).toBe(byName('CT EXT LOWER').id);
  });

  test('generic wording and shared order names never find MAKO', () => {
    expect(names('ct ext lower')).toEqual(['CT EXT LOWER']);
    expect(names('ct lower extremity')).toEqual(['CT EXT LOWER']);
    expect(names('CT EXT LOWER WO CON LT')).toEqual(['CT EXT LOWER']);
  });

  test('protocol wording finds MAKO', () => {
    expect(names('mako')).toEqual(['CT EXT LOWER MAKO BOLLINGER']);
  });

  test('facility availability comes from the card entity matrix', () => {
    const mako = byName('CT EXT LOWER MAKO BOLLINGER');
    const offered = mako.facilities.filter((f) => f.availability !== 'no').map((f) => f.facilityId);
    expect(offered.length).toBeGreaterThan(0);
    expect(offered.length).toBeLessThan(LIVE_FACILITIES.length);
    const where = offered[0];
    expect(names('mako', { facilityId: where })).toEqual(['CT EXT LOWER MAKO BOLLINGER']);
    const notOffered = mako.facilities.find((f) => f.availability === 'no').facilityId;
    expect(names('mako', { facilityId: notOffered })).toEqual([]);
  });

  test('guidance text comes through', () => {
    const ct = byName('CT EXT LOWER');
    expect(ct.scheduling.length).toBeGreaterThan(0);
    expect(ct.clinicalReview.length).toBeGreaterThan(0);
    expect(byName('ANAL ULTRASOUND').facilities.every((f) => f.availability === 'no')).toBe(true);
  });

  test('building the lookup leaves the bot export unchanged', () => {
    const before = JSON.stringify(buildBotPayload({ dbProcedures: fixture.procedures, oosProcedures: fixture.oosProcedures }).payload);
    cardsToExams(fixture);
    const after = JSON.stringify(buildBotPayload({ dbProcedures: fixture.procedures, oosProcedures: fixture.oosProcedures }).payload);
    expect(after).toBe(before);
  });
});
