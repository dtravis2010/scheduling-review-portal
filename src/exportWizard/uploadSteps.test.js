import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stepsAsText } from './uploadSteps.js';

test('the copied steps name the flow, the file and what stays the same', () => {
  const text = stepsAsText({ fileName: 'Bot_Rows_2026-12-30.json', rowCount: 1 });
  assert.match(text, /"Load THR Scheduling Knowledge \(upload JSON\)"/);
  assert.match(text, /2\. Upload the file Bot_Rows_2026-12-30\.json to it\./);
  assert.match(text, /3\. Tell the site owner/);
  assert.match(text, /- 1 row in the file:/);
  assert.match(text, /What will change:\n.*\n- Every field that is in the file is written over, including anything changed there by hand since the last upload\./);
  assert.match(text, /Rules, reference terms and facility records are not in the file/);
});
