// src/availability/CellDetails.jsx: the small box with a cell's note and, when
// the two cards disagree, both answers. Opened with a click, tap or Enter.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { otherCard, PAGES, readCell } from './overviewData';
import { CellNotes } from './pieces';

const GAP = 8;

export default function CellDetails({ row, facility, page, button, onClose, onEditExam }) {
  const boxRef = useRef(null);
  const [place, setPlace] = useState({ top: 0, left: 0 });
  const cell = readCell(row, facility.code, page);

  // Under the marker, or above it near the bottom of the window, and always on screen.
  useLayoutEffect(() => {
    const box = boxRef.current.getBoundingClientRect();
    const at = button.getBoundingClientRect();
    const below = at.bottom + GAP;
    const top = below + box.height > window.innerHeight ? Math.max(GAP, at.top - box.height - GAP) : below;
    const left = Math.max(GAP, Math.min(at.left, window.innerWidth - box.width - GAP));
    setPlace({ top, left });
    boxRef.current.focus({ preventScroll: true });
  }, [button]);

  useEffect(() => {
    const onDown = (e) => {
      if (!boxRef.current?.contains(e.target)) onClose();
    };
    document.addEventListener('pointerdown', onDown);
    window.addEventListener('resize', onClose);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      window.removeEventListener('resize', onClose);
    };
  }, [onClose]);

  const closeAndReturn = () => {
    onClose();
    button.focus();
  };

  return (
    <div
      ref={boxRef} className="av-details" role="dialog" aria-labelledby="av-details-title" tabIndex={-1} style={place}
      onKeyDown={(e) => { if (e.key === 'Escape') closeAndReturn(); }}
      onBlur={(e) => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) onClose(); }}
    >
      <h3 id="av-details-title">{row.baseName}, {facility.label}</h3>
      {!cell.both && <p>{PAGES[page].label}: {cell.word}</p>}
      <CellNotes cell={cell} />
      <div className="av-details-actions">
        <button type="button" className="ui-btn" onClick={() => onEditExam(row.baseName, page)}>Edit the {PAGES[page].card}</button>
        {cell.both && (
          <button type="button" className="ui-btn" onClick={() => onEditExam(row.baseName, otherCard(page))}>Edit the {PAGES[otherCard(page)].card}</button>
        )}
        <button type="button" className="ui-btn ui-btn--quiet" onClick={closeAndReturn}>Close</button>
      </div>
    </div>
  );
}
