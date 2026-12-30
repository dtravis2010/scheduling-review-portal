// The site header by keyboard: the small-screen menu and "Skip to content".
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SiteHeader from './SiteHeader';

afterEach(cleanup);

const LINKS = [
  { id: 'find', label: 'Find an exam', href: '#find' },
  { id: 'help', label: 'Help', href: '#help' },
];
const menu = () => screen.getByRole('button', { name: 'Menu' });

describe('SiteHeader', () => {
  it('opens and closes the menu; Esc closes it and keeps focus on the button', async () => {
    const user = userEvent.setup();
    render(<SiteHeader links={LINKS} current="find" />);
    expect(menu()).toHaveAttribute('aria-expanded', 'false');
    await user.click(menu());
    expect(menu()).toHaveAttribute('aria-expanded', 'true');
    screen.getByRole('link', { name: 'Help' }).focus();
    await user.keyboard('{Escape}');
    expect(menu()).toHaveAttribute('aria-expanded', 'false');
    expect(menu()).toHaveFocus();
  });

  it('closes the menu when a link is followed', async () => {
    const user = userEvent.setup();
    render(<SiteHeader links={LINKS} current="find" />);
    await user.click(menu());
    await user.click(screen.getByRole('link', { name: 'Help' }));
    expect(menu()).toHaveAttribute('aria-expanded', 'false');
  });

  it('"Skip to content" comes first, moves focus to the page, and keeps the address', async () => {
    const user = userEvent.setup();
    const before = window.location.hash;
    render(<><SiteHeader links={LINKS} current="find" /><main>Page</main></>);
    await user.tab();
    expect(screen.getByRole('link', { name: 'Skip to content' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('main')).toHaveFocus();
    expect(window.location.hash).toBe(before);
  });
});
