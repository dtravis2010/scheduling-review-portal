// src/availability/AvailabilityGrid.jsx: every exam against every facility.
//
// 250 exams x 20 facilities is 5,000 cells, so rows are memoised and the cells
// carry no handlers of their own: one click handler on the table reads which
// exam and facility was pressed.
import { memo, useCallback, useDeferredValue, useMemo, useRef, useState } from 'react';
import { ANSWERS, offeredTotals, PAGES, readCell } from './overviewData';
import CellDetails from './CellDetails';
import { useGridKeys } from './hooks';
import { NoteIcon } from './pieces';

const Cell = ({ row, facility, page }) => {
  const cell = readCell(row, facility.code, page);
  const more = cell.both ? ` ${cell.both}` : '';
  return (
    <td className={cell.both ? 'av-cell av-cell--disagree' : 'av-cell'}>
      <span className="av-cell-inner">
        <button
          type="button" tabIndex={-1} data-do="edit" className={`av-answer av-mark--${ANSWERS[cell.answer].tone}`}
          aria-label={`${facility.label}: ${cell.word}.${more} Edit the ${PAGES[page].card} for ${row.baseName}`}
          title={cell.both || cell.word}
        >
          {ANSWERS[cell.answer].symbol}
        </button>
        {(cell.note || cell.both) && (
          <button
            type="button" tabIndex={-1} data-do="details" data-code={facility.code} className="av-more-btn" aria-haspopup="dialog"
            aria-label={`${[cell.both && 'Cards disagree', cell.note && 'Note'].filter(Boolean).join(' and ')}: ${row.baseName}, ${facility.label}`}
          >
            {cell.both && <span className="av-flag" aria-hidden="true">!</span>}
            {cell.note && <NoteIcon />}
          </button>
        )}
      </span>
    </td>
  );
};

const Row = memo(function Row({ row, facilities, page }) {
  const card = row[page];
  return (
    <tr data-exam={row.baseName}>
      <th scope="row">
        <button type="button" tabIndex={-1} data-do="edit" className="av-exam" aria-label={`Edit the ${PAGES[page].card} for ${row.baseName}`}>
          {row.baseName}
        </button>
        {card.unlisted?.length > 0 && (
          <span className="av-unlisted">Also on this card, but not on the Facilities list: {card.unlisted.join(', ')}</span>
        )}
      </th>
      {card.status === 'oos' ? (
        <td className="av-oos" colSpan={facilities.length}>
          <div className="av-oos-inner">
            <button
              type="button" tabIndex={-1} data-do="edit" className="av-oos-btn"
              aria-label={`Out of scope for every facility. Edit the ${PAGES[page].card} for ${row.baseName}`}
            >
              Out of scope for every facility
            </button>
            {card.reason && <span>{card.reason}</span>}
          </div>
        </td>
      ) : facilities.map((f) => <Cell key={f.code} row={row} facility={f} page={page} />)}
    </tr>
  );
});

const Rows = memo(function Rows({ rows, facilities, page }) {
  return rows.map((r) => <Row key={r.baseName} row={r} facilities={facilities} page={page} />);
});

export default function AvailabilityGrid({ rows, facilities, page, onEditExam }) {
  const bodyRef = useRef(null);
  const [details, setDetails] = useState(null); // { baseName, code, button }
  // Drawing many rows can be interrupted by the next key press or click.
  const drawnRows = useDeferredValue(rows);
  const drawnPage = useDeferredValue(page);
  const totals = useMemo(() => offeredTotals(drawnRows, facilities, drawnPage), [drawnRows, facilities, drawnPage]);
  const keys = useGridKeys(bodyRef, drawnRows);

  const onClick = (e) => {
    const button = e.target.closest('button');
    if (!button) return;
    const { exam } = button.closest('tr').dataset;
    if (button.dataset.do === 'edit') onEditExam(exam, drawnPage);
    else setDetails({ baseName: exam, code: button.dataset.code, button });
  };

  const closeDetails = useCallback(() => setDetails(null), []);
  const openRow = details && drawnRows.find((r) => r.baseName === details.baseName);

  return (
    <>
      <p id="av-keys" className="ui-visually-hidden">Use the arrow keys to move between exams and facilities, and Enter to open a card.</p>
      <div className="av-scroll" onScroll={details ? closeDetails : undefined}>
        <table role="grid" className="av-grid" aria-label={`Where exams are offered, from the ${PAGES[drawnPage].card}s`} aria-describedby="av-keys">
          <thead>
            <tr>
              <th scope="col">Exam</th>
              {facilities.map((f) => (
                <th key={f.code} scope="col" title={f.label} abbr={f.label}>
                  {f.name}{f.name !== f.code && <span className="av-code"> ({f.code})</span>}
                </th>
              ))}
            </tr>
            <tr className="av-totals">
              <th scope="row">Exams offered, of {drawnRows.length} shown</th>
              {facilities.map((f) => <td key={f.code}>{totals[f.code]}</td>)}
            </tr>
          </thead>
          <tbody ref={bodyRef} onClick={onClick} onFocus={keys.onFocus} onKeyDown={keys.onKeyDown}>
            <Rows rows={drawnRows} facilities={facilities} page={drawnPage} />
          </tbody>
        </table>
      </div>
      {openRow && openRow[drawnPage].status !== 'oos' && (
        <CellDetails
          key={`${details.baseName}|${details.code}`} row={openRow} page={drawnPage} button={details.button}
          facility={facilities.find((f) => f.code === details.code)} onClose={closeDetails} onEditExam={onEditExam}
        />
      )}
    </>
  );
}
