// LiveLookup — Find an exam on the real exam cards (live builds only).
// Reads the same Firestore collections the Edit / Review tools use and never
// writes. Cards edited in Edit / Review show up here as soon as they're saved.
import { useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import FindExam from './FindExam';
import { cardsToExams, LIVE_FACILITIES, LIVE_CATEGORIES } from './liveExams';

// After this long without data, say so and offer Try again.
const SLOW_MS = 10000;

// Read-only: listens with onSnapshot. `attempt` changes on Try again, which
// drops the old listeners and starts fresh ones.
const useCards = (attempt) => {
  const [procedures, setProcedures] = useState(null);
  const [oosProcedures, setOos] = useState({});
  const [failedAttempt, setFailedAttempt] = useState(-1);

  useEffect(() => {
    const fail = () => setFailedAttempt(attempt);
    const unsubProcedures = onSnapshot(collection(db, 'procedures'), { includeMetadataChanges: true }, (snap) => {
      // An empty snapshot from the offline cache means "not loaded yet", not "no exams".
      if (snap.empty && snap.metadata.fromCache) return;
      setProcedures(snap.docs.map((d) => d.data()));
    }, fail);
    const unsubOos = onSnapshot(collection(db, 'oosProcedures'), (snap) => {
      const map = {};
      snap.forEach((d) => { map[d.id] = d.data(); });
      setOos(map);
    }, fail);
    return () => { unsubProcedures(); unsubOos(); };
  }, [attempt]);

  return { procedures, oosProcedures, failed: failedAttempt === attempt };
};

const useSlow = (waiting, attempt) => {
  const [slowAttempt, setSlowAttempt] = useState(-1);
  useEffect(() => {
    if (!waiting) return undefined;
    const t = setTimeout(() => setSlowAttempt(attempt), SLOW_MS);
    return () => clearTimeout(t);
  }, [waiting, attempt]);
  return waiting && slowAttempt === attempt;
};

const StatusPanel = ({ title, children, onRetry, alert }) => (
  <main className="lookup-page">
    <section className="notice-panel live-status" role={alert ? 'alert' : 'status'}>
      <h1>{title}</h1>
      {children}
      {onRetry && (
        <button type="button" className="chip-button live-status__retry" onClick={onRetry}>
          Try again
        </button>
      )}
    </section>
  </main>
);

const LiveLookup = ({ reviewHref, initialExamId, navKey = initialExamId }) => {
  const [attempt, setAttempt] = useState(0);
  const { procedures, oosProcedures, failed } = useCards(attempt);
  const exams = useMemo(
    () => (procedures ? cardsToExams({ procedures, oosProcedures }) : null),
    [procedures, oosProcedures],
  );
  const slow = useSlow(!exams && !failed, attempt);
  const retry = () => setAttempt((n) => n + 1);

  if (failed && !exams) {
    return (
      <StatusPanel title="We couldn’t load the exam guidance" onRetry={retry} alert>
        <p>Check that you’re connected to the internet, then try again.</p>
        <p>If it keeps happening, reload the page or let your supervisor know.</p>
      </StatusPanel>
    );
  }

  if (!exams) {
    return (
      <StatusPanel title="Loading exam guidance…" onRetry={slow ? retry : undefined}>
        {slow ? (
          <p>This is taking longer than usual. Check your connection, or try again.</p>
        ) : (
          <p>This usually takes a few seconds.</p>
        )}
      </StatusPanel>
    );
  }

  return (
    <>
      {failed && (
        <div className="lookup-page lookup-page--bar">
          <p className="live-warning" role="alert">
            Lost the connection to the exam guidance, so recent changes may not show.{' '}
            <button type="button" className="link-button" onClick={retry}>
              Try again
            </button>
          </p>
        </div>
      )}
      <FindExam
        key={navKey}
        reviewHref={reviewHref}
        exams={exams}
        facilities={LIVE_FACILITIES}
        categories={LIVE_CATEGORIES}
        isSample={false}
        initialExamId={initialExamId}
      />
    </>
  );
};

export default LiveLookup;
