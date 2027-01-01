// The live site's home address (none, an old #find link) is Edit exams' first
// section, so Back to it, and the unsaved-work question, work like #review.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { useReviewRoute } from './useReviewRoute';

const at = (hash) => window.history.replaceState(null, '', `/${hash}`);
const arrive = (hash) => act(async () => {
  at(hash);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
  await Promise.resolve();
});

afterEach(() => { cleanup(); at(''); });

describe('home address', () => {
  it.each(['', '#find', '#find/ct-mako', '#nothing'])('Back to %s shows Scheduling cards and the address becomes #review', async (home) => {
    at(home);
    const { result } = renderHook(() => useReviewRoute({ hasUnsaved: () => false, askToLeave: async () => true }));
    expect(result.current.route.page).toBe('SCH');
    await arrive('#review/clinical-review');
    expect(result.current.route.page).toBe('CR');

    await arrive(home);

    expect(result.current.route.page).toBe('SCH');
    expect(window.location.hash).toBe('#review');
  });

  it('on "stay" keeps the section and puts its address back', async () => {
    at('#review/clinical-review');
    const askToLeave = vi.fn().mockResolvedValue(false);
    const { result } = renderHook(() => useReviewRoute({ hasUnsaved: () => true, askToLeave }));

    await arrive('#find');

    expect(askToLeave).toHaveBeenCalledTimes(1);
    expect(result.current.route.page).toBe('CR');
    expect(window.location.hash).toBe('#review/clinical-review');
  });

  it('asks before the home address closes unsaved work, and goes on "leave"', async () => {
    at('#review/clinical-review');
    const askToLeave = vi.fn().mockResolvedValue(true);
    const { result } = renderHook(() => useReviewRoute({ hasUnsaved: () => true, askToLeave }));

    await arrive('');

    expect(askToLeave).toHaveBeenCalledTimes(1);
    // On "leave" it goes to #review (never to an empty address, which reloads).
    await waitFor(() => expect(result.current.route.page).toBe('SCH'));
    expect(window.location.hash).toBe('#review');
    expect(askToLeave).toHaveBeenCalledTimes(1);
  });

  it('leaves the other live pages to Home', async () => {
    at('#review/clinical-review');
    const { result } = renderHook(() => useReviewRoute({ hasUnsaved: () => false, askToLeave: async () => true }));
    await arrive('#help');
    expect(result.current.route.page).toBe('CR');
    expect(window.location.hash).toBe('#help');
  });
});
