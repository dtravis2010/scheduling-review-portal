// @vitest-environment jsdom
// Find an exam on real-format cards, built here from made-up content with the
// portal's own card builder (no real card data): what the cards show beyond
// the bot export's text, and how the converted list is filed.
import { describe, expect, test } from 'vitest';
import { buildCardHTML, buildCRCardHTML, MODALITY_WARNINGS } from '../cardBuilder';
import { buildBotPayload } from '../botExport';
import { cardsToExams, cardsToExamsAsync, hasShiftedColumns, KNOWN_PROTOCOLS } from './liveExams';
import { searchExams } from './search';

const MATRIX = [
  { entity: 'THA', performs: 'YES', notes: '' },
  { entity: 'THD', performs: 'NO', notes: '' },
];

// One exam as its two stored cards (Scheduling + Clinical Review).
const exam = (name, { modality = 'CT', modalityId = 1, sch = {}, cr = {} } = {}) => [
  {
    Procedure: `${name}_SCH`,
    ModalityId: modalityId,
    Scheduling_x0020_Instructions: buildCardHTML({
      procedureName: name,
      modality,
      orderOptions: [{ visitType: `${name} WO`, code: 'WO', cpt: '70000', contrast: 'None', instructions: 'Book it.' }],
      entityMatrix: MATRIX,
      ...sch,
    }),
  },
  {
    Procedure: `${name}_CR`,
    ModalityId: modalityId,
    Clinical_x0020_Review_x0020_Notes: buildCRCardHTML({
      procedureName: name,
      modality,
      standardCRNotes: 'Check the order.',
      entityMatrix: MATRIX,
      ...cr,
    }),
  },
];

const convert = (procedures, oosProcedures = {}) => cardsToExams({ procedures, oosProcedures });
const byName = (exams, name) => exams.find((e) => e.name === name);

describe('what the cards show beyond the bot text', () => {
  test('an MRI/MRA card with the contrast warning banner shows it first in clinical review (DI-1)', () => {
    const exams = convert([...exam('MRI WIDGET', { modality: 'MRI', modalityId: 2 }), ...exam('CT WIDGET')]);
    const mri = byName(exams, 'MRI WIDGET');
    expect(mri.clinicalReview[0]).toBe(MODALITY_WARNINGS[0].text);
    expect(mri.clinicalReview).toContain('Check the order.');
    // A card without the banner gets no warning.
    expect(byName(exams, 'CT WIDGET').clinicalReview).toEqual(['Check the order.']);
  });

  test('the CR overview paragraph is "About this exam", not a clinical review note (DI-4)', () => {
    const exams = convert(exam('CT WIDGET', {
      sch: { modalityDescription: 'Scheduling overview.' },
      cr: {
        modalityDescription: '\'CT Widget\' alone is not valid; ask for the side.',
        description: 'Patient lies on their back.',
        standardCRNotes: '',
      },
    }));
    const ct = byName(exams, 'CT WIDGET');
    expect(ct.about).toEqual(["'CT Widget' alone is not valid; ask for the side.", 'Patient lies on their back.']);
    expect(ct.clinicalReview).toEqual([]);
    // The Scheduling card's own overview stays in Scheduling.
    expect(ct.scheduling[0]).toBe('Scheduling overview.');
    expect(byName(convert(exam('CT GIZMO')), 'CT GIZMO').about).toBeUndefined();
  });

  test('the card name and the CR heading are search wording (DI-6)', () => {
    const procedures = exam('CT WIDGET').map((p) => (p.Procedure.endsWith('_CR')
      ? { ...p, Clinical_x0020_Review_x0020_Notes: buildCRCardHTML({ procedureName: 'CT GADGET SCAN', modality: 'CT', entityMatrix: MATRIX }) }
      : p));
    const exams = convert(procedures);
    expect(byName(exams, 'CT WIDGET').aliases).toEqual(expect.arrayContaining(['ct widget', 'ct gadget scan']));
    expect(searchExams(exams, { query: 'ct gadget' }).results[0].exam.name).toBe('CT WIDGET');
  });

  test('a card with no facility table is "not set", not "offered everywhere", and stays in facility results', () => {
    const [schCard, crCard] = exam('CT WIDGET');
    const exams = convert([
      { ...schCard, Scheduling_x0020_Instructions: '<div>Old layout. NOT OFFERED AT (19): THA, THD.</div>' }, crCard, ...exam('CT GIZMO'),
    ]);
    const old = byName(exams, 'CT WIDGET');
    expect(old.facilitiesNotSet).toBe(true);
    expect(new Set(old.facilities.map((f) => f.availability))).toEqual(new Set(['unknown']));
    expect(byName(exams, 'CT GIZMO').facilitiesNotSet).toBeUndefined();
    expect(searchExams(exams, { query: 'ct widget', facilityId: 'THA' }).results.map((r) => r.exam.name)).toContain('CT WIDGET');
  });

  test('visit-type columns shifted by one (a CPT in the code column) are flagged (DI-5)', () => {
    const shifted = convert(exam('CT WIDGET', {
      sch: { orderOptions: [{ visitType: 'CT WIDGET WO', code: '70000', cpt: 'No IV contrast', contrast: '', instructions: '' }] },
    }));
    expect(byName(shifted, 'CT WIDGET').columnsShifted).toBe(true);
    expect(byName(convert(exam('CT WIDGET')), 'CT WIDGET').columnsShifted).toBeUndefined();
    expect(hasShiftedColumns('Visit types:\n- CT WIDGET (CPT # 70000) CPT No')).toBe(true);
    expect(hasShiftedColumns('Visit types:\n- CT WIDGET (WO) CPT 70000')).toBe(false);
    // A CPT in a note outside the visit types is not a shifted column.
    expect(hasShiftedColumns('Shared entity notes:\n- Order (70000) only')).toBe(false);
  });
});

describe('how the list is filed', () => {
  test('an out-of-scope name that is also an exam card is flagged on both (DI-2)', () => {
    const exams = convert(exam('US WIDGET', { modality: 'US', modalityId: 5 }), {
      'WIDGET US': { name: 'WIDGET US', modalityId: 5 },
      'US GIZMO': { name: 'US GIZMO', modalityId: 5 },
    });
    expect(byName(exams, 'US WIDGET').scopeConflict).toBe(true);
    expect(byName(exams, 'WIDGET US').scopeConflict).toBe(true);
    expect(byName(exams, 'US GIZMO').scopeConflict).toBeUndefined();
  });

  test('a nuclear medicine scan filed under CT on the out-of-scope list shows as NM, bot export untouched (DI-7)', () => {
    const oosProcedures = { 'WIDGET SCAN': { name: 'WIDGET SCAN', modalityId: 1 }, 'CT GIZMO': { name: 'CT GIZMO', modalityId: 1 } };
    const procedures = exam('CT WIDGET');
    const { rows } = buildBotPayload({ dbProcedures: procedures, oosProcedures });
    expect(rows.find((r) => r.Title === 'WIDGET SCAN').Modality).toBe('CT');
    const exams = convert(procedures, oosProcedures);
    expect(byName(exams, 'WIDGET SCAN').category).toBe('NM');
    expect(byName(exams, 'CT GIZMO').category).toBe('CT');
    expect(searchExams(exams, { query: 'nm widget' }).results.map((m) => m.exam.name)).toEqual(['WIDGET SCAN']);
  });

  test('CT NECK PARATHYROID 4D is a special protocol of CT NECK SOFT TISS (FE-02)', () => {
    expect(KNOWN_PROTOCOLS['CT NECK PARATHYROID 4D']).toEqual(['CT NECK SOFT TISS']);
    const exams = convert([...exam('CT NECK SOFT TISS'), ...exam('CT NECK PARATHYROID 4D')]);
    const p = byName(exams, 'CT NECK PARATHYROID 4D');
    expect(p.kind).toBe('protocol');
    expect(p.parentId).toBe(byName(exams, 'CT NECK SOFT TISS').id);
    expect(searchExams(exams, { query: 'ct neck' }).results.map((m) => m.exam.name)).toEqual(['CT NECK SOFT TISS']);
    expect(searchExams(exams, { query: 'ct parathyroid' }).results[0].exam.name).toBe('CT NECK PARATHYROID 4D');
  });

  test('the sliced (async) conversion gives the same list as the plain one (RP-07)', async () => {
    // 13 exams = 26 cards: more than one slice of 25.
    const procedures = Array.from({ length: 13 }, (_, i) => exam(`CT WIDGET ${String.fromCharCode(65 + i)}`)).flat();
    const oosProcedures = { 'WIDGET SCAN': { name: 'WIDGET SCAN', modalityId: 1 } };
    const plain = cardsToExams({ procedures, oosProcedures });
    const sliced = await cardsToExamsAsync({ procedures, oosProcedures });
    expect(sliced).toEqual(plain);
    expect(sliced.length).toBe(14);
  }, 30000);
});
