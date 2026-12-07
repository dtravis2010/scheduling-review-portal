// Live Find an exam: the saved exam list keeps Firestore reads low. Firestore is
// mocked here; nothing in these tests reaches the real database.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import fixture from './test/liveCards.fixture.json';
import { cardsToExams } from './liveExams';
import { CACHE_KEY, FRESH_MS, readExamCache, writeExamCache } from './examCache';

vi.mock('../firebase', () => ({ db: { mock: true } }));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn((db, name) => name),
  getDocs: vi.fn(),
  onSnapshot: vi.fn(),
}));

const { getDocs, onSnapshot } = await import('firebase/firestore');
const { default: LiveLookup } = await import('./LiveLookup');

const snap = (entries) => ({
  empty: entries.length === 0,
  docs: entries.map(([id, data]) => ({ id, data: () => data })),
  forEach(fn) { this.docs.forEach(fn); },
});

const serveFixture = () =>
  getDocs.mockImplementation(async (name) =>
    name === 'procedures'
      ? snap(fixture.procedures.map((p, i) => [`p${i}`, p]))
      : snap(Object.entries(fixture.oosProcedures)),
  );

// A saved list that differs from the fixture, so it's clear which one shows.
const savedExams = () =>
  cardsToExams(fixture).map((e) => (e.name === 'MRI BRAIN' ? { ...e, name: 'MRI BRAIN (saved copy)' } : e));
const save = (ageMs) => writeExamCache(savedExams(), Date.now() - ageMs);

const show = () => render(<LiveLookup reviewHref="#review" initialExamId="" />);
// The cards are converted in slices (cardsToExamsAsync), which takes a moment
// longer than findBy's default wait on a busy machine.
const CONVERTED = { timeout: 5000 };
vi.setConfig({ testTimeout: 15000 });

const callsFor = (name) => getDocs.mock.calls.filter(([n]) => n === name).length;

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, '', '/#find');
  getDocs.mockReset();
  onSnapshot.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('live exam list cache', () => {
  it('a fresh saved list is shown with no Firestore reads', async () => {
    save(5 * 60 * 1000);
    show();
    expect(await screen.findByText('MRI BRAIN (saved copy)')).toBeInTheDocument();
    expect(screen.getByText(/^Updated/)).toBeInTheDocument();
    expect(getDocs).not.toHaveBeenCalled();
    expect(onSnapshot).not.toHaveBeenCalled();
  });

  it('a stale saved list shows at once, then one read per collection replaces it', async () => {
    save(FRESH_MS + 60 * 1000);
    serveFixture();
    show();
    expect(screen.getByText('MRI BRAIN (saved copy)')).toBeInTheDocument();
    expect(await screen.findByText('MRI BRAIN', {}, CONVERTED)).toBeInTheDocument();
    expect(callsFor('procedures')).toBe(1);
    expect(callsFor('oosProcedures')).toBe(1);
    expect(onSnapshot).not.toHaveBeenCalled();
    // The new list is saved for the next visit.
    expect(readExamCache().exams.some((e) => e.name === 'MRI BRAIN')).toBe(true);
  });

  it('with nothing saved, reads once and saves what it got', async () => {
    serveFixture();
    show();
    expect(screen.getByText('Loading exam guidance…')).toBeInTheDocument();
    expect(await screen.findByText('MRI BRAIN', {}, CONVERTED)).toBeInTheDocument();
    expect(getDocs).toHaveBeenCalledTimes(2);
    expect(readExamCache()).not.toBeNull();
  });

  it('when the read fails, keeps the saved list and says so', async () => {
    save(FRESH_MS * 3);
    getDocs.mockRejectedValue(new Error('resource-exhausted'));
    show();
    expect(screen.getByText('MRI BRAIN (saved copy)')).toBeInTheDocument();
    expect(await screen.findByRole('alert')).toHaveTextContent('couldn’t check for updates');
    // The saved list is not thrown away.
    expect(readExamCache().exams.some((e) => e.name === 'MRI BRAIN (saved copy)')).toBe(true);
  });

  it('when the read hangs over 10 s, keeps the saved list and offers Try again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    save(FRESH_MS * 3);
    getDocs.mockReturnValue(new Promise(() => {}));
    show();
    await act(() => vi.advanceTimersByTimeAsync(11000));
    expect(screen.getByText('MRI BRAIN (saved copy)')).toBeInTheDocument();
    expect(screen.getByText(/taking longer than usual/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('with nothing saved and a failed read, shows the error and Try again', async () => {
    const user = userEvent.setup();
    getDocs.mockRejectedValue(new Error('offline'));
    show();
    expect(await screen.findByText('We couldn’t load the exam guidance')).toBeInTheDocument();
    serveFixture();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('MRI BRAIN', {}, CONVERTED)).toBeInTheDocument();
  });

  it('an empty result is treated as a failure, not as "no exams"', async () => {
    save(FRESH_MS * 3);
    getDocs.mockResolvedValue(snap([]));
    show();
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByText('MRI BRAIN (saved copy)')).toBeInTheDocument();
  });

  it('Check for updates reads again even when the saved list is fresh', async () => {
    const user = userEvent.setup();
    save(60 * 1000);
    serveFixture();
    show();
    expect(getDocs).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Check for updates' }));
    expect(await screen.findByText('MRI BRAIN', {}, CONVERTED)).toBeInTheDocument();
    expect(getDocs).toHaveBeenCalledTimes(2);
  });

  it('ignores a corrupt or wrong-shaped saved list', async () => {
    for (const bad of ['{not json', '{"exams":"x","savedAt":1}', '{"exams":[{"nope":1}],"savedAt":1}', '{"exams":[]}']) {
      localStorage.setItem(CACHE_KEY, bad);
      expect(readExamCache()).toBeNull();
    }
    localStorage.setItem(CACHE_KEY, '{not json');
    serveFixture();
    show();
    expect(await screen.findByText('MRI BRAIN', {}, CONVERTED)).toBeInTheDocument();
    expect(getDocs).toHaveBeenCalledTimes(2);
  });

  it('still works when storage is full or blocked', async () => {
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    serveFixture();
    show();
    expect(await screen.findByText('MRI BRAIN', {}, CONVERTED)).toBeInTheDocument();
    set.mockRestore();
    get.mockRestore();
  });

  it('lists only exam types that have exams', async () => {
    save(60 * 1000);
    show();
    const options = [...screen.getByLabelText('Exam type').options].map((o) => o.value).filter(Boolean);
    const present = new Set(savedExams().map((e) => e.category));
    expect(options.length).toBeGreaterThan(0);
    expect(options.every((c) => present.has(c))).toBe(true);
    await waitFor(() => expect(getDocs).not.toHaveBeenCalled());
  });
});

const fail = (code) => Object.assign(new Error(code), { code });
const fire = (target, type) => act(() => { target.dispatchEvent(new Event(type)); });

describe('keeping an open tab up to date', () => {
  it('a list that goes stale while the tab is open is read again when the tab is looked at again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    save(5 * 60 * 1000);
    serveFixture();
    show();
    expect(screen.getByText('MRI BRAIN (saved copy)')).toBeInTheDocument();
    // Still fresh: focusing the tab reads nothing.
    fire(window, 'focus');
    fire(document, 'visibilitychange');
    expect(getDocs).not.toHaveBeenCalled();
    // Half an hour later the same list is stale: looking at the tab reads once.
    vi.setSystemTime(Date.now() + FRESH_MS);
    fire(document, 'visibilitychange');
    expect(await screen.findByText('MRI BRAIN', {}, CONVERTED)).toBeInTheDocument();
    expect(getDocs).toHaveBeenCalledTimes(2);
    // Fresh again, so another focus reads nothing more.
    fire(window, 'focus');
    expect(getDocs).toHaveBeenCalledTimes(2);
  });

  it('tries again when the connection comes back after a failed read', async () => {
    save(FRESH_MS * 3);
    getDocs.mockRejectedValue(fail('unavailable'));
    show();
    expect(await screen.findByRole('alert')).toHaveTextContent('couldn’t check for updates');
    serveFixture();
    fire(window, 'online');
    expect(await screen.findByText('MRI BRAIN', {}, CONVERTED)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('a list over a day old that could not be updated says when it was last updated', async () => {
    save(3 * 24 * 60 * 60 * 1000);
    getDocs.mockRejectedValue(fail('unavailable'));
    show();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/This list was last updated on \w{3} \d{1,2} and may be missing recent changes/);
    expect(alert).toHaveTextContent('Check with your supervisor before scheduling anything unusual');
  });
});

describe('why the guidance could not be loaded', () => {
  it('a connection problem asks to check the internet', async () => {
    getDocs.mockRejectedValue(fail('unavailable'));
    show();
    expect(await screen.findByText('We couldn’t load the exam guidance')).toBeInTheDocument();
    expect(screen.getByText(/connected to the internet/)).toBeInTheDocument();
    expect(screen.getByText(/Scheduling Reference list in SharePoint/)).toBeInTheDocument();
  });

  it('anything else (for example no permission) is not blamed on the internet', async () => {
    getDocs.mockRejectedValue(fail('permission-denied'));
    show();
    expect(await screen.findByText(/problem on our side\. Tell your supervisor/)).toBeInTheDocument();
    expect(screen.queryByText(/connected to the internet/)).not.toBeInTheDocument();
    expect(screen.getByText(/Scheduling Reference list in SharePoint/)).toBeInTheDocument();
  });

  it('a saved list that could not be updated because of a problem on our side says so', async () => {
    save(FRESH_MS * 3);
    getDocs.mockRejectedValue(fail('permission-denied'));
    show();
    expect(await screen.findByRole('alert')).toHaveTextContent('problem on our side');
  });
});

describe('saved list versions', () => {
  it('a list saved in an older shape is not used, and its space is freed on the next save', async () => {
    localStorage.setItem('findExam.liveExams.v1', JSON.stringify({ exams: savedExams(), savedAt: Date.now() }));
    localStorage.setItem('findExam.liveExams.v2', JSON.stringify({ exams: savedExams(), savedAt: Date.now() }));
    serveFixture();
    show();
    expect(await screen.findByText('MRI BRAIN', {}, CONVERTED)).toBeInTheDocument();
    expect(getDocs).toHaveBeenCalledTimes(2);
    expect(localStorage.getItem('findExam.liveExams.v1')).toBeNull();
    expect(localStorage.getItem('findExam.liveExams.v2')).toBeNull();
    expect(CACHE_KEY).toBe('findExam.liveExams.v3');
  });

  it('a list saved by another build of the page is read again, not shown', async () => {
    writeExamCache(savedExams(), Date.now(), 'an-older-build');
    expect(readExamCache()).toBeNull();
    serveFixture();
    show();
    expect(await screen.findByText('MRI BRAIN', {}, CONVERTED)).toBeInTheDocument();
    expect(screen.queryByText('MRI BRAIN (saved copy)')).not.toBeInTheDocument();
    expect(getDocs).toHaveBeenCalledTimes(2);
  });

  it('a saved record missing what the page reads is not used', () => {
    const good = savedExams();
    const broken = (change) => {
      const exams = [...good];
      exams[0] = change({ ...exams[0] });
      writeExamCache(exams, Date.now());
      return readExamCache();
    };
    expect(broken((e) => e)).not.toBeNull();
    expect(broken((e) => ({ ...e, facilities: undefined }))).toBeNull();
    expect(broken((e) => ({ ...e, scheduling: 'one line' }))).toBeNull();
    expect(broken((e) => ({ ...e, aliases: [1, 2] }))).toBeNull();
    expect(broken((e) => ({ ...e, facilities: [{ availability: 'yes' }] }))).toBeNull();
    expect(broken((e) => ({ ...e, name: '' }))).toBeNull();
  });
});

