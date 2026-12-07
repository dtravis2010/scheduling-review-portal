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
  assert.deepEqual(progress(group.items, d), { answered: 2, total: 3, approve: 1, change: 0, comment: 0, skip: 1, decided: 1 });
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

// ---- A2: what the suggested fix is (fictional items) ----
import {
  decisionRecord, decodeEntities, fixKind, isTipSheet, shownItem, splitNote, choiceHelp,
} from './reviewLogic.js';

test('the reviewers note is split off the fix and never shown as card text', () => {
  assert.deepEqual(splitNote('Add: "Call first."\n\nDustin\'s note: check with THX first'),
    { fix: 'Add: "Call first."', note: 'check with THX first' });
  assert.deepEqual(splitNote("Dustin's note: leave alone for now"), { fix: '', note: 'leave alone for now' });
  assert.deepEqual(splitNote('Plain text'), { fix: 'Plain text', note: '' });
  const item = { id: 'n1', now: 'Old words here', fix: 'New words here\n\nDustin\'s note: is this right?' };
  const p = previewFor(item, 'approve');
  assert.equal(p.after, 'New words here');
  assert.ok(!p.after.includes('Dustin'));
  assert.equal(isQuestion(item), false, 'a "?" in the note does not make the fix a question');
});

test('a fix that is only a note is a question: Approve keeps the card', () => {
  const item = { id: 'n2', now: 'THX YES', fix: "Dustin's note: leave alone for now" };
  assert.equal(isQuestion(item), true);
  assert.equal(fixKind(item), 'question');
  assert.equal(previewFor(item, 'approve').kind, 'same');
  assert.equal(choiceHelp(item).approve, 'The new card is right. Leave it as it is.');
});

test('a "?" anywhere makes a question, but not one inside quoted card wording', () => {
  assert.equal(isQuestion({ fix: 'Does THX do this exam? Align both cards.' }), true);
  assert.equal(isQuestion({ fix: 'Which value is right (refer elsewhere?) for THX' }), true);
  assert.equal(isQuestion({ fix: 'Correct the cell to "NO" (the column header is "Form Required?").' }), false);
  assert.equal(isQuestion({ fix: 'Ask for a reason (“Why are we scanning the leg? Swelling, pain”).' }), false);
  assert.equal(isQuestion({ fix: 'Is this right?' }), true);
});

test('"(not on card)" counts as nothing on the card, so the fix is added', () => {
  const item = { id: 'x', now: '(not on card)', fix: 'Call the clinic first.' };
  assert.equal(shownItem(item).now, '');
  assert.equal(fixKind(item), 'add');
  const p = previewFor(item, 'approve');
  assert.equal(p.kind, 'add');
  assert.equal(p.before, '');
  assert.equal(previewFor(item, 'skip').before, '');
});

test('HTML entities are decoded once in shown text', () => {
  assert.equal(decodeEntities('Say &quot;Prostate&quot; &amp; don&#x27;t &#39;wait&#39;'), 'Say "Prostate" & don\'t \'wait\'');
  assert.equal(decodeEntities('&amp;quot;'), '&quot;');
  assert.equal(decodeEntities('&unknown; & plain'), '&unknown; & plain');
  const s = shownItem({ exam: 'CT A &amp; B', issue: 'x &lt; y', old: '&quot;o&quot;', now: '&quot;n&quot;', fix: '&quot;f&quot;' });
  assert.deepEqual([s.exam, s.issue, s.old, s.now, s.fix], ['CT A & B', 'x < y', '"o"', '"n"', '"f"']);
  assert.equal(previewFor({ now: 'a &amp; b', fix: 'c &amp; d' }, 'approve').after, 'c & d');
});

test('instructions and fragments are a suggested edit, not a strike-through replacement', () => {
  const edit = (fix, now = 'THX YES') => fixKind({ fix, now });
  assert.equal(edit('Add: "Call first."', ''), 'edit');
  assert.equal(edit('Set THX to NO.'), 'edit');
  assert.equal(edit('Remove the duplicate line.'), 'edit');
  assert.equal(edit('Restore the quoted rules.'), 'edit');
  assert.equal(edit('THX note: "Use the other room."'), 'edit');
  assert.equal(edit('Only THX YES; all others NO.'), 'edit');
  assert.equal(edit('Not offered at THX (per rows 100-120)'), 'edit');
  // much shorter than a long card text: a fragment of it
  assert.equal(edit('THX NO', 'THX YES — Schedule the long version and document it in the notes for the team.'), 'edit');
  // plain card wording stays a replacement / addition
  assert.equal(edit('THX NO'), 'replace');
  assert.equal(edit('Schedule as US Pelvis.', ''), 'add');
  assert.equal(edit('', 'THX YES'), 'described');
  const p = previewFor({ now: 'THX YES', fix: 'Set THX to NO.' }, 'approve');
  assert.equal(p.kind, 'edit');
  assert.equal(p.before, 'THX YES');
  assert.equal(p.after, 'Set THX to NO.');
  assert.match(p.message, /Suggested edit \(we apply it to the card\)/);
  assert.equal(choiceHelp({ now: 'THX YES', fix: 'Set THX to NO.' }).approve, 'Make the suggested edit to the card.');
});

test('new answers record whether the item was shown as a question', () => {
  const group = { id: 'g' };
  const rec = (fix) => decisionRecord({ item: { id: 'i', exam: 'E', fix }, group, choice: 'approve', note: '', by: 'Liz', at: 't' });
  assert.equal(rec('Is THX right?').asQuestion, true);
  assert.equal(rec("Dustin's note: hold").asQuestion, true);
  assert.equal(rec('Set THX to NO.').asQuestion, false);
});

test('skips are counted apart from answers', () => {
  const items = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  const p = progress(items, { a: { choice: 'approve' }, b: { choice: 'skip' } });
  assert.equal(p.answered, 2);
  assert.equal(p.skip, 1);
  assert.equal(p.decided, 1);
});

test('tip-sheet items are recognised by id or exam name', () => {
  assert.equal(isTipSheet({ id: 'tip-4', exam: 'X' }), true);
  assert.equal(isTipSheet({ id: 'abc', exam: 'MAMMO (tip sheet #4, on hold)' }), true);
  assert.equal(isTipSheet({ id: 'abc123', exam: 'CT HEAD' }), false);
});
