// @vitest-environment jsdom
// Smoke test of the Edit / Review page with Firestore replaced by fixed data:
// header actions, tabs, filters and the SCH ≠ CR tag.
import { afterEach, describe, expect, test, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('./firebase', () => ({ db: {} }));

const { buildCardHTML, buildCRCardHTML } = await import('./cardBuilder');
const matrix = (thb) => [{ entity: 'THA', performs: 'YES', notes: '' }, { entity: 'THB', performs: thb, notes: '' }];
const procedures = [
  { Procedure: 'CT HEAD_SCH', ModalityId: 1, Entity0Id: 24, Scheduling_x0020_Instructions: buildCardHTML({ procedureName: 'CT HEAD', modality: 'CT', entityMatrix: matrix('YES'), orderOptions: [], sharedEntityNotes: [], stat: [], asap: [], specialNeeds: [] }) },
  { Procedure: 'CT HEAD_CR', ModalityId: 1, Entity0Id: 24, Clinical_x0020_Review_x0020_Notes: buildCRCardHTML({ procedureName: 'CT HEAD', modality: 'CT', entityMatrix: matrix('NO'), epicOrderables: [], tipSheets: [], standardCRNotes: '' }) },
  { Procedure: 'MRI BRAIN_SCH', ModalityId: 2, Entity0Id: 24, Scheduling_x0020_Instructions: buildCardHTML({ procedureName: 'MRI BRAIN', modality: 'MRI', entityMatrix: matrix('YES'), orderOptions: [], sharedEntityNotes: [], stat: [], asap: [], specialNeeds: [] }) },
];

vi.mock('firebase/firestore', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    collection: (_db, name) => name,
    onSnapshot: (name, ...rest) => {
      const cb = rest.find((x) => typeof x === 'function');
      const docs = name === 'procedures' ? procedures : [];
      cb({
        empty: docs.length === 0,
        metadata: { fromCache: false },
        forEach: (fn) => docs.forEach((d) => fn({ id: d.Procedure, data: () => d })),
      });
      return () => {};
    },
  };
});

const { default: App } = await import('./App.jsx');

afterEach(cleanup);

describe('Edit / Review page', () => {
  test('tabs, grouped exports, and the SCH ≠ CR filter', async () => {
    render(<App />);
    expect(screen.getByRole('tab', { name: 'Scheduling' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Clinical Review' })).toHaveAttribute('aria-selected', 'false');
    // Nothing approved: Export changes shows 0 once hashes are known, and is disabled.
    const exportBtn = await screen.findByRole('button', { name: /Export Scheduling changes \(0\)/ });
    expect(exportBtn).toBeDisabled();
    expect(screen.getByText(/Upload JSON Batch/)).toBeInTheDocument();

    await waitFor(() => expect(screen.getByText('SCH ≠ CR (1)')).toBeInTheDocument());
    expect(screen.getByRole('heading', { name: 'MRI BRAIN' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('checkbox', { name: /Only exams where Scheduling and Clinical Review disagree/ }));
    expect(screen.queryByRole('heading', { name: 'MRI BRAIN' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'CT HEAD' })).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Publish state' }), 'ready');
    expect(screen.getByText(/No procedures match your filters/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getByRole('heading', { name: 'MRI BRAIN' })).toBeInTheDocument();
  });
});
