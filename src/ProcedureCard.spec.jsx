// @vitest-environment jsdom
// The Edit / Review card (App.jsx ProcedureCard) with its writes mocked:
// no-op saves, approval warnings, comment safety, Review done and Delete.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('./firebase', () => ({ db: {} }));

const { ProcedureCard } = await import('./App.jsx');
const { buildCardHTML, buildCRCardHTML } = await import('./cardBuilder');

const matrix = (performs) => ['THA', 'THB'].map((entity) => ({ entity, performs: performs[entity] || 'YES', notes: '' }));
const schHtml = buildCardHTML({ procedureName: 'CT HEAD', modality: 'CT', entityMatrix: matrix({}), orderOptions: [], sharedEntityNotes: [], stat: [], asap: [], specialNeeds: [] });
const crHtml = buildCRCardHTML({ procedureName: 'CT HEAD', modality: 'CT', entityMatrix: matrix({}), epicOrderables: [], tipSheets: [], standardCRNotes: '' });

const group = {
  baseName: 'CT HEAD', Entity0Id: 24, ModalityId: 1,
  schItem: { Procedure: 'CT HEAD_SCH', Scheduling_x0020_Instructions: schHtml },
  crItem: { Procedure: 'CT HEAD_CR', Clinical_x0020_Review_x0020_Notes: crHtml },
};

const setup = (props = {}) => {
  const handlers = {
    onUpdateReview: vi.fn().mockResolvedValue(),
    onSaveProcedureContent: vi.fn().mockResolvedValue(),
    onDeleteProcedure: vi.fn().mockResolvedValue(),
    onApprove: vi.fn().mockResolvedValue(),
  };
  const all = { group, page: 'SCH', reviewData: { comment: '', isFinished: false }, entityLinks: {}, tipSheetsBank: [], ...handlers, ...props };
  const utils = render(<ProcedureCard {...all} />);
  return { ...handlers, ...utils, props: all };
};

beforeEach(() => { vi.spyOn(window, 'confirm').mockReturnValue(true); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('card editor', () => {
  test('opening and closing with no changes writes nothing', async () => {
    const { onSaveProcedureContent } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Edit CT HEAD_SCH' }));
    expect(screen.getByRole('button', { name: /Save & close/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('button', { name: /Save & close/ })).toBeNull();
    expect(onSaveProcedureContent).not.toHaveBeenCalled();
    expect(window.confirm).not.toHaveBeenCalled();
  });

  test('a YES/NO change that reaches an approved sibling asks first, then saves both cards', async () => {
    const { onSaveProcedureContent } = setup({
      siblingHash: 'c1', siblingPublishState: { publishedHash: 'c0', approvedHash: 'c1', approvedBy: 'Priscilla Adjamine' },
    });
    await userEvent.click(screen.getByRole('button', { name: 'Edit CT HEAD_SCH' }));
    const noButtons = screen.getAllByRole('radio', { name: /: No, does not perform/ });
    await userEvent.click(noButtons[0]); // THA
    await userEvent.click(screen.getByRole('button', { name: /Save & close/ }));
    expect(window.confirm).toHaveBeenCalledTimes(1);
    const text = window.confirm.mock.calls[0][0];
    expect(text).toContain('THA on the Clinical Review card (CT HEAD_CR)');
    expect(text).toContain('Priscilla Adjamine; that approval will be voided');
    await waitFor(() => expect(onSaveProcedureContent).toHaveBeenCalledTimes(2));
    expect(onSaveProcedureContent.mock.calls.map((c) => c[0])).toEqual(['CT HEAD_SCH', 'CT HEAD_CR']);
  });

  test('declining the confirm writes nothing', async () => {
    window.confirm.mockReturnValue(false);
    const { onSaveProcedureContent } = setup({
      contentHash: 'h1', publishState: { publishedHash: 'h0', approvedHash: 'h1', approvedBy: 'Elizabeth Flores' },
    });
    await userEvent.click(screen.getByRole('button', { name: 'Edit CT HEAD_SCH' }));
    expect(screen.getByText(/Saving any change voids this approval/)).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('radio', { name: /: No, does not perform/ })[1]);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(window.confirm.mock.calls[0][0]).toContain('approved for publish by Elizabeth Flores');
    expect(onSaveProcedureContent).not.toHaveBeenCalled();
  });

  test('when the sibling update fails, says this card saved and the sibling did not', async () => {
    const { onSaveProcedureContent } = setup();
    onSaveProcedureContent.mockResolvedValueOnce().mockRejectedValueOnce(Object.assign(new Error('offline'), { code: 'unavailable' }));
    await userEvent.click(screen.getByRole('button', { name: 'Edit CT HEAD_SCH' }));
    await userEvent.click(screen.getAllByRole('radio', { name: /: No, does not perform/ })[0]);
    await userEvent.click(screen.getByRole('button', { name: /Save & close/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Saved this card, but couldn't update the matching Clinical Review card \(CT HEAD_CR\)/);
    // Still in the editor, Save still available for a retry.
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });
});

describe('comments and Review done', () => {
  test("someone else's comment doesn't replace unsaved typing", async () => {
    const { rerender, props } = setup({ reviewData: { comment: 'old', isFinished: false } });
    const box = screen.getByLabelText('Reviewer comments for CT HEAD_SCH');
    expect(box).toHaveValue('old');
    await userEvent.type(box, ' mine');
    rerender(<ProcedureCard {...props} reviewData={{ comment: 'theirs', isFinished: false }} />);
    expect(box).toHaveValue('old mine');
    expect(screen.getByText(/Someone else saved a different comment/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Use their version' }));
    expect(box).toHaveValue('theirs');
  });

  test('a remote comment is adopted when nothing is being typed', () => {
    const { rerender, props } = setup({ reviewData: { comment: 'old', isFinished: false } });
    rerender(<ProcedureCard {...props} reviewData={{ comment: 'new', isFinished: false }} />);
    expect(screen.getByLabelText('Reviewer comments for CT HEAD_SCH')).toHaveValue('new');
  });

  test('Review done writes only the flag when the comment box is saved', async () => {
    const { onUpdateReview } = setup();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Review done' }));
    expect(onUpdateReview).toHaveBeenCalledWith('CT HEAD_SCH', { isFinished: true }, 'CT HEAD_SCH');
  });

  test('Review done keeps a typed comment by saving it with the tick', async () => {
    const { onUpdateReview } = setup();
    await userEvent.type(screen.getByLabelText('Reviewer comments for CT HEAD_SCH'), 'half typed');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Review done' }));
    expect(onUpdateReview).toHaveBeenCalledWith('CT HEAD_SCH', { comment: 'half typed', isFinished: true }, 'CT HEAD_SCH');
  });

  test('Save Comment waits for the write and shows a failure inline', async () => {
    const { onUpdateReview } = setup();
    onUpdateReview.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'permission-denied' }));
    await userEvent.type(screen.getByLabelText('Reviewer comments for CT HEAD_SCH'), 'note');
    await userEvent.click(screen.getByRole('button', { name: 'Save Comment' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't save your comment. You don't have permission");
    expect(screen.queryByText('✓ Saved')).toBeNull();
  });
});

describe('delete', () => {
  test('deletes only this tab\'s card, with accurate wording', async () => {
    const { onDeleteProcedure } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Delete CT HEAD_SCH' }));
    const text = window.confirm.mock.calls[0][0];
    expect(text).toContain('Its row in the SharePoint list is NOT removed');
    expect(text).toContain('The Clinical Review card (CT HEAD_CR) is kept');
    expect(onDeleteProcedure).toHaveBeenCalledWith('CT HEAD', false);
  });
});

describe('SCH ≠ CR tag', () => {
  test('shows the count and the entities', () => {
    setup({ mismatches: [{ entity: 'THB', sch: 'YES', cr: 'NO' }] });
    expect(screen.getByText('SCH ≠ CR (1)')).toBeInTheDocument();
    expect(screen.getByText(/THB \(Scheduling YES, Clinical Review NO\)/)).toBeInTheDocument();
  });
});
