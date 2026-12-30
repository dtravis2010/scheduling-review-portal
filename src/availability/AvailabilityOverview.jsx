// src/availability/AvailabilityOverview.jsx — "Where exams are offered": every
// exam against every facility, at a glance. Read-only: it shows what the saved
// cards say, and every change goes through the card editor (onEditExam).
//
// Props (fixed; the Edit / Review page passes exactly these):
//   dbProcedures   array of card documents (Firestore `procedures`)
//   entityLinks    map of facility code -> { sch, cr } (the list of facilities)
//   ready          boolean: false while the cards or facilities are still loading
//   onEditExam     (baseName, page) => void: open that exam's card editor
//                  (page is 'SCH' or 'CR')
import { useCallback, useEffect, useMemo, useState } from 'react';
import { FACILITY_NAMES } from '../lookup/liveExams';
import { toast } from '../ui/feedback';
import '../ui/tokens.css';
import './availability.css';
import AvailabilityGrid from './AvailabilityGrid';
import Controls from './Controls';
import ExamList from './ExamList';
import FacilityView from './FacilityView';
import { useNarrow } from './hooks';
import { csvFileName, downloadCsv, overviewCsv } from './overviewCsv';
import {
  createDeriver, disagreeTotal, examTypes, facilityList, filtersOn, NO_FILTERS, otherCard, PAGES, selectRows,
} from './overviewData';
import { readCr, readSch } from './readCards';
import { recallView, rememberView } from './viewMemory';

const exams = (n) => `${n} exam${n === 1 ? '' : 's'}`;

const Loading = () => (
  <div className="av-skeleton">
    <p role="status">Loading where exams are offered…</p>
    <div aria-hidden="true">{Array.from({ length: 8 }, (_, i) => <span key={i} />)}</div>
  </div>
);

// Exams left out of the lists, with the way to fix them. Long lists start closed.
const LeftOut = ({ rows, title, body, tone, editPage, onEditExam }) => rows.length > 0 && (
  <details className={`ui-banner ${tone} av-left-out`} open={rows.length <= 6}>
    <summary>{title} ({rows.length})</summary>
    <p>{body}</p>
    <ul>
      {rows.map((r) => (
        <li key={r.baseName}>
          <button type="button" className="av-exam" onClick={() => onEditExam(r.baseName, editPage)} aria-label={`Edit the ${PAGES[editPage].card} for ${r.baseName}`}>
            {r.baseName}
          </button>
        </li>
      ))}
    </ul>
  </details>
);

const Overview = ({ dbProcedures, facilities, onEditExam }) => {
  const [view, setView] = useState(recallView);
  const [clearCount, setClearCount] = useState(0);
  const [derive] = useState(() => createDeriver({ readSch, readCr }));
  const narrow = useNarrow();
  const { layout, page, filters } = view;
  useEffect(() => { rememberView(view); }, [view]);

  const change = useCallback((patch) => setView((v) => ({ ...v, ...patch })), []);
  const onSearch = useCallback((query) => setView((v) => ({ ...v, filters: { ...v.filters, query } })), []);
  const onClear = () => {
    change({ filters: NO_FILTERS });
    setClearCount((n) => n + 1);
  };

  const rows = useMemo(() => derive(dbProcedures, facilities), [derive, dbProcedures, facilities]);
  const { shown, total, unreadable, missing } = useMemo(() => selectRows(rows, facilities, page, filters), [rows, facilities, page, filters]);
  const types = useMemo(() => examTypes(rows), [rows]);
  const disagreeCount = useMemo(() => disagreeTotal(rows), [rows]);

  if (rows.length === 0) {
    return <p className="av-empty">There are no exam cards yet. Add an exam on the Scheduling cards tab and it will show here.</p>;
  }

  let countText = `Showing ${shown.length} of ${exams(total)}`;
  if (shown.length === total) countText = total === 1 ? 'Showing 1 exam' : `Showing all ${exams(total)}`;

  const facility = facilities.find((f) => f.code === view.facility) || null;
  const onDownload = () => {
    const columns = layout === 'facility' && facility ? [facility] : facilities;
    const name = csvFileName(page, columns.length === 1 ? columns[0] : null);
    downloadCsv(overviewCsv({ rows: shown, unreadable, facilities: columns, page }), name);
    toast(`Downloaded ${exams(shown.length + unreadable.length)} to ${name}.`, { tone: 'ok' });
  };

  let lists;
  if (total === 0) lists = null;
  else if (shown.length === 0) {
    lists = (
      <div className="av-empty">
        <p>No exams match these choices.</p>
        <button type="button" className="ui-btn" onClick={onClear}>Show every exam</button>
      </div>
    );
  } else if (layout === 'facility') {
    lists = <FacilityView rows={shown} facilities={facilities} facility={facility} onFacility={(code) => change({ facility: code })} page={page} onEditExam={onEditExam} />;
  } else if (narrow) {
    lists = <ExamList rows={shown} facilities={facilities} page={page} onEditExam={onEditExam} />;
  } else {
    lists = <AvailabilityGrid rows={shown} facilities={facilities} page={page} onEditExam={onEditExam} />;
  }

  return (
    <>
      <LeftOut
        rows={unreadable} tone="ui-banner--attention" title="Could not read these cards" editPage={page} onEditExam={onEditExam}
        body="No facility answers were found on these cards, so they are not in the lists below. Open a card to check it. Its editor may start with every facility set to Offered: check each answer before you save."
      />
      <Controls
        narrow={narrow} layout={layout} onLayout={(v) => change({ layout: v })} page={page} onPage={(v) => change({ page: v })}
        filters={filters} onFilters={(f) => change({ filters: f })} onSearch={onSearch} clearCount={clearCount} onClear={onClear}
        filtered={filtersOn(filters)} types={types} disagreeCount={disagreeCount}
        countText={countText}
        onDownload={onDownload} canDownload={shown.length + unreadable.length > 0}
      />
      {lists}
      <LeftOut
        rows={missing} tone="" title={`No ${PAGES[page].card}`} editPage={otherCard(page)} onEditExam={onEditExam}
        body={`These exams only have a ${PAGES[otherCard(page)].card}. Select one to open it.`}
      />
    </>
  );
};

export default function AvailabilityOverview({ dbProcedures, entityLinks, ready, onEditExam }) {
  const facilities = useMemo(() => facilityList(entityLinks, FACILITY_NAMES), [entityLinks]);
  return (
    <section className="av" aria-labelledby="av-title">
      <h2 id="av-title">Where exams are offered</h2>
      <p className="av-intro">This page shows what the saved cards say. To change an answer, select it and the card editor opens.</p>
      {!ready && <Loading />}
      {ready && facilities.length === 0 && <p className="av-empty">There are no facilities yet. Add them on the Facilities tab and they will show here.</p>}
      {ready && facilities.length > 0 && <Overview dbProcedures={dbProcedures} facilities={facilities} onEditExam={onEditExam} />}
    </section>
  );
}
