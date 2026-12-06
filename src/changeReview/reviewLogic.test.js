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

import {
  isSameAnswer, positionFor, previousOf, replaceQuestion, replaceReason, sameName, sameSaved, saveErrorText,
  unansweredItems, withPrevious,
} from './reviewLogic.js';

test('names compare trimmed and case-insensitive', () => {
  assert.equal(sameName(' Liz ', 'liz'), true);
  assert.equal(sameName('Liz', 'Elizabeth'), false);
  assert.equal(sameName(undefined, ''), true);
});

test('replacing a saved answer needs a yes when someone else saved it or a typed note would be lost', () => {
  const eliz = { choice: 'change', note: 'Under 14 only', by: 'Elizabeth', at: 't1' };
  assert.equal(replaceReason(undefined, { choice: 'approve', note: '', by: 'Liz' }), '');
  assert.equal(replaceReason(eliz, { choice: 'approve', note: '', by: 'Liz' }), 'other');
  assert.equal(replaceReason({ choice: 'skip' }, { choice: 'approve', note: '', by: 'Liz' }), 'other'); // unknown name
  assert.equal(replaceReason(eliz, { choice: 'approve', note: '', by: ' elizabeth ' }), 'note');
  assert.equal(replaceReason(eliz, { choice: 'change', note: 'Under 12', by: 'Elizabeth' }), 'note');
  assert.equal(replaceReason({ choice: 'approve', note: '', by: 'Liz' }, { choice: 'skip', note: '', by: 'LIZ' }), '');
  assert.equal(replaceQuestion(eliz, 'approve', 'other'), 'Elizabeth already answered Change (“Under 14 only”). Replace it with your Approve?');
  assert.match(replaceQuestion(eliz, 'approve', 'note'), /^You already saved Change/);
});

test('saving the same answer again is a no-op', () => {
  const cur = { choice: 'change', note: 'Under 14', by: 'Liz' };
  assert.equal(isSameAnswer(cur, { choice: 'change', note: ' Under 14 ', by: 'liz' }), true);
  assert.equal(isSameAnswer(cur, { choice: 'change', note: 'Under 12', by: 'Liz' }), false);
  assert.equal(isSameAnswer(undefined, { choice: 'approve', note: '', by: 'Liz' }), false);
});

test('previous keeps one level of the replaced answer and is left out when nothing is replaced', () => {
  const rec = { itemId: 'a', choice: 'approve', note: '', by: 'Liz', at: 't2' };
  assert.equal('previous' in withPrevious(rec, undefined), false);
  assert.deepEqual(withPrevious(rec, undefined), rec);
  const cur = {
    itemId: 'a', groupId: 'g', exam: 'X', choice: 'change', note: 'n', by: 'E', at: 't1',
    previous: { choice: 'skip' }, hasPendingWrites: true, extra: 1,
  };
  assert.deepEqual(withPrevious(rec, cur).previous, { choice: 'change', note: 'n', by: 'E', at: 't1' });
  assert.equal(previousOf({ previous: { choice: 'x' } }), null);
  assert.equal(sameSaved(cur, { choice: 'change', note: 'n', by: 'E', at: 't1' }), true);
  assert.equal(sameSaved(cur, { choice: 'change', note: 'n', by: 'E', at: 't9' }), false);
});

test('save errors are plain language', () => {
  assert.equal(saveErrorText({ code: 'permission-denied', message: 'Missing or insufficient permissions.' }), 'the database did not accept it');
  assert.equal(saveErrorText({ code: 'unavailable' }), 'the connection dropped');
  assert.equal(saveErrorText(new Error('weird')), 'something went wrong');
});

test('approve all counts only items with no saved answer (skipped items stay skipped)', () => {
  const d = { a: { choice: 'skip' } };
  const left = unansweredItems(group.items, d).map((i) => i.id);
  assert.deepEqual(left, ['b', 'c']);
  assert.deepEqual(approveRemaining({ group, items: group.items, decisions: d, by: 'L', at: 't' }).map((r) => r.itemId), left);
  assert.equal(progress(group.items, d).total - progress(group.items, d).answered, left.length);
});

test('position is kept by item id', () => {
  const high = visibleItems(group, true); // a, c
  assert.equal(positionFor(group, group.items, 'c', 0), 2);
  assert.equal(positionFor(group, high, 'c', 0), 1);
  assert.equal(positionFor(group, high, 'b', 1), 1); // hidden by the filter: next shown after it
  assert.equal(positionFor(group, [group.items[0]], 'c', 5), 0); // nothing shown after: the one before
  assert.equal(positionFor(group, group.items, 'gone', 7), 2); // removed: old index, kept in range
  assert.equal(positionFor(group, [], 'a', 3), 0);
});
