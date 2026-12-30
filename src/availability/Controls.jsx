// src/availability/Controls.jsx: the search, choices and count above the lists.
import { useEffect, useRef, useState } from 'react';
import { ANSWERS, PAGES } from './overviewData';
import { useHeightVariable } from './hooks';
import { NoteIcon } from './pieces';

const SEARCH_DELAY = 200;

// Holds its own text so typing redraws only this box; the lists hear about it
// once the typing pauses.
const SearchBox = ({ initial, focusOnMount, onSearch }) => {
  const [text, setText] = useState(initial);
  const sent = useRef(initial);
  useEffect(() => {
    if (text === sent.current) return undefined;
    const timer = setTimeout(() => {
      sent.current = text;
      onSearch(text);
    }, SEARCH_DELAY);
    return () => clearTimeout(timer);
  }, [text, onSearch]);
  return (
    <div className="ui-field av-search">
      <label className="ui-label" htmlFor="av-search">Find an exam</label>
      <input
        id="av-search" className="ui-input" type="search" autoComplete="off" placeholder="For example CT head"
        value={text} onChange={(e) => setText(e.target.value)} autoFocus={focusOnMount}
      />
    </div>
  );
};

export const Choice = ({ legend, name, options, value, onChange }) => (
  <fieldset className="av-choice">
    <legend className="ui-label">{legend}</legend>
    <div className="av-choice-options">
      {options.map((o) => (
        <label key={o.value} className="av-choice-option">
          <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} />
          <span>{o.label}</span>
        </label>
      ))}
    </div>
  </fieldset>
);

const Check = ({ checked, onChange, children }) => (
  <label className="av-check">
    <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    <span>{children}</span>
  </label>
);

const Legend = () => (
  <p className="av-legend">
    {['YES', 'NO', 'OOS'].map((a) => (
      <span key={a}><span className={`av-mark av-mark--${ANSWERS[a].tone}`}>{ANSWERS[a].symbol}</span> {ANSWERS[a].word}</span>
    ))}
    <span><span className="av-legend-note"><NoteIcon /></span> Has a note</span>
    <span><span className="av-flag">!</span> Cards disagree</span>
  </p>
);

export default function Controls({
  narrow, layout, onLayout, page, onPage, filters, onFilters, onSearch, clearCount, onClear, filtered,
  types, disagreeCount, countText, onDownload, canDownload,
}) {
  const ref = useRef(null);
  useHeightVariable(ref, '--av-controls-height');
  const set = (patch) => onFilters({ ...filters, ...patch });
  const inPanel = [filters.type, filters.onlyDisagree, filters.onlyNotOffered].filter(Boolean).length;

  const download = (
    <button type="button" className="ui-btn av-download" onClick={onDownload} disabled={!canDownload}>Download as a spreadsheet</button>
  );
  const more = (
    <>
      <div className="ui-field av-type">
        <label className="ui-label" htmlFor="av-type">Exam type</label>
        <select id="av-type" className="ui-select" value={filters.type} onChange={(e) => set({ type: e.target.value })}>
          <option value="">All types</option>
          {types.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
      </div>
      <Choice
        legend="Card to read" name="av-page" value={page} onChange={onPage}
        options={Object.entries(PAGES).map(([value, p]) => ({ value, label: p.label }))}
      />
      <div className="av-checks">
        <Check checked={filters.onlyDisagree} onChange={(v) => set({ onlyDisagree: v })}>
          Only exams where Scheduling and Clinical review disagree ({disagreeCount})
        </Check>
        <Check checked={filters.onlyNotOffered} onChange={(v) => set({ onlyNotOffered: v })}>
          Only exams some facility does not offer
        </Check>
      </div>
    </>
  );

  return (
    <div className="av-controls" ref={ref}>
      <div className="av-controls-row">
        <Choice
          legend="Show" name="av-layout" value={layout} onChange={onLayout}
          options={narrow
            ? [{ value: 'facility', label: 'By facility' }, { value: 'all', label: 'By exam' }]
            : [{ value: 'all', label: 'All facilities' }, { value: 'facility', label: 'One facility' }]}
        />
        <SearchBox key={clearCount} initial={filters.query} focusOnMount={clearCount > 0} onSearch={onSearch} />
        {!narrow && more}
      </div>
      {narrow && (
        <details className="av-more">
          <summary>More choices{inPanel > 0 ? ` (${inPanel} on)` : ''}. Reading: {PAGES[page].label}</summary>
          <div className="av-more-body">{more}{download}</div>
        </details>
      )}
      <div className="av-controls-foot">
        <p role="status" className="av-count">{countText}</p>
        {filtered && <button type="button" className="ui-btn ui-btn--quiet" onClick={onClear}>Clear filters</button>}
        {!narrow && layout === 'all' && <Legend />}
        {!narrow && download}
      </div>
    </div>
  );
}
