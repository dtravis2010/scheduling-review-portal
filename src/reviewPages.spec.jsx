// History, Entity Links and Out of Scope pages: keyboard / screen-reader
// behaviour, with Firestore mocked out (nothing touches Firebase).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

afterEach(cleanup);

const mocks = vi.hoisted(() => ({ records: [], restoreAudit: vi.fn(), auditedSet: vi.fn() }));

vi.mock('./firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn(), query: vi.fn(), orderBy: vi.fn(), limit: vi.fn(),
  doc: vi.fn(), setDoc: vi.fn(), getDocs: vi.fn(),
  onSnapshot: (_q, next) => {
    next({ forEach: (fn) => mocks.records.forEach((r) => fn({ id: r.id, data: () => r })) });
    return () => {};
  },
}));
vi.mock('./audit', () => ({
  restoreAudit: mocks.restoreAudit,
  auditedSet: mocks.auditedSet,
  auditedDelete: vi.fn(),
  logEvent: vi.fn(),
  logBulk: vi.fn(),
}));

const { default: HistoryPage } = await import('./HistoryPage');
const { default: EntityLinksPage } = await import('./EntityLinksPage');
const { default: OutOfScopePage } = await import('./OutOfScopePage');

const LONG = 'CT VENOGRAM (ALL BODY PARTS I.E. HEAD, NECK, CHEST, ABDOMEN, PELVIS, EXTREMITY)_SCH';

beforeEach(() => {
  mocks.restoreAudit.mockReset().mockResolvedValue();
  mocks.auditedSet.mockReset().mockResolvedValue();
  mocks.records = [{
    id: 'rec1', coll: 'procedures', docId: LONG, label: LONG, action: 'update',
    before: { Procedure: 'OLD NAME' }, after: { Procedure: 'NEW NAME' },
  }];
});

describe('HistoryPage', () => {
  it('opens a row and reaches Restore with the keyboard only', async () => {
    const user = userEvent.setup();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<HistoryPage />);
    const head = screen.getByRole('button', { expanded: false, name: new RegExp(LONG.slice(0, 20).replace(/[()]/g, '\\$&')) });
    expect(head).toHaveAttribute('aria-controls', 'hist-rec1');

    await user.tab(); // search
    await user.tab(); // area filter
    await user.tab(); // row head
    expect(head).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(head).toHaveAttribute('aria-expanded', 'true');
    expect(document.getElementById('hist-rec1')).toBeInTheDocument();

    await user.tab();
    const restore = screen.getByRole('button', { name: /Restore this version/ });
    expect(restore).toHaveFocus();
    await user.keyboard(' ');
    expect(mocks.restoreAudit).toHaveBeenCalledWith(expect.objectContaining({ id: 'rec1' }));
  });

  it('shows long exam names in full', () => {
    render(<HistoryPage />);
    const name = screen.getByText(LONG);
    expect(name.style.whiteSpace).toBe('normal');
    expect(name.style.textOverflow).toBe('');
  });

  it('labels the search and filter', () => {
    render(<HistoryPage />);
    expect(screen.getByRole('searchbox', { name: /Search history/ })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Show changes to' })).toBeInTheDocument();
  });
});

describe('EntityLinksPage', () => {
  const links = { THAL: { sch: 'https://a', cr: '' }, THSW: { sch: '', cr: 'https://b' } };

  it('labels the add field and each link box', () => {
    render(<EntityLinksPage entityLinks={links} />);
    expect(screen.getByLabelText('New entity code')).toBeInTheDocument();
    expect(screen.getByLabelText('THAL scheduling page link')).toHaveValue('https://a');
    expect(screen.getByLabelText('THSW clinical review page link')).toHaveValue('https://b');
    expect(screen.getByRole('button', { name: 'Delete THSW' })).toBeInTheDocument();
  });

  it('lets the table scroll sideways with a minimum width', () => {
    render(<EntityLinksPage entityLinks={links} />);
    const table = screen.getByRole('table');
    expect(table.style.minWidth).toBe('720px');
    expect(table.parentElement.style.overflowX).toBe('auto');
    expect(screen.getByLabelText('THAL scheduling page link').style.minWidth).toBe('180px');
  });

  it('ties the add error to the field', async () => {
    const user = userEvent.setup();
    render(<EntityLinksPage entityLinks={links} />);
    await user.type(screen.getByLabelText('New entity code'), 'thal{Enter}');
    expect(screen.getByRole('alert')).toHaveTextContent('THAL already exists');
    expect(screen.getByLabelText('New entity code')).toHaveAccessibleDescription('THAL already exists');
  });
});

describe('OutOfScopePage', () => {
  const oos = { 'CT BIOPSY': { name: 'CT BIOPSY', modalityId: 1 } };

  it('labels the add fields and each row', () => {
    render(<OutOfScopePage oosProcedures={oos} />);
    expect(screen.getByLabelText('Procedure name')).toBeInTheDocument();
    expect(screen.getByLabelText('Modality')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Modality for CT BIOPSY' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove CT BIOPSY from the Out of Scope list' })).toBeInTheDocument();
    const table = screen.getByRole('table');
    expect(table.parentElement.style.overflowX).toBe('auto');
  });
});
