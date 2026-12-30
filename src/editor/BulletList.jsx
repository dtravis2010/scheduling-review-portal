// src/editor/BulletList.jsx — a list of bullets, optionally with the standard
// wording for that box on offer.
import { useId, useState } from 'react';
import { useRowList } from './hooks';
import { Empty, GrowingText, RowTools, Said } from './parts';
import { plural, short } from './words';

// Shows the standard wording first; nothing is replaced until the button under it is pressed.
const StandardWording = ({ title, standard, count, onUse }) => {
  const [open, setOpen] = useState(false);
  const id = useId();
  const verb = open ? 'Hide' : 'See';
  return (
    <div className="ed-standard">
      <button type="button" className="ui-btn ui-btn--quiet" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)} aria-label={`${verb} the standard wording for ${title}`}>
        {verb} the standard wording
      </button>
      {open && (
        <div id={id} className="ed-standard-body">
          <ul>{standard.map((b) => <li key={b}>{b}</li>)}</ul>
          <p className="ui-hint">
            {count ? `Using it replaces the ${plural(count, 'bullet')} in this box.` : 'Using it fills this empty box.'}
          </p>
          <button type="button" className="ui-btn" onClick={onUse} aria-label={`Use standard bullets for ${title}`}>
            Use standard bullets
          </button>
        </div>
      )}
    </div>
  );
};

// title: shown as a heading when given; `name` is what buttons and labels call the list.
export const BulletList = ({ field, title, name = title, hint, empty, caution, placeholder, bullets, standard, edit, offerUndo }) => {
  const headingId = useId();
  const rowName = (b, i) => (String(b).trim() ? `'${short(b)}'` : `bullet ${i + 1} of ${name}`);
  const { boxRef, said, update, add, move, remove, replaceAll } = useRowList({
    field, rows: bullets, edit, offerUndo, rowName, isBlank: (b) => !String(b).trim(),
  });
  const isStandard = !!standard && JSON.stringify(standard) === JSON.stringify(bullets);
  return (
    <div className="ed-list" ref={boxRef} role="group" aria-labelledby={title ? headingId : undefined} aria-label={title ? undefined : name}>
      {title && <h4 id={headingId}>{title}</h4>}
      {hint && <p className="ui-hint">{hint}</p>}
      {isStandard && <p className="ed-same"><span aria-hidden="true">✓ </span>This is the standard wording.</p>}
      {!bullets.length && <Empty>{empty}</Empty>}
      {!bullets.length && caution && <p className="ed-caution">{caution}</p>}
      {bullets.map((b, i) => (
        <div key={i} className="ed-bullet" data-row={i}>
          <GrowingText aria-label={`${name}, bullet ${i + 1}`} placeholder={placeholder} value={b} onChange={(e) => update(i, e.target.value)} />
          <RowTools name={rowName(b, i)} index={i} count={bullets.length} onMove={move} onRemove={remove} />
        </div>
      ))}
      <div className="ed-actions">
        <button type="button" className="ui-btn" data-add onClick={() => add('')} aria-label={`Add a bullet to ${name}`}>Add a bullet</button>
      </div>
      {standard && !isStandard && (
        <StandardWording
          title={name}
          standard={standard}
          count={bullets.length}
          onUse={() => replaceAll([...standard], `${name} now has the standard bullets.`)}
        />
      )}
      <Said>{said}</Said>
    </div>
  );
};
