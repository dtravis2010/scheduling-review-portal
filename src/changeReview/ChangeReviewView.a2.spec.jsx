// @vitest-environment jsdom
// Change review A2: preview wording, notes, progress and accessibility (fictional items only: the repository is public).
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import ChangeReviewView from './ChangeReviewView';

let now;
beforeEach(() => {
  now = 1_000_000;
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  window.localStorage.setItem('changeReviewName', 'Liz');
  window.sessionStorage.clear();
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const click = (name) => fireEvent.click(screen.getByRole('button', { name }));
const group = (items, more = {}) => [{ id: 'g1', order: 1, name: 'Sample group', description: 'desc', items, ...more }];
const setup = ({ items, decisions = {}, onSave = vi.fn().mockResolvedValue(), onSaveMany = vi.fn().mockResolvedValue(), groups, ...rest }) => {
  const props = { groups: groups || group(items), decisions, onSave, onSaveMany, ...rest };
  const utils = render(<ChangeReviewView {...props} />);
  const update = (more) => { Object.assign(props, more); utils.rerender(<ChangeReviewView {...props} />); };
  return { ...utils, update, onSave, onSaveMany };
};
const openGroup = () => fireEvent.click(screen.getByRole('button', { name: /^(Start|Continue|Look back) / }));
const preview = () => screen.getByRole('region', { name: /Preview of the card/ });

describe('preview correctness', () => {
  test('Dustin’s note is its own muted block, never in the preview or the saved text', async () => {
    const { onSave } = setup({ items: [
      { id: 'a', exam: 'MAMMO SAMPLE', priority: 'high', issue: 'Rule missing', old: 'o', now: 'Card words now',
        fix: 'Card words new\n\nDustin\'s note: ask the team first?' },
    ] });
    openGroup();
    const note = screen.getByRole('heading', { name: 'Note from Dustin' }).closest('section');
    expect(note).toHaveTextContent('ask the team first?');
    expect(preview()).not.toHaveTextContent('Dustin');
    expect(preview()).not.toHaveTextContent('ask the team');
    expect(preview().querySelector('ins')).toHaveTextContent('Card words new');
    expect(screen.getByRole('heading', { name: 'Suggested fix' }).closest('section')).not.toHaveTextContent('Dustin');
    click('Approve');
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][0]).toMatchObject({ choice: 'approve', asQuestion: false });
  });

  test('a note-only fix is a question: Approve keeps the card, and the answer records asQuestion', async () => {
    const { onSave } = setup({ items: [
      { id: 'a', exam: 'CTA SAMPLE', priority: 'high', issue: 'Which orderable', old: 'o', now: 'CTA SAMPLE W', fix: "Dustin's note: leave alone for now" },
    ] });
    openGroup();
    expect(screen.getByRole('heading', { name: 'Question for you' })).toBeInTheDocument();
    expect(screen.getByText('No suggested wording. See the note below.')).toBeInTheDocument();
    expect(preview()).toHaveTextContent('Nothing changes');
    expect(preview()).not.toHaveTextContent('leave alone');
    click('Approve (card is right)');
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][0]).toMatchObject({ choice: 'approve', asQuestion: true });
  });

  test('a "?" in the middle makes a question; a "?" inside quoted card wording does not', () => {
    setup({ items: [
      { id: 'a', exam: 'US ONE', priority: 'high', issue: 'i', old: '', now: 'THX YES', fix: 'Does THX do this? Align both cards.' },
      { id: 'b', exam: 'US TWO', priority: 'high', issue: 'i', old: '', now: '', fix: 'Ask the caller ("Why this leg? Pain, swelling").' },
    ] });
    openGroup();
    expect(screen.getByRole('heading', { name: 'Question for you' })).toBeInTheDocument();
    click('Next →');
    expect(screen.getByRole('heading', { name: 'US TWO' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Question for you' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeInTheDocument();
  });

  test('"(not on card)" counts as empty: the preview says it is added', () => {
    setup({ items: [{ id: 'a', exam: 'CT SAMPLE', priority: 'low', issue: 'i', old: 'o', now: '(not on card)', fix: 'Call the clinic first.' }] });
    openGroup();
    expect(screen.getByText('Nothing about this on the new card yet.')).toBeInTheDocument();
    expect(preview()).toHaveTextContent('is added to the card');
    expect(preview().querySelector('del')).toBeNull();
    expect(preview().querySelector('ins')).toHaveTextContent('Call the clinic first.');
  });

  test('HTML entities are decoded in shown text', () => {
    setup({ items: [{ id: 'a', exam: 'CT A &amp; B', priority: 'low', issue: 'Say &quot;x&quot;', old: 'don&#x27;t', now: 'a &lt; b', fix: 'Document &quot;Prostate&quot; in notes' }] });
    openGroup();
    expect(screen.getByRole('heading', { name: 'CT A & B' })).toBeInTheDocument();
    expect(screen.getByText('Say "x"')).toBeInTheDocument();
    expect(screen.getByText("don't")).toBeInTheDocument();
    expect(preview()).toHaveTextContent('a < b');
    expect(preview()).toHaveTextContent('Document "Prostate" in notes');
    expect(document.body.textContent).not.toMatch(/&quot;|&#x27;|&amp;/);
  });

  test('an instruction is a neutral "Suggested edit" with the card text and the edit, not a strike-through', () => {
    setup({ items: [{ id: 'a', exam: 'US SAMPLE', priority: 'low', issue: 'i', old: 'o', now: 'THX YES', fix: 'Set THX to NO.' }] });
    openGroup();
    expect(screen.getByRole('heading', { name: 'Suggested edit (we apply it to the card)' })).toBeInTheDocument();
    expect(preview()).toHaveTextContent('Card says now:');
    expect(preview()).toHaveTextContent('THX YES');
    expect(preview()).toHaveTextContent('Edit we apply:');
    expect(preview()).toHaveTextContent('Set THX to NO.');
    expect(preview().querySelector('del')).toBeNull();
    expect(preview().querySelector('ins')).toBeNull();
    expect(screen.getByText('Make the suggested edit to the card.')).toBeInTheDocument();
  });

  test('saved answers without asQuestion still load as before', () => {
    setup({ items: [{ id: 'a', exam: 'CT SAMPLE', priority: 'low', issue: 'i', old: '', now: 'n', fix: 'f' }],
      decisions: { a: { itemId: 'a', groupId: 'g1', exam: 'CT SAMPLE', choice: 'change', note: 'Typed words', by: 'Elizabeth', at: '2026-12-01' } } });
    openGroup();
    expect(screen.getByText(/Answered: Change by Elizabeth/)).toBeInTheDocument();
    expect(screen.getByLabelText('What should it say instead?')).toHaveValue('Typed words');
  });
});

describe('progress, names and messages', () => {
  const three = [
    { id: 'a', exam: 'CT ONE', priority: 'high', issue: 'i', old: '', now: 'n1', fix: 'Card one' },
    { id: 'b', exam: 'CT TWO', priority: 'high', issue: 'i', old: '', now: 'n2', fix: 'Card two' },
    { id: 'c', exam: 'CT THREE', priority: 'high', issue: 'i', old: '', now: 'n3', fix: 'Card three' },
  ];

  test('skips are counted separately and a group with skips is not ticked', () => {
    setup({ items: three, decisions: { a: { choice: 'approve', by: 'Liz' }, b: { choice: 'approve', by: 'Liz' }, c: { choice: 'skip', by: 'Liz' } } });
    expect(screen.getByText('2 of 3 answered · 1 skipped')).toBeInTheDocument();
    expect(screen.queryByText(/✓/)).toBeNull();
    cleanup();
    setup({ items: three, decisions: { a: { choice: 'approve' }, b: { choice: 'approve' }, c: { choice: 'change', note: 'x' } } });
    expect(screen.getByText('3 of 3 answered ✓')).toBeInTheDocument();
  });

  test('"Saved X of Y" when approve-all only partly saves', async () => {
    const err = Object.assign(new Error('boom'), { code: 'unavailable', saved: 2 });
    setup({ items: three, onSaveMany: vi.fn().mockRejectedValue(err) });
    openGroup();
    click('Approve all 3 remaining in this group…');
    click('Yes, approve 3');
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Saved 2 of 3 approvals; the other 1 were not saved: the connection dropped.'));
  });

  test('"Answering as" with a link that goes to the name field', () => {
    setup({ items: three });
    openGroup();
    expect(screen.getByText(/Answering as/)).toHaveTextContent('Answering as Liz (not you? Change name)');
    click('Change name');
    expect(screen.getByPlaceholderText('e.g. Elizabeth Flores')).toHaveFocus();
  });

  test('finishing a group says so, focuses the message, and Back returns focus to that group', async () => {
    const { update, onSave } = setup({ items: three.slice(0, 1) });
    openGroup();
    click('Approve');
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    update({ decisions: { a: onSave.mock.calls[0][0] } });
    const done = screen.getByRole('group', { name: 'Group finished' });
    expect(done).toHaveTextContent('All 1 item in “Sample group” has an answer');
    expect(done).toHaveFocus();
    fireEvent.click(within(done).getByRole('button', { name: 'Back to all groups' }));
    expect(screen.getByRole('button', { name: 'Look back Sample group' })).toHaveFocus();
  });

  test('each group shows its reviewer; Start buttons and progress bars have distinct names', () => {
    setup({ groups: [
      { id: 'g1', order: 1, name: 'First group', description: '', reviewer: 'Sample Reviewer', items: three.slice(0, 1) },
      { id: 'g2', order: 2, name: 'Second group', description: '', items: three.slice(1) },
    ] });
    expect(screen.getByText('For: Sample Reviewer')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start First group' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start Second group' })).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'First group progress' })).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Second group progress' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Start First group' }));
    expect(screen.getByText(/for Sample Reviewer/)).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'First group progress' })).toBeInTheDocument();
  });

  test('tip-sheet items say "Tip sheet said" instead of the old SharePoint page', () => {
    setup({ page: 'CR', items: [
      { id: 'tip-9', exam: 'MAMMO SAMPLE (tip sheet #9, on hold)', priority: 'high', issue: 'i', old: 'Sheet text', now: 'n', fix: 'Card text' },
      { id: 'cr-1', exam: 'CT SAMPLE', priority: 'high', issue: 'i', old: 'Row text', now: 'n', fix: 'Card text' },
    ] });
    openGroup();
    expect(screen.getByRole('heading', { name: 'Tip sheet said' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Old SharePoint page said' })).toBeNull();
    click('Next →');
    expect(screen.getByRole('heading', { name: 'Old SharePoint page said' })).toBeInTheDocument();
  });
});

describe('accessibility', () => {
  const items = [{ id: 'a', exam: 'CT ONE', priority: 'high', issue: 'i', old: '', now: 'Old words', fix: 'New words' }];

  test('hover / focus preview is cleared on leave and blur', () => {
    setup({ items });
    openGroup();
    const skip = screen.getByRole('button', { name: 'Skip' });
    fireEvent.focus(skip);
    expect(preview()).toHaveTextContent('pick Skip');
    fireEvent.blur(skip);
    expect(preview()).toHaveTextContent('pick Approve');
    fireEvent.mouseEnter(skip.parentElement);
    expect(preview()).toHaveTextContent('pick Skip');
    fireEvent.mouseLeave(skip.parentElement);
    expect(preview()).toHaveTextContent('pick Approve');
  });

  test('Change… and Comment… move focus to the text box', () => {
    setup({ items });
    openGroup();
    click('Change…');
    expect(screen.getByLabelText('What should it say instead?')).toHaveFocus();
    click('Cancel');
    click('Comment…');
    expect(screen.getByLabelText(/Your comment/)).toHaveFocus();
  });

  test('the preview is not a live region; Removed / Added are visible words, not only colour or strike-through', () => {
    setup({ items });
    openGroup();
    expect(preview()).not.toHaveAttribute('aria-live');
    expect(preview().querySelector('[aria-live]')).toBeNull();
    expect(within(preview()).getByText('Removed:')).toBeVisible();
    expect(within(preview()).getByText('Added:')).toBeVisible();
    expect(preview().querySelector('del[aria-label], ins[aria-label]')).toBeNull();
  });

  test('the page is a main landmark', () => {
    setup({ items });
    expect(screen.getByRole('main')).toBeInTheDocument();
  });
});
