// Home routes: #find links typed by hand, links followed without losing the
// search, an error boundary on every sample route, page titles, and the site
// header on every page. Firebase and the live pages are mocked; nothing is fetched.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, within } from '@testing-library/react';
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

describe('sample pages in the site header', () => {
  const nav = () => within(screen.getByRole('navigation', { name: 'Site' }));

  it('has no live-only links, and marks the page being shown', async () => {
    await sampleHome('#review');
    expect(await screen.findAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(nav().getAllByRole('link').map((a) => a.textContent)).toEqual(['Find an exam', 'Edit exams', 'Help']);
    expect(nav().getByRole('link', { name: 'Edit exams' })).toHaveAttribute('aria-current', 'page');
    expect(document.title).toBe('Edit exams – Scheduling Review Portal');
    expect(screen.queryByText(/Practice copy/)).not.toBeInTheDocument();
  });

  it('names each page in the tab, and gives the name back to Find an exam', async () => {
    await sampleHome('#help');
    expect(screen.getByRole('heading', { level: 1, name: 'Help' })).toBeInTheDocument();
    expect(document.title).toBe('Help – Scheduling Review Portal');
    go('#sign-in');
    expect(document.title).toBe('Supervisor sign-in – Scheduling Review Portal');
    go('#find');
    expect(document.title).toBe('Find an exam');
  });

  it.each(['#nothing-here', '#edit/%E0%A4%A', '#helpful'])('opens Find an exam for %s', async (hash) => {
    await sampleHome(hash);
    expect(screen.getByRole('heading', { level: 1, name: 'Find an exam' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('live routes', () => {
  const liveHome = async (hash) => {
    vi.stubEnv('VITE_DATA_MODE', 'live');
    return sampleHome(hash);
  };

  it('the links above the review pages are in a header landmark (AM-13)', async () => {
    await liveHome('#change-review');
    expect(await screen.findByRole('heading', { name: 'Change review page' })).toBeInTheDocument();
    const bar = screen.getByRole('banner');
    const nav = screen.getByRole('navigation', { name: 'Site' });
    expect(bar).toContainElement(nav);
    expect(within(nav).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Edit exams', '#review'],
      ['Scheduling', '#change-review'],
      ['Clinical review', '#change-review/cr'],
      ['Help', '#help'],
    ]);
    expect(within(nav).getByRole('link', { name: 'Review suggested changes: Scheduling' })).toHaveAttribute('aria-current', 'page');
  });

  it.each(['#review', '#review/out-of-scope', '#review/scheduling/CT%20HEAD/edit', '#Review/history'])(
    'loads Edit exams for %s',
    async (hash) => {
      await liveHome(hash);
      expect(await screen.findByRole('heading', { name: 'Edit and review tools' })).toBeInTheDocument();
      expect(document.title).toBe('Edit exams – Scheduling Review Portal');
    },
  );

  it('names the tab for the page while its code is still loading', async () => {
    await liveHome('#help');
    await screen.findByRole('heading', { level: 1, name: 'Help' });
    go('#review');
    expect(screen.getByRole('status')).toHaveTextContent('Loading the exam cards…');
    expect(document.title).toBe('Edit exams – Scheduling Review Portal');
    expect(await screen.findByRole('heading', { name: 'Edit and review tools' })).toBeInTheDocument();
    expect(document.title).toBe('Edit exams – Scheduling Review Portal');
  });

  it.each(['', '#find', '#find/ct-mako', '#reviewer'])('opens Edit exams for %s (no Find an exam on the live site)', async (hash) => {
    await liveHome(hash);
    expect(await screen.findByRole('heading', { name: 'Edit and review tools' })).toBeInTheDocument();
    expect(document.title).toBe('Edit exams – Scheduling Review Portal');
    expect(screen.getByRole('link', { name: 'Scheduling Review Portal' })).toHaveAttribute('href', '#review');
  });

  it('Help tells supervisors to search in Edit exams', async () => {
    await liveHome('#help');
    const step = (await screen.findByText('Find it')).closest('li');
    expect(step).toHaveTextContent('Open Edit exams, pick the Scheduling or Clinical review tab, search for the exam, then press “Edit” on its card.');
    expect(within(step).getByRole('link', { name: 'Edit exams' })).toHaveAttribute('href', '#review');
    expect(screen.queryByRole('link', { name: 'Find an exam' })).toBeNull();
    expect(screen.getByText('Export for bot', { selector: 'strong' }).closest('li')).toHaveTextContent('choose Export, then Export to CSV');
    expect(screen.getByText('Upload the file').closest('li')).not.toHaveTextContent('Check with the site owner');
    expect(screen.getByText('Upload the file').closest('li')).toHaveTextContent('Keep the undo file');
  });

  it('says so on the practice copy', async () => {
    vi.stubEnv('VITE_SANDBOX', '1');
    await liveHome('#help');
    expect(await screen.findByText(/Practice copy\. Changes here stay on this computer/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Start over' })).toHaveAttribute('href', '?sandbox-reset');
  });
});
