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
});
