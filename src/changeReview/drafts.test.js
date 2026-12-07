import { test } from 'node:test';
import assert from 'node:assert/strict';
import { draftFor, draftText, withDraft, withoutDraft } from './drafts.js';

const item = { id: 'i1', exam: 'CT HEAD' };

test('drafts are per item and per mode, and ignored when the exam name changed', () => {
  let d = withDraft({}, item, 'change', 'card words');
  d = withDraft(d, item, 'comment', 'instructions');
  assert.equal(draftText(d, item, 'change'), 'card words');
  assert.equal(draftText(d, item, 'comment'), 'instructions');
  assert.equal(draftText(d, { id: 'i2', exam: 'X' }, 'change'), null);
  assert.equal(draftFor(d, { id: 'i1', exam: 'CT CHEST' }), null);
  assert.deepEqual(withDraft(d, { id: 'i1', exam: 'CT CHEST' }, 'change', 'x').i1, { exam: 'CT CHEST', change: 'x' });
});

test('clearing a draft', () => {
  const d = withDraft(withDraft({}, item, 'change', 'a'), item, 'comment', 'b');
  assert.deepEqual(withoutDraft(d, 'i1', 'change').i1, { exam: 'CT HEAD', comment: 'b' });
  assert.deepEqual(withoutDraft(withoutDraft(d, 'i1', 'change'), 'i1', 'comment'), {});
  assert.deepEqual(withoutDraft(d, 'i1'), {});
  assert.equal(withoutDraft(d, 'nope'), d);
});
