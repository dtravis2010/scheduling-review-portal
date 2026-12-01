// A part of the page that fails to load shows a plain reload message, and a
// badly encoded #find link doesn't blank the page. Sample build, no Firebase.
import { lazy, Suspense } from 'react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import ErrorBoundary from './ErrorBoundary';
import Home from './Home';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/');
});

describe('page safety nets', () => {
  it('a code file that fails to download shows Reload instead of a blank page', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const Broken = lazy(() => Promise.reject(new Error('Failed to fetch dynamically imported module')));
    render(
      <ErrorBoundary>
        <Suspense fallback={<p>Loading…</p>}>
          <Broken />
        </Suspense>
      </ErrorBoundary>,
    );
    expect(await screen.findByText('This part of the page didn’t load')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reload the page' })).toBeInTheDocument();
  });

  it('a badly encoded exam link shows the list with a note', () => {
    window.history.replaceState(null, '', '/#find/%E0%A4%A');
    render(<Home />);
    expect(screen.getByRole('heading', { level: 1, name: 'Find an exam' })).toBeInTheDocument();
    expect(screen.getByText('That exam link didn’t match an exam. Search for it below.')).toBeInTheDocument();
  });
});
