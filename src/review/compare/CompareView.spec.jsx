// @vitest-environment jsdom
// Compare: an exam's two cards side by side, the "make both say" buttons, what
// they ask and write, and when they wait.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('../../firebase', () => ({ db: {} }));

const { default: CompareView } = await import('./CompareView.jsx');
const { ProcedureCard } = await import('../ProcedureCard.jsx');
const { planSettle, compareExam } = await import('./settle');
const { buildCardHTML, buildCRCardHTML } = await import('../../cardBuilder');
const { readCard } = await import('../../cardRead');
const { matrixMismatches } = await import('../../matrixMismatches');
const { resetFeedback } = await import('../../ui/feedback');
const { default: FeedbackHost } = await import('../../ui/FeedbackHost.jsx');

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
const NO_TABLE = '<div><p>Old card. Not offered at THB.</p></div>';

const both = (code, answer) => new RegExp(`\\b${code}\\)?: make both cards say ${answer}$`);

// What is stored now, as App's getStored reads it (outlives the page).
const db = { group: null };
const closed = { now: false };
const getStored = (procedure) => [db.group?.schItem, db.group?.crItem].find((i) => i?.Procedure === procedure);

const setup = ({ group, cardStates = {}, data = {}, host = false, stillDisagree = [], examOrder = [], isEditing = () => false } = {}) => {
  const g = group === undefined ? groupOf(sch({ THB: 'NO', THBnote: 'Days only' }), cr({ THD: 'OOS' })) : group;
  db.group = g;
  const cardProps = {
    onUpdateReview: vi.fn().mockResolvedValue(),
    onSaveProcedureContent: vi.fn().mockResolvedValue(),
    onDeleteProcedure: vi.fn().mockResolvedValue(),
    onViewHistory: vi.fn(),
  };
  const all = {
    examName: 'CT HEAD', group: g, cardStates, onBack: vi.fn(), onCompare: vi.fn(), cardProps, stillDisagree, examOrder, getStored, isEditing, isOpen: () => !closed.now,
    data: { entityLinks: {}, entityLinksStatus: 'ready', reviewsDB: {}, cardHashes: {}, publishState: {}, tipSheetsBank: [], ...data },
  };
  const draw = (p) => <>{host && <FeedbackHost />}<CompareView {...p} /></>;
  const utils = render(draw(all));
  return {
    ...all,
    update: (next) => {
      if ('group' in next) db.group = next.group;
      utils.rerender(draw({ ...all, ...next }));
    },
  };
};

beforeEach(() => { closed.now = false; vi.spyOn(window, 'confirm').mockReturnValue(true); });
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

  test('says so when the cards agree, offers the next exam, or says why nothing can be compared', async () => {
    // Next follows the list order after this exam, then wraps round.
    const { onCompare } = setup({
      group: groupOf(sch(), cr()), stillDisagree: ['A EXAM', 'CT HEAD', 'MRI BRAIN'], examOrder: ['A EXAM', 'B EXAM', 'CT HEAD', 'D EXAM', 'MRI BRAIN'],
    });
    expect(screen.getByText(/same answer for every facility they both list\. Notes and other text are not compared/)).toBeInTheDocument();
    expect(screen.getByText(/2 other exams still disagree/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Next: MRI BRAIN' }));
    expect(onCompare).toHaveBeenCalledWith('MRI BRAIN');
    cleanup();
    setup({ group: groupOf(sch(), cr()), stillDisagree: ['A EXAM', 'CT HEAD'], examOrder: ['A EXAM', 'CT HEAD', 'MRI BRAIN'] });
    expect(screen.getByRole('button', { name: 'Next: A EXAM' })).toBeInTheDocument();
    cleanup();
    setup({ group: groupOf(sch(), null) });
    expect(screen.getByText('This exam has no clinical review card.', { selector: 'li' })).toBeInTheDocument();
    expect(screen.queryByText(/same answer/)).toBeNull();
    cleanup();
    setup({ group: groupOf(sch(), buildCRCardHTML({ procedureName: 'CT HEAD', modality: 'CT', entityMatrix: matrix({}), epicOrderables: [], tipSheets: [], standardCRNotes: '', outOfScope: true, outOfScopeReason: 'Not done' })) });
    expect(screen.getByText(/clinical review card is marked out of scope, but the scheduling card is not/)).toBeInTheDocument();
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
    expect(screen.getByRole('table', { name: /Where they disagree/ })).toHaveTextContent('Note: Ask the lead');
    await userEvent.click(screen.getByRole('button', { name: both('THB', 'Not offered') }));
    expect(window.confirm.mock.calls[0][0]).toMatch(/clinical review card for CT HEAD/);
    expect(window.confirm.mock.calls[0][0]).toMatch(/Note on the clinical review card stays: “Ask the lead”/);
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

describe('A2: a card with no facility table', () => {
  test('is never compared or used, whichever side it is on', async () => {
    for (const g of [groupOf(sch({ THB: 'NO' }), NO_TABLE), groupOf(NO_TABLE, cr({ THB: 'NO' }))]) {
      expect(compareExam(g).mismatches).toEqual([]);
      const plan = planSettle({ group: g, choices: [{ entity: 'THB', answer: 'YES' }], entityLinks: {} });
      expect(plan.writes).toEqual([]);
      expect(plan.blocked[0].reason).toMatch(/no facility table/);
      const { cardProps } = setup({ group: g });
      expect(screen.queryByRole('table', { name: /Where they disagree/ })).toBeNull();
      expect(screen.queryByRole('button', { name: /make both cards say/ })).toBeNull();
      expect(screen.getByText(/has no facility table, so it gives no facility answers/)).toBeInTheDocument();
      expect(screen.queryByText(/same answer/)).toBeNull();
      expect(cardProps.onSaveProcedureContent).not.toHaveBeenCalled();
      cleanup();
    }
  });
});

describe('A3: a change saved while the question is open', () => {
  test('asks again with the new card, and writes on top of it', async () => {
    const first = groupOf(sch({ THB: 'NO' }), cr());
    const { cardProps, update } = setup({ group: first, host: true });
    await userEvent.click(screen.getByRole('button', { name: both('THB', 'Not offered') }));
    expect(await screen.findByRole('alertdialog', { name: 'Make both cards say the same?' })).toBeInTheDocument();
    // A colleague saves the clinical review card meanwhile: new THA answer and note.
    const theirs = groupOf(sch({ THB: 'NO' }), cr({ THA: 'NO', THAnote: 'Their note' }));
    update({ group: theirs });
    await userEvent.click(screen.getByRole('button', { name: 'Change the clinical review card' }));
    expect(await screen.findByRole('alertdialog', { name: 'The card changed while you were deciding' })).toBeInTheDocument();
    expect(cardProps.onSaveProcedureContent).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Change the clinical review card' }));
    await act(async () => {});
    expect(cardProps.onSaveProcedureContent).toHaveBeenCalledTimes(1);
    const rows = readCard('CR', cardProps.onSaveProcedureContent.mock.calls[0][2]).entityMatrix;
    expect(rows.find((r) => r.entity === 'THA')).toMatchObject({ performs: 'NO', notes: 'Their note' });
    expect(rows.find((r) => r.entity === 'THB').performs).toBe('NO');
  });

  test('a card deleted meanwhile is not written, and nothing claims success', async () => {
    const { cardProps, update } = setup({ group: groupOf(sch({ THB: 'NO' }), cr()), host: true });
    await userEvent.click(screen.getByRole('button', { name: both('THB', 'Not offered') }));
    await screen.findByRole('alertdialog');
    update({ group: groupOf(sch({ THB: 'NO' }), null) });
    await userEvent.click(screen.getByRole('button', { name: 'Change the clinical review card' }));
    await act(async () => {});
    expect(cardProps.onSaveProcedureContent).not.toHaveBeenCalled();
    expect(screen.queryByText(/Both cards now say/)).toBeNull();
    expect(screen.getByRole('alert')).toHaveTextContent('This exam has no clinical review card');
  });
});

describe('more than the answer would change', () => {
  test('sends the person to the editor instead of saving', async () => {
    // A link the card reader does not keep would be lost by a rebuild.
    const withLink = `${cr()}<p>Hand-added line <a href="https://example.org/x">x</a></p>`;
    const g = groupOf(sch({ THB: 'NO' }), withLink);
    expect(compareExam(g).mismatches).toHaveLength(1);
    const { cardProps } = setup({ group: g });
    await userEvent.click(screen.getByRole('button', { name: both('THB', 'Not offered') }));
    expect(cardProps.onSaveProcedureContent).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(/would change more than its facility answer.*in its editor instead/);
  });
});

describe('what is not counted as an extra change', () => {
  test('a changed facility address, row order or a dash note does not block', () => {
    const links = (url) => Object.fromEntries(['THA', 'THB', 'THD'].map((e) => [e, { sch: `${url}/${e}`, cr: `${url}/${e}` }]));
    const old = links('https://old.example.org');
    const schHtml = buildCardHTML({ procedureName: 'CT HEAD', modality: 'CT', entityMatrix: matrix({ THB: 'NO' }), orderOptions: [], sharedEntityNotes: [], stat: [], asap: [], specialNeeds: [] }, old);
    const crRows = [...matrix({ THDnote: '-' })].reverse();
    const crHtml = buildCRCardHTML({ procedureName: 'CT HEAD', modality: 'CT', entityMatrix: crRows, epicOrderables: [], tipSheets: [], standardCRNotes: '' });
    const plan = planSettle({ group: groupOf(schHtml, crHtml), choices: [{ entity: 'THB', answer: 'NO' }], entityLinks: links('https://new.example.org') });
    expect(plan.blocked).toEqual([]);
    expect(plan.writes.map((w) => w.page)).toEqual(['CR']);
  });
});

describe('T3: another facility row would change', () => {
  const crWith = (edit) => edit(cr({ THAnote: 'Line one' }));
  test.each([
    ['a line break in another note', (h) => h.replace('Line one', 'Line one<br>Line two')],
    ['a bullet list in another note', (h) => h.replace('Line one', '<ul><li>Line one</li><li>Line two</li></ul>')],
    ['an email link in another note', (h) => h.replace('Line one', 'Line one <a href="mailto:desk@example.org">desk</a>')],
  ])('%s blocks, and nothing is written', async (_label, edit) => {
    const html = crWith(edit);
    expect(html).not.toBe(cr({ THAnote: 'Line one' }));
    const g = groupOf(sch({ THB: 'NO', THAnote: 'Line one' }), html);
    const plan = planSettle({ group: g, choices: [{ entity: 'THB', answer: 'NO' }], entityLinks: {} });
    expect(plan.writes).toEqual([]);
    expect(plan.blocked[0].reason).toMatch(/other facility rows/);
    const { cardProps } = setup({ group: g });
    await userEvent.click(screen.getByRole('button', { name: both('THB', 'Not offered') }));
    expect(cardProps.onSaveProcedureContent).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(/in its editor instead/);
  });
});

describe('an answer with extra words ("NO - except weekends")', () => {
  const worded = (html) => html.replace(/(THB[\s\S]*?<strong>)NO(<\/strong>)/, '$1NO - except weekends$2');
  test.each([
    // YES would drop the words from this card; NO would copy a bare NO from it.
    ['on the clinical review card', () => groupOf(sch(), worded(cr({ THB: 'NO' }))), 'clinical review'],
    ['on the scheduling card', () => groupOf(worded(sch({ THB: 'NO' })), cr()), 'scheduling'],
  ])('%s: shown, never dropped, and sent to the editor', async (_label, make, kind) => {
    const g = make();
    expect(compareExam(g).mismatches[0]).toMatchObject({ entity: 'THB' });
    setup({ group: g });
    expect(screen.getByRole('table', { name: /Where they disagree/ })).toHaveTextContent('Card says: “NO - EXCEPT WEEKENDS”');
    for (const b of screen.getAllByRole('button', { name: /THB\)?: make both cards say/ })) expect(b).toBeDisabled();
    for (const answer of ['YES', 'NO']) {
      const plan = planSettle({ group: g, choices: [{ entity: 'THB', answer }], entityLinks: {} });
      expect(plan.writes).toEqual([]);
      expect(plan.blocked[0].reason).toMatch(new RegExp(`${kind} card says “NO - EXCEPT WEEKENDS”.*editor`));
    }
  });

  test('a facility table whose header row uses <td> is read the same way', async () => {
    const tdHeader = (html) => html.replace(/<th\b/g, '<td').replace(/<\/th>/g, '</td>');
    const g = groupOf(sch(), tdHeader(worded(cr({ THB: 'NO' }))));
    expect(compareExam(g).mismatches[0]).toMatchObject({ entity: 'THB', crWording: 'NO - EXCEPT WEEKENDS' });
    const plan = planSettle({ group: g, choices: [{ entity: 'THB', answer: 'NO' }], entityLinks: {} });
    expect(plan.writes).toEqual([]);
    expect(plan.blocked[0].reason).toMatch(/clinical review card says “NO - EXCEPT WEEKENDS”/);
  });

  test('a repeated facility row: the first one counts, as on the card reader', () => {
    // CR has THB twice: "NO - except weekends" first, then a bare "NO".
    const dupRow = (html) => html.replace(/(<tr\b[^>]*>(?:(?!<tr\b)[\s\S])*?THB[\s\S]*?<\/tr>)/, (row) => row + row.replace('NO - except weekends', 'NO'));
    expect(dupRow(worded(cr({ THB: "NO" }))).match(/THB/g).length).toBeGreaterThan(worded(cr({ THB: "NO" })).match(/THB/g).length);
    const g = groupOf(sch(), dupRow(worded(cr({ THB: 'NO' }))));
    const plan = planSettle({ group: g, choices: [{ entity: 'THB', answer: 'NO' }], entityLinks: {} });
    expect(plan.writes).toEqual([]);
    expect(plan.blocked[0].reason).toMatch(/clinical review card says “NO - EXCEPT WEEKENDS”/);
  });

  test('checked on the cards as they are now, even when they no longer disagree', () => {
    // A colleague changed the scheduling answer to "YES - weekdays only" while the
    // question for NO was open; the cards now agree on YES.
    const yesWorded = (html) => html.replace(/(THB[\s\S]*?<strong>)YES(<\/strong>)/, '$1YES - weekdays only$2');
    const g = groupOf(yesWorded(sch()), cr());
    expect(compareExam(g).mismatches).toEqual([]);
    const plan = planSettle({ group: g, choices: [{ entity: 'THB', answer: 'NO' }], entityLinks: {} });
    expect(plan.writes).toEqual([]);
    expect(plan.blocked[0].reason).toMatch(/scheduling card says “YES - WEEKDAYS ONLY”/);
  });

  test('settling another facility on that card keeps the words', () => {
    const g = groupOf(sch({ THD: 'NO' }), worded(cr({ THB: 'NO' })));
    const plan = planSettle({ group: g, choices: [{ entity: 'THD', answer: 'NO' }], entityLinks: {} });
    expect(plan.blocked).toEqual([]);
    expect(plan.writes).toHaveLength(1);
    expect(plan.writes[0]).toMatchObject({ page: 'CR', entities: ['THD'] });
    expect(plan.writes[0].html).toContain('<strong>NO - except weekends</strong>');
    expect(plan.writes[0].html).toMatch(/THD[\s\S]*?<strong>NO<\/strong>/);
  });
});

describe('undo, one editor at a time, focus', () => {
  test('Undo puts the card back', async () => {
    const before = groupOf(sch({ THB: 'NO' }), cr());
    const { cardProps, update } = setup({ group: before, host: true });
    await userEvent.click(screen.getByRole('button', { name: both('THB', 'Not offered') }));
    await userEvent.click(screen.getByRole('button', { name: 'Change the clinical review card' }));
    await act(async () => {});
    const written = cardProps.onSaveProcedureContent.mock.calls[0][2];
    update({ group: groupOf(before.schItem.Scheduling_x0020_Instructions, written) });
    expect(screen.getByText(/same answer for every facility/)).toBeInTheDocument();
    expect(screen.getByText(/same answer for every facility/).closest('[tabindex="-1"]')).toHaveFocus();
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(cardProps.onSaveProcedureContent).toHaveBeenCalledTimes(2);
    expect(cardProps.onSaveProcedureContent.mock.calls[1][2]).toBe(before.crItem.Clinical_x0020_Review_x0020_Notes);
  });

  // R1: the message outlives the page (Next, leaving), so Undo reads what is stored now.
  const settleThenLeave = async () => {
    const before = groupOf(sch({ THB: 'NO' }), cr());
    const view = setup({ group: before, host: true });
    await userEvent.click(screen.getByRole('button', { name: both('THB', 'Not offered') }));
    await userEvent.click(screen.getByRole('button', { name: 'Change the clinical review card' }));
    await act(async () => {});
    const written = view.cardProps.onSaveProcedureContent.mock.calls[0][2];
    // The person moves on: this exam's Compare page is gone, the message stays.
    view.update({ group: null });
    return { ...view, before, written };
  };

  test('Undo after leaving the page refuses when a colleague saved the card since', async () => {
    const { cardProps, before } = await settleThenLeave();
    db.group = groupOf(before.schItem.Scheduling_x0020_Instructions, cr({ THA: 'NO', THAnote: 'Colleague' }));
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(cardProps.onSaveProcedureContent).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(/Couldn't undo for CT HEAD: the clinical review card has changed since/)).toBeInTheDocument();
  });

  test('Undo after leaving the page refuses when the card was deleted', async () => {
    const { cardProps, before } = await settleThenLeave();
    db.group = groupOf(before.schItem.Scheduling_x0020_Instructions, null);
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(cardProps.onSaveProcedureContent).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(/Couldn't undo for CT HEAD: the clinical review card has been deleted since/)).toBeInTheDocument();
  });

  test('Undo after leaving the page works when nothing changed, and names the exam', async () => {
    const { cardProps, before, written } = await settleThenLeave();
    db.group = groupOf(before.schItem.Scheduling_x0020_Instructions, written);
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(cardProps.onSaveProcedureContent).toHaveBeenCalledTimes(2);
    expect(cardProps.onSaveProcedureContent.mock.calls[1][2]).toBe(before.crItem.Clinical_x0020_Review_x0020_Notes);
    expect(await screen.findByText('Undone for CT HEAD. The card is back as it was.')).toBeInTheDocument();
  });

  test('Undo after Edit exams has closed refuses and writes nothing', async () => {
    const { cardProps, before, written } = await settleThenLeave();
    db.group = groupOf(before.schItem.Scheduling_x0020_Instructions, written);
    closed.now = true;
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(cardProps.onSaveProcedureContent).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(/Couldn't undo for CT HEAD: Edit exams has been closed/)).toBeInTheDocument();
  });

  test('an approval given while the question is open is asked about', async () => {
    const g = groupOf(sch({ THB: 'NO' }), cr());
    const { update, cardProps, data } = setup({ group: g, host: true });
    await userEvent.click(screen.getByRole('button', { name: both('THB', 'Not offered') }));
    await screen.findByRole('alertdialog', { name: 'Make both cards say the same?' });
    update({ data: { ...data, cardHashes: { 'CT HEAD_CR': 'h1' }, publishState: { 'CT HEAD_CR': { approvedHash: 'h1', approvedBy: 'Pat', publishedHash: 'old' } } } });
    await userEvent.click(screen.getByRole('button', { name: 'Change the clinical review card' }));
    const again = await screen.findByRole('alertdialog', { name: 'The card changed while you were deciding' });
    expect(again).toHaveTextContent(/approved to send by Pat.*ends that approval/);
    expect(cardProps.onSaveProcedureContent).not.toHaveBeenCalled();
  });

  test("the other card's Edit waits while one editor is open", () => {
    setup({ cardStates: { 'CT HEAD_SCH': { editorOpen: true } } });
    expect(screen.getByRole('button', { name: 'Edit the clinical review card for CT HEAD' })).toBeDisabled();
    expect(screen.getByText('Close the scheduling card’s editor first.')).toBeInTheDocument();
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
