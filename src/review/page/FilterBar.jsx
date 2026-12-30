// src/review/page/FilterBar.jsx — find and filter the exam list: the "At a
// glance" numbers, the bar that stays in view, and the line that says what is shown.
import { useEffect, useId, useRef, useState } from 'react';
import { MODALITY_NAME } from '../../modalities';
import { PUBLISH_FILTERS } from '../../reviewHelpers';
import { MODALITY_MAP } from '../shared';
import { DEFAULT_FILTERS, isNarrowed } from './filters';
import ScrollStrip from './ScrollStrip';
import { useNarrowScreen } from './useNarrowScreen';
import { useStickyHeight } from './useStickyHeight';

const DISAGREE = 'Scheduling and Clinical review disagree';
const STATUSES = [['pending', 'To review'], ['finished', 'Reviewed'], ['all', 'All']];
const MAIN_SHAREPOINT = ['changed', 'ready'];
const isUnderMore = (value) => value !== 'all' && !MAIN_SHAREPOINT.includes(value);
const sharepointLabel = (value) => PUBLISH_FILTERS.find((f) => f.value === value)?.label || value;
const examTypeLabel = (id) => MODALITY_MAP[id] || MODALITY_NAME[id] || `Exam type ${id}`;

// These count the whole section (the filter chips count within To review /
// Reviewed), so the strip says so, and each one starts from no other filter.
export function GlanceStrip({ totals, checking, onChoose }) {
  const tiles = [
    { label: 'To review', n: totals.pending, filters: { status: 'pending' } },
    { label: 'With a comment', n: totals.comment, filters: { comment: true } },
    { label: DISAGREE, n: totals.disagree, filters: { disagree: true } },
    { label: 'Waiting for approval', n: totals.needsApproval, filters: { sharepoint: 'needsApproval' }, hashed: true },
    { label: 'Approved to send', n: totals.ready, filters: { sharepoint: 'ready' }, hashed: true },
  ];
  return (
    <section className="ep-glance" aria-label="At a glance">
      <p className="ep-glance-label">{totals.total === 1 ? 'The 1 exam in this section' : `All ${totals.total} exams in this section`}</p>
      <ul>
        {tiles.map((t) => {
          const wait = t.hashed && checking;
          return (
            <li key={t.label}>
              <button
                type="button"
                className="ep-tile"
                disabled={wait}
                aria-label={wait ? `${t.label}: still checking` : `Show ${t.n} of ${totals.total}: ${t.label}`}
                onClick={() => onChoose({ ...DEFAULT_FILTERS, status: 'all', ...t.filters })}
              >
                <span className="ep-tile-number">{wait ? '…' : t.n}</span>
                <span className="ep-tile-label">{t.label}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

const Chip = ({ on, onClick, disabled, label, count }) => (
  <button type="button" className="ep-chip" aria-pressed={on} disabled={disabled} onClick={onClick}>
    {on && <span aria-hidden="true">✓</span>}
    {label} ({disabled ? '…' : count})
  </button>
);

export function FilterBar({ filters, searchText, onSearch, onChange, counts, examTypes, checking }) {
  const uid = useId();
  const narrow = useNarrowScreen();
  const barRef = useRef(null);
  useStickyHeight(barRef);
  // On a narrow screen the chips are one sideways row: bring the active one into
  // view, unless one already is. Only the row moves, never the page.
  const chipsRef = useRef(null);
  const { comment, disagree, sharepoint } = filters;
  useEffect(() => {
    const row = chipsRef.current;
    const on = [...(row?.querySelectorAll('[aria-pressed="true"]') || [])];
    if (!on.length) return;
    const box = row.getBoundingClientRect();
    const inView = (chip) => { const c = chip.getBoundingClientRect(); return c.left >= box.left && c.right <= box.right; };
    if (!on.some(inView)) row.scrollLeft += on[0].getBoundingClientRect().left - box.left - 48; // clear of the arrow
  }, [comment, disagree, sharepoint]);
  // A filter that sits under "More filters" opens it when it is turned on from
  // elsewhere (an at-a-glance number, a remembered filter).
  const [showMore, setShowMore] = useState(isUnderMore(filters.sharepoint));
  const [lastSharepoint, setLastSharepoint] = useState(filters.sharepoint);
  if (filters.sharepoint !== lastSharepoint) {
    setLastSharepoint(filters.sharepoint);
    if (isUnderMore(filters.sharepoint)) setShowMore(true);
  }
  const sharepointChip = (value) => (
    <Chip
      key={value}
      label={sharepointLabel(value)}
      count={counts.sharepoint[value]}
      on={filters.sharepoint === value}
      disabled={checking}
      onClick={() => onChange({ sharepoint: filters.sharepoint === value ? 'all' : value })}
    />
  );
  return (
    <div ref={barRef} className="ep-find" role="search" aria-label="Find and filter exams">
      <div className="ep-find-row">
        <div className="ep-search">
          <label className="ui-visually-hidden" htmlFor={`${uid}-search`}>Search exams and card text</label>
          <input
            id={`${uid}-search`}
            type="text"
            className="ui-input"
            placeholder={narrow ? 'Search exams' : 'Search exams and card text'}
            autoComplete="off"
            value={searchText}
            onChange={(e) => onSearch(e.target.value)}
          />
          {searchText && (
            <button type="button" className="ep-search-clear" aria-label="Clear search" onClick={() => onChange({ search: '' })}>
              <span aria-hidden="true">✕</span>
            </button>
          )}
        </div>
        <select
          className="ui-select ep-type"
          aria-label="Exam type"
          value={filters.examType}
          onChange={(e) => onChange({ examType: e.target.value })}
        >
          <option value="All">All exam types</option>
          {examTypes.map((id) => <option key={id} value={id}>{examTypeLabel(id)}</option>)}
        </select>
        <div className="ep-status" role="group" aria-label="Review status">
          {STATUSES.map(([value, label]) => (
            <button key={value} type="button" aria-pressed={filters.status === value} onClick={() => onChange({ status: value })}>
              {label} ({counts[value]})
            </button>
          ))}
        </div>
      </div>
      <ScrollStrip stripRef={chipsRef} className="ep-chips" role="group" aria-label="Filters">
        <Chip label="Has a comment" count={counts.comment} on={filters.comment} onClick={() => onChange({ comment: !filters.comment })} />
        <Chip label={DISAGREE} count={counts.disagree} on={filters.disagree} onClick={() => onChange({ disagree: !filters.disagree })} />
        {MAIN_SHAREPOINT.map(sharepointChip)}
        {PUBLISH_FILTERS.map((f) => f.value)
          .filter((v) => isUnderMore(v) && (showMore || filters.sharepoint === v))
          .map(sharepointChip)}
        <button type="button" className="ui-btn ui-btn--quiet ep-chips-more" aria-expanded={showMore} onClick={() => setShowMore((v) => !v)}>
          {showMore ? 'Fewer filters' : 'More filters'}
        </button>
      </ScrollStrip>
    </div>
  );
}

export function ResultsLine({ shown, total, filters, onClear, keptCount, children }) {
  const active = [
    filters.search.trim() && `\u201c${filters.search.trim()}\u201d`,
    filters.examType !== 'All' && examTypeLabel(filters.examType),
    filters.comment && 'Has a comment',
    filters.disagree && DISAGREE,
    filters.sharepoint !== 'all' && sharepointLabel(filters.sharepoint),
  ].filter(Boolean);
  return (
    <div className="ep-results">
      <p role="status" className="ep-results-count" tabIndex={-1}>Showing {shown} of {total} exams</p>
      {isNarrowed(filters) && (
        <div className="ep-results-active">
          <span className="ui-visually-hidden">Active filters:</span>
          {active.map((a) => <span key={a} className="ui-chip ui-chip--info">{a}</span>)}
          <button type="button" className="ui-btn ui-btn--quiet" onClick={onClear}>Clear filters</button>
        </div>
      )}
      <div className="ep-results-actions">{children}</div>
      {keptCount > 0 && (
        <p className="ep-results-kept">
          {keptCount === 1 ? 'One card you are' : `${keptCount} cards you are`} still working on {keptCount === 1 ? 'stays' : 'stay'} in the list.
        </p>
      )}
    </div>
  );
}
