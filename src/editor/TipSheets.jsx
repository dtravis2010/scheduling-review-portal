// src/editor/TipSheets.jsx — the tip sheets linked from a clinical review card.
import { useMemo } from 'react';
import { useRowList } from './hooks';
import { Empty, RowTools, Said, TextField } from './parts';
import { SearchPicker } from './SearchPicker';
import { short } from './words';

const rowName = (r, i) => (r.title?.trim() ? `'${short(r.title)}'` : `tip sheet ${i + 1}`);
const isBlank = (r) => !String(r.title || '').trim() && !String(r.link || '').trim();

// The card builder only links addresses that start this way; any other text
// comes out as "No link".
const linkCaution = (link) => {
  const t = String(link || '').trim();
  if (!t) return 'No address yet: the card will say “No link”.';
  return /^(https?:\/\/|mailto:|\/)/i.test(t) ? '' : 'The card will say “No link”. Use the full address, starting with https://';
};

export const TipSheets = ({ rows, bank, edit, offerUndo }) => {
  const { boxRef, said, update, add, move, remove } = useRowList({ field: 'tipSheets', rows, edit, offerUndo, rowName, isBlank });
  const items = useMemo(() => {
    const links = new Set(rows.map((r) => r.link).filter(Boolean));
    return bank
      .map((b) => ({ id: b.id, name: b.displayName || b.id, detail: b.category || '', chosen: links.has(b.url), source: b }))
      .sort((a, b) => a.detail.localeCompare(b.detail) || a.name.localeCompare(b.name));
  }, [bank, rows]);
  return (
    <div className="ed-list" ref={boxRef}>
      {!rows.length && <Empty>No tip sheets: the card will not show this table.</Empty>}
      {rows.map((r, i) => (
        <div key={i} className="ed-row" data-row={i} role="group" aria-label={`Tip sheet ${i + 1}`}>
          <div className="ed-row-head">
            <span className="ed-row-title">Tip sheet {i + 1}</span>
            <RowTools name={rowName(r, i)} index={i} count={rows.length} onMove={move} onRemove={remove} />
          </div>
          <div className="ed-pair">
            <TextField label="Title" context={`tip sheet ${i + 1}`} value={r.title} onChange={(v) => update(i, { title: v })} />
            <TextField label="Web address" context={`tip sheet ${i + 1}`} placeholder="https://…" value={r.link} onChange={(v) => update(i, { link: v })} caution={linkCaution(r.link)} />
          </div>
        </div>
      ))}
      {bank.length > 0 && (
        <SearchPicker
          label="Add from the shared tip sheets"
          hint="Pick one and its title and address are filled in."
          placeholder="Type part of the title"
          items={items}
          onPick={({ source }) => add({ title: source.displayName, link: source.url }, { focus: false })}
        />
      )}
      <div className="ed-actions">
        <button type="button" className="ui-btn" data-add onClick={() => add({ title: '', link: '' })}>
          {bank.length > 0 ? 'Add one that is not in the list' : 'Add a tip sheet'}
        </button>
      </div>
      <Said>{said}</Said>
    </div>
  );
};
