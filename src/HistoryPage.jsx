// HistoryPage — every change made through the site, newest first, in plain
// words, with a way to put an earlier version back. Reads the `auditLog`
// records written by audit.js with a single orderBy('ts') query, so no
// database index is needed.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { collection, query, orderBy, limit, onSnapshot } from 'firebase/firestore';
import { db } from './firebase';
import HistoryEntry from './pages/HistoryEntry';
import { AREAS, examMatcher, groupByDay, matchesSearch } from './pages/historyText';
import { PAGE_SIZE, SHOW_STEP } from './pages/historySizes';
import './ui/tokens.css';
import './pages/pages.css';

const changes = (n) => `${n} ${n === 1 ? 'change' : 'changes'}`;

// procedureBase: when History is opened from a card, show only that exam's changes.
export default function HistoryPage({ procedureBase = '', onShowAll }) {
  const [records, setRecords] = useState([]);
  const [pages, setPages] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [area, setArea] = useState('all');
  const [search, setSearch] = useState('');
  const [openId, setOpenId] = useState(null);
  // How many entries are drawn, tied to the filter it was raised for so a new
  // filter starts from the top again.
  const filterKey = `${procedureBase}|${area}|${search}`;
  const [shown, setShown] = useState({ key: '', count: SHOW_STEP });
  const showCount = shown.key === filterKey ? shown.count : SHOW_STEP;

  useEffect(() => {
    const q = query(collection(db, 'auditLog'), orderBy('ts', 'desc'), limit(PAGE_SIZE * pages));
    return onSnapshot(
      q,
      (snap) => {
        const rows = [];
        snap.forEach((d) => rows.push({ id: d.id, ...d.data() }));
        setRecords(rows);
        setLoading(false);
        setFailed(false);
      },
      (e) => {
        console.error('auditLog subscription failed:', e);
        setFailed(true);
        setLoading(false);
      },
    );
  }, [pages, attempt]);

  const recordsRef = useRef(records);
  useEffect(() => { recordsRef.current = records; }, [records]);
  const getRecords = useCallback(() => recordsRef.current, []);
  const toggle = useCallback((id) => setOpenId((cur) => (cur === id ? null : id)), []);

  // Arriving at one exam's history, and going back to all of it, both replace
  // the control that was pressed: put the keyboard focus on the new heading.
  const headRef = useRef(null);
  const examRef = useRef(null);
  const hadExam = useRef(false);
  useEffect(() => {
    if (procedureBase) examRef.current?.focus({ preventScroll: true });
    else if (hadExam.current) headRef.current?.focus({ preventScroll: true });
    hadExam.current = !!procedureBase;
  }, [procedureBase]);

  const maybeMore = records.length >= PAGE_SIZE * pages;
  const narrowed = !!(procedureBase || search.trim() || area !== 'all');

  const { counts, filtered } = useMemo(() => {
    const term = search.trim().toLowerCase();
    const inExam = procedureBase ? examMatcher(procedureBase) : () => true;
    const matching = records.filter((r) => inExam(r) && matchesSearch(r, term));
    const byArea = { all: matching.length };
    for (const r of matching) byArea[r.coll] = (byArea[r.coll] || 0) + 1;
    return { counts: byArea, filtered: area === 'all' ? matching : matching.filter((r) => r.coll === area) };
  }, [records, area, search, procedureBase]);
  const groups = useMemo(() => groupByDay(filtered.slice(0, showCount)), [filtered, showCount]);
  const hiddenCount = filtered.length - showCount;

  return (
    <div className="pages-page">
      <header className="pages-intro">
        <h2 ref={headRef} tabIndex={-1} className="pages-h2">History</h2>
        <p>Every change made on this site, newest first. Open one to see the wording before and after, or to put an earlier version back.</p>
        <p className="ui-hint">Changes are recorded with what changed and when. The site has no sign-in, so only approvals carry a name: the one the approver typed.</p>
      </header>

      {procedureBase && (
        <section className="ui-banner history-exam" aria-label={`History for ${procedureBase}`}>
          <div>
            <h3 ref={examRef} tabIndex={-1} className="history-exam-head">History for {procedureBase}</h3>
            Its scheduling card and its clinical review card.
          </div>
          {onShowAll && <button type="button" className="ui-btn" onClick={onShowAll}>Show all history</button>}
        </section>
      )}

      <div className="ui-panel pages-stack">
        <div className="ui-field history-search">
          <label className="ui-label" htmlFor="history-search">Search by exam or facility</label>
          <input id="history-search" type="search" className="ui-input" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <div role="group" aria-label="Show changes to" className="history-filters">
          {[{ coll: 'all', label: 'All' }, ...AREAS].map((a) => (
            <button key={a.coll} type="button" className="history-filter" aria-pressed={area === a.coll} onClick={() => setArea(a.coll)}>
              {a.label} <span className="history-filter-count">{counts[a.coll] || 0}</span>
            </button>
          ))}
        </div>
        <p role="status" className="pages-count">{loading ? 'Loading history…' : !failed && changes(filtered.length)}</p>
        {!loading && !failed && maybeMore && (
          <p role="note" className="ui-hint">
            These are from the newest {records.length} changes. Older ones are not loaded yet{narrowed ? ', so some matches may be missing' : ''}.
          </p>
        )}
      </div>

      {failed && (
        <div role="alert" className="ui-banner ui-banner--problem history-exam">
          <div>History could not be loaded. Check your connection and try again.</div>
          <button type="button" className="ui-btn" onClick={() => { setLoading(true); setFailed(false); setAttempt((n) => n + 1); }}>Try again</button>
        </div>
      )}

      {!loading && !failed && filtered.length === 0 && (
        <div className="ui-panel pages-empty">
          <p>
            {maybeMore
              ? `No matching changes among the newest ${records.length}. Load older changes to look further back.`
              : narrowed ? 'No changes match.' : 'No changes have been recorded yet. Changes made from now on appear here.'}
          </p>
          {(search.trim() || area !== 'all') && (
            <button type="button" className="ui-btn" onClick={() => { setSearch(''); setArea('all'); }}>Clear the search and filter</button>
          )}
        </div>
      )}

      {groups.map((g) => (
        <section key={g.heading} aria-label={g.heading}>
          <h3 className="pages-h3 history-day">{g.heading}</h3>
          <ul className="pages-rows history-list">
            {g.records.map((r) => <HistoryEntry key={r.id} record={r} open={openId === r.id} onToggle={toggle} getRecords={getRecords} />)}
          </ul>
        </section>
      ))}

      {hiddenCount > 0 ? (
        <div>
          <button type="button" className="ui-btn" onClick={() => setShown({ key: filterKey, count: showCount + SHOW_STEP })}>
            Show more ({hiddenCount} left)
          </button>
        </div>
      ) : !failed && maybeMore && (
        <div>
          <button
            type="button"
            className="ui-btn"
            disabled={loading}
            onClick={() => {
              setLoading(true);
              setPages((n) => n + 1);
              setShown({ key: filterKey, count: showCount + SHOW_STEP });
            }}
          >
            {loading ? 'Loading…' : 'Load older changes'}
          </button>
        </div>
      )}
    </div>
  );
}
