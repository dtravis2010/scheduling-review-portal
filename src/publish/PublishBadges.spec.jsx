// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import PublishBadges from './PublishBadges';

afterEach(cleanup);

describe('publish badges on a card', () => {
  test('changed card: badge, then approve with a suggested name', async () => {
    const onApprove = vi.fn().mockResolvedValue();
    const { container } = render(<PublishBadges page="CR" hash="h2" state={{ publishedHash: 'h1' }} onApprove={onApprove} />);
    expect(screen.getByText('Changed since publish')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Approve for publish' }));
    const options = [...container.querySelectorAll('datalist option')].map((o) => o.value);
    expect(options).toEqual(['Priscilla Adjamine', 'Jenna Walters-Child']);
    await userEvent.type(screen.getByLabelText("Approver's name"), 'Jenna Walters-Child');
    await userEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(onApprove).toHaveBeenCalledWith('Jenna Walters-Child', 'h2');
  });

  test('approved for the current content', () => {
    render(<PublishBadges page="SCH" hash="h2" state={{ publishedHash: 'h1', approvedHash: 'h2', approvedBy: 'Elizabeth Flores' }} onApprove={() => {}} />);
    expect(screen.getByText(/Approved — Elizabeth Flores/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve for publish' })).toBeNull();
  });

  test('an edit after approval voids it', () => {
    render(<PublishBadges page="SCH" hash="h3" state={{ publishedHash: 'h1', approvedHash: 'h2', approvedBy: 'Elizabeth Flores' }} onApprove={() => {}} />);
    expect(screen.getByText(/Approval void/)).toBeInTheDocument();
    expect(screen.queryByText(/Approved —/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Approve for publish' })).toBeInTheDocument();
  });

  test('published and unchanged: no badges', () => {
    const { container } = render(<PublishBadges page="SCH" hash="h1" state={{ publishedHash: 'h1', approvedHash: 'h1' }} onApprove={() => {}} />);
    expect(container.textContent).toContain('Approved');
    expect(screen.queryByText('Changed since publish')).toBeNull();
  });
});
