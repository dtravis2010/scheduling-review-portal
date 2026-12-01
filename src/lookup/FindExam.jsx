import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { searchExams, availabilityAt, tokenize } from './search';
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

// The chosen facility is remembered in this browser between visits. Storage can
// be blocked (private windows, locked-down PCs), so every access is guarded and
// a stored value that is not in today's facility list is ignored.
const FACILITY_KEY = 'findExam.facilityId';

const readStoredFacility = (facilities) => {
  try {
    const stored = window.localStorage.getItem(FACILITY_KEY);
    return facilities.some((f) => f.id === stored) ? stored : '';
  } catch {
    return '';
  }
};

const storeFacility = (id) => {
  try {
    if (id) window.localStorage.setItem(FACILITY_KEY, id);
    else window.localStorage.removeItem(FACILITY_KEY);
  } catch {
    // Not remembered this time; nothing else depends on it.
  }
};

// Shareable links: keep the address bar on #find/<id> for the open exam.
// replaceState (not location.hash) so no hashchange fires — Home remounts the
// lookup on hashchange, which would wipe the search.
const setExamUrl = (id) => {
  const { pathname, search, hash } = window.location;
  const next = id ? `#find/${encodeURIComponent(id)}` : '#find';
  if (hash === next) return;
  // Only tidy the address when it already points at an exam.
  if (!id && !hash.startsWith('#find/')) return;
  try {
    window.history.replaceState(window.history.state, '', `${pathname}${search}${next}`);
  } catch {
    // Some embedded browsers refuse; the page still works without it.
  }
};

const PAGE_TITLE = 'Find an exam';

// How long the result count waits for typing to pause before it is announced.
const ANNOUNCE_DELAY_MS = 500;

// The guidance pane shows the exam the person picked; otherwise the top result.
// A special protocol is only shown on its own when its routine exam isn't in the
// results too, so a routine search never lands on a protocol's rules.
const pickShownExam = (exams, selectedId, visible) => {
  const picked = selectedId && exams.find((e) => e.id === selectedId);
  if (picked) return picked;
  const top = visible[0]?.exam;
  if (top?.kind !== 'protocol') return top || null;
  const parentIds = [top.parentId, ...(top.alsoUnder || [])].filter(Boolean);
  return visible.find((m) => parentIds.includes(m.exam.id))?.exam || top;
};

// Waits for `value` to stay the same for `delay` ms.
const useSettled = (value, delay) => {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return settled;
};

const isNarrow = () => window.matchMedia?.('(max-width: 860px)').matches ?? false;

const isTypingTarget = (el) =>
  !!el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));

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
          {exam.needsReview && <span className="pill pill--review">Needs review</span>}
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
  dataStatus,
}) => {
  const exams = useMemo(() => examsIn.filter((e) => e.active !== false), [examsIn]);
  // A #find/<id> link to an exam that isn't in the list (old, mistyped or
  // retired) shows the list with a note instead of opening some other exam.
  const linkMissed = !!initialExamId && !exams.some((e) => e.id === initialExamId);
  const [query, setQuery] = useState('');
  const [facilityId, setFacilityIdState] = useState(() => readStoredFacility(FACILITIES));
  const [category, setCategory] = useState('');
  const [selectedId, setSelectedIdState] = useState(initialExamId);
  const [showHidden, setShowHidden] = useState(false);
  const [mobileView, setMobileView] = useState(initialExamId && !linkMissed ? 'detail' : 'list');
  // Where focus goes after the next render ('search' or 'selected').
  const focusAfter = useRef(null);
  const detailRef = useRef(null);
  const resultsRef = useRef(null);
  const searchRef = useRef(null);
  const ids = { search: useId(), facility: useId(), category: useId(), count: useId() };

  const { results, notOfferedAtFacility } = useMemo(
    () => searchExams(exams, { query, facilityId, category }),
    [exams, query, facilityId, category],
  );

  const visible = showHidden ? [...results, ...notOfferedAtFacility] : results;
  // Changing the search or filters clears selectedId (top result shows again).
  const showMissedNote = linkMissed && selectedId === initialExamId;
  const selected = showMissedNote ? null : pickShownExam(exams, selectedId, visible);
  const picked = selectedId && selected?.id === selectedId ? selected : null;
  const facilityName = FACILITIES.find((f) => f.id === facilityId)?.name;
  // "%", "/" or "the" have nothing to search on, so they show every exam.
  const hasSearchWords = tokenize(query).length > 0;

  // The browser tab names the exam that's open.
  useEffect(() => {
    document.title = picked ? `${picked.name} – ${PAGE_TITLE}` : PAGE_TITLE;
  }, [picked]);
  useEffect(() => () => { document.title = PAGE_TITLE; }, []);

  const setSelectedId = (id) => {
    setSelectedIdState(id);
    setExamUrl(id);
  };

  const setFacilityId = (id) => {
    setFacilityIdState(id);
    storeFacility(id);
  };

  const focusSearch = () => {
    const input = searchRef.current;
    if (!input) return;
    input.focus();
    input.select();
  };

  const openExam = (id) => {
    setSelectedId(id);
    setMobileView('detail');
    // Move focus to the guidance so keyboard and screen-reader users land on it,
    // starting at the top of the new exam without jumping the page on desktop.
    requestAnimationFrame(() => {
      const pane = detailRef.current;
      if (!pane) return;
      pane.scrollTop = 0;
      pane.focus({ preventScroll: true });
      if (isNarrow()) pane.scrollIntoView?.({ block: 'start' });
    });
  };

  const backToResults = () => {
    setMobileView('list');
    // Land back on the exam that was open, so the place in the list is kept.
    focusAfter.current = 'selected';
  };

  // After the render that shows the list again (or clears the search), move
  // focus where it was asked for, now that the element is on screen.
  useEffect(() => {
    const want = focusAfter.current;
    if (!want) return;
    focusAfter.current = null;
    const item = want === 'selected' && resultsRef.current?.querySelector('.result-item.is-selected');
    if (item) {
      item.focus();
      item.scrollIntoView?.({ block: 'nearest' });
    } else {
      searchRef.current?.focus();
    }
  });

  const clearQuery = () => {
    setQuery('');
    setSelectedId('');
  };

  const clearAll = () => {
    setQuery('');
    setFacilityId('');
    setCategory('');
    setShowHidden(false);
    setSelectedId('');
    // The Clear search link disappears, so put focus back in the search box.
    focusAfter.current = 'search';
  };

  // "/" jumps to the search box from anywhere on the page (not while typing).
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
      if (isTypingTarget(e.target)) return;
      e.preventDefault();
      setMobileView('list');
      requestAnimationFrame(() => {
        searchRef.current?.focus();
        searchRef.current?.select();
      });
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  // Opened from a link: show the chosen exam in the results list too.
  useEffect(() => {
    const pane = resultsRef.current;
    const item = pane?.querySelector('.result-item.is-selected');
    if (!item || pane.scrollHeight <= pane.clientHeight) return;
    pane.scrollTop = Math.max(0, item.offsetTop - pane.clientHeight / 3);
    // Only on first show; later the person scrolls the list themselves.
  }, []);

  const onSearchKeyDown = (e) => {
    if (e.key === 'Escape' && query) {
      e.preventDefault();
      clearQuery();
    } else if (e.key === 'ArrowDown') {
      const first = resultsRef.current?.querySelector('.result-item');
      if (first) {
        e.preventDefault();
        first.focus();
      }
    }
  };

  const onListKeyDown = (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const items = [...e.currentTarget.querySelectorAll('.result-item')];
    const at = items.indexOf(document.activeElement);
    if (at === -1) return;
    e.preventDefault();
    if (e.key === 'ArrowUp' && at === 0) searchRef.current?.focus();
    else items[Math.min(items.length - 1, Math.max(0, at + (e.key === 'ArrowDown' ? 1 : -1)))].focus();
  };

  const hasFilters = query || facilityId || category;
  const countText =
    results.length === 1 ? '1 exam'
      : !hasSearchWords && !facilityId && !category ? `All ${results.length} exams`
      : `${results.length} exams`;
  const countLine = `${countText}${facilityName ? ` offered at ${facilityName}` : ''}`;
  // Screen readers hear the count once typing pauses, not on every key.
  const announcedCount = useSettled(countLine, ANNOUNCE_DELAY_MS);
  const trimmedQuery = hasSearchWords ? query.trim() : '';
  const noMatches = results.length === 0 && notOfferedAtFacility.length === 0;

  return (
    <main className={`lookup-page find-page find-page--${mobileView}`}>
      <header className="lookup-header">
        <div>
          <h1>Find an exam</h1>
          <p className="lookup-subtitle">Scheduling and clinical review guidance, by exam and facility.</p>
          {dataStatus}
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
          <div className="field-label-row">
            <label htmlFor={ids.search}>Exam name or common wording</label>
            <span className="key-hint" aria-hidden="true">
              Press <kbd>/</kbd> to search
            </span>
          </div>
          <div className="search-wrap">
            <input
              id={ids.search}
              ref={searchRef}
              type="search"
              className="search-input"
              placeholder="For example: CT knee, MAKO, DVT study, mammo"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setSelectedId('');
              }}
              onKeyDown={onSearchKeyDown}
              aria-describedby={ids.count}
              aria-keyshortcuts="/"
              autoComplete="off"
              enterKeyHint="search"
              autoFocus={!initialExamId || linkMissed}
            />
          </div>
        </div>
        <div className="field">
          <div className="field-label-row">
            <label htmlFor={ids.facility}>Facility</label>
            {facilityId && (
              <button
                type="button"
                className="link-button field-clear"
                aria-label="Clear facility"
                onClick={() => {
                  setFacilityId('');
                  setShowHidden(false);
                  setSelectedId('');
                }}
              >
                Clear
              </button>
            )}
          </div>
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
          <div className="field-label-row">
            <label htmlFor={ids.category}>Exam type</label>
          </div>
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

      <p className="visually-hidden" aria-live="polite" aria-atomic="true">
        {announcedCount}
      </p>
      <p id={ids.count} className="result-count">
        {countLine}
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
        <section className="results-pane" aria-label="Results" ref={resultsRef}>
          {showMissedNote && (
            <p className="link-missed" role="note">
              That exam link didn’t match an exam. Search for it below.
            </p>
          )}
          {visible.length > 0 && (
            <ul className="result-list" onKeyDown={onListKeyDown}>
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

          {noMatches && (
            <div className="empty-state">
              <p>
                <strong>
                  {trimmedQuery ? `No exams match “${trimmedQuery}”` : 'No exams found'}
                  {category ? ` in ${category}` : ''}
                  {facilityName ? ` at ${facilityName}` : ''}.
                </strong>
              </p>
              <p>
                {trimmedQuery
                  ? 'Try fewer words or a body part (for example “knee”).'
                  : 'Try a different exam type or facility.'}
              </p>
              {(category || facilityId || trimmedQuery) && (
                <div className="empty-actions">
                  {category && (
                    <button type="button" className="chip-button" onClick={() => { setCategory(''); setSelectedId(''); }}>
                      Search all exam types
                    </button>
                  )}
                  {facilityId && (
                    <button
                      type="button"
                      className="chip-button"
                      onClick={() => { setFacilityId(''); setShowHidden(false); setSelectedId(''); }}
                    >
                      Search all facilities
                    </button>
                  )}
                  {trimmedQuery && (
                    <button type="button" className="chip-button" onClick={() => { clearQuery(); focusSearch(); }}>
                      Clear the search words
                    </button>
                  )}
                </div>
              )}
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
          <button type="button" className="back-button" onClick={backToResults}>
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
    </main>
  );
};

export default FindExam;
