// Find an exam navigation and result labels: followed links without losing the
// search, the phone's Back button, links in other letter case, and spelling
// guesses. Sample data only, no Firebase.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import FindExam from './FindExam';

afterEach(() => {
  cleanup();
  delete window.matchMedia;
  vi.restoreAllMocks();
});

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, '', '/#find');
});

const results = () => within(screen.getByRole('region', { name: 'Results' }));
const searchBox = () => screen.getByLabelText('Exam name or common wording');
const page = () => screen.getByRole('main');
const narrow = () => {
  window.matchMedia = (q) => ({ matches: q.includes('max-width'), media: q, addEventListener() {}, removeEventListener() {} });
};

describe('links and Back', () => {
  it('a link to an exam in other letter case opens it (FE-16)', () => {
    render(<FindExam reviewHref="#review" initialExamId="MRI-KNEE" />);
    expect(screen.getByRole('heading', { level: 2, name: /^MRI Knee/ })).toBeInTheDocument();
    expect(screen.queryByText(/didn’t match an exam/)).not.toBeInTheDocument();
  });

  it('a followed link opens its exam without clearing the search', async () => {
    const user = userEvent.setup();
    const view = render(<FindExam reviewHref="#review" navKey={0} />);
    await user.type(searchBox(), 'knee');
    view.rerender(<FindExam reviewHref="#review" initialExamId="ct-mako" navKey={1} />);
    expect(screen.getByRole('heading', { level: 2, name: 'CT MAKO Knee/Hip Protocol' })).toBeInTheDocument();
    expect(searchBox()).toHaveValue('knee');
  });

  it('on a phone, opening an exam adds a history entry and Back returns to the list with the search kept (FE-11)', async () => {
    narrow();
    const user = userEvent.setup();
    const view = render(<FindExam reviewHref="#review" navKey={0} />);
    await user.type(searchBox(), 'knee');
    const before = window.history.length;
    await user.click(results().getByRole('button', { name: /^MRI Knee/ }));
    expect(window.history.length).toBe(before + 1);
    expect(window.location.hash).toBe('#find/mri-knee');
    expect(page()).toHaveClass('find-page--detail');

    // The page's own Back button steps back in history (so Back isn't needed twice).
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => {});
    await user.click(screen.getByRole('button', { name: '← Back to results' }));
    expect(back).toHaveBeenCalledTimes(1);

    // The browser goes back to the list address: Home passes the new link.
    view.rerender(<FindExam reviewHref="#review" initialExamId="" navKey={1} />);
    expect(page()).toHaveClass('find-page--list');
    expect(searchBox()).toHaveValue('knee');
    expect(results().getByRole('button', { name: /^MRI Knee/ })).toHaveFocus();
  });

  it('on a wide screen, opening an exam only rewrites the address', async () => {
    const user = userEvent.setup();
    render(<FindExam reviewHref="#review" />);
    const before = window.history.length;
    await user.type(searchBox(), 'knee');
    await user.click(results().getByRole('button', { name: /^MRI Knee/ }));
    expect(window.history.length).toBe(before);
    expect(window.location.hash).toBe('#find/mri-knee');
  });
});

describe('result labels', () => {
  it('a spelling guess says "Close spelling match" (FE-08)', async () => {
    const user = userEvent.setup();
    render(<FindExam reviewHref="#review" />);
    await user.type(searchBox(), 'extremty');
    expect(results().getAllByText('Close spelling match').length).toBeGreaterThan(0);
    await user.clear(searchBox());
    await user.type(searchBox(), 'extremity');
    expect(results().queryByText('Close spelling match')).not.toBeInTheDocument();
  });
});
