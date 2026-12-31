// @vitest-environment jsdom
// "Where exams are offered" on cards made by the site's own card builder.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { buildCardHTML, buildCRCardHTML } from '../cardBuilder';
import AvailabilityOverview from './AvailabilityOverview';
import { forgetView } from './viewMemory';

const LINKS = { THA: { sch: '', cr: '' }, THAL: { sch: '', cr: '' }, THB: { sch: '', cr: '' } };
const card = (cr, name, answers, extra = {}) => {
  const data = {
    procedureName: name, modality: 'CT', orderOptions: [], sharedEntityNotes: [], stat: [], asap: [], specialNeeds: [],
    epicOrderables: [], tipSheets: [], standardCRNotes: '',
    entityMatrix: Object.keys(LINKS).map((entity) => ({ entity, performs: [answers[entity] || 'YES'].flat()[0], notes: [answers[entity]].flat()[1] || '' })),
    ...extra,
  };
  return cr ? buildCRCardHTML(data, LINKS) : buildCardHTML(data, LINKS);
};
const pair = (name, ModalityId, schAnswers = {}, crAnswers = schAnswers, extra = {}) => [
  { Procedure: `${name}_SCH`, ModalityId, Scheduling_x0020_Instructions: card(false, name, schAnswers, extra), Clinical_x0020_Review_x0020_Notes: '' },
  { Procedure: `${name}_CR`, ModalityId, Scheduling_x0020_Instructions: '', Clinical_x0020_Review_x0020_Notes: card(true, name, crAnswers, extra) },
];
const DOCS = [
  ...pair('CT HEAD', 1, { THAL: ['YES', 'See [the sheet](https://example.org/ct) first'] }),
  ...pair('MRI CARDIAC', 2, { THA: 'NO', THB: 'OOS' }, { THB: 'OOS' }),
  ...pair('PET CT', 7, {}, {}, { outOfScope: true, outOfScopeReason: 'Sent to another team.' }),
];
const BROKEN = { Procedure: 'CT OLD_SCH', ModalityId: 1, Scheduling_x0020_Instructions: '<p>Call the department.</p>' };

const setup = (props = {}) => {
  const onEditExam = vi.fn();
  const all = { dbProcedures: DOCS, entityLinks: LINKS, ready: true, onEditExam, ...props };
  return { onEditExam, all, ...render(<AvailabilityOverview {...all} />) };
};
const rowOf = (name) => screen.getByRole('rowheader', { name: new RegExp(name) }).closest('tr');
const shownExams = () => [...document.querySelectorAll('tbody tr')].map((r) => r.dataset.exam);
const narrowScreen = () => vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));

beforeEach(forgetView);
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); });

describe('grid', () => {
  test('header cells name the facility; cells say the answer and what opens', () => {
    setup();
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Exam', 'Allen (THA)', 'Alliance (THAL)', 'Burleson (THB)']);
    const cells = within(rowOf('MRI CARDIAC')).getAllByRole('cell');
    expect(within(cells[0]).getByRole('button', { name: /^Allen \(THA\): Not offered\..*Edit the scheduling card for MRI CARDIAC$/ })).toHaveTextContent('✕');
    expect(within(cells[1]).getByRole('button')).toHaveAccessibleName('Alliance (THAL): Offered. Edit the scheduling card for MRI CARDIAC');
    expect(within(cells[2]).getByRole('button')).toHaveAccessibleName('Burleson (THB): Out of scope. Edit the scheduling card for MRI CARDIAC');
  });

  test('totals count the exams each facility offers', () => {
    setup();
    const totals = screen.getByRole('rowheader', { name: 'Exams offered, of 3 shown' }).closest('tr');
    expect([...totals.querySelectorAll('td')].map((c) => c.textContent)).toEqual(['1', '2', '1']);
  });

  test('a whole card out of scope is one full-width cell', async () => {
    const { onEditExam } = setup();
    const cells = within(rowOf('PET CT')).getAllByRole('cell');
    expect(cells).toHaveLength(1);
    expect(cells[0]).toHaveAttribute('colspan', '3');
    expect(cells[0]).toHaveTextContent('Out of scope for every facilitySent to another team.');
    await userEvent.click(within(cells[0]).getByRole('button'));
    expect(onEditExam).toHaveBeenCalledWith('PET CT', 'SCH');
  });

  test('the exam name and each cell open the card being read', async () => {
    const { onEditExam } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Edit the scheduling card for CT HEAD' }));
    expect(onEditExam).toHaveBeenLastCalledWith('CT HEAD', 'SCH');
    await userEvent.click(screen.getByRole('radio', { name: 'Clinical review' }));
    await userEvent.click(screen.getByRole('button', { name: 'Burleson (THB): Offered. Edit the clinical review card for CT HEAD' }));
    expect(onEditExam).toHaveBeenLastCalledWith('CT HEAD', 'CR');
    expect(onEditExam).toHaveBeenCalledTimes(2);
  });

  test('a disagreement is marked, said in words, and either card can be opened', async () => {
    const { onEditExam } = setup();
    const both = 'Scheduling: Not offered. Clinical review: Offered.';
    expect(screen.getByRole('button', { name: `Allen (THA): Not offered. ${both} Edit the scheduling card for MRI CARDIAC` })).toHaveAttribute('title', both);
    await userEvent.click(screen.getByRole('button', { name: 'Cards disagree: MRI CARDIAC, Allen (THA)' }));
    const box = screen.getByRole('dialog', { name: 'MRI CARDIAC, Allen (THA)' });
    expect(box).toHaveTextContent(both);
    await userEvent.click(within(box).getByRole('button', { name: 'Edit the clinical review card' }));
    expect(onEditExam).toHaveBeenCalledWith('MRI CARDIAC', 'CR');
  });

  test('a note opens from the keyboard, and Esc goes back to its marker', async () => {
    const { onEditExam } = setup();
    const marker = screen.getByRole('button', { name: 'Note: CT HEAD, Alliance (THAL)' });
    act(() => marker.focus());
    await userEvent.keyboard('{Enter}');
    const box = screen.getByRole('dialog', { name: 'CT HEAD, Alliance (THAL)' });
    expect(box).toHaveFocus();
    expect(within(box).getByRole('link', { name: /^the sheet/ })).toHaveAttribute('href', 'https://example.org/ct');
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(marker).toHaveFocus();
    expect(onEditExam).not.toHaveBeenCalled();
  });

  test('one Tab stop; arrow keys move between cells and exams', async () => {
    setup();
    const grid = screen.getByRole('grid');
    expect(grid.querySelectorAll('button[tabindex="0"]')).toHaveLength(1);
    act(() => screen.getByRole('button', { name: 'Edit the scheduling card for CT HEAD' }).focus());
    await userEvent.keyboard('{ArrowRight}{ArrowDown}');
    expect(document.activeElement).toHaveAccessibleName(/^Allen \(THA\): Not offered/);
    await userEvent.keyboard('{ArrowDown}');
    expect(document.activeElement).toHaveAccessibleName(/^Out of scope for every facility/);
    await userEvent.keyboard('{Control>}{Home}{/Control}');
    expect(document.activeElement).toHaveAccessibleName('Edit the scheduling card for CT HEAD');
    await userEvent.keyboard('{End}');
    expect(document.activeElement).toHaveAccessibleName(/^Burleson \(THB\): Offered/);
    expect(grid.querySelectorAll('button[tabindex="0"]')).toHaveLength(1);
  });
});

describe('finding exams', () => {
  test('search waits for a pause, says the count, and can be cleared', async () => {
    vi.useFakeTimers();
    setup();
    expect(screen.getByRole('status')).toHaveTextContent('Showing all 3 exams');
    fireEvent.change(screen.getByLabelText('Find an exam'), { target: { value: 'cardiac' } });
    expect(shownExams()).toHaveLength(3);
    act(() => { vi.advanceTimersByTime(250); });
    expect(shownExams()).toEqual(['MRI CARDIAC']);
    expect(screen.getByRole('status')).toHaveTextContent('Showing 1 of 3 exams');
    expect(document.querySelectorAll('tbody button[tabindex="0"]')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(shownExams()).toHaveLength(3);
    expect(screen.getByLabelText('Find an exam')).toHaveValue('');
    expect(screen.getByLabelText('Find an exam')).toHaveFocus();
  });

  test('type, disagree and not offered', async () => {
    setup();
    await userEvent.selectOptions(screen.getByLabelText('Exam type'), 'MRI');
    expect(shownExams()).toEqual(['MRI CARDIAC']);
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Only exams where Scheduling and Clinical review disagree (1)' }));
    expect(shownExams()).toEqual(['MRI CARDIAC']);
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Only exams some facility does not offer' }));
    expect(shownExams()).toEqual(['MRI CARDIAC', 'PET CT']);
    await userEvent.selectOptions(screen.getByLabelText('Exam type'), 'CT / NM');
    await userEvent.click(screen.getByRole('button', { name: 'Show every exam' }));
    expect(shownExams()).toHaveLength(3);
  });

  test('the choices are still there after going to a card and back', async () => {
    const { unmount, all } = setup();
    await userEvent.selectOptions(screen.getByLabelText('Exam type'), 'MRI');
    unmount();
    render(<AvailabilityOverview {...all} />);
    expect(shownExams()).toEqual(['MRI CARDIAC']);
  });
});

describe('one facility', () => {
  test('three lists with counts and notes', async () => {
    const { onEditExam } = setup();
    await userEvent.click(screen.getByRole('radio', { name: 'One facility' }));
    await userEvent.selectOptions(screen.getByLabelText('Facility'), 'Allen (THA)');
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Offered (1)', 'Not offered (1)', 'Out of scope (1)']);
    const not = screen.getByRole('list', { name: 'Not offered at Allen (THA)' });
    expect(not).toHaveTextContent('Scheduling: Not offered. Clinical review: Offered.');
    expect(screen.getByRole('list', { name: 'Out of scope at Allen (THA)' })).toHaveTextContent('Out of scope for every facility.');
    await userEvent.click(within(not).getByRole('button', { name: 'Edit the scheduling card for MRI CARDIAC' }));
    expect(onEditExam).toHaveBeenCalledWith('MRI CARDIAC', 'SCH');
    await userEvent.selectOptions(screen.getByLabelText('Facility'), 'Alliance (THAL)');
    expect(screen.getByRole('link', { name: /^the sheet/ })).toBeInTheDocument();
  });

  test('on a phone the grid becomes a list of exams that open', async () => {
    narrowScreen();
    const { onEditExam } = setup();
    expect(screen.queryByRole('grid')).toBeNull();
    const exam = screen.getByRole('button', { name: /^MRI CARDIAC/ });
    expect(exam).toHaveTextContent('Offered at 1 of 3');
    await userEvent.click(exam);
    expect(exam).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getAllByRole('heading', { level: 4 }).map((h) => h.textContent)).toEqual(['✕ Not offered (1)', 'OOS Out of scope (1)', '✓ Offered (1)']);
    await userEvent.click(screen.getByRole('button', { name: 'Edit the scheduling card for MRI CARDIAC' }));
    expect(onEditExam).toHaveBeenCalledWith('MRI CARDIAC', 'SCH');
    expect(screen.getByRole('radio', { name: 'By facility' })).toBeInTheDocument();
  });
});

describe('spreadsheet', () => {
  test('downloads what is on screen', async () => {
    let blob;
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (b) => { blob = b; return 'blob:x'; }, revokeObjectURL: () => {} }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    setup();
    await userEvent.selectOptions(screen.getByLabelText('Exam type'), 'MRI');
    await userEvent.click(screen.getByRole('button', { name: 'Download as a spreadsheet' }));
    expect(click).toHaveBeenCalledTimes(1);
    const text = await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.readAsText(blob);
    });
    expect(text.trim().split('\r\n')).toEqual([
      '"Exam","Exam type","Allen (THA)","Alliance (THAL)","Burleson (THB)","Notes","Where the two cards disagree"',
      '"MRI CARDIAC","MRI","Not offered","Offered","Out of scope","","Allen (THA): Scheduling: Not offered. Clinical review: Offered."',
    ]);
  });
});

describe('states', () => {
  test('loading, no cards, no facilities', () => {
    const { rerender, all } = setup({ ready: false });
    expect(screen.getByRole('status')).toHaveTextContent('Loading where exams are offered');
    rerender(<AvailabilityOverview {...all} ready dbProcedures={[]} />);
    expect(screen.getByText(/no exam cards yet/)).toBeInTheDocument();
    rerender(<AvailabilityOverview {...all} ready entityLinks={{}} />);
    expect(screen.getByText(/no facilities yet/)).toBeInTheDocument();
  });

  test('a card that cannot be read is listed with its edit link, not shown as offered', async () => {
    const { onEditExam } = setup({ dbProcedures: [...DOCS, BROKEN] });
    expect(shownExams()).not.toContain('CT OLD');
    const box = screen.getByText('Could not read these cards (1)').closest('details');
    await userEvent.click(within(box).getByRole('button', { name: 'Edit the scheduling card for CT OLD' }));
    expect(onEditExam).toHaveBeenCalledWith('CT OLD', 'SCH');
    await userEvent.click(screen.getByRole('radio', { name: 'Clinical review' }));
    await waitFor(() => expect(screen.getByText('No clinical review card (1)')).toBeInTheDocument());
  });
});
