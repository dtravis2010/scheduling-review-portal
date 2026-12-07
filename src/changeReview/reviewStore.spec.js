// reviewStore: snapshot metadata (from cache / unconfirmed writes) reaches the page.
import { describe, expect, test, vi } from 'vitest';

const calls = vi.hoisted(() => []);
vi.mock('../firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  collection: (_db, name) => name,
  doc: (_db, col, id) => `${col}/${id}`,
  setDoc: vi.fn(),
  writeBatch: vi.fn(),
  onSnapshot: (ref, options, next, error) => { calls.push({ ref, options, next, error }); return () => {}; },
}));

const { saveDecisions, watchDecisions, watchGroups } = await import('./reviewStore');
const firestore = await import('firebase/firestore');

const snap = (docs, fromCache) => ({
  metadata: { fromCache },
  forEach: (fn) => docs.forEach(fn),
});
const docOf = (id, data, hasPendingWrites = false) => ({ id, data: () => data, metadata: { hasPendingWrites } });

describe('reviewStore watchers', () => {
  test('answers come with fromCache and the ids not yet confirmed by the server', () => {
    const onData = vi.fn();
    watchDecisions(onData, vi.fn());
    const c = calls.at(-1);
    expect(c.ref).toBe('reviewDecisions');
    expect(c.options).toEqual({ includeMetadataChanges: true });
    c.next(snap([docOf('a', { choice: 'approve' }, true), docOf('b', { choice: 'skip' })], true));
    expect(onData).toHaveBeenCalledWith({ a: { choice: 'approve' }, b: { choice: 'skip' } }, { fromCache: true, pendingIds: ['a'] });
  });

  test('groups come sorted, with fromCache', () => {
    const onData = vi.fn();
    watchGroups(onData, vi.fn());
    const c = calls.at(-1);
    expect(c.options).toEqual({ includeMetadataChanges: true });
    c.next(snap([docOf('g2', { order: 2 }), docOf('g1', { order: 1 })], false));
    expect(onData).toHaveBeenCalledWith([{ id: 'g1', order: 1 }, { id: 'g2', order: 2 }], { fromCache: false });
  });
});

describe('saveDecisions', () => {
  test('a failed batch reports how many answers the earlier batches saved', async () => {
    let n = 0;
    firestore.writeBatch.mockImplementation(() => {
      n++;
      const fail = n === 2;
      return { set: vi.fn(), commit: () => (fail ? Promise.reject(Object.assign(new Error('offline'), { code: 'unavailable' })) : Promise.resolve()) };
    });
    const records = Array.from({ length: 250 }, (_, i) => ({ itemId: `i${i}` }));
    const err = await saveDecisions(records).catch((e) => e);
    expect(err.code).toBe('unavailable');
    expect(err.saved).toBe(200);
  });

  test('all batches saved: resolves', async () => {
    firestore.writeBatch.mockImplementation(() => ({ set: vi.fn(), commit: () => Promise.resolve() }));
    await expect(saveDecisions([{ itemId: 'a' }])).resolves.toBeUndefined();
  });
});
