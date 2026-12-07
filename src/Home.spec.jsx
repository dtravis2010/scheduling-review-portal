// Home routes: #find links typed by hand, links followed without losing the
// search, an error boundary on every sample route, and the tools bar landmark
// on live pages. Firebase and the live pages are mocked; nothing is fetched.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const flags = vi.hoisted(() => ({ editingFails: false }));

vi.mock('./editing/EditingRoute', async (original) => {
  const real = await original();
  return {
    ...real,
    default: (props) => {
      if (flags.editingFails) throw new Error('editing route failed');
      return real.default(props);
    },
  };
});
vi.mock('./changeReview/ChangeReview.jsx', () => ({ default: () => <main><h1>Change review page</h1></main> }));
vi.mock('./lookup/LiveLookup.jsx', () => ({ default: () => <main><h1>Live lookup</h1></main> }));
vi.mock('./App.jsx', () => ({ default: () => <h1>Edit and review tools</h1> }));

const go = (hash) =>
  act(() => {
    window.history.replaceState(null, '', `/${hash}`);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });

beforeEach(() => {
  localStorage.clear();
  flags.editingFails = false;
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.resetModules();
  vi.restoreAllMocks();
});

const sampleHome = async (hash) => {
  window.history.replaceState(null, '', `/${hash}`);
  const { default: Home } = await import('./Home.jsx');
  return render(<Home />);
};

describe('sample routes', () => {
  it('opens a #find link typed in other case or with a trailing slash (FE-16)', async () => {
    await sampleHome('#Find/MRI-KNEE/');
    expect(await screen.findByRole('heading', { level: 2, name: /^MRI Knee/ })).toBeInTheDocument();
  });

  it('a followed #find link opens its exam and keeps the search (no remount)', async () => {
    const user = userEvent.setup();
    await sampleHome('#find');
    const box = await screen.findByLabelText('Exam name or common wording');
    await user.type(box, 'knee');
    go('#find/ct-mako');
    expect(screen.getByRole('heading', { level: 2, name: 'CT MAKO Knee/Hip Protocol' })).toBeInTheDocument();
    expect(screen.getByLabelText('Exam name or common wording')).toHaveValue('knee');
  });

  it('a route that fails to draw shows "Reload the page", and leaving it clears that (RP-16)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    flags.editingFails = true;
    await sampleHome('#drafts');
    expect(await screen.findByRole('alert')).toHaveTextContent('This part of the page didn’t load');
    flags.editingFails = false;
    go('#find');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Find an exam' })).toBeInTheDocument();
  });
});

describe('live routes', () => {
  it('the links above the review pages are in a header landmark (AM-13)', async () => {
    vi.stubEnv('VITE_DATA_MODE', 'live');
    window.history.replaceState(null, '', '/#change-review');
    const { default: Home } = await import('./Home.jsx');
    render(<Home />);
    expect(await screen.findByRole('heading', { name: 'Change review page' })).toBeInTheDocument();
    const bar = screen.getByRole('banner');
    expect(bar).toContainElement(screen.getByRole('link', { name: '← Back to Find an exam' }));
    expect(bar).toContainElement(screen.getByRole('navigation', { name: 'Tools' }));
  });
});
