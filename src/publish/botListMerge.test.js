import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareText, mergeWithList } from './botListMerge.js';

const listRow = {
  RowKey: 'EXAM-CT-DEMO', Title: 'CT DEMO', RecordType: 'Exam', Modality: 'CT', Status: 'Active',
  Aliases: 'CT DEMO WO CON|CT DEMO W CON', MatchKey: '|CT DEMO|CT DEMO WO CON|CT DEMO W CON|',
  OfferedAt: ['THA', 'THB'], EntityExceptions: 'THC: NOT OFFERED -> THA, THB', Contrast: 'Per order',
  OrderRules: 'MUST INCLUDE: Pelvis', Modified: '2026-12-20T10:00:00Z',
  SchedulingInstructions: 'About CT demo.\nVisit Type | Code | CPT Codes | Contrast | Instructions\nCT Demo without contrast | WO | 70000 | No IV contrast | Schedule it.\nShared entity notes (all performing entities):\nUse the demo VT.',
  ClinicalReviewNotes: 'About CT demo.\nEpic orderables:\nOrderable Name | Contrast | Epic ID\nCT DEMO WO CON | WITHOUT | CAT1',
};
const siteRow = {
  RowKey: 'EXAM-CT-DEMO', Title: 'CT DEMO', RecordType: 'Exam', Modality: 'CT', Status: 'Active', Priority: 500,
  Aliases: 'CT DEMO|CT DEMO WITHOUT CONTRAST|CT DEMO WO CON', MatchKey: '|CT DEMO|CT DEMO WITHOUT CONTRAST|CT DEMO WO CON|',
  OfferedAt: ['THB', 'THA'], EntityExceptions: 'THC: NOT OFFERED -> THA, THB',
  SchedulingInstructions: 'About CT demo.\nVisit types:\n- CT Demo without contrast (WO) CPT 70000 — No IV contrast — Schedule it.\nShared entity notes:\n- Use the demo VT.',
  ClinicalReviewNotes: 'About CT demo.\n- Verify contrast.\nEpic orderables:\n- CT DEMO WO CON (WITHOUT) CAT1',
  SourceDocument: 'Portal cards CT DEMO_SCH / CT DEMO_CR (exported 2027-01-01)', LastVerified: '2027-01-01',
};
const run = (rows, listItems = [listRow]) => mergeWithList({ rows, listItems, exportDate: '2027-01-01' });
const bodyOf = (res, k) => JSON.parse(res.payload.find((p) => p.k === k).b);

test('the list table format and the site list format read as the same text', () => {
  assert.equal(compareText(listRow.SchedulingInstructions, siteRow.SchedulingInstructions).kind, 'same');
  assert.equal(compareText(listRow.ClinicalReviewNotes, siteRow.ClinicalReviewNotes).kind, 'adds');
  assert.equal(compareText(listRow.ClinicalReviewNotes, 'About CT demo.').kind, 'drops');
});

test('names are only added and the list keeps every name it had', () => {
  const res = run([siteRow]);
  const b = bodyOf(res, 'EXAM-CT-DEMO');
  assert.deepEqual(b.Aliases.split('|'), ['CT DEMO WO CON', 'CT DEMO W CON', 'CT DEMO WITHOUT CONTRAST']);
  assert.equal(b.MatchKey, '|CT DEMO|CT DEMO WO CON|CT DEMO W CON|CT DEMO WITHOUT CONTRAST|');
});

test('only fields that add are sent; list-owned fields never are', () => {
  const b = bodyOf(run([siteRow]), 'EXAM-CT-DEMO');
  assert.deepEqual(Object.keys(b).sort(), ['Aliases', 'ClinicalReviewNotes', 'LastVerified', 'MatchKey']);
  assert.equal(b.LastVerified, '2027-01-01T06:00:00Z');
});

test('the undo file holds the list values of every field sent', () => {
  const res = run([siteRow]);
  const undo = JSON.parse(res.rollback[0].b);
  assert.equal(undo.Aliases, listRow.Aliases);
  assert.equal(undo.MatchKey, listRow.MatchKey);
  assert.equal(undo.ClinicalReviewNotes, listRow.ClinicalReviewNotes);
  assert.equal(undo.LastVerified, null);
});

test('disagreements are held, not sent', () => {
  const res = run([{ ...siteRow, Title: 'CT DEMO NEW', OfferedAt: ['THA'], EntityExceptions: 'THB: NOT OFFERED - no scanner', Status: 'Needs review', SchedulingInstructions: 'About CT demo.' }]);
  const fields = res.held.map((h) => h.field).sort();
  assert.deepEqual(fields, ['EntityExceptions', 'OfferedAt', 'SchedulingInstructions', 'Status', 'Title']);
  const b = bodyOf(res, 'EXAM-CT-DEMO');
  for (const f of ['Title', 'OfferedAt', 'EntityExceptions', 'Status', 'SchedulingInstructions']) assert.ok(!(f in b), f);
});

test('a row with nothing new is not sent', () => {
  const res = run([{ ...siteRow, Aliases: 'CT DEMO', ClinicalReviewNotes: listRow.ClinicalReviewNotes }]);
  assert.equal(res.payload.length, 0);
  assert.deepEqual(res.unchanged, ['EXAM-CT-DEMO']);
});

test('card text with a cut-off line is held', () => {
  const res = run([{ ...siteRow, ClinicalReviewNotes: `${listRow.ClinicalReviewNotes}\nTHD does not do...` }]);
  assert.ok(res.held.some((h) => h.field === 'ClinicalReviewNotes'));
});

test('a name another row already uses is held, not added', () => {
  const other = { RowKey: 'EXAM-CT-OTHER', Title: 'CT OTHER', RecordType: 'Exam', Aliases: 'CT DEMO WITHOUT CONTRAST' };
  const res = run([siteRow], [listRow, other]);
  assert.ok(!('Aliases' in bodyOf(res, 'EXAM-CT-DEMO')));
  assert.equal(res.held.find((h) => h.field === 'Aliases').list, 'CT DEMO WITHOUT CONTRAST (CT OTHER)');
});

test('new rows come apart, with an undo that retires them; a name clash is held', () => {
  const fresh = { ...siteRow, RowKey: 'EXAM-CT-FRESH', Title: 'CT FRESH', Aliases: 'CT FRESH', MatchKey: '|CT FRESH|' };
  const clash = { ...siteRow, RowKey: 'EXAM-CT-DEMO-2', Title: 'CT DEMO 2', Aliases: 'CT DEMO W CON' };
  const res = run([fresh, clash]);
  assert.equal(res.payload.length, 0);
  assert.deepEqual(res.newRows.map((r) => r.k), ['EXAM-CT-FRESH']);
  assert.deepEqual(JSON.parse(res.newRowsRollback[0].b), { Status: 'Retired' });
  assert.match(res.held.find((h) => h.RowKey === 'EXAM-CT-DEMO-2').reason, /CT DEMO/);
});
