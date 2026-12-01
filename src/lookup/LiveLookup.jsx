// LiveLookup — Find an exam on the real exam cards (live builds only).
// Reads the same Firestore collections the Edit / Review tools use and never
// writes.
//
// Reads are kept low: the converted exam list (small text, not the card HTML)
// is saved in this browser (examCache.js). A saved list younger than 30 minutes
// is shown with no Firestore reads at all. An older one is shown straight away
// while the cards are read once (getDocs, not live listeners) and replace it.
// "Check for updates" reads them again on request.
import { useEffect, useMemo, useRef, useState } from 'react';
import { collection, getDocs } from 'firebase/firestore';
import { db } from '../firebase';
import FindExam from './FindExam';
import { cardsToExams, LIVE_FACILITIES, LIVE_CATEGORIES } from './liveExams';
import { readExamCache, writeExamCache, isFresh } from './examCache';

// After this long without data, say so and offer Try again.
const SLOW_MS = 10000;

// One read of each collection. Without the offline cache, an empty result from
// the local cache means "couldn't reach the server", not "no exams"; an empty
// `procedures` is never a real answer, so it is treated as a failure and the
// saved list is kept.
const fetchLiveExams = async () => {
  const [procSnap, oosSnap] = await Promise.all([
    getDocs(collection(db, 'procedures')),
    getDocs(collection(db, 'oosProcedures')),
  ]);
  if (procSnap.empty) throw new Error('No exam cards came back');
  const procedures = procSnap.docs.map((d) => d.data());
  const oosProcedures = {};
  oosSnap.forEach((d) => { oosProcedures[d.id] = d.data(); });
  return cardsToExams({ procedures, oosProcedures });
};

const startState = () => {
  const saved = readExamCache();
  const fresh = !!saved && isFresh(saved.savedAt);
  // request 0 = nothing to fetch; each Try again / Check for updates adds 1.
  return { data: saved, status: fresh ? 'idle' : 'loading', request: fresh ? 0 : 1 };
};

// status: 'idle' | 'loading' | 'slow' (loading for over 10 s) | 'failed'
const useLiveExams = () => {
  const [start] = useState(startState);
  const [data, setData] = useState(start.data);
  const [status, setStatus] = useState(start.status);
  const [request, setRequest] = useState(start.request);
  // Reuse the read for the same request if the effect runs twice (React dev
  // StrictMode), so it isn't paid for twice.
  const inflight = useRef(null);

  useEffect(() => {
    if (!request) return undefined;
    let current = true;
    if (inflight.current?.request !== request) {
      inflight.current = { request, promise: fetchLiveExams() };
    }
    const timer = setTimeout(() => {
      if (current) setStatus((s) => (s === 'loading' ? 'slow' : s));
    }, SLOW_MS);
    inflight.current.promise.then(
      (exams) => {
        if (!current) return;
        const savedAt = Date.now();
        writeExamCache(exams, savedAt);
        setData({ exams, savedAt });
        setStatus('idle');
      },
      () => {
        if (current) setStatus('failed');
      },
    ).finally(() => clearTimeout(timer));
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [request]);

  const refresh = () => {
    setStatus('loading');
    setRequest((n) => n + 1);
  };

  return { data, status, refresh };
};

const formatSavedAt = (savedAt, now = Date.now()) => {
  const d = new Date(savedAt);
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (d.toDateString() === new Date(now).toDateString()) return `today at ${time}`;
  return `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} at ${time}`;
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

const DataStatus = ({ savedAt, status, onRefresh }) => {
  const when = formatSavedAt(savedAt);
  const busy = status === 'loading';
  return (
    <div className="live-data-status">
      {(status === 'failed' || status === 'slow') && (
        <p className="live-warning" role={status === 'failed' ? 'alert' : 'status'}>
          {status === 'failed'
            ? 'We couldn’t check for updates, so this list may be out of date. '
            : 'Checking for updates is taking longer than usual, so this list may be out of date. '}
          <button type="button" className="link-button" onClick={onRefresh}>
            Try again
          </button>
        </p>
      )}
      <p className="live-updated">
        <span>
          Updated <time dateTime={new Date(savedAt).toISOString()}>{when}</time>
        </span>
        <button type="button" className="link-button" onClick={onRefresh} disabled={busy}>
          {busy ? 'Checking for updates…' : 'Check for updates'}
        </button>
      </p>
    </div>
  );
};

const LiveLookup = ({ reviewHref, initialExamId, navKey = initialExamId }) => {
  const { data, status, refresh } = useLiveExams();
  const exams = data?.exams;
  // Only exam types that have exams. Swap for categoriesFor(exams) from
  // liveExams.js once it lands.
  const categories = useMemo(() => LIVE_CATEGORIES.filter((c) => exams?.some((e) => e.category === c)), [exams]);

  if (!exams && status === 'failed') {
    return (
      <StatusPanel title="We couldn’t load the exam guidance" onRetry={refresh} alert>
        <p>Check that you’re connected to the internet, then try again.</p>
        <p>If it keeps happening, reload the page or let your supervisor know.</p>
      </StatusPanel>
    );
  }

  if (!exams) {
    const slow = status === 'slow';
    return (
      <StatusPanel title="Loading exam guidance…" onRetry={slow ? refresh : undefined}>
        {slow ? (
          <p>This is taking longer than usual. Check your connection, or try again.</p>
        ) : (
          <p>This usually takes a few seconds.</p>
        )}
      </StatusPanel>
    );
  }

  return (
    <FindExam
      key={navKey}
      reviewHref={reviewHref}
      exams={exams}
      facilities={LIVE_FACILITIES}
      categories={categories}
      isSample={false}
      initialExamId={initialExamId}
      dataStatus={<DataStatus savedAt={data.savedAt} status={status} onRefresh={refresh} />}
    />
  );
};

export default LiveLookup;
