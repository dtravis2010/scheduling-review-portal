// Run with `npm test`. Covers the comparison behind describeEditorChanges
// (diff.js); changes.js only adds the real facility names, which src/EditorPanel.spec.jsx checks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diffEditor } from './diff.js';
import { countAnswers, plural, short } from './words.js';

const names = { THA: 'Allen (THA)', THF: 'Frisco (THF)' };
const nameOf = (code) => names[code] || code;
const run = (was, now, kind = 'SCH') => diffEditor(was, now, kind, nameOf).map(({ label, before, after }) => ({ label, before, after }));
const opt = (visitType, extra = {}) => ({ visitType, code: '', cpt: '', contrast: '', instructions: '', ...extra });

const sch = (extra = {}) => ({
  outOfScope: false, outOfScopeReason: '', procedureName: 'CT HEAD', modality: 'CT', modalityDescription: '', headerImage: '',
  orderOptions: [opt('CT HEAD', { code: '1', cpt: '70450' }), opt('CT HEAD W', { code: '2', cpt: '70460' })],
  sharedEntityNotes: ['Bring prior images'],
  entityMatrix: [{ entity: 'THA', performs: 'YES', notes: '' }, { entity: 'THB', performs: 'NO', notes: 'Closed' }, { entity: 'THF', performs: 'OOS', notes: '' }],
  stat: ['a', 'b'], asap: ['c'], specialNeeds: ['d'], ...extra,
});
const cr = (extra = {}) => ({
  outOfScope: false, outOfScopeReason: '', procedureName: 'CT HEAD', modality: 'CT', modalityDescription: '', headerImage: '',
  description: 'About', epicOrderables: [{ orderableName: 'CT HEAD', contrast: '', epicId: 'E1' }],
  tipSheets: [{ title: 'Prep', link: 'https://a.example' }], standardCRNotes: 'Notes', entityMatrix: [], ...extra,
});

test('nothing changed, or no baseline, gives an empty list', () => {
  assert.deepEqual(run(sch(), sch()), []);
  assert.deepEqual(run(cr(), cr(), 'CR'), []);
  assert.deepEqual(run(null, sch()), []);
  assert.deepEqual(run(undefined, undefined), []);
});

test('a missing field and an empty one are the same', () => {
  assert.deepEqual(run({ entityMatrix: [] }, { procedureName: '', stat: [], orderOptions: [], entityMatrix: [], outOfScope: false }), []);
});

test('plain fields', () => {
  assert.deepEqual(run(sch(), sch({ procedureName: 'CT BRAIN', modality: '', modalityDescription: 'x', headerImage: '/p.jpg' })), [
    { label: 'Exam name', before: 'CT HEAD', after: 'CT BRAIN' },
    { label: 'Exam type', before: 'CT', after: '' },
    { label: 'Text under the exam type', before: '', after: 'x' },
    { label: 'Header picture address', before: '', after: '/p.jpg' },
  ]);
});

test('out of scope and its reason', () => {
  assert.deepEqual(run(sch(), sch({ outOfScope: true, outOfScopeReason: 'Call IR' })), [
    { label: 'Out of scope', before: 'Off', after: 'On' },
    { label: 'Out of scope reason', before: '', after: 'Call IR' },
  ]);
  assert.deepEqual(run(sch({ outOfScope: true, outOfScopeReason: 'A' }), sch({ outOfScope: true, outOfScopeReason: 'B' })), [
    { label: 'Out of scope reason', before: 'A', after: 'B' },
  ]);
});

test('a reason typed while the switch ends up off is not on the card, so it is not listed', () => {
  assert.deepEqual(run(sch(), sch({ outOfScopeReason: 'typed then turned off' })), []);
});

test('facility answers and notes, one entry each, in card order', () => {
  const now = sch();
  now.entityMatrix = [{ entity: 'THA', performs: 'NO', notes: 'Weekdays' }, { entity: 'THB', performs: 'NO', notes: '' }, { entity: 'THF', performs: 'YES', notes: '' }];
  assert.deepEqual(run(sch(), now), [
    { label: 'Allen (THA)', before: 'Offered', after: 'Not offered' },
    { label: 'Allen (THA) note', before: '', after: 'Weekdays' },
    { label: 'THB note', before: 'Closed', after: '' },
    { label: 'Frisco (THF)', before: 'Out of scope', after: 'Offered' },
  ]);
});

test('facilities added and removed', () => {
  const now = sch();
  now.entityMatrix = [now.entityMatrix[0], now.entityMatrix[2], { entity: 'THK', performs: 'YES', notes: 'New' }];
  assert.deepEqual(run(sch(), now), [
    { label: 'THK', before: '', after: 'Offered' },
    { label: 'THK note', before: '', after: 'New' },
    { label: 'THB', before: 'Not offered', after: '' },
  ]);
});

test('order options: changed, added, removed', () => {
  const [a, b] = sch().orderOptions;
  assert.deepEqual(run(sch(), sch({ orderOptions: [{ ...a, cpt: '70451', contrast: 'None' }, b] })), [
    { label: 'Order option "CT HEAD"', before: 'CPT codes: 70450; Contrast: (blank)', after: 'CPT codes: 70451; Contrast: None' },
  ]);
  assert.deepEqual(run(sch(), sch({ orderOptions: [a, b, opt('CT HEAD WO', { code: '3' })] })), [
    { label: 'Order option "CT HEAD WO"', before: '', after: 'Visit type: CT HEAD WO; Code: 3' },
  ]);
  assert.deepEqual(run(sch(), sch({ orderOptions: [b] })), [
    { label: 'Order option "CT HEAD"', before: 'Visit type: CT HEAD; Code: 1; CPT codes: 70450', after: '' },
  ]);
  assert.deepEqual(run(sch(), sch({ orderOptions: [a, b, opt('')] })), [
    { label: 'Order option 3', before: '', after: '(blank row)' },
  ]);
});

test('order options: a renamed row is one change, not a removal and an addition', () => {
  const [a, b] = sch().orderOptions;
  assert.deepEqual(run(sch(), sch({ orderOptions: [b, { ...a, visitType: 'CT BRAIN' }] })), [
    { label: 'Order option "CT HEAD"', before: 'Visit type: CT HEAD', after: 'Visit type: CT BRAIN' },
    { label: 'Order options (order)', before: 'CT HEAD, CT HEAD W', after: 'CT HEAD W, CT BRAIN' },
  ]);
  assert.deepEqual(run(sch({ orderOptions: [opt('A')] }), sch({ orderOptions: [opt('B')] })), [
    { label: 'Order option "A"', before: 'Visit type: A', after: 'Visit type: B' },
  ]);
});

test('order options: only the order changed', () => {
  const [a, b] = sch().orderOptions;
  assert.deepEqual(run(sch(), sch({ orderOptions: [b, a] })), [
    { label: 'Order options (order)', before: 'CT HEAD, CT HEAD W', after: 'CT HEAD W, CT HEAD' },
  ]);
});

test('two rows with the same name are told apart by position', () => {
  const rows = [opt('CT', { code: '1' }), opt('CT', { code: '2' })];
  assert.deepEqual(run(sch({ orderOptions: rows }), sch({ orderOptions: [rows[0], { ...rows[1], code: '9' }] })), [
    { label: 'Order option "CT"', before: 'Code: 2', after: 'Code: 9' },
  ]);
});

test('each bullet list is one entry holding only the bullets that differ', () => {
  assert.deepEqual(run(sch(), sch({ sharedEntityNotes: [], stat: ['a', 'x', 'y'], asap: ['c', ''], specialNeeds: ['d', 'e'] })), [
    { label: 'Notes for every facility', before: 'Bring prior images', after: '' },
    { label: 'STAT orders', before: 'b', after: '• x\n• y' },
    { label: 'ASAP, same day and next day', before: '', after: '(blank)' },
    { label: 'Special needs', before: '', after: 'e' },
  ]);
  assert.deepEqual(run(sch(), sch({ stat: ['b', 'a'] })), [
    { label: 'STAT orders (order)', before: '• a\n• b', after: '• b\n• a' },
  ]);
});

test('a repeated bullet that is removed once is still noticed', () => {
  assert.deepEqual(run(sch({ stat: ['a', 'a'] }), sch({ stat: ['a'] })), [{ label: 'STAT orders', before: 'a', after: '' }]);
});

test('clinical review fields', () => {
  const now = cr({
    description: 'More', standardCRNotes: '', epicOrderables: [{ orderableName: 'CT HEAD', contrast: 'WITH', epicId: 'E1' }],
    tipSheets: [{ title: 'Prep', link: 'https://a.example' }, { title: 'Allergy', link: '' }],
  });
  assert.deepEqual(run(cr(), now, 'CR'), [
    { label: 'About this exam', before: 'About', after: 'More' },
    { label: 'Epic orderable "CT HEAD"', before: 'Contrast: (blank)', after: 'Contrast: WITH' },
    { label: 'Tip sheet "Allergy"', before: '', after: 'Title: Allergy' },
    { label: 'Standard clinical review notes', before: 'Notes', after: '' },
  ]);
});

test('entries follow the editor sections, and the inputs are left alone', () => {
  const was = sch();
  const now = sch({ headerImage: 'x', procedureName: 'N', stat: [], orderOptions: [], sharedEntityNotes: [], entityMatrix: [{ entity: 'THA', performs: 'NO', notes: '' }] });
  const copies = structuredClone([was, now]);
  const sections = [...new Set(diffEditor(was, now, 'SCH', nameOf).map((c) => c.section))];
  assert.deepEqual(sections, ['basics', 'facilities', 'orders', 'shared', 'callouts', 'more']);
  assert.deepEqual([was, now], copies);
});

test('words', () => {
  assert.equal(countAnswers(sch().entityMatrix), '1 offered · 1 not offered · 1 out of scope');
  assert.equal(countAnswers([]), 'No facilities listed');
  assert.equal(plural(1, 'note'), '1 note');
  assert.equal(plural(2, 'facility', 'facilities'), '2 facilities');
  assert.equal(short('one two three', 8), 'one two…');
});
