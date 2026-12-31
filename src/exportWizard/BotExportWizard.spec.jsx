// @vitest-environment jsdom
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import * as botExport from '../botExport';
import { buildCardHTML, buildCRCardHTML } from '../cardBuilder';
import { botRowHash } from '../publish/botHash';
import practiceCards from '../data.json';
import { assumedFacilityCards } from './assumedFacilities';
import BotExportWizard from './BotExportWizard';
import { filterRows, readException, SHOW, toDisplayRow } from './rowDisplay';
import { indexCards } from './findings';

vi.mock('../botExport', async (original) => {
  const real = await original();
  return { ...real, buildBotPayload: vi.fn(real.buildBotPayload), downloadJson: vi.fn() };
});

const card = (name, matrix, extra = {}) => {
  const data = {
    procedureName: name, modality: 'CT', modalityDescription: '', entityMatrix: matrix, sharedEntityNotes: [],
    orderOptions: [{ visitType: `${name} WO`, code: '1', cpt: '', contrast: 'WITHOUT', instructions: '' }],
    epicOrderables: [], tipSheets: [], standardCRNotes: 'Notes.', ...extra,
  };
  return [
    { Procedure: `${name}_SCH`, ModalityId: 1, Scheduling_x0020_Instructions: buildCardHTML(data) },
    { Procedure: `${name}_CR`, ModalityId: 1, Clinical_x0020_Review_x0020_Notes: buildCRCardHTML(data) },
  ];
};
const row = (entity, performs, notes = '') => ({ entity, performs, notes });
const procedures = [
  ...card('CT ALPHA', [row('THA', 'YES'), row('THF', 'YES', 'Weekdays only'), row('THD', 'OOS'), row('THB', 'NO', 'Send to Allen')]),
  ...card('CT BRAVO/TWO', [row('THA', 'NO')]),
  { Procedure: 'CT LONELY_CR', ModalityId: 1, Clinical_x0020_Review_x0020_Notes: '<div></div>' },
];
const oosProcedures = { 'PET CT': { name: 'PET CT', modalityId: 7 } };
const inputs = { dbProcedures: procedures, oosProcedures, botPublishState: {}, ready: true };
const today = new Date().toISOString().slice(0, 10);

const Page = (props) => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>Export for bot</button>
      <BotExportWizard {...inputs} {...props} open={open} onClose={() => setOpen(false)} />
    </>
  );
};
const openPanel = async (props) => {
  const user = userEvent.setup();
  const view = render(<Page {...props} />);
  await user.click(screen.getByRole('button', { name: 'Export for bot' }));
  return { user, view };
};
const atStep = (n) => screen.findByRole('heading', { name: new RegExp(`^Step ${n} of 3`) });
const next = (user) => user.click(screen.getByRole('button', { name: /^Next: / }));

beforeEach(() => { vi.clearAllMocks(); });
afterEach(cleanup);

describe('the panel', () => {
  test('builds nothing while closed, and once per opening', async () => {
    const view = render(<BotExportWizard {...inputs} open={false} onClose={() => {}} />);
    await new Promise((r) => setTimeout(r, 60));
    expect(botExport.buildBotPayload).not.toHaveBeenCalled();
    view.rerender(<BotExportWizard {...inputs} open onClose={() => {}} />);
    await atStep(1);
    view.rerender(<BotExportWizard {...inputs} open onClose={() => {}} />);
    expect(botExport.buildBotPayload).toHaveBeenCalledTimes(1);
  });

  test('takes the focus, keeps it, and gives it back on Esc and on Close', async () => {
    const { user } = await openPanel();
    const dialog = screen.getByRole('dialog', { name: 'Export for bot' });
    await atStep(1);
    expect(dialog).toContainElement(document.activeElement);
    await user.tab({ shift: true });
    expect(screen.getByRole('button', { name: /^Next: / })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    const opener = screen.getByRole('button', { name: 'Export for bot' });
    expect(opener).toHaveFocus();
    await user.click(opener);
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(opener).toHaveFocus();
  });

  test('marks the current step', async () => {
    const { user } = await openPanel();
    await atStep(1);
    const steps = within(screen.getByRole('navigation', { name: 'Steps' }));
    expect(steps.getAllByRole('button')[0]).toHaveAttribute('aria-current', 'step');
    await next(user);
    expect(await atStep(2)).toHaveFocus();
    expect(steps.getAllByRole('button')[1]).toHaveAttribute('aria-current', 'step');
    expect(steps.getAllByRole('button')[0]).not.toHaveAttribute('aria-current');
  });
});

describe('before the rows are ready', () => {
  test('waits for the cards, then builds; a dropped connection keeps the rows', async () => {
    const show = (ready) => <BotExportWizard {...inputs} ready={ready} open onClose={() => {}} />;
    const view = render(show(false));
    expect(screen.getByRole('status')).toHaveTextContent('Waiting for the cards to load');
    view.rerender(show(true));
    await atStep(1);
    view.rerender(show(false));
    await atStep(1);
    expect(botExport.buildBotPayload).toHaveBeenCalledTimes(1);
  });

  test('says there are no cards', async () => {
    await openPanel({ dbProcedures: [] });
    expect(await screen.findByText('There are no cards to send.')).toBeInTheDocument();
  });

  test('says what went wrong and tries again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    botExport.buildBotPayload.mockImplementationOnce(() => { throw new Error('card is broken'); });
    const { user } = await openPanel();
    expect(await screen.findByRole('alert')).toHaveTextContent('card is broken');
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await atStep(1);
    expect(screen.getByRole('dialog')).toContainElement(document.activeElement);
    console.error.mockRestore();
  });

  test('says when something was saved after the check, and checks again', async () => {
    const show = (dbProcedures) => <BotExportWizard {...inputs} dbProcedures={dbProcedures} open onClose={() => {}} />;
    const view = render(show(procedures));
    await atStep(1);
    view.rerender(show([...procedures]));
    await userEvent.click(screen.getByRole('button', { name: 'Check again' }));
    await atStep(1);
    expect(screen.queryByRole('button', { name: 'Check again' })).toBeNull();
    expect(botExport.buildBotPayload).toHaveBeenCalledTimes(2);
  });
});

describe('step 1', () => {
  test('flags what to look at, and a name opens that card and closes the panel', async () => {
    const { user } = await openPanel();
    await atStep(1);
    expect(screen.getByRole('heading', { name: /1 item is left out of the file/ })).toBeInTheDocument();
    const nowhere = screen.getByRole('list', { name: '1 exam is not offered at any facility' });
    const link = within(nowhere).getByRole('link', { name: 'CT BRAVO/TWO' });
    expect(link).toHaveAttribute('href', '#review/scheduling/CT%20BRAVO%2FTWO/edit');
    await user.click(link);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  test('every row: facilities by name, search, and Esc clears the search first', async () => {
    const { user } = await openPanel();
    await atStep(1);
    await user.click(screen.getByRole('button', { name: 'See every row (3)' }));
    const table = screen.getByRole('table', { name: 'Rows in the file' });
    const alpha = within(table).getByRole('row', { name: /CT ALPHA/ });
    expect(alpha).toHaveTextContent('2 of 20 facilities');
    expect(alpha).toHaveTextContent('Frisco (THF)');
    const search = screen.getByRole('searchbox', { name: 'Search the rows' });
    await user.type(search, 'pet');
    await waitFor(() => expect(within(table).queryByRole('row', { name: /CT ALPHA/ })).toBeNull());
    await user.keyboard('{Escape}');
    expect(search).toHaveValue('');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  test('a practice card with no facility table is flagged, marked and findable, and still downloads unchanged', async () => {
    const practice = practiceCards.filter((p) => /^BONE SCAN \(NM\)_/.test(p.Procedure));
    expect(practice).not.toHaveLength(0);
    const dbProcedures = [...procedures, ...practice];
    const { user } = await openPanel({ dbProcedures });
    await atStep(1);
    expect(screen.getByRole('heading', { name: 'Things to look at before you send (4)' })).toBeInTheDocument();
    const list = screen.getByRole('list', { name: '1 exam has no facility table on the card' });
    expect(within(list).getByRole('link', { name: 'BONE SCAN (NM)' })).toHaveAttribute('href', '#review/scheduling/BONE%20SCAN%20(NM)/edit');
    await user.click(screen.getByRole('button', { name: 'See every row (4)' }));
    await user.selectOptions(screen.getByLabelText('Show'), 'No facility table on the card');
    expect(screen.getByText('Showing 1 to 1 of 1 row')).toBeInTheDocument();
    expect(screen.getByRole('row', { name: /BONE SCAN/ })).toHaveTextContent('All 20 facilities (no facility table on the card)');
    await next(user);
    await user.click(await screen.findByRole('button', { name: 'Download 4 rows' }));
    const fresh = botExport.buildBotPayload({ dbProcedures, oosProcedures }).payload;
    expect(JSON.stringify(botExport.downloadJson.mock.calls[0][0])).toBe(JSON.stringify(fresh));
  });

  test('a card that lists every facility itself is not flagged', () => {
    const all = botExport.CODES.map((code) => row(code, 'YES'));
    expect([...assumedFacilityCards(card('CT FULL', all))]).toEqual([]);
    expect([...assumedFacilityCards(card('CT OUT', [], { outOfScope: true, outOfScopeReason: 'No.' }))]).toEqual([]);
  });

  test('pages of rows: the next page starts at its top', async () => {
    const list = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`EXAM ${i}`, { name: `EXAM ${i}`, modalityId: 7 }]));
    const { user } = await openPanel({ oosProcedures: list });
    await atStep(1);
    await user.click(screen.getByRole('button', { name: 'See every row (32)' }));
    expect(screen.getByText('Showing 1 to 25 of 32 rows')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    expect(screen.getByText('Showing 26 to 32 of 32 rows')).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled();
  });

  test('with no record yet, says "only what changed" is the same as everything', async () => {
    await openPanel();
    await atStep(1);
    expect(await screen.findByLabelText(/^Only what changed.*\(3 rows\)$/)).toBeEnabled();
    expect(screen.getByText(/no record of the bot’s list yet.*same as Everything/)).toBeInTheDocument();
  });

  test('with every row on record, there is nothing changed to choose', async () => {
    const { rows } = botExport.buildBotPayload(inputs);
    const botPublishState = {};
    for (const r of rows) botPublishState[r.RowKey] = { publishedHash: await botRowHash(r) };
    await openPanel({ botPublishState });
    await atStep(1);
    expect(await screen.findByText(/Nothing has changed/)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Only what changed/)).toBeDisabled();
  });
});

describe('steps 2 and 3', () => {
  test('Everything: downloads exactly what the builder returned', async () => {
    const { user } = await openPanel();
    await atStep(1);
    await next(user);
    await user.click(await screen.findByRole('button', { name: 'Download 3 rows' }));
    const { payload } = botExport.buildBotPayload.mock.results[0].value;
    expect(botExport.downloadJson).toHaveBeenCalledTimes(1);
    expect(botExport.downloadJson.mock.calls[0][0]).toBe(payload);
    expect(botExport.downloadJson.mock.calls[0][1]).toBe(`Bot_Rows_${today}.json`);
    expect(screen.getByText(`Downloaded Bot_Rows_${today}.json`)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Download again' }));
    expect(botExport.downloadJson).toHaveBeenCalledTimes(2);
  });

  test('Only what changed: downloads just those rows under the changes name', async () => {
    const { rows, payload } = botExport.buildBotPayload(inputs);
    const known = rows.find((r) => r.Title === 'CT ALPHA');
    const { user } = await openPanel({ botPublishState: { [known.RowKey]: { publishedHash: await botRowHash(known) } } });
    await atStep(1);
    await user.click(await screen.findByLabelText(/^Only what changed.*\(2 rows\)$/));
    await user.click(screen.getByRole('button', { name: 'See every row (2)' }));
    expect(screen.queryByRole('row', { name: /CT ALPHA/ })).toBeNull();
    await next(user);
    await user.click(await screen.findByRole('button', { name: 'Download 2 rows' }));
    expect(botExport.downloadJson).toHaveBeenCalledWith(payload.filter((p) => p.k !== known.RowKey), `Bot_Rows_changes_${today}.json`);
  });

  test('a failed download says so', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    botExport.downloadJson.mockImplementationOnce(() => { throw new Error('no'); });
    const { user } = await openPanel();
    await atStep(1);
    await next(user);
    await user.click(await screen.findByRole('button', { name: 'Download 3 rows' }));
    expect(screen.getByRole('alert')).toHaveTextContent('could not be downloaded');
    console.error.mockRestore();
  });

  test('the upload steps name the flow and file, can be copied, and Done closes', async () => {
    const { user } = await openPanel();
    await atStep(1);
    await user.click(screen.getByRole('button', { name: /Upload it to the flow/ }));
    await atStep(3);
    expect(screen.getByText('You have not downloaded this file yet.')).toBeInTheDocument();
    expect(screen.getByText(/"Load THR Scheduling Knowledge \(upload JSON\)"/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Copy these steps' }));
    expect(await screen.findByText('Copied')).toBeInTheDocument();
    expect(await navigator.clipboard.readText()).toContain(`Upload the file Bot_Rows_${today}.json`);
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  test('when copying is blocked, the text is offered to select', async () => {
    const { user } = await openPanel();
    await atStep(1);
    await user.click(screen.getByRole('button', { name: /Upload it to the flow/ }));
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('blocked'));
    await user.click(screen.getByRole('button', { name: 'Copy these steps' }));
    expect((await screen.findByRole('textbox')).value).toContain('Load THR Scheduling Knowledge');
  });
});

describe('rows in plain words', () => {
  const { rows } = botExport.buildBotPayload(inputs);
  const display = rows.map((r) => toDisplayRow(r, indexCards(procedures)));

  test('facility exceptions as the export really writes them', () => {
    const alpha = display.find((r) => r.name === 'CT ALPHA');
    expect(alpha.exceptions.map((e) => [e.facility, e.answer, e.note])).toEqual([
      ['Burleson (THB)', 'Not offered', 'Send to Allen'],
      ['Presby Dallas (THD)', 'Out of scope', 'transfer to entity schedulers'],
      ['Frisco (THF)', 'Offered, with a note', 'Weekdays only'],
    ]);
    expect(alpha.offered).toEqual(['Allen (THA)', 'Frisco (THF)']);
    expect(readException('THD: ENTITY SCHEDULES - Call first -> transfer to entity schedulers').note)
      .toBe('Call first; transfer to entity schedulers');
    expect(readException('something else')).toMatchObject({ facility: '', note: 'something else' });
  });

  test('filters combine', () => {
    const names = (f) => filterRows(display, f).map((r) => r.name);
    expect(names({ show: SHOW.OUT_OF_SCOPE })).toEqual(['PET CT']);
    expect(names({ show: SHOW.NEEDS_REVIEW })).toEqual(['CT BRAVO/TWO']);
    expect(names({ query: 'frisco alpha' })).toEqual(['CT ALPHA']);
    expect(names({ query: 'frisco', show: SHOW.OUT_OF_SCOPE })).toEqual([]);
    expect(names({ type: 'CT' })).toHaveLength(2);
  });
});
