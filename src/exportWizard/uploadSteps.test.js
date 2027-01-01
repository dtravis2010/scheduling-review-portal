import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stepsAsText } from './uploadSteps.js';

test('the copied steps name the flow, the file, the undo file and what stays the same', () => {
  const text = stepsAsText({ fileName: 'Bot_Rows_2026-12-30.json', rowCount: 1 });
  assert.match(text, /"Load THR Scheduling Knowledge \(upload JSON\)"/);
  assert.match(text, /2\. Upload the file Bot_Rows_2026-12-30\.json to it\./);
  assert.match(text, /3\. Keep the undo file/);
  assert.match(text, /- 1 row in the bot’s list get what the cards add/);
  assert.match(text, /Nothing is removed from the list/);
  assert.match(text, /the list stays as it is until the site owner decides/);
});
