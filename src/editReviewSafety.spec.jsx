// @vitest-environment jsdom
// Edit / Review page data safety, with Firestore replaced by a live in-memory
// store: unsaved-work guard, Entity Links loading gate, error banners,
// entity add / remove rules, out-of-scope saves, search and the comments CSV.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('./firebase', () => ({ db: {} }));

const { buildCardHTML, buildCRCardHTML } = await import('./cardBuilder');

const matrix = () => [{ entity: 'THA', performs: 'YES', notes: '' }, { entity: 'THB', performs: 'NO', notes: '' }];
const schHtml = (name, extra = {}) => buildCardHTML({ procedureName: name, modality: 'CT', entityMatrix: matrix(), orderOptions: [], sharedEntityNotes: [], stat: ['Call A & B first'], asap: [], specialNeeds: [], ...extra });
const crHtml = (name, extra = {}) => buildCRCardHTML({ procedureName: name, modality: 'CT', entityMatrix: matrix(), epicOrderables: [], tipSheets: [], standardCRNotes: '', ...extra });

const h = vi.hoisted(() => ({
  store: {},
  listeners: {},
  deferred: new Set(), // collections whose listener waits for h.fire()
  failing: new Set(), // collections whose listener errors at once
  writes: [],
}));

const snapshotOf = (name) => {
  const docs = Object.entries(h.store[name] || {});
  return { empty: docs.length === 0, metadata: { fromCache: false }, forEach: (fn) => docs.forEach(([id, d]) => fn({ id, data: () => d })) };
};
const fire = (name) => (h.listeners[name] || []).forEach((cb) => cb(snapshotOf(name)));

vi.mock('firebase/firestore', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    collection: (_db, name) => name,
    doc: (_db, coll, id) => ({ coll, id }),
    writeBatch: () => ({ set: () => {}, commit: async () => {} }),
    onSnapshot: (name, ...rest) => {
      const fns = rest.filter((x) => typeof x === 'function');
      if (h.failing.has(name)) {
        fns[1]?.(new Error('permission-denied'));
        return () => {};
      }
      (h.listeners[name] ||= []).push(fns[0]);
      if (!h.deferred.has(name)) fns[0](snapshotOf(name));
      return () => {};
    },
  };
});
vi.mock('./audit', () => ({
  auditedSet: async (coll, id, patch) => {
    h.writes.push({ coll, id, patch });
    (h.store[coll] ||= {})[id] = { ...(h.store[coll][id] || {}), ...patch };
    fire(coll);
  },
  auditedDelete: async () => {},
  logEvent: async () => {},
  logBulk: async () => {},
}));

const { default: App } = await import('./App.jsx');

const LINKS = { THA: { sch: 'https://example.org/tha', cr: '' }, THB: { sch: '', cr: '' } };

beforeEach(() => {
  h.store = { procedures: {}, reviews: {}, entityLinks: structuredClone(LINKS) };
  for (const n of ['CT HEAD', 'MRI BRAIN']) {
    h.store.procedures[`${n}_SCH`] = { Procedure: `${n}_SCH`, ModalityId: 1, Entity0Id: 24, Scheduling_x0020_Instructions: schHtml(n) };
    h.store.procedures[`${n}_CR`] = { Procedure: `${n}_CR`, ModalityId: 1, Entity0Id: 24, Clinical_x0020_Review_x0020_Notes: crHtml(n) };
  }
  h.writes = [];
  window.history.replaceState(null, '', '#review');
  sessionStorage.clear();
  h.deferred.clear();
  h.failing.clear();
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  for (const k of Object.keys(h.listeners)) delete h.listeners[k];
});

const openEditor = async (name = 'CT HEAD_SCH') => {
  await userEvent.click(screen.getByRole('button', { name: `Edit the ${name.endsWith('_CR') ? 'clinical review' : 'scheduling'} card for ${name.replace(/_(SCH|CR)$/, '')}` }));
};
const openEditorAndType = async () => {
  await openEditor();
  await userEvent.type(screen.getByRole('textbox', { name: 'Note for Allen (THA)' }), ' EDITED');
  expect(screen.getByRole('button', { name: 'Discard changes' })).toBeInTheDocument();
};
const openCard = (name) => userEvent.click(screen.getByRole('button', { name }));
const cardOf = (title) => screen.getByRole('heading', { name: title }).closest('.procedure-card');

describe('unsaved work (ER-01, ER-03)', () => {
  test('switching tabs with an unsaved edit asks first; Cancel keeps the edit', async () => {
    render(<App />);
    await openEditorAndType();
    window.confirm.mockReturnValue(false);
    await userEvent.click(screen.getByRole('tab', { name: 'Clinical review cards' }));
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('CT HEAD scheduling card: card edits'));
    expect(screen.getByRole('tab', { name: 'Scheduling cards' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('textbox', { name: 'Note for Allen (THA)' })).toHaveValue(' EDITED');

    window.confirm.mockReturnValue(true);
    await userEvent.click(screen.getByRole('tab', { name: 'Out of scope list' }));
    expect(screen.getByRole('tab', { name: 'Out of scope list' })).toHaveAttribute('aria-selected', 'true');
  });

  test('switching tabs with a typed comment asks first', async () => {
    render(<App />);
    await openCard('CT HEAD');
    await userEvent.type(screen.getByRole('textbox', { name: 'Review comment on the scheduling card for CT HEAD' }), 'my note');
    window.confirm.mockReturnValue(false);
    await userEvent.click(screen.getByRole('tab', { name: 'Clinical review cards' }));
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('CT HEAD scheduling card: comment'));
    expect(screen.getByRole('textbox', { name: 'Review comment on the scheduling card for CT HEAD' })).toHaveValue('my note');
  });

  test('no question when nothing is unsaved', async () => {
    render(<App />);
    await openEditor();
    await userEvent.click(screen.getByRole('tab', { name: 'Clinical review cards' }));
    expect(window.confirm).not.toHaveBeenCalled();
    expect(screen.getByRole('tab', { name: 'Clinical review cards' })).toHaveAttribute('aria-selected', 'true');
  });

  test('the per-card History shortcut asks when another card has unsaved text', async () => {
    render(<App />);
    await openCard('MRI BRAIN');
    await userEvent.type(screen.getByRole('textbox', { name: 'Review comment on the scheduling card for MRI BRAIN' }), 'x');
    window.confirm.mockReturnValue(false);
    await userEvent.click(screen.getByRole('button', { name: 'More actions for CT HEAD' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'History for this exam' }));
    expect(window.confirm).toHaveBeenCalled();
    expect(screen.getByRole('tab', { name: 'Scheduling cards' })).toHaveAttribute('aria-selected', 'true');
  });

  test('Review done keeps an open editor (and its edits) on screen', async () => {
    render(<App />);
    await openEditorAndType();
    await userEvent.click(within(cardOf('CT HEAD')).getByRole('checkbox', { name: /Review done/ }));
    await waitFor(() => expect(h.store.reviews['CT HEAD_SCH']?.isFinished).toBe(true));
    expect(screen.getByRole('textbox', { name: 'Note for Allen (THA)' })).toHaveValue(' EDITED');
    // Closing the editor lets the card move to Reviewed.
    await userEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'CT HEAD' })).toBeNull());
  });

  test('a filter that does not match keeps the card being edited on screen', async () => {
    render(<App />);
    await openEditorAndType();
    await userEvent.type(screen.getByRole('textbox', { name: 'Search exams and card text' }), 'MRI');
    expect(await screen.findByText(/One card you are still working on stays/)).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Note for Allen (THA)' })).toHaveValue(' EDITED');
    expect(screen.getByRole('heading', { name: 'MRI BRAIN' })).toBeInTheDocument();
  });

  test('a typed comment survives a filter that hides its card', async () => {
    render(<App />);
    await openCard('CT HEAD');
    await userEvent.type(screen.getByRole('textbox', { name: 'Review comment on the scheduling card for CT HEAD' }), 'keep me');
    await userEvent.type(screen.getByRole('textbox', { name: 'Search exams and card text' }), 'MRI');
    expect(await screen.findByText(/One card you are still working on stays/)).toBeInTheDocument();
    await userEvent.clear(screen.getByRole('textbox', { name: 'Search exams and card text' }));
    expect(screen.getByRole('textbox', { name: 'Review comment on the scheduling card for CT HEAD' })).toHaveValue('keep me');
  });

  test('closing the page warns only while something is unsaved', async () => {
    render(<App />);
    const clean = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(clean);
    expect(clean.defaultPrevented).toBe(false);

    await openEditorAndType();
    const dirty = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(dirty);
    expect(dirty.defaultPrevented).toBe(true);

    await userEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
    await waitFor(() => {
      const after = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(after);
      expect(after.defaultPrevented).toBe(false);
    });
  });
});

describe('Entity Links must load before saving (RP-06, ER-15)', () => {
  test('card save is off until the Entity Links list arrives', async () => {
    h.deferred.add('entityLinks');
    render(<App />);
    await openEditorAndType();
    expect(screen.getByText(/facility list hasn.t loaded yet/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save and close' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(h.writes).toHaveLength(0);

    act(() => fire('entityLinks'));
    expect(screen.queryByText(/facility list hasn.t loaded yet/)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Save and close' }));
    await waitFor(() => expect(h.store.procedures['CT HEAD_SCH'].Scheduling_x0020_Instructions).toContain('EDITED'));
    // Saved with the links: THA keeps its hyperlink.
    expect(h.store.procedures['CT HEAD_SCH'].Scheduling_x0020_Instructions).toContain('example.org/tha');
  });

  test('an empty offline (cache) snapshot does not count as loaded', async () => {
    h.deferred.add('entityLinks');
    render(<App />);
    await openEditorAndType();
    act(() => h.listeners.entityLinks.forEach((cb) => cb({ empty: true, metadata: { fromCache: true }, forEach: () => {} })));
    expect(screen.getByRole('button', { name: 'Save and close' })).toBeDisabled();
  });

  test('Regenerate All Cards waits for the list', async () => {
    h.deferred.add('entityLinks');
    render(<App />);
    await userEvent.click(screen.getByRole('tab', { name: 'Facilities' }));
    expect(screen.getByRole('button', { name: 'Rebuild every card' })).toBeDisabled();
    expect(screen.getByText(/off until the facility list has loaded/)).toBeInTheDocument();
    act(() => fire('entityLinks'));
    expect(screen.getByRole('button', { name: 'Rebuild every card' })).toBeEnabled();
  });

  test('a failed Entity Links listener shows a banner and keeps saves off', async () => {
    h.failing.add('entityLinks');
    render(<App />);
    expect(screen.getByText(/Couldn.t load the facility list/)).toBeInTheDocument();
    await openEditorAndType();
    expect(screen.getByRole('button', { name: 'Save and close' })).toBeDisabled();
  });

  test('a failed publishState listener shows a banner', () => {
    h.failing.add('publishState');
    render(<App />);
    expect(screen.getByText(/Couldn.t load which cards are approved and sent to SharePoint/)).toBeInTheDocument();
  });

  test('A new exam card is refused until the list has loaded', async () => {
    h.deferred.add('entityLinks');
    render(<App />);
    await userEvent.click(screen.getByRole('button', { name: 'New exam card' }));
    await userEvent.type(screen.getByLabelText('Exam name'), 'CT NEW');
    await userEvent.click(screen.getByRole('button', { name: 'Create exam card' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Couldn.t create the exam card/);
  });
});

describe('entity rows in the editor (ER-02)', () => {
  test('a linked entity has no Remove button; an unknown code is refused with a message', async () => {
    render(<App />);
    await openEditor();
    expect(screen.queryByRole('button', { name: 'Remove Allen (THA) from this card' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Remove THB from this card' })).toBeNull();
    await userEvent.type(screen.getByLabelText('Facility code'), 'thzz{Enter}');
    expect(screen.getByText(/THZZ is not on the Facilities tab/)).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Note for THZZ' })).toBeNull();
  });

  test('THB stays NO after saving (it can no longer be removed and flipped to YES)', async () => {
    render(<App />);
    await openEditorAndType();
    await userEvent.click(screen.getByRole('button', { name: 'Save and close' }));
    await waitFor(() => expect(h.store.procedures['CT HEAD_SCH'].Scheduling_x0020_Instructions).toContain('EDITED'));
    const { parseCard } = await import('./cardParser');
    const saved = parseCard(h.store.procedures['CT HEAD_SCH'].Scheduling_x0020_Instructions).entityMatrix;
    expect(saved.find((r) => r.entity === 'THB').performs).toBe('NO');
  });
});

describe('out-of-scope saves (ER-12)', () => {
  const tickOos = async () => {
    const oos = screen.getAllByRole('checkbox').find((c) => /out of scope at every facility/.test(c.closest('label')?.textContent || ''));
    await userEvent.click(oos);
  };

  test('Save keeps the card on screen; Review done is set only the first time', async () => {
    render(<App />);
    await openEditor();
    await tickOos();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(h.store.reviews['CT HEAD_SCH']?.isFinished).toBe(true));
    expect(h.store.reviews['CT HEAD_CR']?.isFinished).toBe(true);
    expect(screen.getByRole('heading', { name: 'CT HEAD' })).toBeInTheDocument();

    // Someone unticks Review done; a later save of the OOS card leaves it alone.
    act(() => { h.store.reviews['CT HEAD_SCH'].isFinished = false; fire('reviews'); });
    await userEvent.type(screen.getByLabelText('Reason shown on the out of scope banner'), 'Call IR');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(h.store.procedures['CT HEAD_SCH'].Scheduling_x0020_Instructions).toContain('Call IR'));
    expect(h.store.reviews['CT HEAD_SCH'].isFinished).toBe(false);
  });

  test('a sibling already out of scope with the same reason is not rewritten', async () => {
    h.store.procedures['CT HEAD_CR'].Clinical_x0020_Review_x0020_Notes = crHtml('CT HEAD', { outOfScope: true, outOfScopeReason: '' });
    render(<App />);
    await openEditor();
    await tickOos();
    await userEvent.click(screen.getByRole('button', { name: 'Save and close' }));
    await waitFor(() => expect(h.writes.some((w) => w.coll === 'procedures' && w.id === 'CT HEAD_SCH')).toBe(true));
    expect(h.writes.some((w) => w.coll === 'procedures' && w.id === 'CT HEAD_CR')).toBe(false);
  });

  test('a sibling out of scope with a different reason is replaced only after a confirm', async () => {
    h.store.procedures['CT HEAD_CR'].Clinical_x0020_Review_x0020_Notes = crHtml('CT HEAD', { outOfScope: true, outOfScopeReason: 'Old reason' });
    render(<App />);
    await openEditor();
    await tickOos();
    window.confirm.mockReturnValue(false);
    await userEvent.click(screen.getByRole('button', { name: 'Save and close' }));
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('already out of scope with a different reason ("Old reason")'));
    expect(h.writes.filter((w) => w.coll === 'procedures')).toHaveLength(0);
  });
});

describe('search and CSV', () => {
  test('search matches visible text, not markup (ER-07)', async () => {
    render(<App />);
    const box = screen.getByRole('textbox', { name: 'Search exams and card text' });
    await userEvent.type(box, 'border-collapse');
    expect(await screen.findByText(/No exams match your search and filters/)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'CT HEAD' })).toBeNull();
    await userEvent.clear(box);
    await userEvent.type(box, 'call a & b');
    expect(await screen.findByRole('heading', { name: 'CT HEAD' })).toBeInTheDocument();
  });

  test('comments CSV neutralises formulas (ER-11)', async () => {
    h.store.reviews['CT HEAD_SCH'] = { comment: '=HYPERLINK("http://x","click")', isFinished: false };
    h.store.reviews['MRI BRAIN_SCH'] = { comment: '@SUM(A1)', isFinished: false };
    let captured = '';
    const OrigBlob = globalThis.Blob;
    globalThis.Blob = class extends OrigBlob { constructor(parts, o) { super(parts, o); captured = parts.join(''); } };
    URL.createObjectURL = () => 'blob:x';
    URL.revokeObjectURL = () => {};
    try {
      render(<App />);
      await userEvent.click(screen.getByRole('button', { name: 'More' }));
      await userEvent.click(screen.getByRole('menuitem', { name: 'Download reviewer comments as a spreadsheet' }));
    } finally {
      globalThis.Blob = OrigBlob;
    }
    expect(captured).toContain(`"'=HYPERLINK(""http://x"",""click"")"`);
    expect(captured).toContain(`"'@SUM(A1)"`);
    expect(captured).toContain('"CT HEAD","Scheduling","No"');
  });
});
