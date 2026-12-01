import { useId, useMemo, useRef, useState } from 'react';
import { searchExams, availabilityAt, pickSelectedExam } from './search';
import { getPublishedExams, getFacilities, getCategories } from './examSource';
import ExamDetail from './ExamDetail';
import { AvailabilityBadge } from './Availability';

// `exams` lets the editing flow pass in the published set (sample data plus any
// edits published in the preview). Retired exams are left out of lookups.
const SAMPLE_FACILITIES = getFacilities();
const SAMPLE_CATEGORIES = getCategories();

const MATCH_LABEL = {
  alias: 'Common wording',
  orderable: 'Order name',
};

const ResultItem = ({ match, facilityId, selected, onSelect }) => {
  const { exam, matchedOn, matchedText } = match;
  return (
    <li>
      <button
        type="button"
        className={`result-item${selected ? ' is-selected' : ''}`}
        aria-current={selected ? 'true' : undefined}
        onClick={() => onSelect(exam.id)}
      >
        <span className="result-name">{exam.name}</span>
        <span className="result-meta">
          <span className="pill">{exam.category}</span>
          {exam.kind === 'protocol' && <span className="pill pill--protocol">Special protocol</span>}
          {facilityId && <AvailabilityBadge availability={availabilityAt(exam, facilityId).availability} compact />}
        </span>
        {MATCH_LABEL[matchedOn] && (
          <span className="result-why">
            {MATCH_LABEL[matchedOn]}: “{matchedText}”
          </span>
        )}
      </button>
    </li>
  );
};

const FindExam = ({
  reviewHref,
  exams: examsIn = getPublishedExams(),
  facilities: FACILITIES = SAMPLE_FACILITIES,
  categories: CATEGORIES = SAMPLE_CATEGORIES,
  isSample = true,
  initialExamId = '',
  renderExamFooter,
}) => {
  const exams = useMemo(() => examsIn.filter((e) => e.active !== false), [examsIn]);
  const [query, setQuery] = useState('');
  const [facilityId, setFacilityId] = useState('');
  const [category, setCategory] = useState('');
  const [selectedId, setSelectedId] = useState(initialExamId);
  const [showHidden, setShowHidden] = useState(false);
  const [mobileView, setMobileView] = useState(initialExamId ? 'detail' : 'list');
  const detailRef = useRef(null);
  const ids = { search: useId(), facility: useId(), category: useId(), count: useId() };

  const { results, notOfferedAtFacility } = useMemo(
    () => searchExams(exams, { query, facilityId, category }),
    [exams, query, facilityId, category],
  );

  const visible = showHidden ? [...results, ...notOfferedAtFacility] : results;
  // Changing the search or filters clears selectedId (top result shows again).
  const selected = pickSelectedExam(exams, selectedId, visible);
  const facilityName = FACILITIES.find((f) => f.id === facilityId)?.name;

  const openExam = (id) => {
    setSelectedId(id);
    setMobileView('detail');
    // Move focus to the guidance so keyboard and screen-reader users land on it.
    requestAnimationFrame(() => detailRef.current?.focus());
  };

  const clearAll = () => {
    setQuery('');
    setFacilityId('');
    setCategory('');
    setShowHidden(false);
    setSelectedId('');
  };

  const hasFilters = query || facilityId || category;
  const countText =
    results.length === 1 ? '1 exam' : `${results.length} exams`;

  return (
    <div className="lookup-page">
      <header className="lookup-header">
        <div>
          <h1>Find an exam</h1>
          <p className="lookup-subtitle">Scheduling and clinical review guidance, by exam and facility.</p>
        </div>
        <a className="secondary-link" href={reviewHref}>
          Edit / Review tools
        </a>
      </header>

      {isSample && (
        <p className="sample-banner" role="note">
          <strong>Sample data.</strong> Every exam, facility and instruction here is made up for
          this preview. Do not use it for real scheduling.
        </p>
      )}

      <form className="lookup-controls" role="search" aria-label="Find an exam" onSubmit={(e) => e.preventDefault()}>
        <div className="field field--search">
          <label htmlFor={ids.search}>Exam name or common wording</label>
          <div className="search-wrap">
            <input
              id={ids.search}
              type="search"
              className="search-input"
              placeholder="For example: CT knee, MAKO, DVT study, mammo"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setSelectedId('');
              }}
              aria-describedby={ids.count}
              autoComplete="off"
              autoFocus
            />
          </div>
        </div>
        <div className="field">
          <label htmlFor={ids.facility}>Facility</label>
          <select
            id={ids.facility}
            value={facilityId}
            onChange={(e) => {
              setFacilityId(e.target.value);
              setShowHidden(false);
              setSelectedId('');
            }}
          >
            <option value="">All facilities</option>
            {FACILITIES.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor={ids.category}>Exam type</label>
          <select id={ids.category} value={category} onChange={(e) => {
              setCategory(e.target.value);
              setSelectedId('');
            }}>
            <option value="">All exam types</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      </form>

      <p id={ids.count} className="result-count" aria-live="polite">
        {countText}
        {facilityName ? ` offered at ${facilityName}` : ''}
        {hasFilters && (
          <>
            {' · '}
            <button type="button" className="link-button" onClick={clearAll}>
              Clear search
            </button>
          </>
        )}
      </p>

      <div className={`lookup-layout lookup-layout--${mobileView}`}>
        <section className="results-pane" aria-label="Results">
          {visible.length > 0 && (
            <ul className="result-list">
              {visible.map((m) => (
                <ResultItem
                  key={m.exam.id}
                  match={m}
                  facilityId={facilityId}
                  selected={selected?.id === m.exam.id}
                  onSelect={openExam}
                />
              ))}
            </ul>
          )}

          {results.length === 0 && notOfferedAtFacility.length === 0 && (
            <div className="empty-state">
              <p><strong>No exams match “{query}”.</strong></p>
              <p>Try fewer words, a body part (for example “knee”), or clear the filters.</p>
            </div>
          )}

          {notOfferedAtFacility.length > 0 && (
            <div className="hidden-note">
              {results.length === 0 && <p><strong>None of the matches are offered at {facilityName}.</strong></p>}
              <button type="button" className="link-button" onClick={() => setShowHidden((v) => !v)}>
                {showHidden
                  ? `Hide ${notOfferedAtFacility.length} not offered at ${facilityName}`
                  : `Show ${notOfferedAtFacility.length} more not offered at ${facilityName}`}
              </button>
            </div>
          )}
        </section>

        <section
          className="detail-pane"
          aria-label="Exam guidance"
          tabIndex={-1}
          ref={detailRef}
        >
          <button type="button" className="back-button" onClick={() => setMobileView('list')}>
            ← Back to results
          </button>
          {selected ? (
            <ExamDetail
              exam={selected}
              exams={exams}
              facilities={FACILITIES}
              facilityId={facilityId}
              onOpenExam={openExam}
              footer={renderExamFooter?.(selected)}
            />
          ) : (
            <p className="empty-state">Pick an exam to see its guidance.</p>
          )}
        </section>
      </div>
    </div>
  );
};

export default FindExam;
