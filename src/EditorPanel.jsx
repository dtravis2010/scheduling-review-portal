// EditorPanel.jsx
// Structured editor for SCH and CR cards. Pass `kind="SCH"` or `kind="CR"`.
// Receives a `value` (parsed structure) and an `onChange(updated)` callback.

import React, { useState, useMemo, useId, useRef } from 'react';
import {
  STANDARD_STAT_BULLETS,
  STANDARD_ASAP_BULLETS,
  STANDARD_SPECIAL_NEEDS_BULLETS
} from './standardCallouts';
import {
  ORDERABLES_BANK,
  ORDERABLES_BY_NAME,
  modalityFieldToBucket
} from './orderablesBank';

const fieldLabelStyle = { display: 'block', fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--accent-blue, #60a5fa)', fontWeight: 700, marginBottom: 6 };

// A section heading. With `htmlFor` it is a real <label> for that field;
// without it (sections holding several fields) it is a plain heading whose
// `id` names the section's group.
const FieldLabel = ({ htmlFor, id, children }) => (
  htmlFor
    ? <label htmlFor={htmlFor} id={id} style={fieldLabelStyle}>{children}</label>
    : <div id={id} style={fieldLabelStyle}>{children}</div>
);

// Layout rules that need media queries (inline styles can't have them).
// Class names are prefixed `ep-` so they only touch this editor.
const EDITOR_CSS = `
.ep-pair { display: grid; grid-template-columns: 1fr 1fr; gap: 1rem; }
.ep-entity-row {
  display: grid; gap: 8px; align-items: center;
  grid-template-columns: 90px auto minmax(0, 1fr) 32px;
  grid-template-areas: "code status notes del";
}
.ep-entity-code { grid-area: code; }
.ep-entity-status { grid-area: status; }
.ep-entity-notes { grid-area: notes; min-width: 0; }
.ep-entity-del { grid-area: del; }
.ep-table { width: 100%; border-collapse: collapse; }
.ep-table td { padding: 4px; }
.ep-add-row { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
@media (max-width: 760px) {
  .ep-pair { grid-template-columns: 1fr; }
  .ep-entity-row {
    grid-template-columns: auto 1fr auto;
    grid-template-areas: "code status del" "notes notes notes";
    padding-bottom: 8px; border-bottom: 1px solid rgba(255,255,255,0.06);
  }
}
@media (max-width: 560px) {
  .ep-table, .ep-table tbody, .ep-table tr, .ep-table td { display: block; width: 100% !important; min-width: 0 !important; }
  .ep-table thead { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
  .ep-table tr { padding: 8px 0; border-bottom: 1px solid rgba(255,255,255,0.1); }
  .ep-table td[data-label]::before {
    content: attr(data-label); display: block; font-size: 0.7rem; text-transform: uppercase;
    letter-spacing: 0.05em; color: var(--text-muted, #94a3b8); font-weight: 700; margin-bottom: 2px;
  }
}
`;

const sectionWrap = {
  background: 'rgba(255,255,255,0.03)',
  border: '1px solid rgba(255,255,255,0.08)',
  borderRadius: '0.75rem',
  padding: '1rem 1.25rem',
  marginBottom: '1rem'
};

const inputStyle = {
  width: '100%',
  background: 'rgba(0,0,0,0.3)',
  border: '1px solid rgba(255,255,255,0.1)',
  borderRadius: '0.375rem',
  padding: '0.5rem 0.75rem',
  color: 'var(--text-primary, #f1f5f9)',
  fontSize: '0.875rem',
  fontFamily: 'inherit'
};

const textareaStyle = { ...inputStyle, minHeight: 60, resize: 'vertical', fontFamily: 'inherit' };

const btnStyle = {
  background: 'rgba(96,165,250,0.18)',
  border: '1px solid rgba(96,165,250,0.4)',
  color: '#93c5fd',
  borderRadius: '0.375rem',
  padding: '0.35rem 0.75rem',
  fontSize: '0.8rem',
  cursor: 'pointer',
  fontWeight: 600
};

const dangerBtnStyle = { ...btnStyle, background: 'rgba(248,113,113,0.18)', borderColor: 'rgba(248,113,113,0.4)', color: '#fca5a5' };

// `standard`: the standard bullets for this box (STAT / ASAP / Special Needs).
// An empty list is shown as empty, because that is what the card will show;
// "Use standard bullets" fills it in on purpose.
const BulletList = ({ label, bullets, onChange, standard }) => {
  const update = (i, v) => {
    const next = [...bullets];
    next[i] = v;
    onChange(next);
  };
  const add = () => onChange([...bullets, '']);
  const remove = (i) => onChange(bullets.filter((_, idx) => idx !== i));
  const headingId = useId();
  return (
    <div style={sectionWrap} role="group" aria-labelledby={headingId}>
      <FieldLabel id={headingId}>{label}</FieldLabel>
      {standard && !(bullets && bullets.length) && (
        <p style={{ fontSize: '0.8rem', color: '#fdba74', margin: '0 0 8px' }}>
          No bullets: this box will be empty on the card.
        </p>
      )}
      {(bullets || []).map((b, i) => (
        <div key={i} style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
          <textarea style={{ ...textareaStyle, minHeight: 44 }} aria-label={`${label}, bullet ${i + 1}`} value={b} onChange={(e) => update(i, e.target.value)} />
          <button type="button" style={{ ...dangerBtnStyle, alignSelf: 'flex-start' }} onClick={() => remove(i)} aria-label={`Delete bullet ${i + 1} from ${label}`} title="Delete this bullet"><span aria-hidden="true">&#10005;</span></button>
        </div>
      ))}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <button type="button" style={btnStyle} onClick={add}>+ Add bullet</button>
        {standard && !(bullets && bullets.length) && (
          <button type="button" style={btnStyle} onClick={() => onChange([...standard])} aria-label={`Use standard bullets for ${label}`}>
            Use standard bullets
          </button>
        )}
      </div>
    </div>
  );
};

const OrderOptionsTable = ({ rows, onChange }) => {
  const update = (i, field, v) => {
    const next = rows.map((r, idx) => idx === i ? { ...r, [field]: v } : r);
    onChange(next);
  };
  const add = () => onChange([...rows, { visitType: '', code: '', cpt: '', contrast: '', instructions: '' }]);
  const remove = (i) => onChange(rows.filter((_, idx) => idx !== i));
  const headerCell = { padding: '0.5rem', textAlign: 'left', fontSize: '0.7rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted, #94a3b8)', fontWeight: 700, borderBottom: '1px solid rgba(255,255,255,0.1)' };
  const headingId = useId();
  return (
    <div style={sectionWrap} role="group" aria-labelledby={headingId}>
      <FieldLabel id={headingId}>Order Options</FieldLabel>
      <div style={{ overflowX: 'auto' }}>
        <table className="ep-table" style={{ minWidth: 800 }}>
          <thead>
            <tr>
              <th style={headerCell}>Visit Type</th>
              <th style={{ ...headerCell, width: 80 }}>Code</th>
              <th style={{ ...headerCell, width: 200 }}>CPT Codes</th>
              <th style={{ ...headerCell, width: 180 }}>Contrast</th>
              <th style={headerCell}>Instructions</th>
              <th style={{ ...headerCell, width: 40 }}></th>
            </tr>
          </thead>
          <tbody>
            {(rows || []).map((r, i) => (
              <tr key={i}>
                <td data-label="Visit Type"><input style={inputStyle} aria-label={`Visit type, row ${i + 1}`} value={r.visitType} onChange={(e) => update(i, 'visitType', e.target.value)} /></td>
                <td data-label="Code"><input style={inputStyle} aria-label={`Code, row ${i + 1}`} value={r.code} onChange={(e) => update(i, 'code', e.target.value)} /></td>
                <td data-label="CPT Codes"><input style={inputStyle} aria-label={`CPT codes, row ${i + 1}`} value={r.cpt} onChange={(e) => update(i, 'cpt', e.target.value)} /></td>
                <td data-label="Contrast"><input style={inputStyle} aria-label={`Contrast, row ${i + 1}`} value={r.contrast} onChange={(e) => update(i, 'contrast', e.target.value)} /></td>
                <td data-label="Instructions"><textarea style={{ ...textareaStyle, minHeight: 40 }} aria-label={`Instructions, row ${i + 1}`} value={r.instructions} onChange={(e) => update(i, 'instructions', e.target.value)} /></td>
                <td style={{ verticalAlign: 'top' }}><button type="button" style={dangerBtnStyle} onClick={() => remove(i)} aria-label={`Delete order option row ${i + 1}`} title="Delete this row"><span aria-hidden="true">&#10005;</span></button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div style={{ marginTop: 8 }}>
        <button type="button" style={btnStyle} onClick={add}>+ Add row</button>
      </div>
    </div>
  );
};

const EpicOrderablesTable = ({ rows, onChange, modality }) => {
  const datalistId = useId();
  const [scopeAll, setScopeAll] = useState(false);

  const bucket = modalityFieldToBucket(modality);
  const filteredBank = useMemo(() => {
    if (scopeAll || !bucket) return ORDERABLES_BANK;
    const scoped = ORDERABLES_BANK.filter((o) => o.modalityBucket === bucket);
    // If the modality filter would hide everything, fall back to the full
    // bank so the user can still pick from outside the bucket.
    return scoped.length ? scoped : ORDERABLES_BANK;
  }, [bucket, scopeAll]);

  const updateRow = (i, patch) => {
    const next = rows.map((r, idx) => (idx === i ? { ...r, ...patch } : r));
    onChange(next);
  };
  const update = (i, field, v) => updateRow(i, { [field]: v });

  // Called when the orderable-name input changes. If the value matches a
  // bank entry (case-insensitive, full name), auto-fill contrast + Epic ID.
  // Otherwise just write the free-text value through.
  const onNameChange = (i, value) => {
    const hit = ORDERABLES_BY_NAME.get(value.trim().toUpperCase());
    if (hit) {
      updateRow(i, {
        orderableName: hit.fullName,
        contrast: hit.contrast || rows[i]?.contrast || '',
        epicId: hit.epicId,
      });
    } else {
      update(i, 'orderableName', value);
    }
  };

  const add = () => onChange([...rows, { orderableName: '', contrast: '', epicId: '' }]);
  const remove = (i) => onChange(rows.filter((_, idx) => idx !== i));
  const headerCell = { padding: '0.5rem', textAlign: 'left', fontSize: '0.7rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted, #94a3b8)', fontWeight: 700, borderBottom: '1px solid rgba(255,255,255,0.1)' };
  return (
    <div style={sectionWrap} role="group" aria-labelledby={`${datalistId}-heading`}>
      <FieldLabel id={`${datalistId}-heading`}>Epic Orderables / Exam Variants</FieldLabel>
      <div style={{ overflowX: 'auto' }}>
        <table className="ep-table" style={{ minWidth: 600 }}>
          <thead>
            <tr>
              <th style={headerCell}>Orderable Name</th>
              <th style={{ ...headerCell, width: 140 }}>Contrast</th>
              <th style={{ ...headerCell, width: 180 }}>Epic ID</th>
              <th style={{ ...headerCell, width: 40 }}></th>
            </tr>
          </thead>
          <tbody>
            {(rows || []).map((r, i) => (
              <tr key={i}>
                <td data-label="Orderable Name">
                  <input
                    style={inputStyle}
                    aria-label={`Orderable name, row ${i + 1}`}
                    list={datalistId}
                    placeholder="Type to search Epic LPF…"
                    value={r.orderableName}
                    onChange={(e) => onNameChange(i, e.target.value)}
                  />
                </td>
                <td data-label="Contrast"><input style={inputStyle} aria-label={`Contrast, orderable row ${i + 1}`} value={r.contrast} onChange={(e) => update(i, 'contrast', e.target.value)} /></td>
                <td data-label="Epic ID"><input style={inputStyle} aria-label={`Epic ID, row ${i + 1}`} value={r.epicId} onChange={(e) => update(i, 'epicId', e.target.value)} /></td>
                <td style={{ verticalAlign: 'top' }}><button type="button" style={dangerBtnStyle} onClick={() => remove(i)} aria-label={`Delete orderable row ${i + 1}`} title="Delete this row"><span aria-hidden="true">&#10005;</span></button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <datalist id={datalistId}>
        {filteredBank.map((o) => (
          <option key={o.epicId} value={o.fullName}>
            {`${o.fullName} — ${o.epicId}`}
          </option>
        ))}
      </datalist>
      <div style={{ marginTop: 8, display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <button type="button" style={btnStyle} onClick={add}>+ Add orderable</button>
        <span style={{ fontSize: '0.72rem', color: 'var(--text-muted, #94a3b8)' }}>
          {bucket
            ? `Bank: ${filteredBank.length} ${scopeAll ? 'orderables (all modalities)' : `${bucket} orderables`}`
            : `Bank: ${filteredBank.length} orderables`}
          {' — start typing an orderable name to search; Contrast and Epic ID fill in when you pick one.'}
        </span>
        {bucket && (
          <label style={{ fontSize: '0.72rem', color: 'var(--text-muted, #94a3b8)', display: 'inline-flex', gap: 6, alignItems: 'center', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={scopeAll}
              onChange={(e) => setScopeAll(e.target.checked)}
            />
            Show all modalities
          </label>
        )}
      </div>
    </div>
  );
};

const TipSheetsTable = ({ rows, onChange, bank = [] }) => {
  const update = (i, field, v) => {
    const next = rows.map((r, idx) => idx === i ? { ...r, [field]: v } : r);
    onChange(next);
  };
  const add = () => onChange([...rows, { title: '', link: '' }]);
  const remove = (i) => onChange(rows.filter((_, idx) => idx !== i));
  const addFromBank = (id) => {
    const item = bank.find((b) => b.id === id);
    if (!item) return;
    onChange([...rows, { title: item.displayName, link: item.url }]);
  };
  // Group bank items by category for an <optgroup>'d <select>
  const bankByCategory = (() => {
    const order = ['General','CT','MRI','Fluoro','Breast & Dexa','Ultrasound','Vascular Ultrasound'];
    const map = {};
    for (const b of bank) (map[b.category || 'General'] ??= []).push(b);
    for (const k of Object.keys(map)) map[k].sort((a, b) => a.displayName.localeCompare(b.displayName));
    return order.filter((k) => map[k]).concat(Object.keys(map).filter((k) => !order.includes(k))).map((k) => [k, map[k]]);
  })();
  const headerCell = { padding: '0.5rem', textAlign: 'left', fontSize: '0.7rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted, #94a3b8)', fontWeight: 700, borderBottom: '1px solid rgba(255,255,255,0.1)' };
  const headingId = useId();
  return (
    <div style={sectionWrap} role="group" aria-labelledby={headingId}>
      <FieldLabel id={headingId}>Pertinent Tip Sheets</FieldLabel>
      <div style={{ overflowX: 'auto' }}>
        <table className="ep-table" style={{ minWidth: 500 }}>
          <thead>
            <tr>
              <th style={headerCell}>Title</th>
              <th style={headerCell}>Link (URL)</th>
              <th style={{ ...headerCell, width: 40 }}></th>
            </tr>
          </thead>
          <tbody>
            {(rows || []).map((r, i) => (
              <tr key={i}>
                <td data-label="Title"><input style={inputStyle} aria-label={`Tip sheet title, row ${i + 1}`} value={r.title} onChange={(e) => update(i, 'title', e.target.value)} /></td>
                <td data-label="Link (URL)"><input style={inputStyle} aria-label={`Tip sheet link, row ${i + 1}`} placeholder="https://..." value={r.link} onChange={(e) => update(i, 'link', e.target.value)} /></td>
                <td style={{ verticalAlign: 'top' }}><button type="button" style={dangerBtnStyle} onClick={() => remove(i)} aria-label={`Delete tip sheet ${r.title ? `"${r.title}"` : `row ${i + 1}`}`} title="Delete this tip sheet"><span aria-hidden="true">&#10005;</span></button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div style={{ marginTop: 8, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <button type="button" style={btnStyle} onClick={add}>+ Add tip sheet</button>
        {bank && bank.length > 0 && (
          <select
            style={{ ...inputStyle, width: 'auto', maxWidth: 380 }}
            value=""
            onChange={(e) => { if (e.target.value) { addFromBank(e.target.value); e.target.value = ''; } }}
            aria-label="Add a tip sheet from the shared list"
            title="Pick a tip sheet from the shared list; the title and link fill in"
          >
            <option value="">+ Add from shared list…</option>
            {bankByCategory.map(([cat, items]) => (
              <optgroup key={cat} label={cat}>
                {items.map((b) => (
                  <option key={b.id} value={b.id}>{b.displayName}</option>
                ))}
              </optgroup>
            ))}
          </select>
        )}
      </div>
    </div>
  );
};

// `label` is what a screen reader hears; the visible text stays YES / NO / OOS.
const STATUS_PILLS = [
  { key: 'YES', label: 'Yes, performs this exam', activeBg: 'rgba(34,197,94,0.2)', activeColor: '#86efac', activeBorder: '#22c55e' },
  { key: 'NO', label: 'No, does not perform this exam', activeBg: 'rgba(239,68,68,0.2)', activeColor: '#fca5a5', activeBorder: '#ef4444' },
  { key: 'OOS', label: 'Out of scope for central scheduling', activeBg: 'rgba(255,102,0,0.2)', activeColor: '#fdba74', activeBorder: '#f97316' }
];

// Selected state is shown by a check mark, solid heavier border and full
// opacity, not by colour alone (unselected: dashed border, dimmed).
const pillStyle = (active, color) => ({
  padding: '0.25rem 0.6rem',
  border: active ? '2px solid' : '1px dashed',
  borderColor: active ? color.activeBorder : 'rgba(255,255,255,0.3)',
  borderRadius: '0.375rem',
  background: active ? color.activeBg : 'rgba(0,0,0,0.2)',
  color: active ? color.activeColor : 'var(--text-muted, #94a3b8)',
  opacity: active ? 1 : 0.75,
  fontWeight: active ? 800 : 600,
  fontSize: '0.72rem',
  cursor: 'pointer',
  whiteSpace: 'nowrap'
});

// One entity's YES / NO / OOS choice as a radio group: Tab reaches the
// selected option, arrow keys move and select (standard radio behaviour).
const PerformsChoice = ({ entity, value, onChange }) => {
  const refs = useRef([]);
  const selectedIdx = STATUS_PILLS.findIndex((p) => p.key === value);
  const tabStop = selectedIdx >= 0 ? selectedIdx : 0;
  const onKeyDown = (e, i) => {
    let next = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (i + 1) % STATUS_PILLS.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (i - 1 + STATUS_PILLS.length) % STATUS_PILLS.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = STATUS_PILLS.length - 1;
    if (next === null) return;
    e.preventDefault();
    onChange(STATUS_PILLS[next].key);
    refs.current[next]?.focus();
  };
  return (
    <div className="ep-entity-status" role="radiogroup" aria-label={`Does ${entity} perform this exam?`} style={{ display: 'flex', gap: 4 }}>
      {STATUS_PILLS.map((p, i) => {
        const active = value === p.key;
        return (
          <button
            key={p.key}
            ref={(el) => { refs.current[i] = el; }}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={`${entity}: ${p.label}`}
            title={p.label}
            tabIndex={i === tabStop ? 0 : -1}
            style={pillStyle(active, p)}
            onClick={() => onChange(p.key)}
            onKeyDown={(e) => onKeyDown(e, i)}
          >
            {active && <span aria-hidden="true">&#10003; </span>}{p.key}
          </button>
        );
      })}
    </div>
  );
};

// `entityLinks` (the Entity Links tab) is the list of entities every saved
// card gets: the card builder adds any linked entity that is missing (as YES)
// and drops any that is not linked. So, when that list is known:
//  - a linked entity can't be removed here (removing it would save it as YES);
//    set NO or OOS instead;
//  - a code that isn't linked can't be added (it would be dropped on save).
const EntityMatrixTable = ({ rows, onChange, entityLinks }) => {
  const linked = entityLinks && Object.keys(entityLinks).length > 0 ? entityLinks : null;
  const isLinked = (code) => !!linked && Object.prototype.hasOwnProperty.call(linked, code);
  const [newEntity, setNewEntity] = useState('');
  const [addError, setAddError] = useState('');
  const headingId = useId();
  const newEntityId = useId();

  const update = (i, field, v) => {
    const next = rows.map((r, idx) => idx === i ? { ...r, [field]: v } : r);
    onChange(next);
  };
  const remove = (i) => onChange(rows.filter((_, idx) => idx !== i));
  const addEntity = () => {
    const code = newEntity.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!code) return;
    if (rows.some(r => r.entity.toUpperCase() === code)) {
      setAddError(`${code} is already on this card.`);
      return;
    }
    if (linked && !isLinked(code)) {
      setAddError(`${code} is not on the Entity Links tab, so it would be dropped when you save. Add it on the Entity Links tab first.`);
      return;
    }
    onChange([...rows, { entity: code, performs: 'YES', notes: '' }]);
    setNewEntity('');
    setAddError('');
  };
  const handleKey = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addEntity();
    }
  };

  return (
    <div style={sectionWrap} role="group" aria-labelledby={headingId}>
      <FieldLabel id={headingId}>{`Entity Matrix (${rows?.length || 0} entities)`}</FieldLabel>
      <div style={{ fontSize: '0.72rem', color: 'var(--text-muted, #94a3b8)', marginBottom: 8 }}>
        For each entity: YES = performs this exam, NO = does not, OOS = out of scope for central scheduling. The chosen answer has a &#10003;.
        {linked && ' The entity list comes from the Entity Links tab: to show that an entity does not do this exam, choose NO or OOS.'}
      </div>
      <div style={{ display: 'grid', gap: 8 }}>
        {(rows || []).map((r, i) => (
          <div key={r.entity || i} className="ep-entity-row">
            <div className="ep-entity-code" style={{ fontWeight: 700, color: 'var(--accent-blue, #60a5fa)', fontSize: '0.85rem' }}>{r.entity}</div>
            <PerformsChoice entity={r.entity} value={r.performs} onChange={(v) => update(i, 'performs', v)} />
            <textarea
              className="ep-entity-notes"
              style={{ ...textareaStyle, minHeight: 36 }}
              aria-label={`${r.entity} notes`}
              placeholder="Notes for this entity (leave blank for none)"
              value={r.notes}
              onChange={(e) => update(i, 'notes', e.target.value)}
            />
            {isLinked(r.entity) ? (
              <span className="ep-entity-del" aria-hidden="true" />
            ) : (
              <button type="button" className="ep-entity-del" style={dangerBtnStyle} onClick={() => remove(i)} aria-label={`Remove ${r.entity} from this card`} title={`Remove ${r.entity} from this card`}><span aria-hidden="true">&#10005;</span></button>
            )}
            {linked && !isLinked(r.entity) && (
              <div style={{ gridColumn: '1 / -1', fontSize: '0.75rem', color: '#fdba74' }}>
                {r.entity} is not on the Entity Links tab, so it is left off the card when you save.
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="ep-add-row" style={{ marginTop: '0.75rem', borderTop: '1px solid rgba(255,255,255,0.06)', paddingTop: '0.75rem' }}>
        <label htmlFor={newEntityId} style={{ fontSize: '0.75rem', color: 'var(--text-muted, #94a3b8)', fontWeight: 600 }}>New entity code</label>
        <input
          id={newEntityId}
          style={{ ...inputStyle, width: 'min(100%, 180px)', textTransform: 'uppercase' }}
          placeholder="e.g. THXYZ"
          value={newEntity}
          onChange={(e) => { setNewEntity(e.target.value); setAddError(''); }}
          onKeyDown={handleKey}
          aria-invalid={addError ? true : undefined}
          aria-describedby={addError ? `${newEntityId}-err` : undefined}
        />
        <button type="button" style={btnStyle} onClick={addEntity}>+ Add entity</button>
        {addError && <span id={`${newEntityId}-err`} role="alert" style={{ fontSize: '0.75rem', color: '#fca5a5' }}>{addError}</span>}
      </div>
    </div>
  );
};

const OutOfScopeToggle = ({ value, onChange }) => {
  const isOOS = !!value.outOfScope;
  const reasonId = useId();
  const wrapStyle = {
    background: isOOS ? 'rgba(249,115,22,0.12)' : 'rgba(255,255,255,0.03)',
    border: `1px solid ${isOOS ? 'rgba(249,115,22,0.5)' : 'rgba(255,255,255,0.08)'}`,
    borderRadius: '0.75rem',
    padding: '1rem 1.25rem',
    marginBottom: '1rem'
  };
  return (
    <div style={wrapStyle}>
      <label style={{ display: 'flex', alignItems: 'flex-start', gap: '0.75rem', cursor: 'pointer' }}>
        <input
          type="checkbox"
          checked={isOOS}
          onChange={(e) => onChange({ ...value, outOfScope: e.target.checked })}
          style={{ marginTop: 4, cursor: 'pointer', width: 18, height: 18 }}
        />
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 700, color: isOOS ? '#fdba74' : 'var(--text-primary, #f1f5f9)', fontSize: '0.95rem' }}>
            This procedure is OUT OF SCOPE for all entities
          </div>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted, #94a3b8)', marginTop: 4 }}>
            Use for procedures like CT biopsies that no entity schedules through the central team.
            When checked, the saved card collapses to a single OUT OF SCOPE banner — all other
            tables (Order Options, Entity Matrix, etc.) are hidden but data is preserved if you
            uncheck later.
          </div>
        </div>
      </label>
      {isOOS && (
        <div style={{ marginTop: '0.75rem' }}>
          <FieldLabel htmlFor={reasonId}>Reason / instruction shown on the Out of Scope banner</FieldLabel>
          <textarea
            id={reasonId}
            style={{ ...textareaStyle, minHeight: 60 }}
            placeholder="This procedure is Out of Scope for all entities. Transfer to entities."
            value={value.outOfScopeReason || ''}
            onChange={(e) => onChange({ ...value, outOfScopeReason: e.target.value })}
          />
        </div>
      )}
    </div>
  );
};

const HeaderFields = ({ value, onChange }) => {
  const update = (patch) => onChange({ ...value, ...patch });
  const id = useId();
  return (
    <>
      <div style={sectionWrap}>
        <FieldLabel htmlFor={`${id}-name`}>Procedure Name</FieldLabel>
        <input id={`${id}-name`} style={inputStyle} value={value.procedureName || ''} onChange={(e) => update({ procedureName: e.target.value })} />
      </div>

      <div className="ep-pair">
        <div style={sectionWrap}>
          <FieldLabel htmlFor={`${id}-modality`}>Modality (short)</FieldLabel>
          <input id={`${id}-modality`} style={inputStyle} placeholder="CT, MRI, etc." value={value.modality || ''} onChange={(e) => update({ modality: e.target.value })} />
        </div>
        <div style={sectionWrap}>
          <FieldLabel htmlFor={`${id}-image`}>Header Image URL (optional)</FieldLabel>
          <input id={`${id}-image`} style={inputStyle} placeholder="/sites/.../my-image.jpg" value={value.headerImage || ''} onChange={(e) => update({ headerImage: e.target.value })} />
        </div>
      </div>

      <div style={sectionWrap}>
        <FieldLabel htmlFor={`${id}-blurb`}>Modality / Description blurb</FieldLabel>
        <textarea id={`${id}-blurb`} style={textareaStyle} placeholder="e.g. CCTA utilizes contrast dye to visualize coronary arteries..." value={value.modalityDescription || ''} onChange={(e) => update({ modalityDescription: e.target.value })} />
      </div>
    </>
  );
};

const SCHEditor = ({ value, onChange, entityLinks }) => {
  const update = (patch) => onChange({ ...value, ...patch });
  const isOOS = !!value.outOfScope;
  return (
    <div>
      <OutOfScopeToggle value={value} onChange={onChange} />
      <HeaderFields value={value} onChange={onChange} />
      {!isOOS && (
        <>
          <OrderOptionsTable rows={value.orderOptions || []} onChange={(rows) => update({ orderOptions: rows })} />
          <BulletList label="Shared Entity Notes (apply to all performing entities)" bullets={value.sharedEntityNotes || []} onChange={(b) => update({ sharedEntityNotes: b })} />
          <EntityMatrixTable rows={value.entityMatrix || []} onChange={(rows) => update({ entityMatrix: rows })} entityLinks={entityLinks} />
          <div className="ep-pair">
            <BulletList
              label="STAT Orders bullets"
              bullets={value.stat || []}
              standard={STANDARD_STAT_BULLETS}
              onChange={(b) => update({ stat: b })}
            />
            <BulletList
              label="ASAP / Same Day / Next Day (Non-STAT) bullets"
              bullets={value.asap || []}
              standard={STANDARD_ASAP_BULLETS}
              onChange={(b) => update({ asap: b })}
            />
          </div>
          <BulletList
            label="Special Needs bullets"
            bullets={value.specialNeeds || []}
            standard={STANDARD_SPECIAL_NEEDS_BULLETS}
            onChange={(b) => update({ specialNeeds: b })}
          />
        </>
      )}
    </div>
  );
};

const CREditor = ({ value, onChange, tipSheetsBank, entityLinks }) => {
  const update = (patch) => onChange({ ...value, ...patch });
  const isOOS = !!value.outOfScope;
  const id = useId();
  return (
    <div>
      <OutOfScopeToggle value={value} onChange={onChange} />
      <HeaderFields value={value} onChange={onChange} />
      {!isOOS && (
        <>
          <div style={sectionWrap}>
            <FieldLabel htmlFor={`${id}-desc`}>Description / Overview</FieldLabel>
            <textarea id={`${id}-desc`} style={{ ...textareaStyle, minHeight: 80 }} placeholder="A brief description of the exam..." value={value.description || ''} onChange={(e) => update({ description: e.target.value })} />
          </div>
          <EpicOrderablesTable rows={value.epicOrderables || []} onChange={(rows) => update({ epicOrderables: rows })} modality={value.modality} />
          <TipSheetsTable rows={value.tipSheets || []} onChange={(rows) => update({ tipSheets: rows })} bank={tipSheetsBank || []} />
          <div style={sectionWrap}>
            <FieldLabel htmlFor={`${id}-notes`}>Standard CR Notes</FieldLabel>
            <textarea id={`${id}-notes`} aria-describedby={`${id}-notes-tip`} style={{ ...textareaStyle, minHeight: 100 }} value={value.standardCRNotes || ''} onChange={(e) => update({ standardCRNotes: e.target.value })} />
            <div id={`${id}-notes-tip`} style={{ fontSize: 11, color: '#9aa5b1', marginTop: 6 }}>
              Tip: blank lines make paragraph breaks. Start a line with{' '}
              <code style={{ background: '#1f2937', color: '#e2e8f0', padding: '1px 5px', borderRadius: 3 }}>- </code>{' '}
              or{' '}
              <code style={{ background: '#1f2937', color: '#e2e8f0', padding: '1px 5px', borderRadius: 3 }}>* </code>{' '}
              to make a bullet.
            </div>
          </div>
          <EntityMatrixTable rows={value.entityMatrix || []} onChange={(rows) => update({ entityMatrix: rows })} entityLinks={entityLinks} />
        </>
      )}
    </div>
  );
};

const EditorPanel = ({ value, onChange, kind = 'SCH', tipSheetsBank = [], entityLinks = null }) => (
  <>
    <style>{EDITOR_CSS}</style>
    {kind === 'CR'
      ? <CREditor value={value} onChange={onChange} tipSheetsBank={tipSheetsBank} entityLinks={entityLinks} />
      : <SCHEditor value={value} onChange={onChange} entityLinks={entityLinks} />}
  </>
);

export default EditorPanel;
