// LiveLookup — Find an exam on the real exam cards (live builds only).
// Reads the same Firestore collections the Edit / Review tools use and never
// writes. Cards edited in Edit / Review show up here as soon as they're saved.
import { useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import FindExam from './FindExam';
import { cardsToExams, LIVE_FACILITIES, LIVE_CATEGORIES } from './liveExams';

const useCards = () => {
  const [procedures, setProcedures] = useState(null);
  const [oosProcedures, setOos] = useState({});
  const [error, setError] = useState('');

  useEffect(() => {
    const fail = () => setError('Could not load the exam guidance. Check your connection and reload the page.');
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
  }, []);

  return { procedures, oosProcedures, error };
};

const LiveLookup = ({ reviewHref, initialExamId }) => {
  const { procedures, oosProcedures, error } = useCards();
  const exams = useMemo(
    () => (procedures ? cardsToExams({ procedures, oosProcedures }) : null),
    [procedures, oosProcedures],
  );

  if (error) return <p className="lookup-page" role="alert">{error}</p>;
  if (!exams) return <p className="lookup-page" aria-live="polite">Loading exam guidance…</p>;

  return (
    <FindExam
      key={initialExamId}
      reviewHref={reviewHref}
      exams={exams}
      facilities={LIVE_FACILITIES}
      categories={LIVE_CATEGORIES}
      isSample={false}
      initialExamId={initialExamId}
    />
  );
};

export default LiveLookup;
