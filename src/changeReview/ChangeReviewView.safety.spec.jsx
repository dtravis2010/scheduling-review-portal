// @vitest-environment jsdom
// Answer safety on the Change review page (fictional items only: the repository is public).
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import ChangeReviewView from './ChangeReviewView';

const items = [
  { id: 'i1', exam: 'CT HEAD', priority: 'high', issue: 'Issue one', old: 'old 1', now: 'now 1', fix: 'Card text one' },
  { id: 'i2', exam: 'CT CHEST', priority: 'medium', issue: 'Issue two', old: '', now: 'now 2', fix: 'Card text two' },
  { id: 'i3', exam: 'CT NECK', priority: 'high', issue: 'Issue three', old: '', now: '', fix: 'Card text three' },
];
const groups = [{ id: '01-g', order: 1, name: 'Sample group', description: 'desc', items }];

let now;
beforeEach(() => {
  now = 1_000_000;
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  window.localStorage.setItem('changeReviewName', 'Liz');
  window.sessionStorage.clear();
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

/** Lets the 600 ms "item just changed" guard pass. */
const later = () => { now += 1000; };

const setup = ({ decisions = {}, onSave = vi.fn().mockResolvedValue(), onSaveMany = vi.fn().mockResolvedValue(), ...rest } = {}) => {
  const props = { groups, decisions, onSave, onSaveMany, ...rest };
  const utils = render(<ChangeReviewView {...props} />);
  const update = (more) => { Object.assign(props, more); utils.rerender(<ChangeReviewView {...props} />); };
  return { ...utils, props, update, onSave, onSaveMany };
};

const openGroup = () => fireEvent.click(screen.getByRole('button', { name: /^(Start|Continue|Look back)\b/ }));
const exam = () => screen.getByRole('heading', { level: 2 }).textContent;
const goTo = (name) => {
  while (exam() !== name) fireEvent.click(screen.getByRole('button', { name: '← Previous' }));
};
const click = (name) => fireEvent.click(screen.getByRole('button', { name }));

describe('1. overwrite protection', () => {
  const eliz = { itemId: 'i1', groupId: '01-g', exam: 'CT HEAD', choice: 'change', note: 'Under 14 only', by: 'Elizabeth', at: '2026-12-01T10:00:00Z' };

  test('asks before replacing an answer by someone else; No keeps it; Yes saves with previous', () => {
    const { onSave } = setup({ decisions: { i1: eliz } });
    openGroup();
    goTo('CT HEAD');
    expect(screen.getByText(/Answered: Change by Elizabeth/)).toBeInTheDocument(); // old records load as before
    later();
    click('Approve');
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole('group', { name: /Replace the saved answer/ }))
      .toHaveTextContent('Elizabeth already answered Change (“Under 14 only”). Replace it with your Approve?');
    click('No, keep it');
    expect(onSave).not.toHaveBeenCalled();
    expect(exam()).toBe('CT HEAD');
    click('Approve');
    click('Yes, replace it');
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0][0]).toMatchObject({
      itemId: 'i1', choice: 'approve', by: 'Liz',
      previous: { choice: 'change', note: 'Under 14 only', by: 'Elizabeth', at: '2026-12-01T10:00:00Z' },
    });
  });

  test('names match ignoring case and spaces; no previous key when nothing is replaced', () => {
    const { onSave } = setup({ decisions: { i1: { choice: 'approve', note: '', by: ' LIZ ', at: 't' } } });
    openGroup();
    later();
    click('Approve'); // CT CHEST, unanswered
    expect('previous' in onSave.mock.calls[0][0]).toBe(false);
    goTo('CT HEAD');
    later();
    click('Comment…');
    fireEvent.change(screen.getByLabelText(/Your comment/), { target: { value: 'Only on scheduling' } });
    click('Save comment');
    expect(screen.queryByRole('group', { name: /Replace/ })).toBeNull();
    expect(onSave.mock.calls[1][0]).toMatchObject({ choice: 'comment', previous: { choice: 'approve', by: ' LIZ ' } });
  });

  test('asks before replacing your own typed Change', () => {
    const { onSave } = setup({ decisions: { i1: { ...eliz, by: 'Liz' } } });
    openGroup();
    goTo('CT HEAD');
    later();
    click('Approve');
    expect(screen.getByRole('group', { name: /Replace/ })).toHaveTextContent('You already saved Change (“Under 14 only”)');
    expect(onSave).not.toHaveBeenCalled();
  });

  test('the question is checked against the answers at the moment of the click', () => {
    const { onSave, update } = setup({ decisions: { i1: eliz } });
    openGroup();
    goTo('CT HEAD');
    later();
    click('Approve');
    update({ decisions: { i1: { ...eliz, choice: 'skip', note: '', by: 'Priscilla', at: 't2' } } });
    click('Yes, replace it');
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole('group', { name: /Replace/ })).toHaveTextContent('Priscilla already answered Skip');
    click('Yes, replace it');
    expect(onSave.mock.calls[0][0].previous).toEqual({ choice: 'skip', note: '', by: 'Priscilla', at: 't2' });
  });

  test('Skip on an answered item writes nothing and moves on', () => {
    const { onSave } = setup({ decisions: { i1: eliz } });
    openGroup();
    goTo('CT HEAD');
    later();
    click('Skip');
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.queryByRole('group', { name: /Replace/ })).toBeNull();
    expect(exam()).toBe('CT CHEST');
  });

  test('saving the same answer again writes nothing', () => {
    const { onSave } = setup({ decisions: { i1: { choice: 'approve', note: '', by: 'liz' } } });
    openGroup();
    goTo('CT HEAD');
    later();
    click('Approve');
    expect(onSave).not.toHaveBeenCalled();
    expect(exam()).toBe('CT CHEST');
  });
});

describe('2. nothing can be answered before the saved answers are loaded', () => {
  test('answers not loaded yet: buttons disabled', () => {
    const { onSave, update } = setup({ decisions: null });
    openGroup();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Skip' })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Approve all \d+ remaining/ })).toBeDisabled();
    expect(screen.getByText(/Loading saved answers/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(onSave).not.toHaveBeenCalled();
    update({ decisions: {} });
    expect(screen.getByRole('button', { name: 'Approve' })).toBeEnabled();
  });

  test('a load error hides the answer buttons and says to reload', () => {
    setup({ loadError: 'Could not load answers. Reload the page.' });
    openGroup();
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Approve all/ })).toBeNull();
    expect(screen.getAllByText('Could not load answers. Reload the page.').length).toBeGreaterThan(0);
  });

  test('approve all writes only items with no saved answer; skipped items are not approved', async () => {
    const decisions = { i1: { choice: 'skip', by: 'Liz' }, i2: { choice: 'change', note: 'x', by: 'Liz' } };
    const { onSaveMany } = setup({ decisions });
    openGroup();
    expect(screen.getByText('Sample group: 1 of 3 answered · 1 skipped')).toBeInTheDocument();
    click('Approve all 1 remaining in this group…');
    click('Yes, approve 1');
    await waitFor(() => expect(onSaveMany).toHaveBeenCalledTimes(1));
    expect(onSaveMany.mock.calls[0][0].map((r) => r.itemId)).toEqual(['i3']);
  });
});

describe('3. slow or failed saves', () => {
  test('moves on without waiting for the server; other items are not locked', () => {
    const onSave = vi.fn(() => new Promise(() => {}));
    const { update } = setup({ onSave });
    openGroup();
    click('Approve');
    expect(exam()).toBe('CT CHEST');
    update({ decisions: { i1: { itemId: 'i1', choice: 'approve', note: '', by: 'Liz' } }, pending: { i1: 'saving' } });
    expect(screen.getByRole('button', { name: 'Approve' })).toBeEnabled();
    later();
    click('Approve');
    expect(onSave).toHaveBeenCalledTimes(2);
    goTo('CT HEAD');
    expect(screen.getByText(/Answered: Approve by Liz · Saving…/)).toBeInTheDocument();
    update({ pending: { i1: 'slow' } });
    expect(screen.getByText('Not saved yet: you seem to be offline. Keep this page open.')).toBeInTheDocument();
  });

  test('a late failure names the exam in plain words and brings the typed text back', async () => {
    let reject;
    const onSave = vi.fn(() => new Promise((_, r) => { reject = r; }));
    setup({ onSave });
    openGroup();
    click('Change…');
    fireEvent.change(screen.getByLabelText('What should it say instead?'), { target: { value: 'my words' } });
    click('Save change');
    expect(exam()).toBe('CT CHEST');
    await act(async () => { reject(Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' })); });
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Your Change for CT HEAD was not saved: the database did not accept it.');
    expect(alert).not.toHaveTextContent('permissions');
    fireEvent.click(screen.getByRole('button', { name: 'Show CT HEAD' }));
    expect(exam()).toBe('CT HEAD');
    expect(screen.getByLabelText('What should it say instead?')).toHaveValue('my words');
  });
});

describe('4. typed text is kept', () => {
  test('kept across Next / Previous, labelled not saved, and Change and Comment are separate', () => {
    setup();
    openGroup();
    click('Change…');
    fireEvent.change(screen.getByLabelText('What should it say instead?'), { target: { value: 'exact card words' } });
    expect(screen.getByText(/Not saved: click Save change/)).toBeInTheDocument();
    click('Next →');
    click('← Previous');
    expect(screen.getByLabelText('What should it say instead?')).toHaveValue('exact card words');
    click('Comment…');
    expect(screen.getByLabelText(/Your comment/)).toHaveValue('');
  });

  test('an answer arriving from someone else does not wipe what you are typing', () => {
    const { update } = setup();
    openGroup();
    click('Comment…');
    fireEvent.change(screen.getByLabelText(/Your comment/), { target: { value: 'Long careful comment' } });
    update({ decisions: { i1: { choice: 'approve', note: '', by: 'Other' } } });
    expect(screen.getByLabelText(/Your comment/)).toHaveValue('Long careful comment');
  });

  test('kept in this tab across a reload, stored with the exam name; dropped when the exam differs', () => {
    const first = setup();
    openGroup();
    click('Change…');
    fireEvent.change(screen.getByLabelText('What should it say instead?'), { target: { value: 'typed' } });
    expect(JSON.parse(window.sessionStorage.getItem('changeReviewDrafts'))).toEqual({ i1: { exam: 'CT HEAD', change: 'typed' } });
    first.unmount();
    setup();
    openGroup();
    expect(screen.getByLabelText('What should it say instead?')).toHaveValue('typed');
    cleanup();
    window.sessionStorage.setItem('changeReviewDrafts', JSON.stringify({ i1: { exam: 'MR KNEE', change: 'old' } }));
    setup();
    openGroup();
    expect(screen.queryByLabelText('What should it say instead?')).toBeNull();
  });

  test('broken session storage does not break the page', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('denied'); });
    setup();
    openGroup();
    click('Change…');
    fireEvent.change(screen.getByLabelText('What should it say instead?'), { target: { value: 'still here' } });
    expect(screen.getByLabelText('What should it say instead?')).toHaveValue('still here');
  });

  test('cleared on Cancel and on save', () => {
    const { onSave } = setup();
    openGroup();
    click('Change…');
    fireEvent.change(screen.getByLabelText('What should it say instead?'), { target: { value: 'gone' } });
    click('Cancel');
    expect(window.sessionStorage.getItem('changeReviewDrafts')).toBeNull();
    click('Comment…');
    fireEvent.change(screen.getByLabelText(/Your comment/), { target: { value: 'sent' } });
    click('Save comment');
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(window.sessionStorage.getItem('changeReviewDrafts')).toBeNull();
  });
});

describe('5. moving to the next item', () => {
  test('focus goes to the new heading, quick second clicks are ignored, and the move is announced', () => {
    const { onSave } = setup();
    openGroup();
    const approve = screen.getByRole('button', { name: 'Approve' });
    approve.focus();
    fireEvent.click(approve);
    expect(exam()).toBe('CT CHEST');
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 2 }));
    now += 300;
    fireEvent.click(screen.getByRole('button', { name: 'Approve' })); // the second click of a double click
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Approve' })).toBeEnabled(); // never disabled for this
    expect(screen.getByText('Saved Approve for CT HEAD. Now showing CT CHEST.')).toBeInTheDocument();
    now += 400;
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(onSave).toHaveBeenCalledTimes(2);
    expect(onSave.mock.calls[1][0].itemId).toBe('i2');
  });
});

describe('6. keeping your place', () => {
  test('the High priority filter keeps the same item when it is still shown', () => {
    setup();
    openGroup();
    click('Next →');
    click('Next →');
    expect(exam()).toBe('CT NECK');
    fireEvent.click(screen.getByLabelText('Only High priority'));
    expect(exam()).toBe('CT NECK');
    fireEvent.click(screen.getByLabelText('Only High priority'));
    expect(exam()).toBe('CT NECK');
  });

  test('a hidden item moves to the next shown one; turning the filter off goes back', () => {
    setup();
    openGroup();
    click('Next →');
    expect(exam()).toBe('CT CHEST');
    fireEvent.click(screen.getByLabelText('Only High priority'));
    expect(exam()).toBe('CT NECK');
    fireEvent.click(screen.getByLabelText('Only High priority'));
    expect(exam()).toBe('CT CHEST');
  });

  test('items re-seeded with a new one in front keep the same exam and the typed text', () => {
    const { update } = setup();
    openGroup();
    click('Next →');
    click('Comment…');
    fireEvent.change(screen.getByLabelText(/Your comment/), { target: { value: 'typed' } });
    update({ groups: [{ ...groups[0], items: [{ ...items[2], id: 'new', exam: 'NEW EXAM' }, ...items] }] });
    expect(exam()).toBe('CT CHEST');
    expect(screen.getByLabelText(/Your comment/)).toHaveValue('typed');
  });
});

describe('AM-07: no name yet', () => {
  test('moves focus to the name field', () => {
    window.localStorage.setItem('changeReviewName', '');
    const { onSave } = setup();
    openGroup();
    click('Approve');
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('Type your name first');
    expect(document.activeElement).toBe(screen.getByLabelText('Your name'));
  });
});
