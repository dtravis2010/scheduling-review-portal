// Leaving a page that has unsaved work: Home asks the page's guard
// (ui/navGuard.js) before it swaps pages, and puts the address back on "stay".
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';

vi.mock('./changeReview/ChangeReview.jsx', () => ({ default: () => <main><h1>Change review page</h1></main> }));
vi.mock('./App.jsx', () => ({ default: () => <h1>Edit and review tools</h1> }));

// Home is imported fresh for each test, so the guard module is too: both must
// come from the same module instance.
let setNavGuard;
let stop = () => {};

const go = (hash) =>
  act(async () => {
    window.history.replaceState(null, '', `/${hash}`);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await Promise.resolve();
  });

const home = async (hash) => {
  window.history.replaceState(null, '', `/${hash}`);
  const { default: Home } = await import('./Home.jsx');
  ({ setNavGuard } = await import('./ui/navGuard'));
  return render(<Home />);
};

const onHelp = () => screen.queryByRole('heading', { level: 1, name: 'Help' });

beforeEach(() => localStorage.clear());

afterEach(() => {
  stop();
  stop = () => {};
  cleanup();
  vi.resetModules();
  vi.restoreAllMocks();
});

describe('leaving a page with unsaved work', () => {
  it('stays, and puts the address back, when the guard says stay', async () => {
    await home('#help');
    expect(onHelp()).toBeInTheDocument();
    const guard = vi.fn().mockResolvedValue(false);
    stop = setNavGuard(guard);

    await go('#find');

    expect(guard).toHaveBeenCalledTimes(1);
    expect(onHelp()).toBeInTheDocument();
    expect(window.location.hash).toBe('#help');
  });

  it('leaves when the guard says it is fine', async () => {
    await home('#help');
    stop = setNavGuard(vi.fn().mockResolvedValue(true));

    await go('#find');

    expect(onHelp()).not.toBeInTheDocument();
    expect(window.location.hash).toBe('#find');
  });

  it('does not ask about a move inside the same page', async () => {
    await home('#find');
    const guard = vi.fn().mockResolvedValue(false);
    stop = setNavGuard(guard);

    await go('#find/ct-mako');

    expect(guard).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { level: 2, name: 'CT MAKO Knee/Hip Protocol' })).toBeInTheDocument();
  });

  it('puts back the address the move came from, after the page refused a move between its own sections', async () => {
    await home('#find');
    const guard = vi.fn().mockResolvedValue(false);
    stop = setNavGuard(guard);

    // The page refuses a move inside itself and puts its address back with no
    // event. Home's listener has already seen the refused address by then.
    await go('#find/ct-mako');
    window.history.replaceState(null, '', '/#find');

    await act(async () => {
      const oldURL = window.location.href;
      window.history.replaceState(null, '', '/#help');
      window.dispatchEvent(new HashChangeEvent('hashchange', { oldURL, newURL: window.location.href }));
      await Promise.resolve();
    });

    expect(guard).toHaveBeenCalledTimes(1);
    expect(onHelp()).not.toBeInTheDocument();
    expect(window.location.hash).toBe('#find');
  });

  it('a guard that fails never traps anyone on the page', async () => {
    await home('#help');
    stop = setNavGuard(vi.fn().mockRejectedValue(new Error('guard failed')));

    await go('#find');

    expect(onHelp()).not.toBeInTheDocument();
  });

  it('asks nothing once the guard is removed', async () => {
    await home('#help');
    const guard = vi.fn().mockResolvedValue(false);
    setNavGuard(guard)();

    await go('#find');

    expect(guard).not.toHaveBeenCalled();
    expect(onHelp()).not.toBeInTheDocument();
  });
});

describe('live site: the home address is Edit exams', () => {
  const liveHome = (hash) => {
    vi.stubEnv('VITE_DATA_MODE', 'live');
    return home(hash);
  };
  afterEach(() => vi.unstubAllEnvs());

  it.each(['', '#find', '#find/ct-mako'])('does not ask when %s moves to another Edit exams section (the page asks itself)', async (start) => {
    await liveHome(start);
    await screen.findByRole('heading', { name: 'Edit and review tools' });
    const guard = vi.fn().mockResolvedValue(false);
    stop = setNavGuard(guard);

    await go('#review/clinical-review');

    expect(guard).not.toHaveBeenCalled();
    expect(window.location.hash).toBe('#review/clinical-review');
  });

  it('still asks before leaving Edit exams for Help', async () => {
    await liveHome('');
    await screen.findByRole('heading', { name: 'Edit and review tools' });
    const guard = vi.fn().mockResolvedValue(false);
    stop = setNavGuard(guard);

    await go('#help');

    expect(guard).toHaveBeenCalledTimes(1);
    expect(onHelp()).not.toBeInTheDocument();
  });
});
