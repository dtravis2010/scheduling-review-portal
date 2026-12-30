// @vitest-environment jsdom
// The Edit / Review card with its writes mocked: the row, the menu, no-op saves,
// what each save asks and writes, comment safety, Review done and Delete.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('./firebase', () => ({ db: {} }));
const described = vi.hoisted(() => ({ changes: [] }));
// Only the list of named changes is stubbed; the editor itself uses the rest
// of the module (its "Changed" markers) for real.
vi.mock('./editor/changes', async (original) => ({
  ...(await original()),
  describeEditorChanges: () => described.changes,
}));

const { ProcedureCard } = await import('./review/ProcedureCard.jsx');
const { default: FeedbackHost } = await import('./ui/FeedbackHost.jsx');
const { resetFeedback } = await import('./ui/feedback');
const { cardSummary } = await import('./review/card/cardSummary');
const { buildCardHTML, buildCRCardHTML } = await import('./cardBuilder');

const matrix = (performs, codes = ['THA', 'THB']) => codes.map((entity) => ({ entity, performs: performs[entity] || 'YES', notes: '' }));
const sch = (extra = {}) => buildCardHTML({ procedureName: 'CT HEAD', modality: 'CT', entityMatrix: matrix({}), orderOptions: [], sharedEntityNotes: [], stat: [], asap: [], specialNeeds: [], ...extra });
const cr = (extra = {}) => buildCRCardHTML({ procedureName: 'CT HEAD', modality: 'CT', entityMatrix: matrix({}), epicOrderables: [], tipSheets: [], standardCRNotes: '', ...extra });

const groupOf = (schHtml = sch(), crHtml = cr()) => ({
  baseName: 'CT HEAD', Entity0Id: 24, ModalityId: 1,
  schItem: { Procedure: 'CT HEAD_SCH', Scheduling_x0020_Instructions: schHtml },
  crItem: crHtml && { Procedure: 'CT HEAD_CR', Clinical_x0020_Review_x0020_Notes: crHtml },
});

const setup = (props = {}, { host = false } = {}) => {
  const handlers = {
    onUpdateReview: vi.fn().mockResolvedValue(),
    onSaveProcedureContent: vi.fn().mockResolvedValue(),
    onDeleteProcedure: vi.fn().mockResolvedValue(),
    onApprove: vi.fn().mockResolvedValue(),
    onViewHistory: vi.fn(),
  };
  const all = { group: groupOf(), page: 'SCH', reviewData: { comment: '', isFinished: false }, entityLinks: {}, tipSheetsBank: [], ...handlers, ...props };
  const draw = (p) => <>{host && <FeedbackHost />}<ProcedureCard {...p} /></>;
  const utils = render(draw(all));
  return { ...all, update: (next) => utils.rerender(draw({ ...all, ...next })) };
};

const click = (role, name) => userEvent.click(screen.getByRole(role, { name }));
const edit = () => click('button', 'Edit the scheduling card for CT HEAD');
const toggle = () => screen.getByRole('button', { name: 'CT HEAD' });
const openMenu = () => click('button', 'More actions for CT HEAD');
const NOT_OFFERED = /: (No, does not perform|Not offered)/;
const setNotOffered = (i = 0) => userEvent.click(screen.getAllByRole('radio', { name: NOT_OFFERED })[i]);
const typeNote = (text) => userEvent.type(screen.getByRole('textbox', { name: /THA notes|Note for .*THA\b/ }), text);
const commentBox = () => screen.getByLabelText('Review comment on the scheduling card for CT HEAD');
const asked = () => window.confirm.mock.calls.at(-1)?.[0];

beforeEach(() => {
  described.changes = [];
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => { cleanup(); resetFeedback(); vi.restoreAllMocks(); });

describe('the row', () => {
  test('starts closed, without drawing the card; opens and closes', async () => {
    setup();
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
    expect(document.querySelector('.xc-stored')).toBeNull();
    await userEvent.click(toggle());
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
    expect(document.querySelector('.xc-stored')).not.toBeNull();
    await userEvent.click(toggle());
    expect(document.querySelector('.xc-stored')).toBeNull();
  });

  test('says the status in words and never shows the entity number', () => {
    setup({ reviewData: { comment: 'x', isFinished: true }, contentHash: 'h1', mismatches: [{ entity: 'THB', sch: 'YES', cr: 'NO' }] });
    for (const chip of ['CT and nuclear medicine', 'Has a comment', 'Not sent yet', 'Scheduling and Clinical review disagree']) {
      expect(screen.getByText(chip)).toBeInTheDocument();
    }
    expect(screen.getByRole('checkbox', { name: 'Review done' })).toBeChecked();
    expect(screen.queryByText(/Entity 24/)).toBeNull();
  });

  test('an open card lists what the two cards disagree about', () => {
    setup({ expanded: true, mismatches: [{ entity: 'THA', sch: 'YES', cr: 'NO' }] });
    expect(screen.getByText('Allen (THA): Scheduling says Offered, Clinical review says Not offered')).toBeInTheDocument();
  });

  test('`expanded` opens and closes the card, but never over unsaved work', async () => {
    const { update } = setup({ expanded: false });
    update({ expanded: true });
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
    update({ expanded: false });
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');

    update({ expanded: true });
    await userEvent.type(commentBox(), 'draft');
    update({ expanded: false });
    await userEvent.click(toggle());
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
    expect(commentBox()).toHaveValue('draft');
  });

  test('`startInEdit` opens the editor on first mount only', async () => {
    const { update } = setup({ startInEdit: true });
    await click('button', 'Close editor');
    update({ startInEdit: true, contentHash: 'x' });
    expect(screen.queryByRole('button', { name: 'Close editor' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Edit the scheduling card for CT HEAD' })).toHaveFocus();
  });
});

describe('summary line', () => {
  const codes = ['THA', 'THAL', 'THAZ', 'THK', 'THB', 'THC', 'THD'];
  const line = (performs) => cardSummary(sch({ entityMatrix: matrix(performs, codes) }), 'SCH');
  const allBut = (...yes) => Object.fromEntries(codes.filter((c) => !yes.includes(c)).map((c) => [c, 'NO']));
  test.each([
    [{}, 'Offered at all 7 facilities'],
    [{ THAZ: 'NO', THK: 'NO' }, 'Offered at 5 of 7 facilities. Not at Azle, Kaufman'],
    [{ THAZ: 'NO', THB: 'OOS' }, 'Offered at 5 of 7 facilities. Not at Azle. Out of scope at THB'],
    [allBut('THA'), 'Offered at 1 of 7 facilities. Only at Allen'],
    [allBut(), 'Not offered at any of 7 facilities'],
  ])('%o', (performs, expected) => expect(line(performs)).toBe(expected));

  test('out of scope, empty, and a card without a facility table', () => {
    expect(cardSummary(cr({ outOfScope: true, outOfScopeReason: '' }), 'CR')).toBe('Out of scope for every facility');
    expect(cardSummary('', 'SCH')).toBe('This card is empty');
    expect(cardSummary('<div>Call the entity that performs it</div>', 'SCH')).toBe('No facility list on this card. Open it to see where it is offered');
  });
});

describe('More menu', () => {
  test('works by keyboard; delete is last', async () => {
    const { onViewHistory } = setup({ contentHash: 'h1' });
    screen.getByRole('button', { name: 'More actions for CT HEAD' }).focus();
    await userEvent.keyboard('{ArrowDown}');
    const items = screen.getAllByRole('menuitem');
    expect(items.map((i) => i.textContent)).toEqual(['History for this exam', 'Approve to send to SharePoint', 'Delete this card']);
    expect(items[0]).toHaveFocus();
    await userEvent.keyboard('{ArrowUp}');
    expect(items[2]).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.getByRole('button', { name: 'More actions for CT HEAD' })).toHaveFocus();
    await userEvent.keyboard('{Enter}{Enter}');
    expect(onViewHistory).toHaveBeenCalledWith('CT HEAD');
  });

  test('approve asks who, shows the card, and records the name with the content approved', async () => {
    const { onApprove } = setup({ page: 'CR', contentHash: 'h2', publishState: { publishedHash: 'h1' } });
    await openMenu();
    await click('menuitem', 'Approve to send to SharePoint');
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
    expect([...document.querySelectorAll('datalist option')].map((o) => o.value)).toEqual(['Priscilla Adjamine', 'Jenna Walters-Child']);
    await userEvent.type(screen.getByLabelText('Approver’s name'), 'Jenna Walters-Child');
    await click('button', 'Approve');
    expect(onApprove).toHaveBeenCalledWith('CT HEAD_CR', 'Jenna Walters-Child', 'h2');
    await waitFor(() => expect(screen.queryByLabelText('Approver’s name')).toBeNull());
  });

  test('a failed approval stays in the form', async () => {
    const { onApprove } = setup({ contentHash: 'h2' });
    onApprove.mockRejectedValueOnce({ code: 'unavailable' });
    await openMenu();
    await click('menuitem', 'Approve to send to SharePoint');
    await userEvent.type(screen.getByLabelText('Approver’s name'), 'A{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('The approval was not saved. No connection');
  });

  test('an approved card offers Remove approval instead, when the page supports it', async () => {
    const onRemoveApproval = vi.fn().mockResolvedValue();
    setup({ contentHash: 'h2', publishState: { approvedHash: 'h2', approvedBy: 'E' }, onRemoveApproval });
    await openMenu();
    expect(screen.queryByRole('menuitem', { name: /Approve/ })).toBeNull();
    await click('menuitem', 'Remove approval');
    expect(onRemoveApproval).toHaveBeenCalledWith('CT HEAD_SCH');
  });

  test('is not offered while editing', async () => {
    setup();
    await edit();
    expect(screen.queryByRole('button', { name: 'More actions for CT HEAD' })).toBeNull();
  });
});

describe('card editor', () => {
  test('opening and closing with no changes writes and asks nothing', async () => {
    const { onSaveProcedureContent } = setup();
    await edit();
    expect(screen.getByRole('button', { name: 'Save and close' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(screen.getByText('No changes yet')).toBeInTheDocument();
    await click('button', 'Close editor');
    expect(screen.queryByRole('button', { name: 'Save and close' })).toBeNull();
    expect(onSaveProcedureContent).not.toHaveBeenCalled();
    expect(window.confirm).not.toHaveBeenCalled();
  });

  test('a plain edit saves this card only and asks nothing', async () => {
    const { onSaveProcedureContent } = setup();
    await edit();
    await typeNote('call');
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
    await click('button', 'Save');
    expect(await screen.findByText('All changes saved')).toBeInTheDocument();
    expect(window.confirm).not.toHaveBeenCalled();
    expect(onSaveProcedureContent.mock.calls.map((c) => c[0])).toEqual(['CT HEAD_SCH']);
    expect(screen.getByRole('button', { name: 'Close editor' })).toBeEnabled();
  });

  test('the bar counts the changes the editor can name', async () => {
    described.changes = [{ label: 'a', before: '', after: '1' }, { label: 'b', before: '', after: '2' }];
    setup();
    await edit();
    await typeNote('x');
    expect(screen.getByText('2 unsaved changes')).toBeInTheDocument();
  });

  test('Ctrl+S and Cmd+S save from inside the editor', async () => {
    const { onSaveProcedureContent } = setup();
    await edit();
    await typeNote('a');
    await userEvent.keyboard('{Control>}s{/Control}');
    await waitFor(() => expect(onSaveProcedureContent).toHaveBeenCalledTimes(1));
    await screen.findByText('All changes saved');
  });

  test('a changed answer that reaches an approved matching card asks first, then saves both', async () => {
    described.changes = [{ label: 'Allen (THA)', before: 'Offered', after: 'Not offered' }];
    const { onSaveProcedureContent } = setup({
      siblingHash: 'c1', siblingPublishState: { publishedHash: 'c0', approvedHash: 'c1', approvedBy: 'Priscilla Adjamine' },
    });
    await edit();
    await setNotOffered();
    await click('button', 'Save and close');
    await waitFor(() => expect(onSaveProcedureContent).toHaveBeenCalledTimes(2));
    expect(window.confirm).toHaveBeenCalledTimes(1);
    expect(asked()).toContain('copied to the clinical review card for Allen (THA)');
    expect(asked()).toContain('approved to send by Priscilla Adjamine. That approval will no longer apply');
    expect(asked()).toContain('Allen (THA), from Offered to Not offered');
    expect(onSaveProcedureContent.mock.calls.map((c) => c[0])).toEqual(['CT HEAD_SCH', 'CT HEAD_CR']);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save and close' })).toBeNull());
  });

  test('declining the question writes nothing and keeps the edit', async () => {
    window.confirm.mockReturnValue(false);
    const { onSaveProcedureContent } = setup({
      contentHash: 'h1', publishState: { publishedHash: 'h0', approvedHash: 'h1', approvedBy: 'Elizabeth Flores' },
    });
    await edit();
    expect(screen.getByText(/Saving any change ends this approval/)).toBeInTheDocument();
    await setNotOffered(1);
    await click('button', 'Save');
    expect(asked()).toContain('approved to send by Elizabeth Flores');
    expect(onSaveProcedureContent).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });

  test('says when someone else saved the card since the editor opened', async () => {
    const { update, onSaveProcedureContent } = setup();
    await edit();
    await typeNote('mine');
    update({ group: groupOf(sch({ stat: ['theirs'] })) });
    window.confirm.mockReturnValue(false);
    await click('button', 'Save');
    expect(asked()).toContain('Someone else saved this card while you were editing');
    expect(onSaveProcedureContent).not.toHaveBeenCalled();
  });

  test('out of scope: asks, marks both cards out of scope and Review done', async () => {
    const { onSaveProcedureContent, onUpdateReview } = setup();
    await edit();
    const box = screen.getAllByRole('checkbox').find((c) => /out of scope/i.test(c.closest('label')?.textContent || ''));
    await userEvent.click(box);
    await click('button', 'Save');
    await waitFor(() => expect(onUpdateReview).toHaveBeenCalledTimes(2));
    expect(asked()).toContain('The clinical review card also becomes out of scope');
    expect(asked()).toContain('Both cards will be marked Review done');
    expect(onSaveProcedureContent.mock.calls.map((c) => cardSummary(c[2], 'CR'))).toEqual(Array(2).fill('Out of scope for every facility'));
  });

  test('when the matching card fails, says this card saved and the other did not', async () => {
    const { onSaveProcedureContent } = setup();
    onSaveProcedureContent.mockResolvedValueOnce().mockRejectedValueOnce(Object.assign(new Error('offline'), { code: 'unavailable' }));
    await edit();
    await setNotOffered();
    await click('button', 'Save and close');
    expect(await screen.findByRole('alert')).toHaveTextContent(/Saved this card, but couldn't update the clinical review card.*Allen \(THA\)/);
    // Still in the editor, Save still available for a retry.
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });

  test('text typed while a save is on its way keeps the editor open', async () => {
    let finish;
    const { onSaveProcedureContent } = setup();
    onSaveProcedureContent.mockReturnValueOnce(new Promise((r) => { finish = r; }));
    await edit();
    await typeNote('a');
    await click('button', 'Save and close');
    expect(await screen.findByText('Saving…')).toBeInTheDocument();
    await typeNote('b');
    await act(async () => finish());
    expect(screen.getByRole('button', { name: 'Discard changes' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });

  test('discarding asks; keeping keeps the edit', async () => {
    setup();
    await edit();
    await typeNote('x');
    window.confirm.mockReturnValue(false);
    await click('button', 'Discard changes');
    expect(asked()).toContain('Discard your changes to the scheduling card for CT HEAD?');
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
    window.confirm.mockReturnValue(true);
    await click('button', 'Discard changes');
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  });
});

describe('with the site dialog', () => {
  test('a second consequence that appears while the question is open is asked about too', async () => {
    const { update, onSaveProcedureContent } = setup({}, { host: true });
    await edit();
    await setNotOffered();
    await click('button', 'Save');
    const first = await screen.findByRole('alertdialog', { name: 'Save the scheduling card for CT HEAD?' });
    expect(first).not.toHaveTextContent('Someone else saved');
    update({ group: groupOf(sch({ stat: ['theirs'] })) });
    await click('button', 'Save both cards');
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('Someone else saved this card');
    expect(onSaveProcedureContent).not.toHaveBeenCalled();
    await click('button', 'Replace their version');
    await waitFor(() => expect(onSaveProcedureContent).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(/Saved the scheduling card for CT HEAD\.\s+Also updated on the clinical review card: Allen \(THA\)/)).toBeInTheDocument();
  });

  test('Review done and a discarded comment can both be undone', async () => {
    const { onUpdateReview } = setup({ expanded: true }, { host: true });
    await click('checkbox', 'Review done');
    await click('button', 'Undo');
    expect(onUpdateReview).toHaveBeenLastCalledWith('CT HEAD_SCH', { isFinished: false }, 'CT HEAD_SCH');
    await userEvent.type(commentBox(), 'half');
    await click('button', 'Discard comment changes');
    expect(commentBox()).toHaveValue('');
    await userEvent.click(within(screen.getByText('Your unsaved comment was discarded.').parentElement).getByRole('button', { name: 'Undo' }));
    expect(commentBox()).toHaveValue('half');
  });
});

describe('comments and Review done', () => {
  test("someone else's comment doesn't replace unsaved typing", async () => {
    const { update } = setup({ expanded: true, reviewData: { comment: 'old', isFinished: false } });
    expect(commentBox()).toHaveValue('old');
    await userEvent.type(commentBox(), ' mine');
    update({ reviewData: { comment: 'theirs', isFinished: false } });
    expect(commentBox()).toHaveValue('old mine');
    expect(screen.getByText(/Someone else saved a different comment/)).toBeInTheDocument();
    await click('button', 'Use their version');
    expect(commentBox()).toHaveValue('theirs');
  });

  test('a remote comment is adopted when nothing is being typed', () => {
    const { update } = setup({ expanded: true, reviewData: { comment: 'old', isFinished: false } });
    update({ reviewData: { comment: 'new', isFinished: false } });
    expect(commentBox()).toHaveValue('new');
  });

  test('comments that load late never report the card as unsaved', () => {
    const onCardState = vi.fn();
    const { update } = setup({ reviewData: undefined, onCardState });
    update({ onCardState, reviewData: { comment: 'loaded', isFinished: false } });
    expect(onCardState.mock.calls.some(([, st]) => st?.commentDirty)).toBe(false);
  });

  test('Review done writes only the flag when the comment box is saved', async () => {
    const { onUpdateReview } = setup();
    await click('checkbox', 'Review done');
    expect(onUpdateReview).toHaveBeenCalledWith('CT HEAD_SCH', { isFinished: true }, 'CT HEAD_SCH');
  });

  test('Review done keeps a typed comment by saving it with the tick', async () => {
    const { onUpdateReview } = setup({ expanded: true });
    await userEvent.type(commentBox(), 'half typed');
    await click('checkbox', 'Review done');
    expect(onUpdateReview).toHaveBeenCalledWith('CT HEAD_SCH', { comment: 'half typed', isFinished: true }, 'CT HEAD_SCH');
  });

  test('Save comment waits for the write and shows a failure inline', async () => {
    const { onUpdateReview } = setup({ expanded: true });
    onUpdateReview.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'permission-denied' }));
    await userEvent.type(commentBox(), 'note');
    expect(screen.getByText('Comment not saved yet')).toBeInTheDocument();
    await click('button', 'Save comment');
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't save your comment. You don't have permission");
    expect(screen.queryByText('Comment saved')).toBeNull();
  });
});

describe('delete', () => {
  test("deletes only this tab's card, and says what is kept", async () => {
    const { onDeleteProcedure } = setup();
    window.confirm.mockReturnValueOnce(false);
    await openMenu();
    await click('menuitem', 'Delete this card');
    expect(onDeleteProcedure).not.toHaveBeenCalled();
    await openMenu();
    await click('menuitem', 'Delete this card');
    expect(asked()).toContain('Kept: the row in the SharePoint list');
    expect(asked()).toContain('Kept: the clinical review card');
    expect(onDeleteProcedure).toHaveBeenCalledWith('CT HEAD', false);
  });
});
