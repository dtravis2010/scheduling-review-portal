import { Fragment, useEffect, useLayoutEffect, useId, useMemo, useRef, useState } from 'react';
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

// Shown on a result found only by forgiving a spelling mistake, so a near miss
// ("ct pelivs" -> CT PELVIS) isn't read as an exact hit.
const TYPO_LABEL = 'Close spelling match';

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
// replaceState (not location.hash) so no hashchange fires — Home treats a
// hashchange as a followed link.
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

// On a phone, opening an exam from the list adds a history entry, so the
// phone's Back button returns to the list instead of leaving the page.
const DETAIL_STATE = 'findExamDetail';
const pushExamUrl = (id) => {
  const { pathname, search } = window.location;
  try {
    window.history.pushState({ ...(window.history.state || {}), [DETAIL_STATE]: true }, '', `${pathname}${search}#find/${encodeURIComponent(id)}`);
    return true;
  } catch {
    return false;
  }
};
const cameFromList = () => {
  try {
    return !!window.history.state?.[DETAIL_STATE];
  } catch {
    return false;
  }
};

// The exam a link names: exact id first, then the same id in other letter case
// (links typed or pasted by hand: "#find/EXAM-CT-HEAD").
const findLinkedExam = (exams, id) => {
  if (!id) return null;
  const lower = String(id).toLowerCase();
  return exams.find((e) => e.id === id) || exams.find((e) => String(e.id).toLowerCase() === lower) || null;
};

const PAGE_TITLE = 'Find an exam';

// The "/" shortcut can be turned off (speech input can type it by accident).
// Ctrl+K (Cmd+K on a Mac) always works.
const SLASH_KEY = 'findExam.slashShortcut';
const readSlashOn = () => {
  try {
    return window.localStorage.getItem(SLASH_KEY) !== 'off';
  } catch {
    return true;
  }
};
const storeSlashOn = (on) => {
  try {
    if (on) window.localStorage.removeItem(SLASH_KEY);
    else window.localStorage.setItem(SLASH_KEY, 'off');
  } catch {
    // Not remembered this time.
  }
};

// Facility choices read "Fort Worth (THFW)", as on every other screen. One
// without a name shows its code alone.
const facilityOptionLabel = (f) => {
  const name = String(f.name || '').replace(/\s*\([^()]*\)\s*$/, (m) => (m.includes(`(${f.id})`) ? '' : m)).trim();
  return name && name !== f.id ? `${name} (${f.id})` : f.id;
};

// Live exam ids are readable ("exam-ct-ext-lower"), so a link to an exam that
// was renamed or removed still says what it was. Returns the search words to
// try, or '' for an id that isn't a readable name.
const slugWords = (id) => {
  const slug = String(id || '').replace(/^(?:exam|oos)-/i, '');
  return /^[a-z0-9][a-z0-9-]*$/i.test(slug) ? slug.split('-').filter(Boolean) : [];
};

// The longest start of those words that still finds an exam, so
// "ct ext lower old name" still shows CT EXT LOWER.
const missedLinkQuery = (exams, id) => {
  const words = slugWords(id);
  for (let n = words.length; n > 0; n -= 1) {
    const q = words.slice(0, n).join(' ');
    if (searchExams(exams, { query: q }).results.length) return q;
  }
  return '';
};

// Longest search text echoed back in a message.
const ECHO_MAX = 60;
const QUERY_MAX = 200;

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

// "/" is typed as text in these; a menu (select) ignores it, so "/" still
// jumps to search from the Facility and Exam type menus.
const isTypingTarget = (el) =>
  !!el && (el.isContentEditable || ['INPUT', 'TEXTAREA'].includes(el.tagName));

const ResultItem = ({ match, facilityId, selected, tabStop, onSelect, onFocus }) => {
  const { exam, matchedOn, matchedText, typo } = match;
  return (
    <li>
      <button
        type="button"
        className={`result-item${selected ? ' is-selected' : ''}`}
        aria-current={selected ? 'true' : undefined}
        tabIndex={tabStop ? 0 : -1}
        onClick={() => onSelect(exam.id)}
        onFocus={() => onFocus(exam.id)}
      >
        <span className="result-name">{exam.name}</span>
        <span className="result-meta">
          <span className="pill">{exam.category}</span>
          {exam.kind === 'protocol' && <span className="pill pill--protocol">Special protocol</span>}
          {exam.needsReview && <span className="pill pill--review">Needs review</span>}
          {facilityId && <AvailabilityBadge availability={availabilityAt(exam, facilityId).availability} compact />}
        </span>
        {typo ? (
          <span className="result-why result-why--typo">{TYPO_LABEL}</span>
        ) : MATCH_LABEL[matchedOn] && (
          <span className="result-why">
            {MATCH_LABEL[matchedOn]}: “{matchedText}”
          </span>
        )}
      </button>
    </li>
  );
};

const FindExam = ({
  exams: examsIn = getPublishedExams(),
  facilities: FACILITIES = SAMPLE_FACILITIES,
  categories: CATEGORIES = SAMPLE_CATEGORIES,
  isSample = true,
  initialExamId = '',
  // Changes on every followed link (Home counts hash changes), so a link to
  // the exam already named in the address still opens it.
  navKey = 0,
  renderExamFooter,
  renderExamActions,
  dataStatus,
}) => {
  const exams = useMemo(() => examsIn.filter((e) => e.active !== false), [examsIn]);
  // The link this page was opened with (or last followed): the exam it names,
  // or, for a link to an exam that isn't in the list (old, mistyped or
  // retired), a note instead of opening some other exam, with the search
  // filled from the old exam's name when the link carries it.
  const readLink = (id) => {
    const exam = findLinkedExam(exams, id);
    const missed = !!id && !exam;
    return { id: exam?.id || id, missed, missedQuery: missed ? missedLinkQuery(exams, id) : '' };
  };
  const [link, setLink] = useState(() => ({ ...readLink(initialExamId), navKey }));
  const linkMissed = link.missed;
  const missedQuery = link.missedQuery;
  const [query, setQuery] = useState(missedQuery);
  const [slashOn, setSlashOn] = useState(readSlashOn);
  // The result that Tab lands on (the list is one Tab stop; arrows move in it).
  const [focusId, setFocusId] = useState('');
  const [facilityId, setFacilityIdState] = useState(() => readStoredFacility(FACILITIES));
  const [category, setCategory] = useState('');
  const [selectedId, setSelectedIdState] = useState(link.id);
  const [showHidden, setShowHidden] = useState(false);
  const [mobileView, setMobileView] = useState(link.id && !linkMissed ? 'detail' : 'list');
  // Where focus goes after the next render ('search' or 'selected').
  const focusAfter = useRef(null);

  // A link followed while the page is open (or the browser's Back / Forward):
  // open the exam it names, or go back to the list, keeping the search.
  if (navKey !== link.navKey) {
    const next = { ...readLink(initialExamId), navKey };
    setLink(next);
    if (!initialExamId) {
      setMobileView('list');
    } else {
      setSelectedIdState(next.id);
      setMobileView(next.missed ? 'list' : 'detail');
      if (next.missed) setQuery(next.missedQuery);
    }
  }
  const detailRef = useRef(null);
  const resultsRef = useRef(null);
  const searchRef = useRef(null);
  const ids = { search: useId(), facility: useId(), category: useId(), count: useId() };

  const { results, notOfferedAtFacility } = useMemo(
    () => searchExams(exams, { query, facilityId, category }),
    [exams, query, facilityId, category],
  );

  // Nothing offered at the chosen facility: show what was found anyway, so the
  // guidance (and where else it's offered) is one look away.
  const autoShowHidden = results.length === 0 && notOfferedAtFacility.length > 0;
  const showingHidden = showHidden || autoShowHidden;
  const visible = showingHidden ? [...results, ...notOfferedAtFacility] : results;
  // Changing the search or filters clears selectedId (top result shows again).
  const showMissedNote = linkMissed && selectedId === link.id;
  const selected = showMissedNote ? null : pickShownExam(exams, selectedId, visible);
  const picked = selectedId && selected?.id === selectedId ? selected : null;
  const facilityName = FACILITIES.find((f) => f.id === facilityId)?.name;
  // "%", "/" or "the" have nothing to search on, so they show every exam.
  const hasSearchWords = tokenize(query).length > 0;
  const tabStopId = visible.some((m) => m.exam.id === focusId)
    ? focusId
    : visible.some((m) => m.exam.id === selected?.id)
      ? selected.id
      : visible[0]?.exam.id;

  // The browser tab names the exam that's open.
  useEffect(() => {
    document.title = picked ? `${picked.name} – ${PAGE_TITLE}` : PAGE_TITLE;
  }, [picked]);
  // In the layout phase, so it can't overwrite the title of the page that
  // replaces this one (Home.jsx sets that in the same phase, after this).
  useLayoutEffect(() => () => { document.title = PAGE_TITLE; }, []);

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
    // From the list on a phone: a new history entry, so Back returns here.
    const pushed = mobileView === 'list' && isNarrow() && pushExamUrl(id);
    if (pushed) setSelectedIdState(id);
    else setSelectedId(id);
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
    // Opened from the list on this page: step back in history, so the
    // browser's Back button doesn't land on the exam again.
    if (cameFromList()) {
      window.history.back();
      return;
    }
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

  // Back to the list after a followed link (the phone's Back button): land on
  // the exam that was open, so the place in the list is kept.
  const firstNavKey = useRef(link.navKey);
  useEffect(() => {
    if (link.navKey === firstNavKey.current || link.id) return;
    const item = resultsRef.current?.querySelector('.result-item.is-selected');
    if (!item) return;
    item.focus();
    item.scrollIntoView?.({ block: 'nearest' });
  }, [link]);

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

  // "/" jumps to the search box from anywhere on the page (not while typing),
  // unless it was turned off. Ctrl+K / Cmd+K works everywhere.
  useEffect(() => {
    const onKey = (e) => {
      if (e.defaultPrevented || e.altKey) return;
      const ctrlK = (e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'k';
      const slash = slashOn && e.key === '/' && !e.ctrlKey && !e.metaKey && !isTypingTarget(e.target);
      if (!ctrlK && !slash) return;
      e.preventDefault();
      setMobileView('list');
      requestAnimationFrame(() => {
        searchRef.current?.focus();
        searchRef.current?.select();
      });
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [slashOn]);

  const toggleSlash = () => {
    storeSlashOn(!slashOn);
    setSlashOn(!slashOn);
  };

  // Opened from a link: show the chosen exam in the results list too.
  useEffect(() => {
    const pane = resultsRef.current;
    const item = pane?.querySelector('.result-item.is-selected');
    if (!item || pane.scrollHeight <= pane.clientHeight) return;
    pane.scrollTop = Math.max(0, item.offsetTop - pane.clientHeight / 3);
    // Only on first show; later the person scrolls the list themselves.
  }, []);

  const clearFacility = () => {
    setFacilityId('');
    setShowHidden(false);
    setSelectedId('');
  };

  const onSearchKeyDown = (e) => {
    if (e.key === 'Escape' && query) {
      e.preventDefault();
      clearQuery();
    } else if (e.key === 'Escape' && facilityId) {
      // A second Escape (empty search) also clears the facility: a fresh start
      // for the next call.
      e.preventDefault();
      clearFacility();
    } else if (e.key === 'Enter' && !e.nativeEvent?.isComposing) {
      // Enter opens the exam shown at the top, so the guidance is one key away.
      e.preventDefault();
      if (selected) openExam(selected.id);
    } else if (e.key === 'ArrowDown') {
      const first = resultsRef.current?.querySelector('.result-item');
      if (first) {
        e.preventDefault();
        first.focus();
      }
    }
  };

  const onListKeyDown = (e) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    const items = [...e.currentTarget.querySelectorAll('.result-item')];
    const at = items.indexOf(document.activeElement);
    if (at === -1) return;
    e.preventDefault();
    if (e.key === 'Home') items[0].focus();
    else if (e.key === 'End') items[items.length - 1].focus();
    else if (e.key === 'ArrowUp' && at === 0) searchRef.current?.focus();
    else items[Math.min(items.length - 1, Math.max(0, at + (e.key === 'ArrowDown' ? 1 : -1)))].focus();
  };

  // Escape in the Facility or Exam type menu goes back to the search box.
  const onSelectKeyDown = (e) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    focusSearch();
  };

  const hasFilters = query || facilityId || category;
  const countText =
    results.length === 1 ? '1 exam'
      : !hasSearchWords && !facilityId && !category ? `All ${results.length} exams`
      : `${results.length} exams`;
  // Transfer exams count too (the call still needs the exam's page), so the
  // line says "at", not "offered at".
  const hiddenCount = notOfferedAtFacility.length;
  const countLine = facilityName
    ? `${countText} at ${facilityName}${hiddenCount ? ` · ${hiddenCount} not offered there` : ''}`
    : countText;
  // Screen readers hear the count once typing pauses, not on every key.
  const announcedCount = useSettled(countLine, ANNOUNCE_DELAY_MS);
  const trimmedQuery = hasSearchWords ? query.trim() : '';
  const echoQuery = trimmedQuery.length > ECHO_MAX ? `${trimmedQuery.slice(0, ECHO_MAX)}…` : trimmedQuery;
  const looksLikeCode = /^\s*(?:cpt\s*#?\s*)?\d{4,5}\s*$/i.test(query);
  const noMatches = results.length === 0 && notOfferedAtFacility.length === 0;

  const sortedFacilities = useMemo(
    () => [...FACILITIES].sort((x, y) => facilityOptionLabel(x).localeCompare(facilityOptionLabel(y))),
    [FACILITIES],
  );
  const firstHiddenId = results.length ? notOfferedAtFacility[0]?.exam.id : null;
  const onlyHidden = autoShowHidden && notOfferedAtFacility.length === 1 ? notOfferedAtFacility[0].exam : null;

  return (
    <main className={`lookup-page find-page find-page--${mobileView}`}>
      <header className="lookup-header">
        <div>
          <h1>Find an exam</h1>
          <p className="lookup-subtitle">Scheduling and clinical review guidance, by exam and facility.</p>
        </div>
        {dataStatus}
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
            <span className="key-hint">
              <span aria-hidden="true">
                Press {slashOn && (
                  <>
                    <kbd>/</kbd> or{' '}
                  </>
                )}
                <kbd>Ctrl</kbd>+<kbd>K</kbd> to search
              </span>
              {' · '}
              <button
                type="button"
                className="link-button key-hint-toggle"
                aria-label={slashOn ? 'Turn off the / shortcut' : 'Turn on the / shortcut'}
                onClick={toggleSlash}
              >
                {slashOn ? 'Turn off /' : 'Turn on /'}
              </button>
            </span>
          </div>
          <div className="search-wrap">
            <input
              id={ids.search}
              ref={searchRef}
              type="search"
              className="search-input"
              placeholder="e.g. CT knee, MAKO, DVT, mammo"
              value={query}
              maxLength={QUERY_MAX}
              onChange={(e) => {
                setQuery(e.target.value);
                setSelectedId('');
              }}
              onKeyDown={onSearchKeyDown}
              aria-describedby={ids.count}
              aria-keyshortcuts={slashOn ? '/ Control+K' : 'Control+K'}
              autoComplete="off"
              enterKeyHint="search"
              autoFocus={!link.id || linkMissed}
            />
          </div>
        </div>
        <div className="field field--facility">
          <div className="field-label-row">
            <label htmlFor={ids.facility}>Facility</label>
          </div>
          <select
            id={ids.facility}
            value={facilityId}
            onKeyDown={onSelectKeyDown}
            onChange={(e) => {
              setFacilityId(e.target.value);
              setShowHidden(false);
              setSelectedId('');
            }}
          >
            <option value="">All facilities</option>
            {sortedFacilities.map((f) => (
              <option key={f.id} value={f.id}>
                {facilityOptionLabel(f)}
              </option>
            ))}
          </select>
          {/* After the menu in Tab order, so Shift+Tab, Enter can't clear it by
              surprise; shown beside the label. */}
          {facilityId && (
            <button type="button" className="link-button field-clear" aria-label="Clear facility" onClick={clearFacility}>
              Clear
            </button>
          )}
        </div>
        <div className="field">
          <div className="field-label-row">
            <label htmlFor={ids.category}>Exam type</label>
          </div>
          <select
            id={ids.category}
            value={category}
            onKeyDown={onSelectKeyDown}
            onChange={(e) => {
              setCategory(e.target.value);
              setSelectedId('');
            }}
          >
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
              {missedQuery && query === missedQuery
                ? `That link is to an exam that was renamed or removed. Showing exams like “${missedQuery}”.`
                : 'That exam link didn’t match an exam. Search for it below.'}
            </p>
          )}

          {autoShowHidden && (
            <div className="hidden-note hidden-note--auto">
              <p>
                <strong>
                  {onlyHidden ? `${onlyHidden.name} isn’t` : 'None of the matches are'} offered at {facilityName}.
                </strong>
              </p>
              <p>Open {onlyHidden ? 'it' : 'one'} to see where else it is offered.</p>
            </div>
          )}

          {visible.length > 0 && (
            <ul className="result-list" onKeyDown={onListKeyDown}>
              {visible.map((m) => (
                <Fragment key={m.exam.id}>
                  {m.exam.id === firstHiddenId && (
                    <li className="result-divider">Not offered at {facilityName}</li>
                  )}
                  <ResultItem
                    match={m}
                    facilityId={facilityId}
                    selected={selected?.id === m.exam.id}
                    tabStop={tabStopId === m.exam.id}
                    onSelect={openExam}
                    onFocus={setFocusId}
                  />
                </Fragment>
              ))}
            </ul>
          )}

          {noMatches && (
            <div className="empty-state">
              <p>
                <strong>
                  {trimmedQuery ? `No exams match “${echoQuery}”` : 'No exams found'}
                  {category ? ` in ${category}` : ''}
                  {facilityName ? ` at ${facilityName}` : ''}.
                </strong>
              </p>
              {looksLikeCode ? (
                <p>Search by exam name. CPT codes aren’t searchable.</p>
              ) : trimmedQuery ? (
                <>
                  <p>Things to try:</p>
                  <ul className="empty-tips">
                    <li>Fewer words, or just the body part (for example “knee”).</li>
                    <li>The everyday name or a short form (for example “DVT” or “mammo”).</li>
                    <li>The order name as it appears in Epic.</li>
                  </ul>
                </>
              ) : (
                <p>Try a different exam type or facility.</p>
              )}
              {(category || facilityId || trimmedQuery) && (
                <div className="empty-actions">
                  {category && (
                    <button type="button" className="chip-button" onClick={() => { setCategory(''); setSelectedId(''); }}>
                      Search all exam types
                    </button>
                  )}
                  {facilityId && (
                    <button type="button" className="chip-button" onClick={clearFacility}>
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
              <p className="empty-last-step">
                Still not finding it? The exam may not be in this guide yet. Ask your supervisor before scheduling.
              </p>
            </div>
          )}

          {notOfferedAtFacility.length > 0 && !autoShowHidden && (
            <div className="hidden-note">
              <button type="button" className="link-button" onClick={() => setShowHidden((v) => !v)}>
                {showHidden
                  ? `Hide the ${hiddenCount} not offered at ${facilityName}`
                  : `Show ${hiddenCount} more not offered at ${facilityName}`}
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
              actions={renderExamActions?.(selected)}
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
