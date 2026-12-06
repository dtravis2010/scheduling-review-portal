// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react';
import ChangeReviewView from './ChangeReviewView';

const groups = [{ id: '01-g', order: 1, name: 'Your own edits', description: 'desc', items: [
  { id: 'i1', exam: 'CT HEAD', priority: 'high', issue: 'Issue one', old: 'old text', now: 'new text', fix: 'fix one' },
  { id: 'i2', exam: 'CT CHEST', priority: 'medium', issue: 'Issue two', old: '', now: '', fix: 'fix two' },
] }];

describe('ChangeReviewView', () => {
  afterEach(cleanup);
  test('answers one item at a time and moves on', async () => {
    window.localStorage.setItem('changeReviewName', 'Liz');
    const onSave = vi.fn().mockResolvedValue();
    render(<ChangeReviewView groups={groups} decisions={{}} onSave={onSave} onSaveMany={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    expect(screen.getByRole('heading', { name: 'CT HEAD' })).toBeInTheDocument();
    expect(screen.getByText('fix one')).toBeInTheDocument();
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
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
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
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.click(screen.getByRole('button', { name: /Approve all 1 remaining/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, approve 1' }));
    await waitFor(() => expect(onSaveMany).toHaveBeenCalledTimes(1));
    expect(onSaveMany.mock.calls[0][0].map((r) => r.itemId)).toEqual(['i2']);
  });
});
