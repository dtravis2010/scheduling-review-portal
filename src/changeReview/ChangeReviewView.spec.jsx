// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react';
import ChangeReviewView from './ChangeReviewView';

const groups = [{ id: '01-g', order: 1, name: 'Your own edits', description: 'desc', items: [
  { id: 'i1', exam: 'CT HEAD', priority: 'high', issue: 'Issue one', old: 'old text', now: 'new text', fix: 'Card text one' },
  { id: 'i2', exam: 'CT CHEST', priority: 'medium', issue: 'Issue two', old: '', now: '', fix: 'Card text two' },
] }];

describe('ChangeReviewView', () => {
  afterEach(cleanup);
  test('answers one item at a time and moves on', async () => {
    window.localStorage.setItem('changeReviewName', 'Liz');
    const onSave = vi.fn().mockResolvedValue();
    render(<ChangeReviewView groups={groups} decisions={{}} onSave={onSave} onSaveMany={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /^Start/ }));
    expect(screen.getByRole('heading', { name: 'CT HEAD' })).toBeInTheDocument();
    expect(screen.getAllByText('Card text one').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][0]).toMatchObject({ itemId: 'i1', choice: 'approve', by: 'Liz', groupId: '01-g' });
    await waitFor(() => expect(screen.getByRole('heading', { name: 'CT CHEST' })).toBeInTheDocument());
  });

  test('the clinical review page has its own title', () => {
    render(<ChangeReviewView page="CR" groups={[]} decisions={{}} onSave={vi.fn()} onSaveMany={vi.fn()} />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Clinical review card changes');
  });

  test('a change needs text', async () => {
    window.localStorage.setItem('changeReviewName', 'Liz');
    const onSave = vi.fn().mockResolvedValue();
    render(<ChangeReviewView groups={groups} decisions={{}} onSave={onSave} onSaveMany={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /^Start/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Change…' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save change' }));
    expect(screen.getByRole('alert')).toHaveTextContent('instead');
    fireEvent.change(screen.getByLabelText('What should it say instead?'), { target: { value: 'Under 14' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save change' }));
    await waitFor(() => expect(onSave.mock.calls[0][0]).toMatchObject({ choice: 'change', note: 'Under 14' }));
  });

  test('approve all remaining asks first and fills only unanswered', async () => {
    window.localStorage.setItem('changeReviewName', 'Liz');
    const onSaveMany = vi.fn().mockResolvedValue();
    render(<ChangeReviewView groups={groups} decisions={{ i1: { choice: 'skip' } }} onSave={vi.fn()} onSaveMany={onSaveMany} />);
    fireEvent.click(screen.getByRole('button', { name: /^Continue/ }));
    fireEvent.click(screen.getByRole('button', { name: /Approve all 1 remaining/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, approve 1' }));
    await waitFor(() => expect(onSaveMany).toHaveBeenCalledTimes(1));
    expect(onSaveMany.mock.calls[0][0].map((r) => r.itemId)).toEqual(['i2']);
  });
});

describe('ChangeReviewView preview', () => {
  afterEach(cleanup);
  const qGroups = [{ id: '02-q', order: 2, name: 'Questions', description: '', items: [
    { id: 'q1', exam: 'US PELVIS WALL', priority: 'high', issue: 'Wrong orderable?', old: '', now: 'SON8541213', fix: 'What is the correct orderable?' },
  ] }];

  test('shows the fix replacing what the card says now', () => {
    render(<ChangeReviewView groups={groups} decisions={{}} onSave={vi.fn()} onSaveMany={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /^Start/ }));
    const preview = screen.getByRole('region', { name: /Preview of the card/ });
    expect(preview).toHaveTextContent('new text');
    expect(preview).toHaveTextContent('Card text one');
    expect(preview.querySelector('ins')).toHaveTextContent('Card text one');
  });

  test('preview follows what you type in Change', () => {
    render(<ChangeReviewView groups={groups} decisions={{}} onSave={vi.fn()} onSaveMany={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /^Start/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Change…' }));
    fireEvent.change(screen.getByLabelText('What should it say instead?'), { target: { value: 'Under 14' } });
    expect(screen.getByRole('region', { name: /Preview of the card/ }).querySelector('ins')).toHaveTextContent('Under 14');
  });

  test('a question item says Approve keeps the card', () => {
    render(<ChangeReviewView page="CR" groups={qGroups.map((g) => ({ ...g, page: 'CR' }))} decisions={{}} onSave={vi.fn()} onSaveMany={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /^Start/ }));
    expect(screen.getByRole('heading', { name: 'Question for you' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve (card is right)' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: /Preview of the card/ })).toHaveTextContent('Nothing changes');
  });
});

describe('ChangeReviewView comments', () => {
  afterEach(cleanup);
  test('a comment is saved as instructions, not card text', async () => {
    window.localStorage.setItem('changeReviewName', 'Dustin');
    const onSave = vi.fn().mockResolvedValue();
    render(<ChangeReviewView groups={groups} decisions={{}} onSave={onSave} onSaveMany={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /^Start/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Comment…' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save comment' }));
    expect(screen.getByRole('alert')).toHaveTextContent('comment');
    fireEvent.change(screen.getByLabelText(/Your comment/), { target: { value: 'Only on the scheduling card' } });
    expect(screen.getByRole('region', { name: /Preview of the card/ })).toHaveTextContent('read as instructions');
    fireEvent.click(screen.getByRole('button', { name: 'Save comment' }));
    await waitFor(() => expect(onSave.mock.calls[0][0]).toMatchObject({ choice: 'comment', note: 'Only on the scheduling card' }));
  });
});
