// @vitest-environment jsdom
// The card editor forgets words that went with a changed answer once the
// card is saved ("NO - except weekends" changed to Offered).
import { describe, expect, test, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';

vi.mock('../../ui/feedback', () => ({ confirmDialog: async () => true, toast: () => {} }));

const { useCardEditor } = await import('./useCardEditor');
const { buildCardHTML, buildCRCardHTML } = await import('../../cardBuilder');
const { readCard } = await import('../../cardRead');

const LINKS = { THA: { sch: '', cr: '' }, THB: { sch: '', cr: '' } };
const stored = buildCardHTML({
  procedureName: 'CT HEAD', modality: 'CT', orderOptions: [], sharedEntityNotes: [], stat: [], asap: [], specialNeeds: [],
  entityMatrix: [{ entity: 'THA', performs: 'YES', notes: '' }, { entity: 'THB', performs: 'NO', notes: '' }],
}, LINKS).replace(/(THB[\s\S]*?<strong>)NO(<\/strong>)/, '$1NO - except weekends$2');

const setup = (onSave, sibling = null) => renderHook((p) => useCardEditor(p), {
  initialProps: {
    group: { baseName: 'CT HEAD' }, page: 'SCH', item: { Procedure: 'CT HEAD_SCH', Scheduling_x0020_Instructions: stored },
    sibling, contentHTML: stored, entityLinks: LINKS, entityLinksReady: true, startInEdit: true,
    onSaveProcedureContent: onSave, onUpdateReview: vi.fn(async () => {}),
  },
});
const answer = (performs) => (v) => ({ ...v, entityMatrix: v.entityMatrix.map((r) => (r.entity === 'THB' ? { ...r, performs } : r)) });

describe('dropped words after a save', () => {
  test('an out-of-scope save keeps no copy of them in the hidden answers', async () => {
    const onSave = vi.fn(async () => {});
    const { result } = setup(onSave);
    act(() => result.current.setValue((v) => ({ ...answer('YES')(v), outOfScope: true, outOfScopeReason: 'Not done here' })));
    await act(async () => { await result.current.save(); });
    const html = onSave.mock.calls[0][2];
    expect(html).not.toContain('except weekends');
    // Turned back in scope and set to NO again: a bare NO.
    const back = { ...readCard('SCH', html), outOfScope: false };
    expect(back.entityMatrix.find((r) => r.entity === 'THB').performsText).toBeUndefined();
  });

  test('Save and close closes although the words were cleared while the matching card was saving', async () => {
    let finish;
    // This card saves at once; the copy to the matching card takes a while.
    const onSave = vi.fn((procedure) => (procedure.endsWith('_CR') ? new Promise((resolve) => { finish = resolve; }) : Promise.resolve()));
    const crHtml = buildCRCardHTML({
      procedureName: 'CT HEAD', modality: 'CT', epicOrderables: [], tipSheets: [], standardCRNotes: '',
      entityMatrix: [{ entity: 'THA', performs: 'YES', notes: '' }, { entity: 'THB', performs: 'NO', notes: '' }],
    }, LINKS);
    const { result } = setup(onSave, { Procedure: 'CT HEAD_CR', Clinical_x0020_Review_x0020_Notes: crHtml });
    act(() => result.current.setValue(answer('YES')));
    let done;
    act(() => { done = result.current.saveAndClose(); });
    // The cleared words reach the screen before the matching card is saved.
    await act(async () => { await vi.waitFor(() => expect(finish).toBeTypeOf('function')); });
    await act(async () => { finish(); await done; });
    expect(onSave).toHaveBeenCalledTimes(2);
    expect(result.current.isOpen).toBe(false);
  });

  test('saving NO again after a save writes a bare NO', async () => {
    const onSave = vi.fn(async () => {});
    const { result } = setup(onSave);
    act(() => result.current.setValue(answer('YES')));
    await act(async () => { await result.current.save(); });
    act(() => result.current.setValue(answer('NO')));
    await act(async () => { await result.current.save(); });
    expect(onSave.mock.calls[1][2]).not.toContain('except weekends');
  });
});
