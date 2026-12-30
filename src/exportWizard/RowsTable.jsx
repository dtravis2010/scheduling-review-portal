// RowsTable.jsx — "See every row": what the bot will receive, a page at a time.
import { useDeferredValue, useMemo, useRef, useState } from 'react';
import { plural } from './words';
import { filterRows, SHOW, toDisplayRow } from './rowDisplay';
import { CellList } from './parts';

const PAGE = 25;

const Row = ({ row, onOpenCard }) => (
  <tr role="row">
    <th role="rowheader" scope="row" className="bew-cell-name">
      <a className="bew-link" href={row.href} onClick={onOpenCard}>{row.name}</a>
      <span className={`ui-chip ${row.outOfScope ? '' : 'ui-chip--info'}`}>{row.kind}</span>
      {row.needsReview && <span className="ui-chip ui-chip--attention">Needs review</span>}
      {row.reviewNote && <span className="bew-note">{row.reviewNote}</span>}
    </th>
    <td role="cell" data-label="Exam type">{row.type}</td>
    {row.outOfScope ? (
      <td role="cell" colSpan={3} data-label="Answer">
        {row.answer}
        {row.otherNames.length > 0 && <span className="bew-note"> Other names: {row.otherNames.join(', ')}</span>}
      </td>
    ) : (
      <>
        <td role="cell" data-label="Offered at">
          <strong>{row.offeredCount}</strong>
          {row.offered.length > 0 && <CellList items={row.offered} max={row.offeredEverywhere ? 0 : 3} what={`facilities for ${row.name}`} />}
        </td>
        <td role="cell" data-label="Facility exceptions">
          {row.exceptions.length ? (
            <CellList
              max={2}
              what={`exceptions for ${row.name}`}
              items={row.exceptions.map((e) => ({
                key: e.key,
                node: <>{e.facility && <strong>{e.facility}: {e.answer}{e.note ? '. ' : ''}</strong>}{e.note}</>,
              }))}
            />
          ) : 'None'}
        </td>
        <td role="cell" data-label="Other names">
          {row.otherNames.length ? <CellList items={row.otherNames} what={`names for ${row.name}`} /> : 'None'}
        </td>
      </>
    )}
  </tr>
);

export default function RowsTable({ rows, cards, onOpenCard }) {
  const [query, setQuery] = useState('');
  const [show, setShow] = useState(SHOW.ALL);
  const [type, setType] = useState('');
  const [page, setPage] = useState(0);
  const countRef = useRef(null);
  const typed = useDeferredValue(query);

  const display = useMemo(() => rows.map((r) => toDisplayRow(r, cards)).sort((a, b) => a.name.localeCompare(b.name)), [rows, cards]);
  const types = useMemo(() => [...new Set(display.map((r) => r.type).filter(Boolean))].sort(), [display]);
  const found = useMemo(() => filterRows(display, { query: typed, show, type }), [display, typed, show, type]);
  const pages = Math.max(1, Math.ceil(found.length / PAGE));
  const at = Math.min(page, pages - 1);
  const start = at * PAGE;
  // Back to the top of the new page; the button pressed may now be disabled.
  const turnTo = (n) => {
    setPage(n);
    countRef.current?.focus();
  };
  const change = (set) => (e) => { set(e.target.value); setPage(0); };

  return (
    <div className="bew-rows">
      <div className="bew-filters">
        <label className="ui-field">
          <span className="ui-label">Search the rows</span>
          <input
            type="search"
            className="ui-input"
            placeholder="Exam, other name or facility"
            value={query}
            onChange={change(setQuery)}
            // The first Esc clears the search; the next one closes the panel.
            onKeyDown={(e) => { if (e.key === 'Escape' && query) { e.stopPropagation(); e.preventDefault(); setQuery(''); setPage(0); } }}
          />
        </label>
        <label className="ui-field">
          <span className="ui-label">Show</span>
          <select className="ui-select" value={show} onChange={change(setShow)}>
            <option value={SHOW.ALL}>Every row</option>
            <option value={SHOW.EXAMS}>Exams</option>
            <option value={SHOW.OUT_OF_SCOPE}>Out of scope</option>
            <option value={SHOW.NEEDS_REVIEW}>Marked “Needs review”</option>
            <option value={SHOW.NOT_SET}>Facilities not set on the card</option>
          </select>
        </label>
        <label className="ui-field">
          <span className="ui-label">Exam type</span>
          <select className="ui-select" value={type} onChange={change(setType)}>
            <option value="">All types</option>
            {types.map((t) => <option key={t}>{t}</option>)}
          </select>
        </label>
      </div>
      <p ref={countRef} tabIndex={-1} role="status" className="bew-muted bew-row-count">
        {found.length ? `Showing ${start + 1} to ${Math.min(start + PAGE, found.length)} of ${plural(found.length, 'row')}` : 'No rows match. Try fewer words or a different filter.'}
      </p>
      {found.length > 0 && (
        // The roles repeat what the elements mean because the phone layout
        // changes their display, which makes some browsers drop the table.
        <table role="table" className="bew-table" aria-label="Rows in the file">
          <thead role="rowgroup">
            <tr role="row">
              {['Exam', 'Exam type', 'Offered at', 'Facility exceptions', 'Other names'].map((h) => <th key={h} role="columnheader" scope="col">{h}</th>)}
            </tr>
          </thead>
          <tbody role="rowgroup">
            {found.slice(start, start + PAGE).map((r) => <Row key={r.key} row={r} onOpenCard={onOpenCard} />)}
          </tbody>
        </table>
      )}
      {pages > 1 && (
        <nav className="bew-pager" aria-label="Pages of rows">
          <button type="button" className="ui-btn" disabled={at === 0} onClick={() => turnTo(at - 1)}>Previous</button>
          <span>Page {at + 1} of {pages}</span>
          <button type="button" className="ui-btn" disabled={at === pages - 1} onClick={() => turnTo(at + 1)}>Next page</button>
        </nav>
      )}
    </div>
  );
}
