// History, Facilities and Out of scope pages, with the database mocked out
// (nothing touches Firebase) and the real question dialog and messages.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, cleanup, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const mocks = vi.hoisted(() => ({
  records: [], cards: [], restoreAudit: vi.fn(), auditedSet: vi.fn(), auditedDelete: vi.fn(),
  logEvent: vi.fn(), logBulk: vi.fn(), setDoc: vi.fn(), listenError: null,
}));

vi.mock('./firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn(), query: vi.fn(), orderBy: vi.fn(), limit: vi.fn(),
  doc: (_db, _coll, id) => id,
  setDoc: mocks.setDoc,
  getDocs: async () => ({ forEach: (fn) => mocks.cards.forEach((c) => fn({ id: c.Procedure, data: () => c })) }),
  onSnapshot: (_q, next, fail) => {
    if (mocks.listenError) fail(mocks.listenError);
    else next({ forEach: (fn) => mocks.records.forEach((r) => fn({ id: r.id, data: () => r })) });
    return () => {};
  },
}));
vi.mock('./audit', () => ({
  restoreAudit: mocks.restoreAudit, auditedSet: mocks.auditedSet, auditedDelete: mocks.auditedDelete,
  logEvent: mocks.logEvent, logBulk: mocks.logBulk,
}));

const { default: HistoryPage } = await import('./HistoryPage');
const { default: EntityLinksPage } = await import('./EntityLinksPage');
const { default: OutOfScopePage } = await import('./OutOfScopePage');
const { default: FeedbackHost } = await import('./ui/FeedbackHost');
const { resetFeedback } = await import('./ui/feedback');
const { buildCardHTML } = await import('./cardBuilder');
const { oosCardItems } = await import('./pages/oosDownload');
const { MAX_FAILURES_IN_A_ROW } = await import('./pages/rebuildRun');

const LONG = 'CT VENOGRAM (ALL BODY PARTS I.E. HEAD, NECK, CHEST, ABDOMEN, PELVIS, EXTREMITY)';
const show = (ui) => render(<>{ui}<FeedbackHost /></>);
const dialog = () => screen.findByRole('alertdialog');

beforeEach(() => {
  for (const m of [mocks.restoreAudit, mocks.auditedSet, mocks.auditedDelete, mocks.logEvent, mocks.logBulk, mocks.setDoc]) m.mockReset().mockResolvedValue();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  mocks.listenError = null;
  mocks.cards = [];
  mocks.records = [{
    id: 'rec1', coll: 'procedures', docId: `${LONG}_SCH`, label: `${LONG}_SCH`, action: 'update',
    before: { Procedure: 'OLD NAME' }, after: { Procedure: 'NEW NAME' },
  }];
});
afterEach(() => {
  act(() => resetFeedback());
  cleanup();
  vi.restoreAllMocks();
});

describe('History', () => {
  const at = (daysAgo) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - daysAgo); return { toDate: () => d }; };

  it('opens an entry and reaches the put-back button with the keyboard only', async () => {
    const user = userEvent.setup();
    show(<HistoryPage />);
    const head = screen.getByRole('button', { expanded: false });
    expect(head).toHaveTextContent(LONG); // long names in full
    screen.getByRole('button', { name: /^Facilities/ }).focus(); // last filter
    await user.tab();
    expect(head).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(head).toHaveAttribute('aria-expanded', 'true');
    expect(head).toHaveAttribute('aria-controls', 'hist-rec1');
    expect(document.getElementById('hist-rec1')).toBeInTheDocument();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Put back the earlier version' })).toHaveFocus();
    await user.keyboard(' ');
    const box = await dialog();
    expect(box).toHaveTextContent('Exam name goes back to: OLD NAME');
    await user.click(within(box).getByRole('button', { name: 'Put back the earlier version' }));
    expect(mocks.restoreAudit).toHaveBeenCalledWith(expect.objectContaining({ id: 'rec1' }));
    expect(await screen.findByText(/^Put back the earlier version of CT VENOGRAM/)).toBeInTheDocument();
  });

  it('puts nothing back when the question is cancelled, and explains a failure on the entry', async () => {
    const user = userEvent.setup();
    show(<HistoryPage />);
    await user.click(screen.getByRole('button', { expanded: false }));
    const button = screen.getByRole('button', { name: 'Put back the earlier version' });
    await user.click(button);
    await user.click(within(await dialog()).getByRole('button', { name: 'Cancel' }));
    expect(mocks.restoreAudit).not.toHaveBeenCalled();
    mocks.restoreAudit.mockRejectedValue(new Error('This item was deleted after this change.'));
    await user.click(button);
    await user.click(within(await dialog()).getByRole('button', { name: 'Put back the earlier version' }));
    expect(await within(document.getElementById('hist-rec1')).findByRole('alert')).toHaveTextContent('Nothing was put back. This item was deleted after this change.');
  });

  it('says when a restore would also replace later changes', async () => {
    const rec = (id, days, before, after) => ({ id, coll: 'reviews', docId: 'CT HEAD_SCH', label: 'CT HEAD_SCH', action: 'update', before: { comment: before }, after: { comment: after }, ts: at(days) });
    mocks.records = [rec('b', 0, 'two', 'three'), rec('a', 1, 'one', 'two')];
    const user = userEvent.setup();
    show(<HistoryPage />);
    await user.click(screen.getAllByRole('button', { expanded: false })[1]);
    await user.click(screen.getByRole('button', { name: 'Put back the earlier version' }));
    expect(await dialog()).toHaveTextContent('Comment goes back to: one');
    expect(await dialog()).toHaveTextContent('including 1 later change.');
  });

  it('groups by date and filters by area and search', async () => {
    mocks.records = [
      { id: '1', coll: 'oosProcedures', docId: 'PET CT', label: 'PET CT', action: 'delete', before: { name: 'PET CT', modalityId: 7 }, after: null, ts: at(0) },
      { id: '2', coll: 'entityLinks', docId: 'THA', label: 'THA', action: 'update', before: { sch: '' }, after: { sch: 'https://a.example' }, ts: at(1) },
      { id: '3', coll: 'reviews', docId: 'CT HEAD_CR', label: 'CT HEAD_CR', action: 'update', before: { isFinished: false }, after: { isFinished: true }, ts: at(9) },
    ];
    const user = userEvent.setup();
    show(<HistoryPage />);
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent).slice(0, 2)).toEqual(['Today', 'Yesterday']);
    expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(3);
    expect(screen.getByText('Marked review done')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Facilities 1' }));
    expect(screen.getByText('Allen (THA)')).toBeInTheDocument();
    expect(screen.queryByText('PET CT')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'All 3' }));
    await user.type(screen.getByRole('searchbox', { name: 'Search by exam or facility' }), 'allen');
    expect(screen.getByText('1 change')).toBeInTheDocument();
  });

  it('marks removed and added wording with words, not colour alone', async () => {
    const text = (w) => `Call the ${w} desk before scheduling. ${'Bring the order and a photo ID to the visit. '.repeat(2)}`;
    mocks.records = [{ id: 'x', coll: 'reviews', docId: 'CT HEAD_SCH', label: 'CT HEAD_SCH', action: 'update', before: { comment: text('old') }, after: { comment: text('new') } }];
    show(<HistoryPage />);
    await userEvent.click(screen.getByRole('button', { expanded: false }));
    expect(document.querySelector('del')).toHaveTextContent('Removed: old');
    expect(document.querySelector('ins')).toHaveTextContent('Added: new');
  });

  it('draws a long list a part at a time', async () => {
    mocks.records = Array.from({ length: 60 }, (_, i) => ({ ...mocks.records[0], id: `r${i}` }));
    show(<HistoryPage />);
    expect(screen.getAllByRole('button', { expanded: false })).toHaveLength(50);
    await userEvent.click(screen.getByRole('button', { name: 'Show more (10 left)' }));
    expect(screen.getAllByRole('button', { expanded: false })).toHaveLength(60);
  });

  it('offers nothing to put back when a save changed nothing', async () => {
    mocks.records = [{ ...mocks.records[0], before: { Procedure: 'SAME' }, after: { Procedure: 'SAME' } }];
    show(<HistoryPage />);
    await userEvent.click(screen.getByRole('button', { expanded: false }));
    expect(screen.getByText('Saved with no change to the wording')).toBeInTheDocument();
    expect(screen.getByText(/nothing to put back/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Put back the earlier version' })).toBeNull();
  });

  it('names cards plainly in an uploaded file and leaves comments as typed', async () => {
    mocks.records = [{
      id: 'up', coll: 'procedures', docId: 'x', label: 'Batch JSON upload (2 procedures)', action: 'bulk', before: null,
      after: { proceduresUploaded: 2, reviewsCleared: 2, clearedComments: [{ procedure: 'CT SINUSES_SCH', comment: 'see CT HEAD_SCH' }, { procedure: 'CT HEAD_CR', comment: 'ok' }] },
    }];
    show(<HistoryPage />);
    await userEvent.click(screen.getByRole('button', { expanded: false }));
    const panel = document.getElementById('hist-up');
    expect(panel).toHaveTextContent('The scheduling card for CT SINUSES: see CT HEAD_SCH');
    expect(panel).toHaveTextContent('The clinical review card for CT HEAD: ok');
  });

  it('moves the focus to the exam heading on arrival, and to the page heading on the way back', () => {
    const { rerender } = render(<HistoryPage procedureBase="CT HEAD" />);
    expect(screen.getByRole('heading', { name: 'History for CT HEAD' })).toHaveFocus();
    rerender(<HistoryPage />);
    expect(screen.getByRole('heading', { name: 'History' })).toHaveFocus();
  });

  it('offers to try again when it cannot load', async () => {
    mocks.listenError = new Error('permission-denied');
    show(<HistoryPage />);
    expect(screen.getByRole('alert')).toHaveTextContent('History could not be loaded');
    mocks.listenError = null;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText(LONG)).toBeInTheDocument();
  });
});

describe('Facilities', () => {
  const links = { THAL: { sch: 'https://a.example/', cr: '' }, THSW: { sch: '', cr: 'https://b.example/' } };

  it('labels the add field and each link box with the facility name', () => {
    show(<EntityLinksPage entityLinks={links} />);
    expect(screen.getByLabelText('Facility code')).toBeInTheDocument();
    expect(screen.getByLabelText('Alliance (THAL) Scheduling page')).toHaveValue('https://a.example/');
    expect(screen.getByLabelText('Southwest (THSW) Clinical review page')).toHaveValue('https://b.example/');
    expect(screen.getByRole('link', { name: 'Open the Alliance (THAL) scheduling page in a new tab' })).toHaveAttribute('href', 'https://a.example/');
  });

  it('ties the add error to the field', async () => {
    show(<EntityLinksPage entityLinks={links} />);
    await userEvent.type(screen.getByLabelText('Facility code'), 'thal{Enter}');
    expect(screen.getByRole('alert')).toHaveTextContent('THAL is already on the list');
    expect(screen.getByLabelText('Facility code')).toHaveAccessibleDescription('THAL is already on the list.');
    expect(mocks.auditedSet).not.toHaveBeenCalled();
  });

  it('shows no made-up list, and adds nothing, before the real one has loaded', () => {
    show(<EntityLinksPage entityLinks={{}} linksLoaded={false} />);
    expect(screen.getByText(/facility list has not loaded yet/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Save / })).toBeNull();
    expect(screen.getByLabelText('Facility code')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Rebuild every card' })).toBeDisabled();
    expect(screen.getByText(/off until the facility list has loaded/)).toBeInTheDocument();
  });

  it('marks a changed row, tells the page around it, and saves all changes', async () => {
    const onUnsavedChange = vi.fn();
    show(<EntityLinksPage entityLinks={links} onUnsavedChange={onUnsavedChange} />);
    expect(screen.queryByText('Unsaved')).toBeNull();
    await userEvent.type(screen.getByLabelText('Alliance (THAL) Clinical review page'), 'https://c.example');
    expect(screen.getByText('Unsaved')).toBeInTheDocument();
    expect(onUnsavedChange).toHaveBeenLastCalledWith(true);
    const leave = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(leave);
    expect(leave.defaultPrevented).toBe(true);
    await userEvent.type(screen.getByLabelText('Southwest (THSW) Scheduling page'), 'nope');
    expect(screen.getByText('2 facilities with unsaved changes, 1 with an address to fix')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save all changes' }));
    expect(mocks.auditedSet.mock.calls).toEqual([['entityLinks', 'THAL', { sch: 'https://a.example/', cr: 'https://c.example' }, { label: 'THAL' }]]);
  });

  it('keeps the edit and says why when a save fails', async () => {
    mocks.auditedSet.mockRejectedValue(Object.assign(new Error('raw'), { code: 'permission-denied' }));
    show(<EntityLinksPage entityLinks={links} />);
    const box = screen.getByLabelText('Alliance (THAL) Clinical review page');
    await userEvent.type(box, 'https://c.example');
    await userEvent.click(screen.getByRole('button', { name: 'Save Alliance (THAL)' }));
    expect(await screen.findByText(/^Not saved\. The site was not allowed/)).toBeInTheDocument();
    expect(box).toHaveValue('https://c.example');
    expect(screen.getByText('Unsaved')).toBeInTheDocument();
  });

  it('asks before removing a facility', async () => {
    show(<EntityLinksPage entityLinks={links} />);
    await userEvent.click(screen.getByRole('button', { name: 'Remove Southwest (THSW)' }));
    await userEvent.click(within(await dialog()).getByRole('button', { name: 'Cancel' }));
    expect(mocks.auditedDelete).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Remove Southwest (THSW)' }));
    expect(await dialog()).toHaveTextContent('Exam cards keep showing it until they are rebuilt');
    await userEvent.click(within(await dialog()).getByRole('button', { name: 'Remove Southwest (THSW)' }));
    expect(mocks.auditedDelete).toHaveBeenCalledWith('entityLinks', 'THSW', { label: 'THSW' });
  });
});

describe('Rebuild every card', () => {
  const links = { THA: { sch: 'https://a.example/', cr: '' }, THB: { sch: '', cr: '' } };
  const html = (name, extra = {}, entityLinks = null) => buildCardHTML({
    procedureName: name, modality: 'CT', orderOptions: [], sharedEntityNotes: [], stat: ['s'], asap: ['a'], specialNeeds: ['n'],
    entityMatrix: [{ entity: 'THA', performs: 'NO', notes: 'x' }], ...extra,
  }, entityLinks);
  const card = (Procedure, h) => ({ Procedure, Scheduling_x0020_Instructions: h });
  const start = () => userEvent.click(screen.getByRole('button', { name: 'Rebuild every card' }));

  it('asks with the count, writes only the changed cards, logs each one, and sums up', async () => {
    const before = html('CT ONE');
    mocks.cards = [card('CT ONE_SCH', before), card('CT TWO_SCH', html('CT TWO', { outOfScope: true })), card('CT THREE_SCH', html('CT THREE', {}, links)), card('CT FOUR_SCH', '')];
    show(<EntityLinksPage entityLinks={links} />);
    await start();
    const box = await dialog();
    expect(box).toHaveTextContent('1 card will change. The other 3 stay as they are.');
    expect(mocks.setDoc).not.toHaveBeenCalled();
    await userEvent.click(within(box).getByRole('button', { name: 'Rebuild 1 card' }));
    expect(await screen.findByText('Finished.')).toBeInTheDocument();
    expect(mocks.setDoc).toHaveBeenCalledTimes(1);
    const [id, patch, options] = mocks.setDoc.mock.calls[0];
    expect([id, options]).toEqual(['CT ONE_SCH', { merge: true }]);
    expect(patch).toEqual({ Scheduling_x0020_Instructions: html('CT ONE', {}, links) });
    expect(mocks.logEvent).toHaveBeenCalledWith({ coll: 'procedures', docId: 'CT ONE_SCH', label: 'CT ONE_SCH', action: 'update', before: { Scheduling_x0020_Instructions: before }, after: patch });
    expect(mocks.logBulk).toHaveBeenCalledWith('procedures', 'Regenerate all cards', { updated: 1, skipped: 3, total: 4 });
    expect(screen.getByText('1 card marked out of scope, left alone')).toBeInTheDocument();
  });

  it('leaves cards with no facility table exactly as stored, and names them in the question and the summary', async () => {
    mocks.cards = [card('CT OLD_SCH', '<div>CT OLD</div><p>Call the desk.</p>'), card('CT ONE_SCH', html('CT ONE'))];
    show(<EntityLinksPage entityLinks={links} />);
    await start();
    const box = await dialog();
    const note = '1 card has no facility table and is left as it is: CT OLD, scheduling. Open it and set its facility answers.';
    expect(box).toHaveTextContent('1 card will change. The other one stays as it is.');
    expect(box).toHaveTextContent(note);
    await userEvent.click(within(box).getByRole('button', { name: 'Rebuild 1 card' }));
    expect(await screen.findByText(note)).toBeInTheDocument();
    expect(mocks.setDoc.mock.calls.map((c) => c[0])).toEqual(['CT ONE_SCH']);
    expect(mocks.logEvent.mock.calls.map((c) => c[0].docId)).toEqual(['CT ONE_SCH']);
    expect(mocks.logBulk).toHaveBeenCalledWith('procedures', 'Regenerate all cards', { updated: 1, skipped: 1, total: 2 });
  });

  it('has nothing to ask when only cards with no facility table are left, and still names them', async () => {
    mocks.cards = ['A', 'B', 'C', 'D', 'E', 'F'].map((n) => card(`CT ${n}_SCH`, `<div>CT ${n}</div>`));
    show(<EntityLinksPage entityLinks={links} />);
    await start();
    expect(await screen.findByText(/^6 cards have no facility table and are left as they are: .*CT E, scheduling; and 1 more\. Open each one/)).toBeInTheDocument();
    expect(screen.getByText('CT F, scheduling')).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(mocks.setDoc).not.toHaveBeenCalled();
  });

  it('keeps an empty STAT, ASAP or Special needs box empty', async () => {
    const some = { stat: [], specialNeeds: [] };
    mocks.cards = [card('CT SAME_SCH', html('CT SAME', some, links))];
    const { unmount } = show(<EntityLinksPage entityLinks={links} />);
    await start();
    expect(await screen.findByText('1 card already up to date')).toBeInTheDocument();
    expect(mocks.setDoc).not.toHaveBeenCalled();
    unmount();

    mocks.cards = [card('CT NEW_SCH', html('CT NEW', some))];
    show(<EntityLinksPage entityLinks={links} />);
    await start();
    await userEvent.click(within(await dialog()).getByRole('button', { name: 'Rebuild 1 card' }));
    expect(await screen.findByText('Finished.')).toBeInTheDocument();
    expect(mocks.setDoc.mock.calls[0][1]).toEqual({ Scheduling_x0020_Instructions: html('CT NEW', some, links) });
  });

  it('clears the problem message of an earlier rebuild when a new one starts', async () => {
    mocks.cards = [card('CT ONE_SCH', html('CT ONE'))];
    mocks.setDoc.mockRejectedValueOnce(new Error('no'));
    show(<EntityLinksPage entityLinks={links} />);
    await start();
    await userEvent.click(within(await dialog()).getByRole('button', { name: 'Rebuild 1 card' }));
    expect(await screen.findByText(/^Rebuild finished with problems/)).toBeInTheDocument();
    await start();
    await userEvent.click(within(await dialog()).getByRole('button', { name: 'Rebuild 1 card' }));
    expect(await screen.findByText('Rebuild finished: 1 card changed.')).toBeInTheDocument();
    expect(screen.queryByText(/^Rebuild finished with problems/)).toBeNull();
  });

  it('leaves a clinical review card in the older form alone and does not call it empty', async () => {
    mocks.cards = [card('CT ONE_CR', html('CT ONE'))];
    show(<EntityLinksPage entityLinks={links} />);
    await start();
    expect(await screen.findByText('1 card left alone because the text is saved in an older form')).toBeInTheDocument();
    expect(mocks.setDoc).not.toHaveBeenCalled();
  });

  it('writes nothing when cancelled', async () => {
    mocks.cards = [card('CT ONE_SCH', html('CT ONE'))];
    show(<EntityLinksPage entityLinks={links} />);
    await start();
    await userEvent.click(within(await dialog()).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Rebuild every card' })).toHaveFocus());
    expect(mocks.setDoc).not.toHaveBeenCalled();
    expect(mocks.logBulk).not.toHaveBeenCalled();
  });

  it('shows progress with numbers, and names a card that failed', async () => {
    mocks.cards = [card('CT ONE_SCH', html('CT ONE')), card('CT TWO_SCH', html('CT TWO'))];
    let release;
    mocks.setDoc.mockImplementationOnce(() => new Promise((_ok, fail) => { release = () => fail(Object.assign(new Error('raw'), { code: 'unavailable' })); }));
    show(<EntityLinksPage entityLinks={links} />);
    await start();
    await userEvent.click(within(await dialog()).getByRole('button', { name: 'Rebuild 2 cards' }));
    expect(await screen.findByRole('progressbar', { name: '0 of 2 cards checked, 0 changed' })).toBeInTheDocument();
    await waitFor(() => expect(release).toBeTypeOf('function'));
    await act(async () => release());
    expect(await screen.findByText('Finished, with problems.')).toBeInTheDocument();
    expect(screen.getByText(/CT ONE, scheduling: The site could not reach/)).toBeInTheDocument();
    expect(mocks.logEvent).toHaveBeenCalledTimes(1);
  });

  it('stops after several failed saves in a row', async () => {
    mocks.cards = Array.from({ length: 9 }, (_, i) => card(`CT ${i}_SCH`, html(`CT ${i}`)));
    mocks.setDoc.mockRejectedValue(new Error('no'));
    show(<EntityLinksPage entityLinks={links} />);
    await start();
    await userEvent.click(within(await dialog()).getByRole('button', { name: 'Rebuild 9 cards' }));
    expect(await screen.findByText(`Stopped after ${MAX_FAILURES_IN_A_ROW} of 9 cards.`)).toBeInTheDocument();
    expect(mocks.setDoc).toHaveBeenCalledTimes(MAX_FAILURES_IN_A_ROW);
  });
});

describe('Out of scope list', () => {
  const oos = { 'CT BIOPSY': { name: 'CT BIOPSY', modalityId: 1 }, 'PET CT': { name: 'PET CT', modalityId: 7 } };

  it('labels the add fields and each row', () => {
    show(<OutOfScopePage oosProcedures={oos} />);
    expect(screen.getByLabelText('Exam name')).toBeInTheDocument();
    expect(screen.getByLabelText('Exam type')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Exam type for CT BIOPSY' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove CT BIOPSY' })).toBeInTheDocument();
  });

  it('says while typing that an exam is already on the list, and refuses it', async () => {
    show(<OutOfScopePage oosProcedures={oos} />);
    await userEvent.type(screen.getByLabelText('Exam name'), 'pet ct');
    expect(screen.getByText(/Already on the list/)).toHaveTextContent('PET CT, NM');
    await userEvent.keyboard('{Enter}');
    expect(screen.getByRole('alert')).toHaveTextContent('PET CT is already on the list.');
    expect(mocks.auditedSet).not.toHaveBeenCalled();
  });

  it('refuses a card ending and adds a clean name in capitals', async () => {
    show(<OutOfScopePage oosProcedures={oos} />);
    const box = screen.getByLabelText('Exam name');
    await userEvent.type(box, 'myelogram_sch{Enter}');
    expect(screen.getByRole('alert')).toHaveTextContent('Leave off the _SCH or _CR ending');
    await userEvent.clear(box);
    await userEvent.type(box, 'us a/b');
    await userEvent.selectOptions(screen.getByLabelText('Exam type'), 'IR');
    await userEvent.click(screen.getByRole('button', { name: 'Add exam' }));
    expect(mocks.auditedSet).toHaveBeenCalledWith('oosProcedures', 'US A-B', { name: 'US A/B', modalityId: 8 }, { label: 'US A/B' });
  });

  it('adds a pasted list after a preview, skipping duplicates', async () => {
    show(<OutOfScopePage oosProcedures={oos} />);
    await userEvent.click(screen.getByRole('button', { name: 'Paste a list' }));
    await userEvent.click(screen.getByLabelText('Exam names, one on each line'));
    await userEvent.paste('Myelogram\r\npet ct\n\nmyelogram\nParacentesis\n');
    expect(screen.getByText('2 exams will be added, 2 skipped.')).toBeInTheDocument();
    expect(screen.getByText('Already on the list.')).toBeInTheDocument();
    expect(screen.getByText('In your list more than once.')).toBeInTheDocument();
    expect(mocks.auditedSet).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Add 2 exams' }));
    expect(mocks.auditedSet.mock.calls.map((c) => c[1])).toEqual(['MYELOGRAM', 'PARACENTESIS']);
    expect(await screen.findByText('Added 2 exams to the out of scope list.')).toBeInTheDocument();
  });

  it('removes at once and Undo writes the same record back', async () => {
    show(<OutOfScopePage oosProcedures={oos} />);
    await userEvent.click(screen.getByRole('button', { name: 'Remove PET CT' }));
    expect(mocks.auditedDelete).toHaveBeenCalledWith('oosProcedures', 'PET CT', { label: 'PET CT' });
    await userEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    expect(mocks.auditedSet).toHaveBeenCalledWith('oosProcedures', 'PET CT', { name: 'PET CT', modalityId: 7 }, { label: 'PET CT' });
  });

  it('saves an exam type when picked, and says so, or says why not', async () => {
    show(<OutOfScopePage oosProcedures={oos} />);
    const select = screen.getByRole('combobox', { name: 'Exam type for PET CT' });
    await userEvent.selectOptions(select, 'MRI');
    expect(mocks.auditedSet).toHaveBeenCalledWith('oosProcedures', 'PET CT', { modalityId: 2 }, { label: 'PET CT' });
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    mocks.auditedSet.mockRejectedValue(new Error('No connection.'));
    await userEvent.selectOptions(select, 'IR');
    expect(await screen.findByRole('alert')).toHaveTextContent('The exam type was not changed. No connection.');
    expect(select).toHaveValue('7');
  });

  it('finds and groups the list', async () => {
    show(<OutOfScopePage oosProcedures={oos} />);
    await userEvent.type(screen.getByLabelText('Find in this list'), 'biop');
    expect(screen.getByText('1 of 2 exams')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove PET CT' })).toBeNull();
    await userEvent.clear(screen.getByLabelText('Find in this list'));
    await userEvent.selectOptions(screen.getByLabelText('Show'), 'Grouped by exam type');
    expect(screen.getAllByRole('heading', { level: 4 }).map((h) => h.textContent)).toEqual(['CT (1)', 'NM (1)']);
  });

  it('offers no adding while the list is loading or failed', () => {
    const { rerender } = render(<OutOfScopePage oosProcedures={{}} status="loading" />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading the list');
    expect(screen.queryByLabelText('Exam name')).toBeNull();
    rerender(<OutOfScopePage oosProcedures={{}} status="error" />);
    expect(screen.getByRole('alert')).toHaveTextContent('could not be loaded');
    expect(screen.queryByLabelText('Exam name')).toBeNull();
  });

  it('drops the downloaded message once the list changes', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const { rerender } = render(<OutOfScopePage oosProcedures={oos} />);
    await userEvent.click(screen.getByRole('button', { name: 'Download the out of scope card' }));
    expect(screen.getByText(/^Downloaded Update_OOS/)).toBeInTheDocument();
    rerender(<OutOfScopePage oosProcedures={{ ...oos }} />);
    expect(screen.getByText(/^Downloaded Update_OOS/)).toBeInTheDocument();
    rerender(<OutOfScopePage oosProcedures={{ 'PET CT': oos['PET CT'] }} />);
    expect(screen.queryByText(/^Downloaded/)).toBeNull();
  });

  it('the SharePoint file keeps its shape', () => {
    const items = oosCardItems(oos);
    expect(items.map((i) => i.Procedure)).toEqual(['OUT_OF_SCOPE_PROCEDURES_SCH', 'OUT_OF_SCOPE_PROCEDURES_CR']);
    expect(Object.keys(items[0])).toEqual(['Entity0Id', 'ModalityId', 'Scheduling_x0020_Instructions', 'Clinical_x0020_Review_x0020_Notes', 'Procedure']);
    expect(items[0]).toMatchObject({ Entity0Id: 24, ModalityId: 1, Clinical_x0020_Review_x0020_Notes: '' });
    expect(items[1].Scheduling_x0020_Instructions).toBe(items[0].Scheduling_x0020_Instructions);
  });
});
