// @vitest-environment jsdom
// Find an exam on real cards: a few production cards (CT EXT LOWER, its MAKO
// protocol, MRI BRAIN) plus one out-of-scope entry.
import { describe, expect, test } from 'vitest';
import fixture from './test/liveCards.fixture.json';
import {
  cardsToExams, categoriesFor, FACILITY_NAMES, LIVE_CATEGORIES, LIVE_FACILITIES, rowToExam, TRANSFER_NOTE,
} from './liveExams';
import { searchExams } from './search';
import { buildBotPayload, CODES, mapCode } from '../botExport';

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
    const offered = mako.facilities.filter((f) => ['yes', 'limited'].includes(f.availability)).map((f) => f.facilityId);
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
    expect(byName('ANAL ULTRASOUND').facilities.every((f) => f.availability === 'transfer')).toBe(true);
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

// Small made-up bot-export rows (the shape buildBotPayload returns).
const row = (over = {}) => ({
  Title: 'CT TEST', RowKey: 'EXAM-CT-TEST', RecordType: 'Exam', Modality: 'CT', Aliases: 'CT TEST',
  OfferedAt: [], EntityExceptions: '', SchedulingInstructions: '', ClinicalReviewNotes: '', Status: 'Active',
  ...over,
});
const at = (exam, code) => exam.facilities.find((f) => f.facilityId === code);

describe('facility exceptions', () => {
  test('a "NOT OFFERED -> referral" line keeps the referral, with no stray ">"', () => {
    const exam = rowToExam(row({
      OfferedAt: ['THP'],
      EntityExceptions: 'THPPIC: NOT OFFERED -> Not offered at this location- schedule at THP',
    }));
    expect(at(exam, 'THPPIC')).toEqual({
      facilityId: 'THPPIC', availability: 'no', note: 'Not offered at this location- schedule at THP',
    });
  });

  test('"ENTITY SCHEDULES" is a transfer, not "not offered"', () => {
    const exam = rowToExam(row({
      OfferedAt: ['THA'],
      EntityExceptions: [
        'THD: ENTITY SCHEDULES -> transfer to entity schedulers',
        'THK: ENTITY SCHEDULES - Structural heart clinic -> transfer to entity schedulers',
      ].join('\n'),
    }));
    expect(at(exam, 'THD')).toEqual({ facilityId: 'THD', availability: 'transfer', note: TRANSFER_NOTE });
    expect(at(exam, 'THK')).toEqual({ facilityId: 'THK', availability: 'transfer', note: `${TRANSFER_NOTE} Structural heart clinic` });
    // Listed (not hidden) when that facility is picked: the supervisor needs the page to transfer.
    expect(searchExams([exam], { query: 'ct test', facilityId: 'THD' }).results).toHaveLength(1);
    expect(searchExams([exam], { query: 'ct test', facilityId: 'THB' }).notOfferedAtFacility).toHaveLength(1);
  });

  test("the card's Performs YES is Offered, with its note shown; no guessing from note wording", () => {
    const exam = rowToExam(row({
      OfferedAt: ['THSW', 'THK', 'THA'],
      EntityExceptions: [
        'THSW: RESTRICTED - THSW does not image patients under 16 years of age.',
        'THK: RESTRICTED - **There are No Age Limits at THK**',
      ].join('\n'),
    }));
    expect(at(exam, 'THSW')).toEqual({ facilityId: 'THSW', availability: 'yes', note: 'THSW does not image patients under 16 years of age.' });
    expect(at(exam, 'THK')).toEqual({ facilityId: 'THK', availability: 'yes', note: 'There are No Age Limits at THK' });
    expect(at(exam, 'THA')).toEqual({ facilityId: 'THA', availability: 'yes', note: '' });
    expect(at(exam, 'THB')).toEqual({ facilityId: 'THB', availability: 'no', note: '' });
  });

  test('out-of-scope records are a transfer everywhere and are marked', () => {
    const answer = 'Out of scope for Enterprise Scheduling. CT TEST is scheduled by the entity — transfer to the entity schedulers.';
    const exam = rowToExam(row({ RecordType: 'Out of scope', RowKey: 'OOS-CT-TEST', Answer: answer }));
    expect(exam.outOfScope).toBe(true);
    expect(exam.facilities.every((f) => f.availability === 'transfer' && f.note === answer)).toBe(true);
    expect(rowToExam(row()).outOfScope).toBeUndefined();
  });

  test('the fixture out-of-scope card is a transfer at every facility, and listed under any facility', () => {
    const anal = byName('ANAL ULTRASOUND');
    expect(anal.outOfScope).toBe(true);
    expect(anal.facilities.every((f) => f.availability === 'transfer')).toBe(true);
    const r = searchExams(exams, { query: 'anal ultrasound', facilityId: 'THD' });
    expect(r.results.map((m) => m.exam.name)).toEqual(['ANAL ULTRASOUND']);
    expect(r.notOfferedAtFacility).toEqual([]);
  });
});

describe('guidance formatting', () => {
  test('drops ** markers and empty "CPT No" / "CPT N/A", keeps the wording', () => {
    const exam = rowToExam(row({
      SchedulingInstructions: [
        '**Choose the VT with AMH in it, not MCR**',
        'Visit types:',
        '- CT TEST WO (123) CPT N/A',
        '- Fluoro Up to 1 Hour (CPT # 76000) CPT No — If a Nephrostogram is ordered, transfer',
        '- Sitz Marker (CPT#74250) CPT No Contrast. Pt will swallow a capsule',
      ].join('\n'),
    }));
    expect(exam.scheduling).toEqual([
      'Choose the VT with AMH in it, not MCR',
      'Visit types:',
      'CT TEST WO (123)',
      'Fluoro Up to 1 Hour (CPT # 76000) — If a Nephrostogram is ordered, transfer',
      'Sitz Marker (CPT#74250) CPT No Contrast. Pt will swallow a capsule',
    ]);
  });
});

describe('facility names and exam types', () => {
  test('facilities show the name from botExport.js with the code; unknown names show the code', () => {
    const byId = Object.fromEntries(LIVE_FACILITIES.map((f) => [f.id, f.name]));
    expect(byId.THAMH).toBe('Arlington Memorial (THAMH)');
    expect(byId.THP).toBe('Presby Plano (THP)');
    expect(byId.THB).toBe('THB');
    expect(LIVE_FACILITIES.map((f) => f.id)).toEqual(CODES);
  });

  test('every facility name is a place name botExport.js maps to that code', () => {
    for (const [code, name] of Object.entries(FACILITY_NAMES)) {
      expect(mapCode(name), name).toBe(code);
    }
  });

  test('categoriesFor lists only exam types that have exams, in menu order', () => {
    expect(categoriesFor(exams)).toEqual(['CT', 'MRI', 'US General']);
    expect(categoriesFor([])).toEqual([]);
    expect(categoriesFor([{ category: 'Zeta' }, { category: 'CT' }])).toEqual(['CT', 'Zeta']);
    expect(LIVE_CATEGORIES).toContain('X-ray');
  });
});

describe('Scheduling vs Clinical Review Performs answers', () => {
  // Turn THA to NO on the CT EXT LOWER Clinical Review card only.
  const crNo = (html) => html.replace(/(>THA<\/a><\/td><td[^>]*>[\s\S]*?<strong>)YES(<\/strong>)/, '$1NO$2');
  test('a facility where the CR card says something different is flagged; the SCH answer is shown', () => {
    const procedures = fixture.procedures.map((p) => (p.Procedure === 'CT EXT LOWER_CR'
      ? { ...p, Clinical_x0020_Review_x0020_Notes: crNo(p.Clinical_x0020_Review_x0020_Notes || ''), Scheduling_x0020_Instructions: crNo(p.Scheduling_x0020_Instructions || '') }
      : p));
    const ext = cardsToExams({ procedures, oosProcedures: {} }).find((e) => e.name === 'CT EXT LOWER');
    const tha = ext.facilities.find((f) => f.facilityId === 'THA');
    expect(tha.availability).toBe('yes');
    expect(tha.crAvailability).toBe('no');
  });

  test('cards that agree carry no flag', () => {
    const ext = cardsToExams(fixture).find((e) => e.name === 'CT EXT LOWER');
    expect(ext.facilities.filter((f) => f.crAvailability)).toEqual([]);
  });
});
