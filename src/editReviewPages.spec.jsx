// Editor, Entity Links, History and card parser behaviours behind the Edit /
// Review data-safety fixes (ER-02, ER-05, ER-06, ER-08, ER-13, ER-14).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useState } from 'react';
import { render, screen, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

afterEach(cleanup);

const mocks = vi.hoisted(() => ({ records: [], limits: [], auditedSet: vi.fn() }));

vi.mock('./firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn(), query: vi.fn(), orderBy: vi.fn(),
  limit: (n) => { mocks.limits.push(n); return n; },
  doc: vi.fn(), setDoc: vi.fn(), getDocs: vi.fn(),
  onSnapshot: (_q, next) => {
    const n = mocks.limits[mocks.limits.length - 1] ?? Infinity;
    const rows = mocks.records.slice(0, n);
    next({ forEach: (fn) => rows.forEach((r) => fn({ id: r.id, data: () => r })) });
    return () => {};
  },
}));
vi.mock('./audit', () => ({
  restoreAudit: vi.fn(), auditedSet: mocks.auditedSet, auditedDelete: vi.fn(), logEvent: vi.fn(), logBulk: vi.fn(),
}));

const { default: EditorPanel } = await import('./EditorPanel');
const { default: EntityLinksPage } = await import('./EntityLinksPage');
const { default: HistoryPage } = await import('./HistoryPage');
const { PAGE_SIZE } = await import('./pages/historySizes');
const { parseCard, parseCRCard } = await import('./cardParser');
const { buildCardHTML } = await import('./cardBuilder');
const { STANDARD_STAT_BULLETS } = await import('./standardCallouts');

beforeEach(() => {
  mocks.records = [];
  mocks.limits = [];
  mocks.auditedSet.mockReset().mockResolvedValue();
});

const Harness = ({ initial, entityLinks, onChange = () => {} }) => {
  const [value, setValue] = useState(initial);
  return <EditorPanel kind="SCH" value={value} entityLinks={entityLinks} onChange={(v) => { setValue(v); onChange(v); }} />;
};
const sch = (extra = {}) => ({
  procedureName: 'CT HEAD', modality: 'CT', orderOptions: [], sharedEntityNotes: [],
  entityMatrix: [{ entity: 'THA', performs: 'NO', notes: '' }, { entity: 'THOLD', performs: 'YES', notes: '' }],
  stat: ['s'], asap: ['a'], specialNeeds: ['n'], ...extra,
});

describe('entity matrix with Entity Links (ER-02)', () => {
  const links = { THA: { sch: '', cr: '' }, THB: { sch: '', cr: '' } };

  it('offers Remove only for codes that are not in Entity Links, and says they are dropped', () => {
    render(<Harness initial={sch()} entityLinks={links} />);
    expect(screen.queryByRole('button', { name: 'Remove Allen (THA) from this card' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Remove THOLD from this card' })).toBeInTheDocument();
    expect(screen.getByText(/THOLD is not on the Facilities tab, so it is left off the card/)).toBeInTheDocument();
  });

  it('refuses an unknown code with a visible message and adds a linked one', async () => {
    const onChange = vi.fn();
    render(<Harness initial={sch()} entityLinks={links} onChange={onChange} />);
    await userEvent.type(screen.getByLabelText('Facility code'), 'thzz{Enter}');
    expect(screen.getByRole('alert')).toHaveTextContent('THZZ is not on the Facilities tab');
    expect(onChange).not.toHaveBeenCalled();
    await userEvent.clear(screen.getByLabelText('Facility code'));
    await userEvent.type(screen.getByLabelText('Facility code'), 'thb{Enter}');
    expect(onChange.mock.calls.at(-1)[0].entityMatrix.map((r) => r.entity)).toEqual(['THA', 'THOLD', 'THB']);
  });

  it('keeps the old behaviour when the list is unknown', () => {
    render(<Harness initial={sch()} entityLinks={null} />);
    expect(screen.getByRole('button', { name: 'Remove Allen (THA) from this card' })).toBeInTheDocument();
  });
});

describe('empty STAT / ASAP / Special Needs (ER-14)', () => {
  it('shows the empty list as empty, with a button for the standard bullets', async () => {
    const onChange = vi.fn();
    render(<Harness initial={sch({ stat: [] })} onChange={onChange} />);
    await userEvent.click(screen.getByRole('button', { name: 'Open all' }));
    expect(screen.queryByLabelText('STAT orders, bullet 1')).toBeNull();
    expect(screen.getByText(/No bullets: the card will show “N\/A” in this box/)).toBeInTheDocument();
    // An empty box now reads back empty (src/cardRead.js), so there is nothing to work around.
    expect(screen.queryByText(/another box/)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'See the standard wording for STAT orders' }));
    await userEvent.click(screen.getByRole('button', { name: 'Use standard bullets for STAT orders' }));
    expect(onChange.mock.calls.at(-1)[0].stat).toEqual(STANDARD_STAT_BULLETS);
    expect(screen.getByLabelText('STAT orders, bullet 1')).toHaveValue(STANDARD_STAT_BULLETS[0]);
  });

  it('a card with bullets shows no empty-state hint', async () => {
    render(<Harness initial={sch()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Open all' }));
    expect(screen.queryByText(/No bullets/)).toBeNull();
    expect(screen.queryByRole('button', { name: /Use standard bullets/ })).toBeNull();
  });
});

describe('Facility link check (ER-05)', () => {
  const links = { THA: { sch: 'https://ok.example/a', cr: '' } };

  it('refuses javascript: and bare paths, accepts https', async () => {
    render(<EntityLinksPage entityLinks={links} />);
    const box = screen.getByLabelText('Allen (THA) Scheduling page');
    await userEvent.clear(box);
    await userEvent.type(box, 'javascript:alert(1)');
    expect(screen.getByRole('alert')).toHaveTextContent(/full web address starting with https:\/\//);
    expect(box).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('button', { name: 'Save Allen (THA)' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save all changes' })).toBeDisabled();

    await userEvent.clear(box);
    await userEvent.type(box, '/sites/x');
    expect(screen.getByRole('alert')).toBeInTheDocument();

    await userEvent.clear(box);
    await userEvent.type(box, 'https://ok.example/b');
    expect(screen.queryByRole('alert')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Save Allen (THA)' }));
    expect(mocks.auditedSet).toHaveBeenCalledWith('entityLinks', 'THA', { sch: 'https://ok.example/b', cr: '' }, { label: 'THA' });
  });

  it('a blank link is allowed', async () => {
    render(<EntityLinksPage entityLinks={links} />);
    await userEvent.clear(screen.getByLabelText('Allen (THA) Scheduling page'));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('button', { name: 'Save Allen (THA)' })).toBeEnabled();
  });
});

describe('History (ER-08, ER-13)', () => {
  const rec = (i, label, coll = 'procedures') => ({ id: `r${i}`, coll, docId: label.replace(/ \(.*$/, ''), label, action: 'update', before: { comment: 'a' }, after: { comment: 'b' } });

  it('per-card history matches the exam exactly, not by substring', () => {
    mocks.records = [
      rec(1, 'CT HEAD_SCH'), rec(2, 'CT HEAD_CR', 'reviews'), rec(3, 'CT HEAD_SCH (approve for publish)', 'publishState'),
      rec(4, 'CT HEAD BRAIN LAB_SCH'), rec(5, 'CT CHEST_SCH'),
    ];
    const onShowAll = vi.fn();
    render(<HistoryPage procedureBase="CT HEAD" onShowAll={onShowAll} />);
    const entries = screen.getAllByRole('button', { expanded: false });
    expect(entries).toHaveLength(3);
    expect(entries[0]).toHaveTextContent(/^CT HEAD.*Scheduling card/);
    expect(entries[1]).toHaveTextContent(/^CT HEAD.*Clinical review card/);
    expect(entries[2]).toHaveTextContent(/^CT HEADApproved to send to SharePoint/);
    expect(screen.queryByText('CT HEAD BRAIN LAB')).toBeNull();
    expect(screen.queryByText('CT CHEST')).toBeNull();
    expect(screen.getByRole('region', { name: 'History for CT HEAD' })).toBeInTheDocument();
  });

  it('says when the list is cut off and loads older records on request', async () => {
    mocks.records = Array.from({ length: PAGE_SIZE + 3 }, (_, i) => rec(i, `EXAM ${i}_SCH`));
    render(<HistoryPage />);
    expect(screen.getByRole('note')).toHaveTextContent(`newest ${PAGE_SIZE} changes`);
    await userEvent.type(screen.getByRole('searchbox'), `EXAM ${PAGE_SIZE + 1}`);
    expect(screen.queryByText(`EXAM ${PAGE_SIZE + 1}`)).toBeNull();
    expect(screen.getByRole('note')).toHaveTextContent('some matches may be missing');
    await userEvent.click(screen.getByRole('button', { name: 'Load older changes' }));
    expect(mocks.limits.at(-1)).toBe(PAGE_SIZE * 2);
    expect(screen.getByText(`EXAM ${PAGE_SIZE + 1}`)).toBeInTheDocument();
    expect(screen.queryByRole('note')).toBeNull();
    expect(screen.queryByRole('button', { name: /Load older/ })).toBeNull();
  }, 60000);

  it('per-card history with no match in the loaded page points at Load older', () => {
    mocks.records = Array.from({ length: PAGE_SIZE }, (_, i) => rec(i, `EXAM ${i}_SCH`));
    render(<HistoryPage procedureBase="CT HEAD" />);
    expect(screen.getByText(/No matching changes among the newest 500/)).toBeInTheDocument();
  }, 30000);
});

describe('card parser uses an inert document (ER-06)', () => {
  it('never creates elements in the page document', () => {
    const html = buildCardHTML(sch()) + '<img src="x" onerror="window.__pwned = 1">';
    const spy = vi.spyOn(document, 'createElement');
    const parsed = parseCard(html);
    parseCRCard(html);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
    expect(parsed.entityMatrix.map((r) => r.entity)).toEqual(['THA', 'THOLD']);
    expect(window.__pwned).toBeUndefined();
  });
});
