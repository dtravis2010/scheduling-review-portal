// @vitest-environment jsdom
// Compare: an exam's two cards side by side, the "make both say" buttons, what
// they ask and write, and when they wait.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('../../firebase', () => ({ db: {} }));

const { default: CompareView } = await import('./CompareView.jsx');
const { ProcedureCard } = await import('../ProcedureCard.jsx');
const { planSettle, cantSettle } = await import('./settle');
const { buildCardHTML, buildCRCardHTML } = await import('../../cardBuilder');
const { readCard } = await import('../../cardRead');
const { matrixMismatches } = await import('../../matrixMismatches');
const { resetFeedback } = await import('../../ui/feedback');

const matrix = (answers) => ['THA', 'THB', 'THD'].map((entity) => ({ entity, performs: answers[entity] || 'YES', notes: answers[`${entity}note`] || '' }));
const sch = (a = {}) => buildCardHTML({ procedureName: 'CT HEAD', modality: 'CT', entityMatrix: matrix(a), orderOptions: [], sharedEntityNotes: [], stat: [], asap: [], specialNeeds: [] });
const cr = (a = {}) => buildCRCardHTML({ procedureName: 'CT HEAD', modality: 'CT', entityMatrix: matrix(a), epicOrderables: [], tipSheets: [], standardCRNotes: '' });
const groupOf = (schHtml, crHtml) => ({
  baseName: 'CT HEAD', Entity0Id: 24, ModalityId: 1,
  schItem: schHtml && { Procedure: 'CT HEAD_SCH', Scheduling_x0020_Instructions: schHtml },
  crItem: crHtml && { Procedure: 'CT HEAD_CR', Clinical_x0020_Review_x0020_Notes: crHtml },
});
const answersOf = (page, html) => Object.fromEntries(readCard(page, html).entityMatrix.map((r) => [r.entity, r.performs]));
const mismatchesOf = (g) => matrixMismatches(readCard('SCH', g.schItem.Scheduling_x0020_Instructions).entityMatrix, readCard('CR', g.crItem.Clinical_x0020_Review_x0020_Notes).entityMatrix);

const both = (code, answer) => new RegExp(`\\b${code}\\)?: make both cards say ${answer}$`);

const setup = ({ group, cardStates = {}, data = {} } = {}) => {
  const g = group || groupOf(sch({ THB: 'NO', THBnote: 'Days only' }), cr({ THD: 'OOS' }));
  const cardProps = {
    onUpdateReview: vi.fn().mockResolvedValue(),
    onSaveProcedureContent: vi.fn().mockResolvedValue(),
    onDeleteProcedure: vi.fn().mockResolvedValue(),
    onViewHistory: vi.fn(),
  };
  const all = {
    examName: 'CT HEAD', group: g, mismatches: mismatchesOf(g), cardStates, onBack: vi.fn(), cardProps,
    data: { entityLinks: {}, entityLinksStatus: 'ready', reviewsDB: {}, cardHashes: {}, publishState: {}, tipSheetsBank: [], ...data },
  };
  render(<CompareView {...all} />);
  return all;
};

beforeEach(() => { vi.spyOn(window, 'confirm').mockReturnValue(true); });
afterEach(() => { cleanup(); resetFeedback(); vi.restoreAllMocks(); });

describe('the page', () => {
  test('lists where the cards disagree, and shows both cards open side by side', () => {
    setup();
    const table = screen.getByRole('table', { name: /Where they disagree/ });
    const rows = within(table).getAllByRole('row').slice(1).map((r) => r.textContent);
    expect(rows[0]).toMatch(/THB.*Not offered.*Offered/);
    expect(rows[1]).toMatch(/THD.*Offered.*Out of scope/);
    for (const name of ['Scheduling card', 'Clinical review card']) {
      const col = screen.getByRole('region', { name });
      expect(within(col).getByRole('button', { name: 'CT HEAD' })).toHaveAttribute('aria-expanded', 'true');
    }
    expect(screen.getByRole('button', { name: 'Edit the scheduling card for CT HEAD' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit the clinical review card for CT HEAD' })).toBeInTheDocument();
  });

  test('says so when the cards agree, or the exam is gone', () => {
    setup({ group: groupOf(sch(), cr()) });
    expect(screen.getByText('The two cards give the same answer for every facility they both list.')).toBeInTheDocument();
    cleanup();
    render(<CompareView examName="NOPE" cardStates={{}} onBack={() => {}} cardProps={{}} data={{}} />);
    expect(screen.getByText(/There is no exam called NOPE/)).toBeInTheDocument();
  });

  test('back buttons go to either list', async () => {
    const { onBack } = setup();
    await userEvent.click(screen.getByRole('button', { name: '← Clinical review cards' }));
    expect(onBack).toHaveBeenCalledWith('CR');
  });
});

describe('make both say', () => {
  test('using the scheduling answer rewrites only the clinical review card, keeping its notes', async () => {
    const { cardProps } = setup({ group: groupOf(sch({ THB: 'NO' }), cr({ THBnote: 'Ask the lead' })) });
    await userEvent.click(screen.getByRole('button', { name: both('THB', 'Not offered') }));
    expect(window.confirm.mock.calls[0][0]).toMatch(/clinical review card for CT HEAD/);
    expect(cardProps.onSaveProcedureContent).toHaveBeenCalledTimes(1);
    const [proc, field, html] = cardProps.onSaveProcedureContent.mock.calls[0];
    expect([proc, field]).toEqual(['CT HEAD_CR', 'Clinical_x0020_Review_x0020_Notes']);
    expect(answersOf('CR', html)).toEqual({ THA: 'YES', THB: 'NO', THD: 'YES' });
    expect(readCard('CR', html).entityMatrix.find((r) => r.entity === 'THB').notes).toBe('Ask the lead');
  });

  test('using the clinical review answer rewrites only the scheduling card', async () => {
    const { cardProps } = setup({ group: groupOf(sch({ THB: 'NO' }), cr()) });
    await userEvent.click(screen.getByRole('button', { name: both('THB', 'Offered') }));
    const [proc, , html] = cardProps.onSaveProcedureContent.mock.calls[0];
    expect(proc).toBe('CT HEAD_SCH');
    expect(answersOf('SCH', html).THB).toBe('YES');
  });

  test('cancel writes nothing; every answer of one card at once is one write per card', async () => {
    const { cardProps } = setup();
    window.confirm.mockReturnValueOnce(false);
    await userEvent.click(screen.getByRole('button', { name: both('THB', 'Offered') }));
    expect(cardProps.onSaveProcedureContent).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Use every scheduling answer' }));
    expect(cardProps.onSaveProcedureContent).toHaveBeenCalledTimes(1);
    const [proc, , html] = cardProps.onSaveProcedureContent.mock.calls[0];
    expect(proc).toBe('CT HEAD_CR');
    expect(answersOf('CR', html)).toEqual({ THA: 'YES', THB: 'NO', THD: 'YES' });
  });

  test('says an approval ends', async () => {
    setup({ data: { cardHashes: { 'CT HEAD_CR': 'h1' }, publishState: { 'CT HEAD_CR': { approvedHash: 'h1', approvedBy: 'Pat', publishedHash: 'old' } } } });
    await userEvent.click(screen.getByRole('button', { name: both('THB', 'Not offered') }));
    expect(window.confirm.mock.calls[0][0]).toMatch(/approved to send by Pat.*ends that approval/s);
  });

  test('wait while an editor is open, or the facility links are loading', () => {
    setup({ cardStates: { 'CT HEAD_SCH': { editorOpen: true } } });
    expect(screen.getByRole('button', { name: both('THB', 'Offered') })).toBeDisabled();
    expect(screen.getByText('Close the open editor first')).toBeInTheDocument();
    cleanup();
    setup({ data: { entityLinksStatus: 'loading' } });
    expect(screen.getByRole('button', { name: both('THB', 'Offered') })).toBeDisabled();
  });
});

describe('planSettle', () => {
  test('no write for a card that already agrees; a card with no facility table is not guessed at', () => {
    const g = groupOf(sch({ THB: 'NO' }), cr());
    expect(planSettle({ group: g, choices: [{ entity: 'THB', answer: 'NO' }], entityLinks: {} }).writes.map((w) => w.page)).toEqual(['CR']);
    const bare = groupOf(sch({ THB: 'NO' }), '<div><p>Old card, no table</p></div>');
    expect(cantSettle('CR', bare.crItem)).toMatch(/no facility table/);
    const plan = planSettle({ group: bare, choices: [{ entity: 'THB', answer: 'NO' }], entityLinks: {} });
    expect(plan.writes).toEqual([]);
    expect(plan.blocked[0].page).toBe('CR');
  });
});

describe('the card', () => {
  test('its disagree chip and banner open Compare', async () => {
    const onCompare = vi.fn();
    const g = groupOf(sch({ THB: 'NO' }), cr());
    render(<ProcedureCard group={g} page="SCH" reviewData={{}} entityLinks={{}} tipSheetsBank={[]} mismatches={mismatchesOf(g)} onCompare={onCompare}
      onUpdateReview={vi.fn()} onSaveProcedureContent={vi.fn()} onDeleteProcedure={vi.fn()} expanded />);
    await userEvent.click(screen.getByRole('button', { name: /Scheduling and Clinical review disagree\. Compare/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Compare side by side and fix' }));
    expect(onCompare).toHaveBeenCalledTimes(2);
    expect(onCompare).toHaveBeenCalledWith('CT HEAD');
  });
});
