// Find an exam screen: shareable links, remembered facility, keyboard use,
// result pills and the empty state. Sample data only, no Firebase.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import FindExam from './FindExam';
import { getPublishedExams } from './examSource';

const FACILITY_KEY = 'findExam.facilityId';

afterEach(cleanup);

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, '', '/#find');
});

const show = (props = {}) => render(<FindExam reviewHref="#review" {...props} />);
const results = () => within(screen.getByRole('region', { name: 'Results' }));
const searchBox = () => screen.getByLabelText('Exam name or common wording');
// Opening an exam moves focus to its guidance a frame later. Wait for that before
// the next step, or the move can land in the middle of it.
const guidanceFocused = () => waitFor(() => expect(screen.getByRole('region', { name: 'Exam guidance' })).toHaveFocus());

describe('Find an exam', () => {
  it('puts the open exam in the address without a hashchange, keeping the search', async () => {
    const user = userEvent.setup();
    const onHash = vi.fn();
    window.addEventListener('hashchange', onHash);
    show();
    await user.type(searchBox(), 'knee');
    await user.click(results().getByRole('button', { name: /^MRI Knee/ }));

    expect(window.location.hash).toBe('#find/mri-knee');
    expect(onHash).not.toHaveBeenCalled();
    expect(searchBox()).toHaveValue('knee');

    await guidanceFocused();
    // Changing the search goes back to plain #find (the top result shows).
    await user.type(searchBox(), 's');
    expect(window.location.hash).toBe('#find');
    window.removeEventListener('hashchange', onHash);
  });

  it('opens the exam named in a #find/<id> link', () => {
    show({ initialExamId: 'ct-mako' });
    expect(screen.getByRole('heading', { level: 2, name: 'CT MAKO Knee/Hip Protocol' })).toBeInTheDocument();
  });

  it('remembers the facility between visits and ignores unknown stored values', async () => {
    const user = userEvent.setup();
    localStorage.setItem(FACILITY_KEY, 'NOPE');
    const first = show();
    expect(screen.getByLabelText('Facility')).toHaveValue('');
    await user.selectOptions(screen.getByLabelText('Facility'), 'LKS');
    expect(localStorage.getItem(FACILITY_KEY)).toBe('LKS');
    first.unmount();

    show();
    expect(screen.getByLabelText('Facility')).toHaveValue('LKS');
    await user.click(screen.getByRole('button', { name: 'Clear facility' }));
    expect(screen.getByLabelText('Facility')).toHaveValue('');
    expect(localStorage.getItem(FACILITY_KEY)).toBeNull();
  });

  it('still works when browser storage is blocked', () => {
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    show();
    expect(screen.getByLabelText('Facility')).toHaveValue('');
    get.mockRestore();
  });

  it('"/" jumps to the search box and Escape clears it', async () => {
    const user = userEvent.setup();
    show({ initialExamId: 'mri-knee' });
    await user.click(screen.getByRole('heading', { level: 1, name: 'Find an exam' }));
    await user.keyboard('/');
    await waitFor(() => expect(searchBox()).toHaveFocus());
    await user.keyboard('ct head');
    expect(searchBox()).toHaveValue('ct head');
    await user.keyboard('{Escape}');
    expect(searchBox()).toHaveValue('');
  });

  it('arrow down moves from the search box into the results', async () => {
    const user = userEvent.setup();
    show();
    await user.type(searchBox(), 'mri');
    await user.keyboard('{ArrowDown}');
    const items = results().getAllByRole('button');
    expect(items[0]).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(items[1]).toHaveFocus();
    await user.keyboard('{ArrowUp}{ArrowUp}');
    expect(searchBox()).toHaveFocus();
  });

  it('marks exams that need review and special protocols', () => {
    const exams = getPublishedExams().map((e) => (e.id === 'mri-knee' ? { ...e, needsReview: true } : e));
    show({ exams });
    const knee = results().getByRole('button', { name: /^MRI Knee/ });
    expect(within(knee).getByText('Needs review')).toBeInTheDocument();
    const mako = results().getByRole('button', { name: /^CT MAKO/ });
    expect(within(mako).getByText('Special protocol')).toBeInTheDocument();
    expect(within(mako).queryByText('Needs review')).toBeNull();
  });

  it('offers to widen the search when filters leave nothing', async () => {
    const user = userEvent.setup();
    show();
    await user.selectOptions(screen.getByLabelText('Exam type'), 'CT');
    await user.type(searchBox(), 'mri knee');
    expect(results().getByText(/No exams match “mri knee” in CT/)).toBeInTheDocument();
    await user.click(results().getByRole('button', { name: 'Search all exam types' }));
    expect(screen.getByLabelText('Exam type')).toHaveValue('');
    expect(results().getByRole('button', { name: /^MRI Knee/ })).toBeInTheDocument();
  });

  it('a link to an unknown exam shows the list with a note, not some other exam', () => {
    show({ initialExamId: 'no-such-exam' });
    expect(screen.getByText('That exam link didn’t match an exam. Search for it below.')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 2 })).toBeNull();
    expect(results().getAllByRole('button').length).toBeGreaterThan(1);
    expect(searchBox()).toHaveFocus();
  });

  it('shows the routine exam, not its special protocol, when nothing is picked', () => {
    const all = getPublishedExams();
    const mako = all.find((e) => e.id === 'ct-mako');
    // Rename the parent so the protocol sorts first.
    const parent = { ...all.find((e) => e.id === 'ct-lower-extremity'), name: 'CT Zz Lower Extremity' };
    show({ exams: [mako, parent] });
    expect(screen.getByRole('heading', { level: 2, name: 'CT Zz Lower Extremity' })).toBeInTheDocument();
    cleanup();

    // A protocol on its own is fine to show.
    show({ exams: [mako] });
    expect(screen.getByRole('heading', { level: 2, name: 'CT MAKO Knee/Hip Protocol' })).toBeInTheDocument();
  });

  it('names the open exam in the browser tab', async () => {
    const user = userEvent.setup();
    const view = show();
    expect(document.title).toBe('Find an exam');
    await user.click(results().getByRole('button', { name: /^MRI Knee/ }));
    expect(document.title).toBe('MRI Knee – Find an exam');
    view.unmount();
    expect(document.title).toBe('Find an exam');
  });

  it('announces the result count once typing pauses', async () => {
    const user = userEvent.setup();
    show();
    const live = document.querySelector('[aria-live="polite"]');
    const before = live.textContent;
    await user.type(searchBox(), 'knee');
    expect(live.textContent).toBe(before);
    await waitFor(() => expect(live.textContent).not.toBe(before), { timeout: 2000 });
    expect(live.textContent).toMatch(/^\d+ exams?$/);
  });

  it('Clear search puts focus back in the search box', async () => {
    const user = userEvent.setup();
    show();
    await user.type(searchBox(), 'knee');
    await user.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(searchBox()).toHaveValue('');
    expect(searchBox()).toHaveFocus();
  });

  it('Back to results returns focus to the exam that was open', async () => {
    const user = userEvent.setup();
    show();
    await user.type(searchBox(), 'mri');
    const items = results().getAllByRole('button');
    await user.click(items[1]);
    await guidanceFocused();
    await user.click(screen.getByRole('button', { name: '← Back to results' }));
    expect(items[1]).toHaveFocus();
  });

  it('symbols and filler words alone show every exam, plainly', async () => {
    const user = userEvent.setup();
    show();
    const total = getPublishedExams().filter((e) => e.active !== false).length;
    for (const q of ['%', '/', 'the']) {
      await user.clear(searchBox());
      await user.type(searchBox(), q);
      expect(document.querySelector('.result-count')).toHaveTextContent(`All ${total} exams`);
      expect(results().queryByText(/No exams match/)).toBeNull();
    }
  });

  it('Enter in the search box opens the top result and moves to its guidance', async () => {
    const user = userEvent.setup();
    show();
    await user.type(searchBox(), 'mri knee{Enter}');
    expect(window.location.hash).toBe('#find/mri-knee');
    await guidanceFocused();
  });

  it('the results list is one Tab stop; arrows, Home and End move in it', async () => {
    const user = userEvent.setup();
    show();
    await user.type(searchBox(), 'mri');
    const items = results().getAllByRole('button');
    expect(items.filter((b) => b.tabIndex === 0)).toHaveLength(1);
    await user.keyboard('{ArrowDown}{End}');
    expect(items[items.length - 1]).toHaveFocus();
    await user.keyboard('{Home}');
    expect(items[0]).toHaveFocus();
    // Tab leaves the list rather than walking every result.
    await user.tab();
    expect(items).not.toContain(document.activeElement);
  });

  it('an exam not offered at the chosen facility still opens, with where else it is offered', async () => {
    const user = userEvent.setup();
    localStorage.setItem(FACILITY_KEY, 'CHI');
    show();
    await user.type(searchBox(), 'bone scan');
    expect(document.querySelector('.result-count')).toHaveTextContent('0 exams at Cedar Hill Imaging · 1 not offered there');
    expect(results().getByText('Nuclear Medicine Bone Scan isn’t offered at Cedar Hill Imaging.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Nuclear Medicine Bone Scan' })).toBeInTheDocument();
    expect(document.querySelector('.facility-answer')).toHaveTextContent('Offered at: Northgate Medical Center, Lakeside Hospital, Westfield Hospital.');
  });

  it('lists facilities name first, sorted by name; one without a name shows its code', () => {
    show({ facilities: [{ id: 'THFW', name: 'Fort Worth (THFW)' }, { id: 'THF', name: 'Frisco (THF)' }, { id: 'THB', name: 'THB' }] });
    const options = [...screen.getByLabelText('Facility').options].map((o) => o.textContent);
    expect(options).toEqual(['All facilities', 'Fort Worth (THFW)', 'Frisco (THF)', 'THB']);
  });

  it('the facility Clear button comes after the menu, and Escape in a menu returns to search', async () => {
    const user = userEvent.setup();
    localStorage.setItem(FACILITY_KEY, 'LKS');
    show();
    const menu = screen.getByLabelText('Facility');
    const clear = screen.getByRole('button', { name: 'Clear facility' });
    expect(menu.compareDocumentPosition(clear) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    menu.focus();
    await user.keyboard('{Escape}');
    expect(searchBox()).toHaveFocus();
  });

  it('a second Escape in an empty search clears the facility for the next call', async () => {
    const user = userEvent.setup();
    localStorage.setItem(FACILITY_KEY, 'LKS');
    show();
    await user.type(searchBox(), 'knee');
    await user.keyboard('{Escape}');
    expect(screen.getByLabelText('Facility')).toHaveValue('LKS');
    await user.keyboard('{Escape}');
    expect(screen.getByLabelText('Facility')).toHaveValue('');
  });

  it('"/" works from the menus, Ctrl+K works anywhere, and "/" can be turned off', async () => {
    const user = userEvent.setup();
    show({ initialExamId: 'mri-knee' });
    screen.getByLabelText('Exam type').focus();
    await user.keyboard('/');
    await waitFor(() => expect(searchBox()).toHaveFocus());

    await user.click(screen.getByRole('button', { name: 'Turn off the / shortcut' }));
    expect(localStorage.getItem('findExam.slashShortcut')).toBe('off');
    screen.getByLabelText('Exam type').focus();
    await user.keyboard('/');
    expect(searchBox()).not.toHaveFocus();
    await user.keyboard('{Control>}k{/Control}');
    await waitFor(() => expect(searchBox()).toHaveFocus());
  });

  it('a link to a renamed exam fills the search with its old name', () => {
    show({ initialExamId: 'exam-mri-knee-left-old' });
    // The longest start of the old name that still finds something.
    expect(searchBox()).toHaveValue('mri knee left');
    expect(screen.getByText('That link is to an exam that was renamed or removed. Showing exams like “mri knee left”.')).toBeInTheDocument();
    expect(results().getByRole('button', { name: /^MRI Knee/ })).toBeInTheDocument();
  });

  it('no results: says what to do next, explains CPT codes, and keeps a long query in bounds', async () => {
    const user = userEvent.setup();
    show();
    await user.type(searchBox(), '70450');
    expect(results().getByText('Search by exam name. CPT codes aren’t searchable.')).toBeInTheDocument();
    expect(results().getByText(/Ask your supervisor before scheduling/)).toBeInTheDocument();
    await user.clear(searchBox());
    const long = 'zz'.repeat(50);
    await user.type(searchBox(), long);
    expect(results().getByText(/No exams match/).textContent).toContain(`${long.slice(0, 60)}…`);
    expect(searchBox()).toHaveAttribute('maxlength', '200');
  });

  it('wraps the page in a main landmark', () => {
    show();
    expect(screen.getByRole('main')).toBeInTheDocument();
  });

  it('suggests what to try when a search finds nothing', async () => {
    const user = userEvent.setup();
    show();
    await user.type(searchBox(), 'zzzz');
    expect(results().getByText('Things to try:')).toBeInTheDocument();
    expect(results().getByText(/just the body part/)).toBeInTheDocument();
  });
});
