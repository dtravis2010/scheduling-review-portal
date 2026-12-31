// @vitest-environment jsdom
// The Edit exams page with Firestore replaced by fixed data: sections and their
// addresses, filters, the exam list, and the actions above it. The cards and
// the panels other files own are stand-ins that show what the page passes them.
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const h = vi.hoisted(() => ({ store: {}, loading: new Set(), failing: new Set(), listeners: {}, batches: [], logs: [], wizard: null, overview: null, facilities: null, cardRenders: 0 }));

vi.mock('./firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', async (importOriginal) => ({
  ...(await importOriginal()),
  collection: (_db, name) => name,
  doc: (_db, coll, id) => ({ coll, id }),
  writeBatch: () => {
    const sets = [];
    return { set: (ref, value) => sets.push({ ...ref, value }), commit: async () => { h.batches.push(sets); } };
  },
  onSnapshot: (name, ...rest) => {
    const [next, fail] = rest.filter((x) => typeof x === 'function');
    h.listeners[name] = () => {
      const docs = Object.entries(h.store[name] || {});
      next({ empty: docs.length === 0, metadata: { fromCache: false }, forEach: (fn) => docs.forEach(([id, d]) => fn({ id, data: () => d })) });
    };
    if (h.failing.has(name)) fail(new Error('denied'));
    else if (!h.loading.has(name)) h.listeners[name]();
    return () => {};
  },
}));
vi.mock('./audit', () => ({
  auditedSet: async () => {}, auditedDelete: async () => {}, logEvent: async () => {},
  logBulk: async (...args) => { h.logs.push(args); },
}));
vi.mock('./exportWizard/BotExportWizard', () => ({
  default: (props) => { h.wizard = props; return props.open ? <div role="dialog" aria-label="Bot export"><button type="button" onClick={props.onClose}>Close export</button></div> : null; },
}));
vi.mock('./availability/AvailabilityOverview', () => ({
  default: (props) => { h.overview = props; return <button type="button" onClick={() => props.onEditExam('CT ABD/PLV', 'CR')}>Edit from overview</button>; },
}));
vi.mock('./review/ProcedureCard', async () => {
  const { memo, useState } = await import('react');
  const Card = ({ group, page, expanded, startInEdit, onCardState, onViewHistory }) => {
    h.cardRenders += 1;
    const [dirty, setDirty] = useState(false);
    const [editing] = useState(!!startInEdit);
    const key = `${group.baseName}_${page}`.replace(/\//g, '-');
    useEffect(() => { onCardState(key, { name: `${group.baseName}_${page}`, editorOpen: dirty, editorDirty: dirty, commentDirty: false }); }, [dirty, key, onCardState, group.baseName, page]);
    useEffect(() => () => onCardState(key, null), [key, onCardState]);
    return (
      <article aria-label={group.baseName} data-expanded={String(expanded)} data-editing={String(editing)}>
        <h2><button type="button" className="xc-toggle">{group.baseName}</button></h2>
        <button type="button" onClick={() => setDirty(false)}>Close {group.baseName}</button>
        <button type="button" onClick={() => setDirty(true)}>Type in {group.baseName}</button>
        <button type="button" onClick={() => onViewHistory(group.baseName)}>History of {group.baseName}</button>
      </article>
    );
  };
  return { ProcedureCard: memo(Card) };
});
vi.mock('./EntityLinksPage', () => ({ default: (props) => { h.facilities = props; return null; } }));
vi.mock('./HistoryPage', () => ({ default: ({ procedureBase }) => <p>History for {procedureBase || 'everything'}</p> }));

const { buildCardHTML, buildCRCardHTML } = await import('./cardBuilder');
const { cardHash, portalCardHtml } = await import('./publish/canonical');
const { default: FeedbackHost } = await import('./ui/FeedbackHost');
const { resetFeedback } = await import('./ui/feedback');
const { canLeave, hasNavGuard } = await import('./ui/navGuard');
const { default: App } = await import('./App.jsx');

const matrix = (thb) => [{ entity: 'THA', performs: 'YES', notes: '' }, { entity: 'THB', performs: thb, notes: '' }];
const addSch = (name, ModalityId = 1) => {
  h.store.procedures[`${name}_SCH`.replace(/\//g, '-')] = { Procedure: `${name}_SCH`, ModalityId, Entity0Id: 24, Scheduling_x0020_Instructions: buildCardHTML({ procedureName: name, modality: 'CT', entityMatrix: matrix('YES'), orderOptions: [], sharedEntityNotes: [], stat: [], asap: [], specialNeeds: [] }) };
};
const addCr = (name, thb = 'YES') => {
  h.store.procedures[`${name}_CR`.replace(/\//g, '-')] = { Procedure: `${name}_CR`, ModalityId: 1, Entity0Id: 24, Clinical_x0020_Review_x0020_Notes: buildCRCardHTML({ procedureName: name, modality: 'CT', entityMatrix: matrix(thb), epicOrderables: [], tipSheets: [], standardCRNotes: '' }) };
};

const setAddress = (hash) => window.history.replaceState(null, '', hash);
let blobs;
const OrigBlob = globalThis.Blob;

beforeEach(() => {
  h.store = { procedures: {}, entityLinks: { THA: {}, THB: {} } };
  addSch('CT HEAD'); addCr('CT HEAD', 'NO');
  addSch('CT ABD/PLV'); addCr('CT ABD/PLV');
  addSch('MRI BRAIN', 2);
  h.loading.clear(); h.failing.clear();
  h.batches = []; h.logs = []; h.cardRenders = 0;
  sessionStorage.clear();
  setAddress('#review');
  blobs = [];
  globalThis.Blob = class extends OrigBlob { constructor(parts, o) { super(parts, o); blobs.push(parts.join('')); } };
  URL.createObjectURL = () => 'blob:x';
  URL.revokeObjectURL = () => {};
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  resetFeedback();
  globalThis.Blob = OrigBlob;
  vi.restoreAllMocks();
});

const show = () => render(<><App /><FeedbackHost /></>);
const card = (name) => screen.queryByRole('article', { name });
const cards = () => screen.queryAllByRole('article').map((a) => a.getAttribute('aria-label'));
const tab = (name) => screen.getByRole('tab', { name });
const settle = () => act(() => new Promise((r) => { setTimeout(r, 20); }));
const goTo = async (hash) => {
  await act(async () => {
    window.location.hash = hash;
    await new Promise((r) => { setTimeout(r, 20); });
  });
};
const openMenu = () => userEvent.click(screen.getByRole('button', { name: 'More' }));

describe('sections and addresses', () => {
  test('a tab changes the address; arrow keys move between tabs', async () => {
    show();
    expect(screen.getByRole('heading', { level: 1, name: 'Edit exams' })).toBeInTheDocument();
    expect(tab('Scheduling cards')).toHaveAttribute('aria-selected', 'true');
    tab('Scheduling cards').focus();
    await userEvent.keyboard('{ArrowRight}{Enter}');
    expect(window.location.hash).toBe('#review/clinical-review');
    expect(cards()).toEqual(['CT HEAD', 'CT ABD/PLV']);
    await userEvent.keyboard('{Home}{ArrowLeft}');
    expect(tab('History')).toHaveFocus();
  });

  test('opens the section in the address, and follows a changed address', async () => {
    setAddress('#review/history');
    show();
    expect(tab('History')).toHaveAttribute('aria-selected', 'true');
    await goTo('#review/clinical-review');
    expect(tab('Clinical review cards')).toHaveAttribute('aria-selected', 'true');
  });

  test('an exam address shows that exam opened, and Show all exams clears it', async () => {
    setAddress('#review/scheduling/MRI%20BRAIN');
    show();
    expect(cards()).toEqual(['MRI BRAIN']);
    expect(card('MRI BRAIN')).toHaveAttribute('data-expanded', 'true');
    expect(card('MRI BRAIN')).toHaveAttribute('data-editing', 'false');
    await userEvent.click(screen.getByRole('button', { name: 'Show all exams' }));
    expect(cards()).toHaveLength(3);
    expect(window.location.hash).toBe('#review');
  });

  test('/edit opens the editor, also on a card already on the page and with a slash in its name', async () => {
    show();
    expect(card('CT ABD/PLV')).toHaveAttribute('data-editing', 'false');
    await goTo('#review/scheduling/CT%20ABD%2FPLV/edit');
    expect(cards()).toEqual(['CT ABD/PLV']);
    expect(card('CT ABD/PLV')).toHaveAttribute('data-editing', 'true');
  });

  test('a card with unsaved work is not redrawn by an /edit address', async () => {
    show();
    await userEvent.click(screen.getByRole('button', { name: 'Type in CT HEAD' }));
    const before = card('CT HEAD');
    await goTo('#review/scheduling/CT%20HEAD/edit');
    expect(card('CT HEAD')).toBe(before);
  });

  test('an unknown exam gets a note and a way out; the other section is offered when it has the card', async () => {
    addCr('CR ONLY');
    setAddress('#review/scheduling/CR%20ONLY');
    show();
    expect(screen.getByText(/No scheduling card is named/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Open its clinical review card' }));
    expect(cards()).toEqual(['CR ONLY']);
    await goTo('#review/scheduling/NOPE');
    await userEvent.click(screen.getByRole('button', { name: 'Show all exams' }));
    expect(screen.queryByText(/No scheduling card is named/)).toBeNull();
  });

  test('Where exams are offered opens an exam in its editor, waits for the facilities, and gets a stable callback', async () => {
    h.loading.add('entityLinks');
    setAddress('#review/offered');
    show();
    expect(h.overview.ready).toBe(false);
    const { onEditExam } = h.overview;
    act(() => h.listeners.entityLinks());
    expect(h.overview.ready).toBe(true);
    expect(h.overview.onEditExam).toBe(onEditExam);
    await userEvent.click(screen.getByRole('button', { name: 'Edit from overview' }));
    expect(window.location.hash).toBe('#review/clinical-review/CT%20ABD%2FPLV/edit');
    expect(card('CT ABD/PLV')).toHaveAttribute('data-editing', 'true');
  });

  test("a card's History shows only that exam", async () => {
    show();
    await userEvent.click(screen.getByRole('button', { name: 'History of CT HEAD' }));
    expect(window.location.hash).toBe('#review/history');
    // The address change that follows must not reset it to everything.
    await settle();
    expect(screen.getByText('History for CT HEAD')).toBeInTheDocument();
  });
});

describe('leaving with unsaved work through the address', () => {
  test('another section asks first; Stay here keeps the work', async () => {
    const target = '#review/history';
    show();
    await userEvent.click(screen.getByRole('button', { name: 'Type in CT HEAD' }));
    await goTo(target);
    const dialog = screen.getByRole('alertdialog', { name: 'Leave without saving?' });
    expect(dialog).toHaveTextContent('CT HEAD scheduling card: card edits');
    expect(window.location.hash).toBe('#review');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Stay here' }));
    await settle();
    expect(window.location.hash).toBe('#review');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(card('CT HEAD')).toBeInTheDocument();

    await goTo(target);
    await userEvent.click(screen.getByRole('button', { name: 'Leave without saving' }));
    await settle();
    expect(window.location.hash).toBe(target);
  });

  test('another page of the site: the guard answers yes at once when nothing is unsaved, and asks otherwise', async () => {
    const view = show();
    expect(hasNavGuard()).toBe(true);
    expect(await canLeave()).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: 'Type in CT HEAD' }));
    // Home.jsx owns addresses outside Edit exams: this page neither asks twice nor moves.
    await goTo('#find');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(window.location.hash).toBe('#find');
    for (const [button, answer] of [['Stay here', false], ['Leave without saving', true]]) {
      let asked;
      act(() => { asked = canLeave(); });
      expect(await screen.findByRole('alertdialog')).toHaveTextContent('CT HEAD scheduling card: card edits');
      await userEvent.click(screen.getByRole('button', { name: button }));
      expect(await asked).toBe(answer);
    }
    expect(card('CT HEAD')).toBeInTheDocument();
    view.unmount();
    expect(hasNavGuard()).toBe(false);
  });

  test('unsaved facility links count too, until that section is left', async () => {
    setAddress('#review/facilities');
    show();
    act(() => h.facilities.onUnsavedChange(true));
    await goTo('#review/history');
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Facilities: links you changed');
    await userEvent.click(screen.getByRole('button', { name: 'Leave without saving' }));
    await settle();
    expect(tab('History')).toHaveAttribute('aria-selected', 'true');
    expect(await canLeave()).toBe(true);
  });

  test('another exam’s Compare page asks first, and its cards start fresh', async () => {
    setAddress('#review/compare/CT%20HEAD');
    show();
    await userEvent.click(screen.getAllByRole('button', { name: 'Type in CT HEAD' })[0]);
    await goTo('#review/compare/CT%20ABD%2FPLV');
    const dialog = screen.getByRole('alertdialog', { name: 'Leave without saving?' });
    expect(dialog).toHaveTextContent('CT HEAD scheduling card: card edits');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Stay here' }));
    await settle();
    expect(window.location.hash).toBe('#review/compare/CT%20HEAD');
    expect(screen.getByRole('heading', { name: 'Compare the two cards: CT HEAD' })).toBeInTheDocument();

    await goTo('#review/compare/CT%20ABD%2FPLV');
    await userEvent.click(screen.getByRole('button', { name: 'Leave without saving' }));
    await settle();
    expect(screen.getByRole('heading', { name: 'Compare the two cards: CT ABD/PLV' })).toBeInTheDocument();
    expect(cards()).toEqual(['CT ABD/PLV', 'CT ABD/PLV']);
    // Nothing of CT HEAD's is held any more: leaving asks nothing.
    await goTo('#review/history');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(tab('History')).toHaveAttribute('aria-selected', 'true');
  });

  test('Compare’s back link goes to the list’s own address, at the compared exam', async () => {
    setAddress('#review/clinical-review');
    show();
    await goTo('#review/compare/CT%20HEAD');
    // Like Next: another exam's Compare page in between.
    await goTo('#review/compare/CT%20ABD%2FPLV');
    await userEvent.click(screen.getByRole('button', { name: '← Clinical review cards' }));
    await settle();
    expect(window.location.hash).toBe('#review/clinical-review');
    expect(tab('Clinical review cards')).toHaveAttribute('aria-selected', 'true');
    expect(cards()).toEqual(['CT HEAD', 'CT ABD/PLV']);
    expect(within(card('CT ABD/PLV')).getByRole('button', { name: 'CT ABD/PLV' })).toHaveFocus();
  });

  test('Compare’s back link never goes back to another section, whatever came before', async () => {
    setAddress('#review/history');
    show();
    await goTo('#review/compare/CT%20HEAD');
    await userEvent.click(screen.getByRole('button', { name: '← Scheduling cards' }));
    await settle();
    expect(window.location.hash).toBe('#review');
    expect(tab('Scheduling cards')).toHaveAttribute('aria-selected', 'true');
  });

  test('moving to an exam in the same section keeps the work and asks nothing', async () => {
    show();
    await userEvent.click(screen.getByRole('button', { name: 'Type in CT HEAD' }));
    await goTo('#review/scheduling/MRI%20BRAIN');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(cards()).toEqual(['MRI BRAIN', 'CT HEAD']);
  });
});

describe('the address and the tab name', () => {
  test('an unknown section says so', async () => {
    setAddress('#review/xyz');
    show();
    expect(screen.getByText(/There is no section named/)).toHaveTextContent('xyz');
    expect(cards()).toHaveLength(3);
    await userEvent.click(screen.getByRole('button', { name: 'Go to Scheduling cards' }));
    expect(screen.queryByText(/There is no section named/)).toBeNull();
    expect(window.location.hash).toBe('#review');
  });

  test('closing the editor takes /edit off the address without a new history entry', async () => {
    setAddress('#review/scheduling/CT%20ABD%2FPLV/edit');
    show();
    await userEvent.click(screen.getByRole('button', { name: 'Type in CT ABD/PLV' }));
    expect(window.location.hash).toMatch(/\/edit$/);
    const entries = window.history.length;
    await userEvent.click(screen.getByRole('button', { name: 'Close CT ABD/PLV' }));
    expect(window.location.hash).toBe('#review/scheduling/CT%20ABD%2FPLV');
    expect(window.history.length).toBe(entries);
    expect(cards()).toEqual(['CT ABD/PLV']);
  });

  test('the browser tab names the section', async () => {
    show();
    await waitFor(() => expect(document.title).toBe('Scheduling cards – Edit exams – Scheduling Review Portal'));
    await goTo('#review/facilities');
    await waitFor(() => expect(document.title).toBe('Facilities – Edit exams – Scheduling Review Portal'));
  });
});

describe('keyboard focus when a card leaves the list', () => {
  const toggle = (name) => screen.getByRole('button', { name });
  const markDone = (name) => act(() => {
    h.store.reviews = { ...h.store.reviews, [`${name}_SCH`.replace(/\//g, '-')]: { isFinished: true } };
    h.listeners.reviews();
  });

  test('goes to the card that took its place, then the one before, then the list heading', async () => {
    show();
    toggle('Type in CT ABD/PLV').focus();
    markDone('CT ABD/PLV');
    expect(toggle('MRI BRAIN')).toHaveFocus();
    markDone('MRI BRAIN');
    expect(toggle('CT HEAD')).toHaveFocus();
    markDone('CT HEAD');
    expect(screen.getByText('Showing 0 of 3 exams')).toHaveFocus();
  });

  test('also after a delete, and never takes focus from elsewhere', () => {
    show();
    toggle('CT HEAD').focus();
    act(() => { delete h.store.procedures['CT HEAD_SCH']; h.listeners.procedures(); });
    expect(toggle('CT ABD/PLV')).toHaveFocus();
    const search = screen.getByRole('textbox', { name: 'Search exams and card text' });
    act(() => search.focus());
    markDone('CT ABD/PLV');
    expect(search).toHaveFocus();
  });
});

describe('finding exams', () => {
  test('the list knows how much of the screen the filter bar covers', async () => {
    show();
    const bar = screen.getByRole('search', { name: 'Find and filter exams' });
    const covers = () => bar.parentElement.style.getPropertyValue('--editor-sticky-top');
    Object.defineProperty(bar, 'offsetHeight', { value: 164 });
    bar.style.position = 'sticky';
    fireEvent(window, new Event('resize'));
    expect(covers()).toBe('164px');
    bar.style.position = 'static'; // a very short screen
    fireEvent(window, new Event('resize'));
    expect(covers()).toBe('0px');
    const list = bar.parentElement;
    await goTo('#review/scheduling/CT%20HEAD');
    expect(list.style.getPropertyValue('--editor-sticky-top')).toBe('');
  });

  test('the numbers say they count the section, and one under More filters shows its chip', async () => {
    show();
    expect(screen.getByText('All 3 exams in this section')).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'Show 3 of 3: Waiting for approval' }));
    expect(screen.getByRole('button', { name: 'Waiting for approval (3)' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Fewer filters' })).toHaveAttribute('aria-expanded', 'true');
  });

  test('filters show counts, combine, clear, and are remembered per section', async () => {
    const view = show();
    await userEvent.click(await screen.findByRole('button', { name: 'Scheduling and Clinical review disagree (1)' }));
    expect(cards()).toEqual(['CT HEAD']);
    expect(screen.getByText('Showing 1 of 3 exams')).toHaveAttribute('role', 'status');
    await userEvent.click(tab('Clinical review cards'));
    expect(cards()).toHaveLength(2);
    view.unmount();
    setAddress('#review');
    show();
    expect(cards()).toEqual(['CT HEAD']);
    await userEvent.click(await screen.findByRole('button', { name: 'Approved to send (0)' }));
    expect(screen.getByText('No exams match your search and filters.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(cards()).toHaveLength(3);
  });

  test('exam type, review status and the pointer to the other status', async () => {
    h.store.reviews = { 'MRI BRAIN_SCH': { isFinished: true, comment: 'ok' } };
    show();
    expect(cards()).toEqual(['CT HEAD', 'CT ABD/PLV']);
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Exam type' }), 'MRI');
    expect(screen.getByText('The 1 matching exam is under Reviewed.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Show Reviewed' }));
    expect(cards()).toEqual(['MRI BRAIN']);
  });

  test('an at-a-glance number shows exactly those exams', async () => {
    h.store.reviews = { 'MRI BRAIN_SCH': { isFinished: true, comment: 'ok' } };
    show();
    await userEvent.type(screen.getByRole('textbox', { name: 'Search exams and card text' }), 'zzz');
    await userEvent.click(screen.getByRole('button', { name: 'Show 1 of 3: With a comment' }));
    expect(cards()).toEqual(['MRI BRAIN']);
    expect(screen.getByRole('textbox', { name: 'Search exams and card text' })).toHaveValue('');
  });

  test('typing redraws no card until the search is applied', async () => {
    show();
    await screen.findByRole('button', { name: 'Changed since last sent to SharePoint (3)' });
    const before = h.cardRenders;
    fireEvent.change(screen.getByRole('textbox', { name: 'Search exams and card text' }), { target: { value: 'mri' } });
    expect(h.cardRenders).toBe(before);
    await waitFor(() => expect(cards()).toEqual(['MRI BRAIN']));
  });

  test('50 at a time, with Expand all and Collapse all', async () => {
    for (let i = 0; i < 57; i++) h.store.procedures[`X${i}_SCH`] = { Procedure: `X${i}_SCH`, ModalityId: 1, Scheduling_x0020_Instructions: '' };
    show();
    expect(cards()).toHaveLength(50);
    expect(screen.getByText('10 more exams in this list')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Show 10 more' }));
    expect(cards()).toHaveLength(60);
    await userEvent.click(screen.getByRole('button', { name: 'Expand all' }));
    expect(card('X3')).toHaveAttribute('data-expanded', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Collapse all' }));
    expect(card('X3')).toHaveAttribute('data-expanded', 'false');
  });
});

describe('Export for bot', () => {
  test.each(['oosProcedures', 'botPublishState', 'procedures'])('is not ready until %s has loaded, and gets the live collections as they are', async (name) => {
    h.loading.add(name);
    show();
    await userEvent.click(screen.getByRole('button', { name: 'Export for bot' }));
    expect(h.wizard).toMatchObject({ open: true, ready: false });
    act(() => h.listeners[name]());
    expect(h.wizard.ready).toBe(true);
    const { dbProcedures, oosProcedures, botPublishState } = h.wizard;
    await userEvent.click(screen.getByRole('button', { name: 'Close export' }));
    expect(h.wizard.open).toBe(false);
    expect(h.wizard.dbProcedures).toBe(dbProcedures);
    expect(h.wizard.oosProcedures).toBe(oosProcedures);
    expect(h.wizard.botPublishState).toBe(botPublishState);
  });

  test('is off, with the reason, when the out of scope list fails to load', () => {
    h.failing.add('oosProcedures');
    show();
    expect(screen.getByRole('button', { name: 'Export for bot' })).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent(/Couldn.t load the out of scope list/);
  });
});

describe('More menu', () => {
  test('opens, moves with the arrow keys, and Esc gives the focus back', async () => {
    show();
    await openMenu();
    const button = screen.getByRole('button', { name: 'More' });
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getAllByRole('menuitem')[0]).toHaveFocus();
    await userEvent.keyboard('{ArrowUp}');
    expect(screen.getByRole('menuitem', { name: 'Send every scheduling card to SharePoint' })).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(button).toHaveFocus();
  });

  test('approved changes: off at 0, otherwise lists the cards, downloads them and says what is next', async () => {
    const first = show();
    await screen.findByRole('button', { name: 'Approved to send (0)' });
    await openMenu();
    expect(screen.getByRole('menuitem', { name: 'Send approved card changes to SharePoint (0)' })).toHaveAttribute('aria-disabled', 'true');
    first.unmount();

    const hash = await cardHash(portalCardHtml(h.store.procedures['CT HEAD_SCH']));
    h.store.publishState = { 'CT HEAD_SCH': { publishedHash: 'old', approvedHash: hash, approvedBy: 'Pat' } };
    show();
    await screen.findByRole('button', { name: 'Approved to send (1)' });
    await openMenu();
    await userEvent.click(screen.getByRole('menuitem', { name: 'Send approved card changes to SharePoint (1)' }));
    expect(screen.getByRole('alertdialog', { name: 'Download 1 approved scheduling card for SharePoint?' })).toHaveTextContent('CT HEAD');
    expect(blobs).toHaveLength(0);
    await userEvent.click(screen.getByRole('button', { name: 'Download 1 card' }));
    const rows = JSON.parse(blobs[0]);
    expect(rows.map((r) => [r.Procedure, r.ContentHash, r.Clinical_x0020_Review_x0020_Notes])).toEqual([['CT HEAD_SCH', hash, '']]);
    expect(screen.getByRole('heading', { name: /^Downloaded Update_SCH_changes_/ })).toBeInTheDocument();
    expect(screen.getByText('CT HEAD: approved by Pat')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Left out: changed but not approved (2)' })).toBeInTheDocument();
  });

  test('every card: only after the emergency question', async () => {
    show();
    await screen.findByRole('button', { name: 'Approved to send (0)' });
    await openMenu();
    await userEvent.click(screen.getByRole('menuitem', { name: 'Send every scheduling card to SharePoint' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(blobs).toHaveLength(0);
    await openMenu();
    await userEvent.click(screen.getByRole('menuitem', { name: 'Send every scheduling card to SharePoint' }));
    await userEvent.click(screen.getByRole('button', { name: 'Download all 3 cards' }));
    await waitFor(() => expect(blobs).toHaveLength(1));
    expect(JSON.parse(blobs[0]).map((r) => r.Procedure)).toEqual(['CT HEAD_SCH', 'CT ABD/PLV_SCH', 'MRI BRAIN_SCH']);
  });
});

describe('Add or replace cards from a file', () => {
  const pick = (content) => {
    const text = typeof content === 'string' ? content : JSON.stringify(content);
    fireEvent.change(document.querySelector('input[type="file"]'), { target: { files: [{ name: 'cards.json', text: async () => text }] } });
  };

  test('names what it would replace before writing; Cancel writes nothing', async () => {
    h.store.reviews = { 'CT HEAD_SCH': { comment: 'keep a copy' } };
    show();
    const items = [{ Procedure: 'CT HEAD_SCH', ModalityId: 1 }, { Procedure: 'NEW ONE_CR', ModalityId: 1 }];
    pick(items);
    const dialog = await screen.findByRole('alertdialog', { name: 'Add or replace 2 cards from this file?' });
    expect(dialog).toHaveTextContent('holds 2 cards');
    expect(dialog).toHaveTextContent('Replaces 1 card already here: CT HEAD (scheduling)');
    expect(dialog).toHaveTextContent('Adds 1 new card');
    expect(dialog).toHaveTextContent('Clears 1 reviewer comment');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(h.batches).toHaveLength(0);

    pick(items);
    await userEvent.click(await screen.findByRole('button', { name: 'Replace cards' }));
    expect(await screen.findByText(/Saved 2 cards from/)).toBeInTheDocument();
    expect(h.batches[0].map((w) => `${w.coll}/${w.id}`)).toEqual(['procedures/CT HEAD_SCH', 'reviews/CT HEAD_SCH', 'procedures/NEW ONE_CR', 'reviews/NEW ONE_CR']);
    expect(h.logs[0][2]).toEqual({ proceduresUploaded: 2, reviewsCleared: 2, clearedComments: [{ procedure: 'CT HEAD_SCH', comment: 'keep a copy' }] });
  });

  test.each([
    ['{nope', /isn.t a card file/],
    [{ a: 1 }, /must hold a list of cards/],
    [[null, { Procedure: 'A_SCH' }], /1 entry is not a card/],
    [[{ x: 1 }], /No cards with a/],
    [[{ Procedure: 'CT HEAD' }], /1 card has a name that can.t be used/],
  ])('refuses a bad file: %j', async (content, message) => {
    show();
    pick(content);
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(h.batches).toHaveLength(0);
  });
});

describe('New exam card', () => {
  test('explains a missing or used name next to the field, then creates both cards', async () => {
    show();
    await userEvent.click(screen.getByRole('button', { name: 'New exam card' }));
    const dialog = screen.getByRole('dialog', { name: 'New exam card' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create exam card' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Type the exam name.');
    const name = within(dialog).getByLabelText('Exam name');
    expect(name).toHaveFocus();
    expect(name).toHaveAttribute('aria-invalid', 'true');
    await userEvent.type(name, 'ct abd-plv{Enter}');
    expect(within(dialog).getByRole('alert')).toHaveTextContent('CT ABD/PLV already has a scheduling card.');
    await userEvent.clear(name);
    await userEvent.type(name, 'ct new{Enter}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'New exam card' })).toBeNull());
    expect(h.batches[0].map((w) => `${w.coll}/${w.id}`)).toEqual(['procedures/CT NEW_SCH', 'reviews/CT NEW_SCH', 'procedures/CT NEW_CR', 'reviews/CT NEW_CR']);
    expect(screen.getByText('Created CT NEW.')).toBeInTheDocument();
    addSch('CT NEW');
    act(() => h.listeners.procedures());
    expect(cards()).toEqual(['CT NEW']);
    expect(screen.getByRole('button', { name: 'CT NEW' })).toHaveFocus();
  });
});

describe('waiting and failing', () => {
  test('loading shows a status; a failed connection shows an alert and no empty-list message', () => {
    h.loading.add('procedures');
    const view = show();
    expect(screen.getByText('Loading the exam cards…')).toHaveAttribute('role', 'status');
    view.unmount();
    h.loading.clear();
    h.failing.add('procedures');
    show();
    expect(screen.getByRole('alert')).toHaveTextContent('Lost the connection to the guidance.');
    expect(screen.queryByText(/There are no/)).toBeNull();
  });
});
