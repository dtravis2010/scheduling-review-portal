// The question dialog and the short messages, drawn by FeedbackHost.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import FeedbackHost from './FeedbackHost';
import { confirmDialog, resetFeedback, toast } from './feedback';

beforeEach(resetFeedback);
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const ask = (options) => {
  let answer;
  act(() => { answer = confirmDialog(options); });
  return answer;
};

describe('confirmDialog', () => {
  it('answers true for the confirm button and false for cancel', async () => {
    const user = userEvent.setup();
    render(<FeedbackHost />);
    const yes = ask({ title: 'Remove CT HEAD?', confirmLabel: 'Remove' });
    expect(screen.getByRole('alertdialog', { name: 'Remove CT HEAD?' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Remove' }));
    await expect(yes).resolves.toBe(true);
    const no = ask({ title: 'Remove CT HEAD?' });
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await expect(no).resolves.toBe(false);
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('Esc cancels even when focus has left the buttons, and reaches nothing behind', async () => {
    const behind = vi.fn();
    document.addEventListener('keydown', behind);
    render(<FeedbackHost />);
    const answer = ask({ title: 'Leave?' });
    act(() => document.activeElement.blur());
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await expect(answer).resolves.toBe(false);
    expect(behind).not.toHaveBeenCalled();
    document.removeEventListener('keydown', behind);
  });

  it('keeps Tab inside, starts a risky question on the safe button, and returns focus', async () => {
    const user = userEvent.setup();
    render(<><button type="button">Opener</button><FeedbackHost /></>);
    const opener = screen.getByRole('button', { name: 'Opener' });
    opener.focus();
    ask({ title: 'Delete?', confirmLabel: 'Delete', tone: 'danger' });
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Delete' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
    await user.tab({ shift: true });
    expect(screen.getByRole('button', { name: 'Delete' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(opener).toHaveFocus();
  });

  it('uses the browser’s own question when no host is on the page', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await expect(confirmDialog({ title: 'Leave?', details: ['CT HEAD'] })).resolves.toBe(false);
    expect(confirm).toHaveBeenCalledWith('Leave?\n\n• CT HEAD');
  });

  it('answers no when the page it was asked on goes away', async () => {
    const { unmount } = render(<FeedbackHost />);
    const answer = ask({ title: 'Leave?' });
    unmount();
    await expect(answer).resolves.toBe(false);
  });
});

describe('toast', () => {
  const show = (...args) => act(() => { toast(...args); });

  it('reads out politely and goes away by itself', () => {
    vi.useFakeTimers();
    render(<FeedbackHost />);
    const region = screen.getByRole('status');
    show('Saved CT HEAD.', { tone: 'ok' });
    expect(region).toHaveTextContent('Saved CT HEAD.');
    act(() => vi.advanceTimersByTime(5900));
    expect(region).toHaveTextContent('Saved CT HEAD.');
    act(() => vi.advanceTimersByTime(200));
    expect(region).toBeEmptyDOMElement();
  });

  it('waits while the pointer is over it', () => {
    vi.useFakeTimers();
    render(<FeedbackHost />);
    show('Saved.');
    const box = screen.getByText('Saved.');
    fireEvent.mouseEnter(box.parentElement);
    act(() => vi.advanceTimersByTime(60000));
    expect(box).toBeInTheDocument();
    fireEvent.mouseLeave(box.parentElement);
    act(() => vi.advanceTimersByTime(6100));
    expect(box).not.toBeInTheDocument();
  });

  it('a problem is an alert and stays until dismissed; focus goes back', async () => {
    vi.useFakeTimers();
    render(<><button type="button">Save</button><FeedbackHost /></>);
    screen.getByRole('button', { name: 'Save' }).focus();
    show('Not saved.', { tone: 'problem' });
    act(() => vi.advanceTimersByTime(60000));
    expect(screen.getByRole('alert')).toHaveTextContent('Not saved.');
    vi.useRealTimers();
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss message' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toHaveFocus();
  });

  it('runs its action once and closes', async () => {
    const onClick = vi.fn();
    render(<FeedbackHost />);
    show('Removed.', { action: { label: 'Undo', onClick } });
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Removed.')).not.toBeInTheDocument();
  });
});
