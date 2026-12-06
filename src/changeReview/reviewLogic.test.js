import { test } from 'node:test';
import assert from 'node:assert/strict';
import { approveRemaining, groupsForPage, nextUnanswered, progress, validateAnswer, visibleItems } from './reviewLogic.js';

const group = { id: 'g', items: [
  { id: 'a', exam: 'X', priority: 'high' },
  { id: 'b', exam: 'Y', priority: 'low' },
  { id: 'c', exam: 'Z', priority: 'high' },
] };

test('progress and next unanswered', () => {
  const d = { a: { choice: 'approve' }, c: { choice: 'skip' } };
  assert.deepEqual(progress(group.items, d), { answered: 2, total: 3, approve: 1, change: 0, comment: 0, skip: 1 });
  assert.equal(nextUnanswered(group.items, d, 2), 1);
  assert.equal(nextUnanswered(group.items, { ...d, b: { choice: 'change' } }, 0), -1);
});

test('high-only filter', () => {
  assert.deepEqual(visibleItems(group, true).map((i) => i.id), ['a', 'c']);
});

test('answers need a name, and a change needs text', () => {
  assert.match(validateAnswer({ choice: 'approve', by: '' }), /name/);
  assert.match(validateAnswer({ choice: 'change', by: 'Liz', note: ' ' }), /instead/);
  assert.equal(validateAnswer({ choice: 'skip', by: 'Liz' }), '');
});

test('approve all only fills unanswered items', () => {
  const recs = approveRemaining({ group, items: group.items, decisions: { a: { choice: 'skip' } }, by: 'Liz', at: 't' });
  assert.deepEqual(recs.map((r) => [r.itemId, r.choice, r.by]), [['b', 'approve', 'Liz'], ['c', 'approve', 'Liz']]);
});

test('groups are split by page; groups without a page are scheduling', () => {
  const gs = [{ id: 'a' }, { id: 'b', page: 'CR' }, { id: 'c', page: 'SCH' }];
  assert.deepEqual(groupsForPage(gs, 'SCH').map((g) => g.id), ['a', 'c']);
  assert.deepEqual(groupsForPage(gs, 'CR').map((g) => g.id), ['b']);
});

import { isQuestion, previewFor } from './reviewLogic.js';

test('isQuestion spots question-style fixes', () => {
  assert.equal(isQuestion({ fix: 'What is the correct orderable?' }), true);
  assert.equal(isQuestion({ fix: 'THSW does not image patients under 16.' }), false);
  assert.equal(isQuestion({}), false);
});

test('previewFor shows what each choice does to the card', () => {
  const item = { now: 'old words', fix: 'new words' };
  assert.deepEqual(
    [previewFor(item, 'approve').kind, previewFor(item, 'approve').after],
    ['replace', 'new words'],
  );
  assert.equal(previewFor({ now: '', fix: 'x' }, 'approve').kind, 'add');
  assert.equal(previewFor(item, 'skip').kind, 'same');
  assert.equal(previewFor(item, 'change', '').kind, 'empty');
  assert.equal(previewFor(item, 'change', ' typed ').after, 'typed');
  assert.equal(previewFor({ now: 'a', fix: 'Is this right?' }, 'approve').kind, 'same');
  assert.equal(previewFor({ now: 'a' }, 'approve').kind, 'described');
});

test('comment answers need text and preview as instructions', () => {
  assert.match(validateAnswer({ choice: 'comment', note: '', by: 'Liz' }), /comment/);
  assert.equal(validateAnswer({ choice: 'comment', note: 'SCH only', by: 'Liz' }), '');
  const pv = previewFor({ now: 'x', fix: 'y' }, 'comment', 'only on scheduling');
  assert.equal(pv.kind, 'review');
  assert.match(pv.message, /instructions/);
  assert.equal(progress([{ id: 'a' }], { a: { choice: 'comment' } }).comment, 1);
});
