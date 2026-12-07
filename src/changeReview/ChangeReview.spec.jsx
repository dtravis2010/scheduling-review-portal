// @vitest-environment jsdom
// The live wrapper: loading gate, saves the server has not confirmed, and the leave-page warning.
// The Firestore store is replaced by a fake (fictional items only).
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';

const fake = vi.hoisted(() => ({ groups: null, decisions: null, saves: [], saveMany: [] }));

vi.mock('./reviewStore', () => ({
  watchGroups: (onData, onError) => { fake.groups = { onData, onError }; return () => {}; },
  watchDecisions: (onData, onError) => { fake.decisions = { onData, onError }; return () => {}; },
  saveDecision: (rec) => new Promise((resolve, reject) => fake.saves.push({ rec, resolve, reject })),
  saveDecisions: (recs) => new Promise((resolve, reject) => fake.saveMany.push({ recs, resolve, reject })),
}));

const { default: ChangeReview } = await import('./ChangeReview');

const items = [
  { id: 'i1', exam: 'CT HEAD', priority: 'high', issue: 'Issue one', old: '', now: 'a', fix: 'b' },
  { id: 'i2', exam: 'CT CHEST', priority: 'high', issue: 'Issue two', old: '', now: 'c', fix: 'd' },
];
const GROUPS = [{ id: '01-g', order: 1, name: 'Sample group', description: '', items }];

let now;
beforeEach(() => {
  fake.saves = []; fake.saveMany = [];
  now = 5_000_000;
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  window.localStorage.setItem('changeReviewName', 'Liz');
  window.sessionStorage.clear();
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });

const sendGroups = (fromCache = false) => act(() => fake.groups.onData(GROUPS, { fromCache }));
const sendDecisions = (out, { fromCache = false, pendingIds = [] } = {}) =>
  act(() => fake.decisions.onData(out, { fromCache, pendingIds }));
const leaveBlocked = () => {
  const e = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(e);
  return e.defaultPrevented;
};

describe('ChangeReview (live wrapper)', () => {
  test('cache-only data does not count as loaded', () => {
    render(<ChangeReview />);
    sendGroups(true);
    expect(screen.getByText('Loading…')).toBeInTheDocument();
    sendGroups(false);
    sendDecisions({}, { fromCache: true }); // offline start: an empty cache is not "no answers"
    fireEvent.click(screen.getByRole('button', { name: /^Start/ }));
    expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Approve all/ })).toBeDisabled();
    sendDecisions({});
    expect(screen.getByRole('button', { name: 'Approve' })).toBeEnabled();
    // Once loaded, later snapshots from the cache (local echoes while offline) are used.
    sendDecisions({ i1: { choice: 'approve', by: 'Liz' } }, { fromCache: true });
    expect(screen.getByText(/Answered: Approve by Liz/)).toBeInTheDocument();
  });

  test('a listener error hides the answer buttons, in plain words', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<ChangeReview />);
    sendGroups();
    act(() => fake.decisions.onError(new Error('Quota exceeded.')));
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load answers. Reload the page.');
    expect(screen.queryByText(/Quota/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Start/ }));
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
  });

  test('an unconfirmed save shows Saving…, then the offline notice, and warns before leaving', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    render(<ChangeReview />);
    sendGroups();
    sendDecisions({});
    fireEvent.click(screen.getByRole('button', { name: /^Start/ }));
    expect(leaveBlocked()).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(fake.saves).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('CT CHEST'); // did not wait
    sendDecisions({ i1: fake.saves[0].rec }, { fromCache: true, pendingIds: ['i1'] }); // local echo
    expect(leaveBlocked()).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: '← Previous' }));
    expect(screen.getByText(/Answered: Approve by Liz · Saving…/)).toBeInTheDocument();
    expect(screen.queryByText(/you seem to be offline/)).toBeNull();
    act(() => { vi.advanceTimersByTime(5000); });
    expect(screen.getByText('Not saved yet: you seem to be offline. Keep this page open.')).toBeInTheDocument();
    expect(screen.getByText(/Answered: Approve by Liz · Not saved yet/)).toBeInTheDocument();
    // Another item can still be answered while that one waits.
    fireEvent.click(screen.getByRole('button', { name: 'Next →' }));
    now += 1000;
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(fake.saves).toHaveLength(2);
    // The server confirms both.
    await act(async () => { fake.saves.forEach((s) => s.resolve()); });
    sendDecisions({ i1: fake.saves[0].rec, i2: fake.saves[1].rec });
    expect(screen.queryByText(/you seem to be offline/)).toBeNull();
    expect(leaveBlocked()).toBe(false);
  });

  test('a late rejection shows a banner naming the exam', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<ChangeReview />);
    sendGroups();
    sendDecisions({});
    fireEvent.click(screen.getByRole('button', { name: /^Start/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    await act(async () => { fake.saves[0].reject(Object.assign(new Error('x'), { code: 'unavailable' })); });
    expect(screen.getByRole('alert')).toHaveTextContent('Your Skip for CT HEAD was not saved: the connection dropped.');
    expect(leaveBlocked()).toBe(false);
  });

  test('approve all is tracked too', async () => {
    render(<ChangeReview />);
    sendGroups();
    sendDecisions({});
    fireEvent.click(screen.getByRole('button', { name: /^Start/ }));
    fireEvent.click(screen.getByRole('button', { name: /Approve all 2 remaining/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, approve 2' }));
    expect(fake.saveMany[0].recs.map((r) => r.itemId)).toEqual(['i1', 'i2']);
    expect(leaveBlocked()).toBe(true);
    await act(async () => { fake.saveMany[0].resolve(); });
    expect(leaveBlocked()).toBe(false);
  });
});
