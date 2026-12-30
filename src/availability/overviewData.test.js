// Pure rows, filters, totals and spreadsheet text. The HTML readers are
// replaced by JSON here; reading real cards is covered in readCards.spec.js.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { csvCell, csvFileName, overviewCsv } from './overviewCsv.js';
import {
  createDeriver, disagreeTotal, examTypes, facilityList, facilityStory, filtersOn, NO_FILTERS, noteParts,
  offeredTotals, readCell, selectRows,
} from './overviewData.js';

const read = (html) => {
  if (html === 'boom') throw new Error('bad card');
  return JSON.parse(html);
};
const newDeriver = () => createDeriver({ readSch: read, readCr: read });

const FACILITIES = facilityList({ THB: {}, THAL: {}, THA: {} }, { THA: 'Allen', THAL: 'Alliance' });
const matrix = (answers) => JSON.stringify({
  entityMatrix: Object.entries(answers).map(([entity, v]) => ({ entity, performs: [v].flat()[0], notes: [v].flat()[1] || '' })),
});
const sch = (name, html, ModalityId = 1) => ({ Procedure: `${name}_SCH`, ModalityId, Scheduling_x0020_Instructions: html });
const cr = (name, html, ModalityId = 1) => ({ Procedure: `${name}_CR`, ModalityId, Clinical_x0020_Review_x0020_Notes: html });
const oos = (reason = '') => JSON.stringify({ outOfScope: true, outOfScopeReason: reason });
const ALL = { THA: 'YES', THAL: 'YES', THB: 'YES' };

const DOCS = [
  sch('MRI CARDIAC', matrix({ ...ALL, THA: ['NO', '=Call first'] }), 2), cr('MRI CARDIAC', matrix({ ...ALL }), 2),
  sch('CT HEAD', matrix(ALL)), cr('CT HEAD', matrix(ALL)),
  sch('PET CT', oos('Sent elsewhere.'), 7), cr('PET CT', oos(), 7),
  sch('CT NECK', matrix({ THA: 'YES', THB: 'OOS', THX: 'YES' })),
  sch('CT BROKEN', 'boom'), cr('CT BROKEN', JSON.stringify({ entityMatrix: null })),
  sch('OUT_OF_SCOPE_PROCEDURES', 'boom'),
  null, {},
];
const rowsOf = (docs = DOCS) => newDeriver()(docs, FACILITIES);
const names = (rows) => rows.map((r) => r.baseName);

test('facilities are listed by name; a code with no name stands alone', () => {
  assert.deepEqual(FACILITIES.map((f) => f.label), ['Allen (THA)', 'Alliance (THAL)', 'THB']);
});

test('one row per exam; the folded out of scope list is not an exam', () => {
  assert.deepEqual(names(rowsOf()), ['CT BROKEN', 'CT HEAD', 'CT NECK', 'MRI CARDIAC', 'PET CT']);
  assert.deepEqual(examTypes(rowsOf()), ['CT / NM', 'MRI', 'NM']);
});

test('cards that cannot be read and exams without a card are kept apart, whatever the filters', () => {
  const filters = { ...NO_FILTERS, query: 'nothing like this' };
  const s = selectRows(rowsOf(), FACILITIES, 'SCH', filters);
  assert.deepEqual(names(s.unreadable), ['CT BROKEN']);
  assert.equal(s.total, 4);
  assert.deepEqual(s.shown, []);
  const c = selectRows(rowsOf(), FACILITIES, 'CR', filters);
  assert.deepEqual(names(c.unreadable), ['CT BROKEN']);
  assert.deepEqual(names(c.missing), ['CT NECK']);
});

test('a facility the card leaves out is not called offered; one off the list is reported', () => {
  const row = rowsOf().find((r) => r.baseName === 'CT NECK');
  assert.equal(readCell(row, 'THAL', 'SCH').word, 'Not listed on this card');
  assert.deepEqual(row.SCH.unlisted, ['THX']);
});

test('disagreements are found per facility and said in words; out of scope cards are not compared', () => {
  const rows = rowsOf([...DOCS, sch('CT ONE', oos()), cr('CT ONE', matrix(ALL))]);
  assert.equal(disagreeTotal(rows), 1);
  const row = rows.find((r) => r.baseName === 'MRI CARDIAC');
  assert.equal(readCell(row, 'THA', 'SCH').both, 'Scheduling: Not offered. Clinical review: Offered.');
  assert.equal(readCell(row, 'THAL', 'SCH').both, '');
});

test('a clinical review card stored in the scheduling field is still read', () => {
  const [row] = rowsOf([{ Procedure: 'CT A_CR', ModalityId: 1, Clinical_x0020_Review_x0020_Notes: '', Scheduling_x0020_Instructions: matrix(ALL) }]);
  assert.equal(row.CR.status, 'ok');
});

test('filters', () => {
  const pick = (patch) => names(selectRows(rowsOf(), FACILITIES, 'SCH', { ...NO_FILTERS, ...patch }).shown);
  assert.deepEqual(pick({ query: ' head  ct ' }), ['CT HEAD']);
  assert.deepEqual(pick({ type: 'MRI' }), ['MRI CARDIAC']);
  assert.deepEqual(pick({ onlyDisagree: true }), ['MRI CARDIAC']);
  assert.deepEqual(pick({ onlyNotOffered: true }), ['CT NECK', 'MRI CARDIAC', 'PET CT']);
  assert.equal(filtersOn({ ...NO_FILTERS, query: '  ' }), false);
  assert.equal(filtersOn({ ...NO_FILTERS, type: 'MRI' }), true);
});

test('totals and one facility story', () => {
  const { shown } = selectRows(rowsOf(), FACILITIES, 'SCH');
  assert.deepEqual(offeredTotals(shown, FACILITIES, 'SCH'), { THA: 2, THAL: 2, THB: 2 });
  const story = facilityStory(shown, 'THA', 'SCH');
  assert.deepEqual(Object.values(story).map((l) => l.map((i) => i.row.baseName)), [['CT HEAD', 'CT NECK'], ['MRI CARDIAC'], ['PET CT'], []]);
});

test('a database update keeps the rows whose cards did not change', () => {
  const derive = newDeriver();
  const before = derive(DOCS, FACILITIES);
  const after = derive(DOCS.map((d) => (d?.Procedure === 'CT HEAD_SCH' ? sch('CT HEAD', matrix({ ...ALL, THB: 'NO' })) : d && { ...d })), FACILITIES);
  assert.deepEqual(names(after.filter((r, i) => r !== before[i])), ['CT HEAD']);
  assert.notEqual(derive(DOCS, FACILITIES.slice(0, 2))[0], after[0]);
});

test('links inside a note', () => {
  assert.deepEqual(noteParts('See [the sheet](https://example.org/a) first'), [
    { text: 'See ' }, { text: 'the sheet', href: 'https://example.org/a' }, { text: ' first' },
  ]);
  assert.deepEqual(noteParts('[x](javascript:alert)'), [{ text: '[x](javascript:alert)' }]);
});

test('spreadsheet: answers in words, notes, disagreements, unreadable cards last', () => {
  const { shown, unreadable } = selectRows(rowsOf(), FACILITIES, 'SCH');
  const text = overviewCsv({ rows: shown, unreadable, facilities: FACILITIES, page: 'SCH' });
  assert.equal(text[0], '\uFEFF');
  const lines = text.slice(1).trimEnd().split('\r\n');
  assert.equal(lines[0], '"Exam","Exam type","Allen (THA)","Alliance (THAL)","THB","Notes","Where the two cards disagree"');
  assert.equal(lines[1], '"CT HEAD","CT / NM","Offered","Offered","Offered","",""');
  assert.equal(lines[2], '"CT NECK","CT / NM","Offered","Not listed on this card","Out of scope","",""');
  assert.equal(lines[3], '"MRI CARDIAC","MRI","Not offered","Offered","Offered","Allen (THA): =Call first","Allen (THA): Scheduling: Not offered. Clinical review: Offered."');
  assert.equal(lines[4], '"PET CT","NM","Out of scope","Out of scope","Out of scope","Out of scope for every facility. Sent elsewhere.",""');
  assert.match(lines[5], /^"CT BROKEN","CT \/ NM","Could not read this card"/);
});

test('spreadsheet cells never run as a formula', () => {
  for (const bad of ['=1+1', '+1', '-1', '@x', '\tx', '\rx']) assert.equal(csvCell(bad), `"'${bad}"`);
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell(null), '""');
});

test('file name says which card, facility and day', () => {
  assert.equal(csvFileName('CR', null, '2026-12-30'), 'where-exams-are-offered-clinical-review-2026-12-30.csv');
  assert.equal(csvFileName('SCH', { code: 'THA' }, '2026-12-30'), 'where-exams-are-offered-tha-scheduling-2026-12-30.csv');
});
