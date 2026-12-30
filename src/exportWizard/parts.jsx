// parts.jsx — small pieces the export steps share.
import { useId, useState } from 'react';

// Content is only drawn while open: some of these lists hold every exam.
export const Disclosure = ({ label, openLabel = label, children, className = '' }) => {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className={`bew-disclosure ${className}`}>
      <button type="button" className="ui-btn ui-btn--quiet bew-toggle" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}>
        <span aria-hidden="true">{open ? '▾' : '▸'}</span>
        {open ? openLabel : label}
      </button>
      {open && <div id={id}>{children}</div>}
    </div>
  );
};

const ExamLink = ({ item, onOpenCard }) => (
  item.href
    ? <a className="bew-link" href={item.href} onClick={onOpenCard}>{item.name}</a>
    : <span>{item.name}</span>
);

const FIRST = 5;

/** Exam names, each opening its card. `short` shows the first few and a button for the rest. */
export const ExamList = ({ items, onOpenCard, short = false, label }) => {
  const [all, setAll] = useState(!short);
  const shown = all ? items : items.slice(0, FIRST);
  return (
    <>
      <ul className="bew-names" aria-label={label}>
        {shown.map((item, i) => (
          <li key={`${item.key}-${i}`}>
            <ExamLink item={item} onOpenCard={onOpenCard} />
            {item.note && <span className="bew-note">{item.note}</span>}
          </li>
        ))}
      </ul>
      {short && items.length > FIRST && (
        <button type="button" className="ui-btn ui-btn--quiet bew-toggle" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${items.length}`}
        </button>
      )}
    </>
  );
};

/** A long list inside a table cell: the first few, then a button. */
export const CellList = ({ items, max = 3, what }) => {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, max);
  return (
    <>
      <ul className="bew-cell-list">
        {shown.map((item) => <li key={item.key || item}>{item.node || item}</li>)}
      </ul>
      {items.length > max && (
        <button type="button" className="ui-btn ui-btn--quiet bew-toggle" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? (max ? 'Show fewer' : 'Hide names') : max ? `${items.length - max} more` : 'Show names'}
          <span className="ui-visually-hidden"> {what}</span>
        </button>
      )}
    </>
  );
};
