// src/editor/OrderOptions.jsx — the order options table of a scheduling card.
import { useRowList } from './hooks';
import { Empty, RowTools, Said, TextField } from './parts';
import { short } from './words';

const BLANK = { visitType: '', code: '', cpt: '', contrast: '', instructions: '' };
const rowName = (r, i) => (r.visitType?.trim() ? `'${short(r.visitType)}'` : `order option ${i + 1}`);
const isBlank = (r) => !Object.keys(BLANK).some((k) => String(r[k] || '').trim());

export const OrderOptions = ({ rows, edit, offerUndo }) => {
  const { boxRef, said, update, add, move, remove } = useRowList({ field: 'orderOptions', rows, edit, offerUndo, rowName, isBlank });
  return (
    <div className="ed-list" ref={boxRef}>
      {!rows.length && <Empty>No order options: the card will not show this table.</Empty>}
      {rows.map((r, i) => {
        const context = `order option ${i + 1}`;
        const field = (key, label, extra) => (
          <TextField label={label} context={context} value={r[key]} onChange={(v) => update(i, { [key]: v })} className={`ed-f-${key}`} {...extra} />
        );
        return (
          <div key={i} className="ed-row" data-row={i} role="group" aria-label={`Order option ${i + 1}`}>
            <div className="ed-row-head">
              <span className="ed-row-title">Option {i + 1}</span>
              <RowTools name={rowName(r, i)} index={i} count={rows.length} onMove={move} onRemove={remove} />
            </div>
            <div className="ed-order-grid">
              {field('visitType', 'Visit type')}
              {field('code', 'Code')}
              {field('cpt', 'CPT codes')}
              {field('contrast', 'Contrast')}
              {field('instructions', 'Instructions', { multiline: true })}
            </div>
          </div>
        );
      })}
      <div className="ed-actions">
        <button type="button" className="ui-btn" data-add onClick={() => add({ ...BLANK })}>Add an order option</button>
      </div>
      <Said>{said}</Said>
    </div>
  );
};
