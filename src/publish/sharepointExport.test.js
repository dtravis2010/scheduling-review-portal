import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sharePointCards } from './sharepointExport.js';
import { botRowHash } from './botHash.js';

test('reads the all-entity card rows, strips zero-width names, drops duplicates', () => {
  const { cards, duplicates } = sharePointCards({ items: [
    { Entity0Id: '24', Procedure: '​CT HEAD_SCH', Scheduling_x0020_Instructions: '<div>a</div>', Id: '1' },
    { Entity0Id: 9, Procedure: 'CT HEAD_SCH', Scheduling_x0020_Instructions: '<div>entity row</div>' },
    { Entity0Id: 24, Procedure: 'CT HEAD', Scheduling_x0020_Instructions: '<div>old row</div>' },
    { Entity0Id: 24, Procedure: 'MRI X_CR', Scheduling_x0020_Instructions: '1' },
    { Entity0Id: 24, Procedure: 'MRI X_CR', Scheduling_x0020_Instructions: '2' },
  ] });
  assert.deepEqual([...cards.keys()], ['CT HEAD_SCH']);
  assert.equal(cards.get('CT HEAD_SCH').html, '<div>a</div>');
  assert.deepEqual(duplicates, ['MRI X_CR']);
});

test('bot row hash ignores export-date fields and list-side representations', async () => {
  const portal = { Title: 'CT HEAD', RecordType: 'Exam', OfferedAt: ['THA', 'THB'], Priority: 500, EntityExceptions: '', LastVerified: '2026-12-08', SourceDocument: 'Portal cards (exported 2026-12-08)' };
  const list = { Title: 'CT HEAD', RecordType: 'Exam', OfferedAt: { results: ['THB', 'THA'] }, Priority: '500', LastVerified: '2026-12-01', SourceDocument: 'x' };
  assert.equal(await botRowHash(portal), await botRowHash(list));
  assert.notEqual(await botRowHash(portal), await botRowHash({ ...portal, OfferedAt: ['THA'] }));
});

test('changed-only bot export keeps new and changed rows, same shape', async () => {
  const { changedBotPayload } = await import('./botHash.js');
  const rows = [
    { RowKey: 'EXAM-A', Title: 'A', RecordType: 'Exam' },
    { RowKey: 'EXAM-B', Title: 'B', RecordType: 'Exam' },
    { RowKey: 'OOS-C', Title: 'C', RecordType: 'Out of scope' },
  ];
  const payload = rows.map((r) => ({ k: r.RowKey, t: r.Title, b: JSON.stringify(r) }));
  const botPublishState = {
    'EXAM-A': { publishedHash: await botRowHash(rows[0]) },
    'EXAM-B': { publishedHash: await botRowHash({ ...rows[1], Title: 'old' }) },
  };
  const out = await changedBotPayload({ rows, payload, botPublishState });
  assert.equal(out.unchanged, 1);
  assert.deepEqual(out.payload, [payload[1], payload[2]]);
});
