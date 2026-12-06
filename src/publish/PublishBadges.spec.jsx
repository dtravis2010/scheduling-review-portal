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

  test('approved for the current content: ready to export', () => {
    render(<PublishBadges page="SCH" hash="h2" state={{ publishedHash: 'h1', approvedHash: 'h2', approvedBy: 'Elizabeth Flores' }} onApprove={() => {}} />);
    expect(screen.getByText('Ready to export — approved by Elizabeth Flores')).toBeInTheDocument();
    expect(screen.queryByText('Changed since publish')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Approve for publish' })).toBeNull();
  });

  test('an edit after approval voids it', () => {
    render(<PublishBadges page="SCH" hash="h3" state={{ publishedHash: 'h1', approvedHash: 'h2', approvedBy: 'Elizabeth Flores' }} onApprove={() => {}} />);
    expect(screen.getByText(/Approval void/)).toBeInTheDocument();
    expect(screen.queryByText(/Ready to export/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Approve for publish' })).toBeInTheDocument();
  });

  test('published and unchanged: only the Published badge', () => {
    const { container } = render(<PublishBadges page="SCH" hash="h1" state={{ publishedHash: 'h1', approvedHash: 'h1' }} onApprove={() => {}} />);
    expect(container.textContent).toBe('Published ✓');
  });

  test('read-only while editing: badges, no approve action', () => {
    render(<PublishBadges page="SCH" hash="h3" readOnly state={{ publishedHash: 'h1', approvedHash: 'h2', approvedBy: 'Elizabeth Flores' }} onApprove={() => {}} />);
    expect(screen.getByText(/Approval void/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve for publish' })).toBeNull();
  });
});
