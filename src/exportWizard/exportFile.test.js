import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exportFileNames, exportFiles } from './exportFile.js';

test('the upload file keeps the name the export has always used', () => {
  const n = exportFileNames('2026-12-30');
  assert.equal(n.upload, 'Bot_Rows_2026-12-30.json');
  assert.equal(n.undo, 'Bot_Rows_2026-12-30_UNDO.json');
  assert.equal(n.held, 'Bot_Rows_2026-12-30_to_check.csv');
});

test('each file holds its part of the merge, the upload in the flow’s shape', () => {
  const merged = {
    payload: [{ k: 'A', t: 'A', b: '{"Aliases":"A|B"}' }], rollback: [{ k: 'A', t: 'A', b: '{"Aliases":"A"}' }],
    held: [{ RowKey: 'C', Title: 'C', field: 'OfferedAt', reason: 'differs', list: 'x', site: 'y', listModified: '' }],
    newRows: [{ k: 'N', t: 'N', b: '{}' }], newRowsRollback: [{ k: 'N', t: 'N', b: '{"Status":"Retired"}' }],
  };
  const f = exportFiles(merged, '2026-12-30');
  assert.deepEqual(JSON.parse(f.upload[1]), merged.payload);
  assert.deepEqual(JSON.parse(f.undo[1]), merged.rollback);
  assert.match(f.held[1], /^\ufeffRowKey,Title,field/);
  assert.deepEqual(JSON.parse(f.newRows[1]), merged.newRows);
});
