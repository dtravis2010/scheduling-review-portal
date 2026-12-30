// src/review/page/ListStates.jsx — the exam list while loading or empty, and
// the notes shown when an address names one exam.
import { PAGE_CARD } from './resultText';

export function ListSkeleton({ offline }) {
  return (
    <div className="ep-skeleton">
      <p role="status" className={offline ? 'ep-skeleton-note' : 'ui-visually-hidden'}>
        {offline ? 'Waiting for a connection. Check that this computer is online.' : 'Loading the exam cards…'}
      </p>
      {[62, 45, 70, 38, 55, 48].map((width) => (
        <div key={width} className="ep-skeleton-row" aria-hidden="true">
          <span style={{ width: `${width}%` }} />
          <span />
        </div>
      ))}
    </div>
  );
}

const Empty = ({ title, children }) => (
  <div className="ui-panel ep-empty">
    <p className="ep-empty-title">{title}</p>
    {children}
  </div>
);

export function EmptyList({ page, pageTotal, narrowed, matchingCount, status, onNewCard, onStatus, onClear }) {
  if (pageTotal === 0) {
    return (
      <Empty title={`There are no ${PAGE_CARD[page]} cards yet.`}>
        <button type="button" className="ui-btn" onClick={onNewCard}>Add the first one</button>
      </Empty>
    );
  }
  // The filter matched, but every match is under the other review status:
  // don't tell the person to clear a filter that is working.
  if (narrowed && matchingCount > 0) {
    const other = status === 'pending' ? 'finished' : 'pending';
    const where = other === 'finished' ? 'Reviewed' : 'To review';
    return (
      <Empty title={`${matchingCount === 1 ? 'The 1 matching exam is' : `All ${matchingCount} matching exams are`} under ${where}.`}>
        <button type="button" className="ui-btn" onClick={() => onStatus(other)}>Show {where}</button>
      </Empty>
    );
  }
  if (narrowed) {
    return (
      <Empty title="No exams match your search and filters.">
        <button type="button" className="ui-btn" onClick={onClear}>Clear search and filters</button>
      </Empty>
    );
  }
  return status === 'pending'
    ? <Empty title="Nothing left to review."><p>Every exam in this section is marked Review done.</p></Empty>
    : <Empty title="No reviewed exams yet."><p>Tick Review done on a card and it moves here.</p></Empty>;
}

export function OneExamNote({ page, name, onShowAll }) {
  return (
    <div className="ui-banner ep-one" role="status">
      <p>Showing one {PAGE_CARD[page]} card: <strong>{name}</strong></p>
      <button type="button" className="ui-btn" onClick={onShowAll}>Show all exams</button>
    </div>
  );
}

export function NoSuchSection({ name, onClear }) {
  return (
    <div className="ui-banner ui-banner--attention ep-one ep-no-section" role="status">
      <p>There is no section named <strong>{name}</strong>. Showing Scheduling cards instead.</p>
      <button type="button" className="ui-btn" onClick={onClear}>Go to Scheduling cards</button>
    </div>
  );
}

export function NoSuchExam({ page, name, onShowAll, onOpenOther }) {
  const other = PAGE_CARD[page === 'SCH' ? 'CR' : 'SCH'];
  return (
    <div className="ui-banner ui-banner--attention ep-one" role="status">
      <p>No {PAGE_CARD[page]} card is named <strong>{name}</strong>. It may have been renamed or deleted.</p>
      {onOpenOther && <button type="button" className="ui-btn" onClick={onOpenOther}>Open its {other} card</button>}
      <button type="button" className="ui-btn" onClick={onShowAll}>Show all exams</button>
    </div>
  );
}
