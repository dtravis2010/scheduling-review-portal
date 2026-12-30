import { test } from 'node:test';
import assert from 'node:assert/strict';
import { botRowHash, changedBotPayload } from '../publish/botHash.js';
import { CHANGED, changedRowsInSlices, EVERYTHING, exportFileName, hasRecord } from './exportFile.js';

const rows = Array.from({ length: 95 }, (_, i) => ({ RowKey: `EXAM-${i}`, Title: `EXAM ${i}`, RecordType: 'Exam' }));
const payload = rows.map((r) => ({ k: r.RowKey, t: r.Title, b: JSON.stringify(r) }));

test('file names are the ones the export has always used', () => {
  assert.equal(exportFileName(EVERYTHING, '2026-12-30'), 'Bot_Rows_2026-12-30.json');
  assert.equal(exportFileName(CHANGED, '2026-12-30'), 'Bot_Rows_changes_2026-12-30.json');
});

test('a record counts only when it holds a published hash', () => {
  assert.equal(hasRecord(undefined), false);
  assert.equal(hasRecord({}), false);
  assert.equal(hasRecord({ 'EXAM-1': {} }), false);
  assert.equal(hasRecord({ 'EXAM-1': { publishedHash: 'x' } }), true);
});

test('working in slices gives exactly what one changedBotPayload call gives', async () => {
  const botPublishState = {};
  for (const i of [0, 39, 40, 41, 94]) botPublishState[`EXAM-${i}`] = { publishedHash: await botRowHash(rows[i]) };
  const whole = await changedBotPayload({ rows, payload, botPublishState });
  const progress = [];
  const sliced = await changedRowsInSlices({ rows, payload, botPublishState, onProgress: (d, t) => progress.push([d, t]) });
  assert.deepEqual(sliced, whole);
  assert.equal(sliced.unchanged, 5);
  assert.deepEqual(progress, [[40, 95], [80, 95], [95, 95]]);
});

test('cancelled work reports nothing', async () => {
  assert.equal(await changedRowsInSlices({ rows, payload, botPublishState: {}, isCancelled: () => true }), null);
});
