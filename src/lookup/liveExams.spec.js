// @vitest-environment jsdom
// Find an exam on real cards: a few production cards (CT EXT LOWER, its MAKO
// protocol, MRI BRAIN) plus one out-of-scope entry.
import { describe, expect, test } from 'vitest';
import fixture from './test/liveCards.fixture.json';
import {
  cardsToExams, categoriesFor, FACILITY_NAMES, LIVE_CATEGORIES, LIVE_FACILITIES, rowToExam, structureText, TRANSFER_NOTE,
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
      facilityId: 'THPPIC', availability: 'no', note: 'Not offered at this location- schedule at THP', crNote: '', noteUrl: '',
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
    expect(at(exam, 'THD')).toEqual({ facilityId: 'THD', availability: 'transfer', note: TRANSFER_NOTE, crNote: '', noteUrl: '' });
    expect(at(exam, 'THK')).toEqual({ facilityId: 'THK', availability: 'transfer', note: `${TRANSFER_NOTE} Structural heart clinic`, crNote: '', noteUrl: '' });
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
    expect(at(exam, 'THSW')).toEqual({ facilityId: 'THSW', availability: 'yes', note: 'THSW does not image patients under 16 years of age.', crNote: '', noteUrl: '' });
    expect(at(exam, 'THK')).toEqual({ facilityId: 'THK', availability: 'yes', note: 'There are No Age Limits at THK', crNote: '', noteUrl: '' });
    expect(at(exam, 'THA')).toEqual({ facilityId: 'THA', availability: 'yes', note: '', crNote: '', noteUrl: '' });
    expect(at(exam, 'THB')).toEqual({ facilityId: 'THB', availability: 'no', note: '', crNote: '', noteUrl: '' });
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
  test('facilities show the name from botExport.js with the code', () => {
    const byId = Object.fromEntries(LIVE_FACILITIES.map((f) => [f.id, f.name]));
    expect(byId.THAMH).toBe('Arlington Memorial (THAMH)');
    expect(byId.THP).toBe('Presby Plano (THP)');
    expect(byId.THB).toBe('Burleson (THB)');
    expect(LIVE_FACILITIES.map((f) => f.id)).toEqual(CODES);
  });

  test('every facility name is a place name botExport.js maps to that code', () => {
    for (const [code, name] of Object.entries(FACILITY_NAMES)) {
      expect(mapCode(name), name).toBe(code);
    }
  });

  test('THWP is Willow Park, as a card writes it in its facility column (spaces dropped)', () => {
    expect(FACILITY_NAMES.THWP).toBe('Willow Park');
    for (const label of ['Willow Park', 'TH Willow Park']) {
      expect(mapCode(label.toUpperCase().replace(/[^A-Z0-9]/g, '')), label).toBe('THWP');
    }
    expect(mapCode('WEST PLANO')).toBe(null);
  });

  test('THPS is Prosper; Southlake no longer reads as THPS', () => {
    expect(FACILITY_NAMES.THPS).toBe('Prosper');
    for (const label of ['Prosper', 'TH Prosper']) {
      expect(mapCode(label.toUpperCase().replace(/[^A-Z0-9]/g, '')), label).toBe('THPS');
    }
    expect(mapCode('SOUTHLAKE')).toBe(null);
  });

  test('Dustin-confirmed names: THB Burleson, THHEB HEB, THPPIC Plano Pediatric Imaging Center', () => {
    expect(FACILITY_NAMES.THB).toBe('Burleson');
    expect(FACILITY_NAMES.THHEB).toBe('HEB');
    expect(FACILITY_NAMES.THPPIC).toBe('Plano Pediatric Imaging Center');
    const asCardWrites = (label) => mapCode(label.toUpperCase().replace(/[^A-Z0-9]/g, ''));
    expect(asCardWrites('TH Burleson')).toBe('THB');
    expect(asCardWrites('Burleson')).toBe('THB');
    expect(asCardWrites('TH Plano Pediatric Imaging Center')).toBe('THPPIC');
    expect(asCardWrites('HEB')).toBe('THHEB');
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

describe('card notes keep their structure', () => {
  test('a short line before bullets is a subheading ending in ":"; bullet marks are dropped', () => {
    expect(structureText('Eligibility\n\n  - Age: 50–77 years\n  - Cigarette smoking only\n\nDiagnosis Rules\n- COPD only')).toEqual([
      'Eligibility:', 'Age: 50–77 years', 'Cigarette smoking only', 'Diagnosis Rules:', 'COPD only',
    ]);
  });

  test('a wrapped line is joined back to its bullet', () => {
    expect(structureText('- Invalid if paired with SOB, chest\n  pain, emphysema\n- Once every year')).toEqual([
      'Invalid if paired with SOB, chest pain, emphysema', 'Once every year',
    ]);
    // A label after a bullet is not a wrapped line.
    expect(structureText('- CT TEST (WO) CPT 123\nShared entity notes:\n- Note')).toEqual([
      'CT TEST (WO) CPT 123', 'Shared entity notes:', 'Note',
    ]);
  });

  test('a repeated list is kept (it can mean something different the second time)', () => {
    const text = 'If the order says "MRI Foot", transcribe TWO separate exams:\n  - MRI EXT LOW JOINT\n  - MRI EXT LOW NO JOINT\n\n'
      + 'Important: When both foot and ankle are ordered, transcribe only two exams:\n   - MRI EXT LOW JOINT\n   - MRI EXT LOW NO JOINT\n\n'
      + '   - Do not add a third order.';
    expect(structureText(text)).toEqual([
      'If the order says "MRI Foot", transcribe TWO separate exams:', 'MRI EXT LOW JOINT', 'MRI EXT LOW NO JOINT',
      'Important: When both foot and ankle are ordered, transcribe only two exams:', 'MRI EXT LOW JOINT', 'MRI EXT LOW NO JOINT',
      'Do not add a third order.',
    ]);
  });

  test('"*" and "▎ -" bullets, HTML codes and separate statements', () => {
    expect(structureText('*If order is CT chest with PE\n\n▎ - Default: W/WO.\nSchedule MRI Pelvis and document &quot;Sacrum&quot;')).toEqual([
      'If order is CT chest with PE', 'Default: W/WO.', 'Schedule MRI Pelvis and document "Sacrum"',
    ]);
    expect(structureText('**Choose the VT with AMH**\nVisit types:')).toEqual(['Choose the VT with AMH', 'Visit types:']);
  });
});

describe('clinical review, tip sheets and Epic orderables from the CR card', () => {
  test('clinical review holds only the card notes; tip sheets keep their links', () => {
    const ct = byName('CT EXT LOWER');
    expect(ct.clinicalReview.some((l) => /Epic orderables|tip sheets/i.test(l))).toBe(false);
    expect(ct.tipSheets.length).toBeGreaterThan(0);
    for (const t of ct.tipSheets) {
      expect(t.title).toBeTruthy();
      expect(t.url).toMatch(/^https:\/\//);
    }
    expect(ct.epicOrderables.length).toBeGreaterThan(0);
    expect(ct.epicOrderables[0]).toEqual({ name: expect.any(String), contrast: expect.any(String), epicId: expect.any(String) });
  });

  test('a card without notes has an empty clinical review (no Epic IDs or tip-sheet titles in it)', () => {
    const procedures = fixture.procedures.map((p) => (p.Procedure === 'MRI BRAIN_CR'
      ? {
        ...p,
        Clinical_x0020_Review_x0020_Notes: p.Clinical_x0020_Review_x0020_Notes
          .replace(/Standard CR Notes/g, 'Other heading')
          .replace(/data-modality-warning="1"/g, ''),
      }
      : p));
    const mri = cardsToExams({ procedures, oosProcedures: {} }).find((e) => e.name === 'MRI BRAIN');
    expect(mri.clinicalReview).toEqual([]);
    expect(mri.tipSheets.length).toBeGreaterThan(0);
  });

  test('without the card, the bot text is split the same way (tip sheets without links)', () => {
    const exam = rowToExam(row({
      ClinicalReviewNotes: 'Check contrast.\nEpic orderables:\n- CT TEST WO (Without) 123\nPertinent tip sheets:\n- CT Tip Sheet',
    }));
    expect(exam.clinicalReview).toEqual(['Check contrast.']);
    expect(exam.epicOrderables).toEqual([{ name: 'CT TEST WO (Without) 123', contrast: '', epicId: '' }]);
    expect(exam.tipSheets).toEqual([{ title: 'CT Tip Sheet', url: '' }]);
  });
});

// Puts a note in the given entity's Notes cell on one card.
const withNote = (html, code, note) =>
  html.replace(new RegExp(`(>${code}</a></td>[\\s\\S]*?</td><td[^>]*>)<br /></td>`), `$1${note}</td>`);
const editCard = (procedure, edit) => fixture.procedures.map((p) => {
  if (p.Procedure !== procedure) return p;
  const out = { ...p };
  for (const f of ['Clinical_x0020_Review_x0020_Notes', 'Scheduling_x0020_Instructions']) if (out[f]) out[f] = edit(out[f]);
  return out;
});

describe('per-facility notes from the cards', () => {
  test("the CR card's note for a facility is shown as crNote", () => {
    const procedures = editCard('CT EXT LOWER_CR', (h) => withNote(h, 'THB', 'Transcribe as BC Dexa'));
    const ext = cardsToExams({ procedures, oosProcedures: {} }).find((e) => e.name === 'CT EXT LOWER');
    expect(at(ext, 'THB').crNote).toBe('Transcribe as BC Dexa');
    expect(ext.facilities.filter((f) => f.crNote)).toHaveLength(1);
  });

  test('a CR note that only repeats the Scheduling note is not shown twice', () => {
    const procedures = editCard('CT EXT LOWER_CR', (h) => withNote(h, 'THA', 'Performs MAKO protocol.'));
    const ext = cardsToExams({ procedures, oosProcedures: {} }).find((e) => e.name === 'CT EXT LOWER');
    expect(at(ext, 'THA').note).toBe('Performs MAKO Protocol');
    expect(at(ext, 'THA').crNote).toBe('');
  });

  test('links in a CR note stay as [label](url); only web links are kept', () => {
    const procedures = editCard('CT EXT LOWER_CR', (h) => withNote(
      withNote(h, 'THB', '<a href="https&#58;//example.org/form.pdf">Lung form</a>'),
      'THC', '<a href="javascript:alert(1)">Bad</a> text',
    ));
    const ext = cardsToExams({ procedures, oosProcedures: {} }).find((e) => e.name === 'CT EXT LOWER');
    expect(at(ext, 'THB').crNote).toBe('[Lung form](https://example.org/form.pdf)');
    expect(at(ext, 'THC').crNote).toBe('Bad text');
  });

  test('a note the card cuts off ("...") links to the facility page from the card', () => {
    const mri = byName('MRI BRAIN');
    expect(at(mri, 'THA').note).toMatch(/\.\.\.$/);
    expect(at(mri, 'THA').noteUrl).toBe('https://txhealth.sharepoint.com/sites/VCCEnterprise/Pages/THA-MAP.aspx');
    expect(mri.facilities.filter((f) => f.noteUrl).every((f) => /\.\.\.$/.test(f.note) || /\.\.\.$/.test(f.crNote))).toBe(true);
  });

  test('cards whose name has "/" are still paired with their CR card', () => {
    const procedures = [
      ...renamed('CT EXT LOWER', 'CT EXT/LOWER').map((p) => (p.Procedure === 'CT EXT/LOWER_CR'
        ? { ...p, Clinical_x0020_Review_x0020_Notes: withNote(p.Clinical_x0020_Review_x0020_Notes, 'THB', 'Only adults') }
        : p)),
    ];
    const ex = cardsToExams({ procedures, oosProcedures: {} })[0];
    expect(at(ex, 'THB').crNote).toBe('Only adults');
    expect(ex.tipSheets.length).toBeGreaterThan(0);
  });

  test('an exam carries its stored card names as they are; an out-of-scope one has none', () => {
    const ex = cardsToExams({ procedures: renamed('CT EXT LOWER', 'CT EXT/LOWER'), oosProcedures: {} })[0];
    expect(ex.cards).toEqual({ SCH: 'CT EXT/LOWER', CR: 'CT EXT/LOWER' });
    expect(byName('ANAL ULTRASOUND')).not.toHaveProperty('cards');
  });

  test('every facility carries crNote and noteUrl (empty when none), out-of-scope too', () => {
    for (const e of exams) {
      for (const f of e.facilities) {
        expect(typeof f.crNote).toBe('string');
        expect(typeof f.noteUrl).toBe('string');
      }
    }
  });
});
