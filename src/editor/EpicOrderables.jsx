// src/editor/EpicOrderables.jsx — the Epic orderables of a clinical review card.
import { useMemo, useState } from 'react';
import { ORDERABLES_BANK, ORDERABLES_BY_NAME, modalityFieldToBucket } from '../orderablesBank';
import { useRowList } from './hooks';
import { Empty, RowTools, Said, TextField } from './parts';
import { SearchPicker } from './SearchPicker';
import { short } from './words';

const rowName = (r, i) => (r.orderableName?.trim() ? `'${short(r.orderableName)}'` : `orderable ${i + 1}`);
const isBlank = (r) => !['orderableName', 'contrast', 'epicId'].some((k) => String(r[k] || '').trim());
const CONTRAST_WORD = { WITH: 'with contrast', WITHOUT: 'without contrast', 'W/WO': 'with and without contrast' };

export const EpicOrderables = ({ rows, modality, edit, offerUndo }) => {
  const { boxRef, said, update, add, move, remove } = useRowList({ field: 'epicOrderables', rows, edit, offerUndo, rowName, isBlank });
  const [everyType, setEveryType] = useState(false);
  const bucket = modalityFieldToBucket(modality);

  const items = useMemo(() => {
    const onCard = new Set(rows.map((r) => r.epicId).filter(Boolean));
    const scoped = bucket && !everyType ? ORDERABLES_BANK.filter((o) => o.modalityBucket === bucket) : ORDERABLES_BANK;
    // An exam type with nothing in the bank still gets the whole list to pick from.
    return (scoped.length ? scoped : ORDERABLES_BANK).map((o) => ({
      id: o.epicId,
      name: o.fullName,
      detail: [CONTRAST_WORD[o.contrast], o.epicId].filter(Boolean).join(' · '),
      chosen: onCard.has(o.epicId),
      source: o,
    }));
  }, [bucket, everyType, rows]);

  // Typing the exact name of a known orderable fills in its contrast and ID.
  const onName = (i, name) => {
    const hit = ORDERABLES_BY_NAME.get(name.trim().toUpperCase());
    update(i, hit
      ? { orderableName: hit.fullName, contrast: hit.contrast || rows[i].contrast || '', epicId: hit.epicId }
      : { orderableName: name });
  };

  return (
    <div className="ed-list" ref={boxRef}>
      {!rows.length && <Empty>No Epic orderables: the card will not show this table.</Empty>}
      {rows.map((r, i) => (
        <div key={i} className="ed-row" data-row={i} role="group" aria-label={`Orderable ${i + 1}`}>
          <div className="ed-row-head">
            <span className="ed-row-title">Orderable {i + 1}</span>
            <RowTools name={rowName(r, i)} index={i} count={rows.length} onMove={move} onRemove={remove} />
          </div>
          <div className="ed-epic-grid">
            <TextField label="Orderable name" context={`orderable ${i + 1}`} value={r.orderableName} onChange={(v) => onName(i, v)} />
            <TextField label="Contrast" context={`orderable ${i + 1}`} value={r.contrast} onChange={(v) => update(i, { contrast: v })} />
            <TextField label="Epic ID" context={`orderable ${i + 1}`} value={r.epicId} onChange={(v) => update(i, { epicId: v })} />
          </div>
        </div>
      ))}
      <SearchPicker
        label="Add an Epic orderable"
        hint="Pick one and its contrast and Epic ID are filled in."
        placeholder="Type part of the name or the Epic ID"
        items={items}
        onPick={({ source }) => add({ orderableName: source.fullName, contrast: source.contrast || '', epicId: source.epicId }, { focus: false })}
      >
        {bucket && (
          <label className="ed-check">
            <input type="checkbox" checked={everyType} onChange={(e) => setEveryType(e.target.checked)} />
            Search every exam type, not only {modality}
          </label>
        )}
      </SearchPicker>
      <div className="ed-actions">
        <button type="button" className="ui-btn" data-add onClick={() => add({ orderableName: '', contrast: '', epicId: '' })}>
          Add one that is not in the list
        </button>
      </div>
      <Said>{said}</Said>
    </div>
  );
};
