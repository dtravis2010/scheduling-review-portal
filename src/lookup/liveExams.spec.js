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

  test('HARD RULE: abbreviations, plurals, typos, filler and modifiers never find MAKO', () => {
    for (const q of [
      'ct knee', 'ct ext lower', 'ct lower extremity', 'CT EXT LOWER WO CON LT', 'CT EXT LOWER W/WO CON RT',
      'ct lower extremities', 'ct extremities lower', 'ct lwr ext', 'ct lower extremity without contrast left',
      'ct lower extremity w/o contrast bilat', 'ct lowr extremity', 'ct lower extremty', 'ct ext lowr',
      'ct lower extremity scan', 'ct ext lower exam', 'ct a/p', 'ct contrast', 'ct left',
    ]) {
      expect(names(q), q).not.toContain('CT EXT LOWER MAKO BOLLINGER');
    }
    // A misspelled protocol word is not enough on its own.
    expect(names('makko')).toEqual([]);
    expect(names('bolinger')).toEqual([]);
  });

  test('order-style names are found with everyday wording', () => {
    const top = (q) => names(q)[0];
    expect(top('ct lower extremity')).toBe('CT EXT LOWER');
    expect(top('ct extremities lower')).toBe('CT EXT LOWER');
    expect(top('ct lower extremity without contrast left')).toBe('CT EXT LOWER');
    expect(top('ct lowr extremity')).toBe('CT EXT LOWER');
    expect(top('mri brain wo contrast')).toBe('MRI BRAIN');
    expect(top('mr brain')).toBe('MRI BRAIN');
    expect(top('magnetic resonance brain w/o')).toBe('MRI BRAIN');
    expect(top('brain mri scan')).toBe('MRI BRAIN');
    expect(top('anal us')).toBe('ANAL ULTRASOUND');
    expect(top('anal sono')).toBe('ANAL ULTRASOUND');
    expect(top('mako bolinger')).toBe('CT EXT LOWER MAKO BOLLINGER');
    // Body parts find the region card; never the MAKO protocol.
    for (const q of ['ct knee', 'ct hip', 'ct ankle', 'ct foot', 'knees', 'ct knee wo con lt']) {
      expect(names(q), q).toEqual(['CT EXT LOWER']);
    }
    expect(names('mri head')).toEqual(['MRI BRAIN']);
    expect(top('mri brian')).toBe('MRI BRAIN');
  });

  test('spelled-out card wording is shown as a search chip', () => {
    expect(byName('CT EXT LOWER').aliases).toEqual(['ct ext lower', 'ct extremity lower']);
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

// Builds extra cards from the MRI BRAIN / CT EXT LOWER pairs with the name
// swapped in, so the parser reads them like real cards.
const renamed = (from, to) =>
  fixture.procedures
    .filter((p) => p.Procedure.startsWith(`${from}_`))
    .map((p) => JSON.parse(JSON.stringify(p).replaceAll(from, to)));

describe('known special protocols', () => {
  test('a listed protocol card is flagged under its routine card(s) and hidden from routine wording', () => {
    const procedures = [
      ...fixture.procedures,
      ...renamed('CT EXT LOWER', 'CT SPINE LUMBAR'),
      ...renamed('CT EXT LOWER', 'CT SPINE THORACIC'),
      ...renamed('MRI BRAIN', 'CT SPINE MAZOR'),
    ];
    const ex = cardsToExams({ procedures, oosProcedures: {} });
    const find = (n) => ex.find((e) => e.name === n);
    const mazor = find('CT SPINE MAZOR');
    expect(mazor.kind).toBe('protocol');
    expect([mazor.parentId, ...mazor.alsoUnder]).toEqual([find('CT SPINE LUMBAR').id, find('CT SPINE THORACIC').id]);
    const q = (query) => searchExams(ex, { query }).results.map((m) => m.exam.name);
    expect(q('ct spine')).not.toContain('CT SPINE MAZOR');
    expect(q('ct spine thoracic')).not.toContain('CT SPINE MAZOR');
    expect(q('mazor')).toEqual(['CT SPINE MAZOR']);
  });
});
