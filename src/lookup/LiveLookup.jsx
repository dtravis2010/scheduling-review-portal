// LiveLookup — Find an exam on the real exam cards (live builds only).
// Reads the same Firestore collections the Edit / Review tools use and never
// writes.
//
// Reads are kept low: the converted exam list (small text, not the card HTML)
// is saved in this browser (examCache.js). A saved list younger than 30 minutes
// is shown with no Firestore reads at all. An older one is shown straight away
// while the cards are read once (getDocs, not live listeners) and replace it.
// "Check for updates" reads them again on request, and a list that has gone
// stale while the tab stayed open is read again when the tab is looked at
// again (focus / back from another tab) or the connection comes back.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { collection, getDocs } from 'firebase/firestore';
import { db } from '../firebase';
import FindExam from './FindExam';
import EditExamLinks from './EditExamLinks';
import { cardsToExamsAsync, LIVE_FACILITIES, categoriesFor } from './liveExams';
import { readExamCache, writeExamCache, isFresh, isOld } from './examCache';

// After this long without data, say so and offer Try again.
const SLOW_MS = 10000;

// After a failed read, focusing the tab tries again at most this often.
const RETRY_GAP_MS = 60 * 1000;

// What went wrong, for the message: 'connection' (offline, server not reached,
// or nothing came back) or 'problem' (permissions, quota, a fault in the page),
// which the scheduler can't fix by checking their internet.
const CONNECTION_CODES = new Set(['unavailable', 'deadline-exceeded', 'empty']);
const failureKind = (err) => {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'connection';
  return CONNECTION_CODES.has(err?.code) ? 'connection' : 'problem';
};

const emptyResult = () => Object.assign(new Error('No exam cards came back'), { code: 'empty' });

// One read of each collection. Without the offline cache, an empty result from
// the local cache means "couldn't reach the server", not "no exams"; an empty
// `procedures` is never a real answer, so it is treated as a failure and the
// saved list is kept.
const fetchLiveExams = async () => {
  const [procSnap, oosSnap] = await Promise.all([
    getDocs(collection(db, 'procedures')),
    getDocs(collection(db, 'oosProcedures')),
  ]);
  if (procSnap.empty) throw emptyResult();
  const procedures = procSnap.docs.map((d) => d.data());
  const oosProcedures = {};
  oosSnap.forEach((d) => { oosProcedures[d.id] = d.data(); });
  // In slices, so the page can still draw while the cards are read.
  return cardsToExamsAsync({ procedures, oosProcedures });
};

const startState = () => {
  const saved = readExamCache();
  const fresh = !!saved && isFresh(saved.savedAt);
  // request 0 = nothing to fetch; each Try again / Check for updates adds 1.
  return { data: saved, status: fresh ? 'idle' : 'loading', request: fresh ? 0 : 1 };
};

// status: 'idle' | 'loading' | 'slow' (loading for over 10 s) | 'failed'
// failure: 'connection' | 'problem' (see failureKind) while status is 'failed'
const useLiveExams = () => {
  const [start] = useState(startState);
  const [data, setData] = useState(start.data);
  const [status, setStatus] = useState(start.status);
  const [failure, setFailure] = useState('');
  const [request, setRequest] = useState(start.request);
  const lastTry = useRef(0);
  // Reuse the read for the same request if the effect runs twice (React dev
  // StrictMode), so it isn't paid for twice.
  const inflight = useRef(null);

  useEffect(() => {
    if (!request) return undefined;
    let current = true;
    if (inflight.current?.request !== request) {
      inflight.current = { request, promise: fetchLiveExams() };
      lastTry.current = Date.now();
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
      (err) => {
        if (!current) return;
        if (typeof console !== 'undefined') console.warn('Find an exam: reading the exam cards failed', err?.code || err);
        setFailure(failureKind(err));
        setStatus('failed');
      },
    ).finally(() => clearTimeout(timer));
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [request]);

  const refresh = useCallback(() => {
    setStatus('loading');
    setRequest((n) => n + 1);
  }, []);

  // A tab left open all shift: when it is looked at again, or the connection
  // comes back, read again if the list is stale (at most once per 30 minutes,
  // since a read makes it fresh) or the last read failed.
  const latest = useRef({ data, status });
  useEffect(() => {
    latest.current = { data, status };
  });
  useEffect(() => {
    const check = (event) => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const { data: saved, status: now } = latest.current;
      if (now === 'loading' || now === 'slow') return;
      const stale = !saved || !isFresh(saved.savedAt);
      const retry = now === 'failed' && (event.type === 'online' || Date.now() - lastTry.current >= RETRY_GAP_MS);
      if (now === 'failed' ? retry : stale) {
        // focus and visibilitychange fire together; mark loading now so the
        // second event doesn't start another full read.
        latest.current = { ...latest.current, status: 'loading' };
        refresh();
      }
    };
    window.addEventListener('focus', check);
    window.addEventListener('online', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.removeEventListener('focus', check);
      window.removeEventListener('online', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [refresh]);

  return { data, status, failure, refresh };
};

const formatDay = (savedAt) => new Date(savedAt).toLocaleDateString([], { month: 'short', day: 'numeric' });

const formatSavedAt = (savedAt, now = Date.now()) => {
  const d = new Date(savedAt);
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (d.toDateString() === new Date(now).toDateString()) return `today at ${time}`;
  return `${formatDay(savedAt)} at ${time}`;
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

// Shown with the saved list when checking for updates failed or is slow.
const warningText = (status, failure, savedAt) => {
  if (isOld(savedAt)) {
    return `This list was last updated on ${formatDay(savedAt)} and may be missing recent changes. `
      + 'Check with your supervisor before scheduling anything unusual. ';
  }
  if (status === 'slow') return 'Checking for updates is taking longer than usual, so this list may be out of date. ';
  if (failure === 'problem') {
    return 'We couldn’t check for updates because of a problem on our side, so this list may be out of date. '
      + 'Tell your supervisor if it keeps happening. ';
  }
  return 'We couldn’t check for updates, so this list may be out of date. ';
};

const DataStatus = ({ savedAt, status, failure, onRefresh }) => {
  const when = formatSavedAt(savedAt);
  const busy = status === 'loading';
  return (
    <div className="live-data-status">
      {(status === 'failed' || status === 'slow') && (
        <p className="live-warning" role={status === 'failed' ? 'alert' : 'status'}>
          {warningText(status, failure, savedAt)}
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

const renderEditLinks = (exam) => <EditExamLinks exam={exam} />;

const LiveLookup = ({ initialExamId, navKey = 0 }) => {
  const { data, status, failure, refresh } = useLiveExams();
  const exams = data?.exams;
  // Only exam types that have exams.
  const categories = useMemo(() => categoriesFor(exams || []), [exams]);

  if (!exams && status === 'failed') {
    return (
      <StatusPanel title="We couldn’t load the exam guidance" onRetry={refresh} alert>
        {failure === 'problem' ? (
          <p>The guidance couldn’t be loaded because of a problem on our side. Tell your supervisor.</p>
        ) : (
          <>
            <p>Check that you’re connected to the internet, then try again.</p>
            <p>If it keeps happening, reload the page or let your supervisor know.</p>
          </>
        )}
        <p>Meanwhile, use the Scheduling Reference list in SharePoint.</p>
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
      exams={exams}
      facilities={LIVE_FACILITIES}
      categories={categories}
      isSample={false}
      initialExamId={initialExamId}
      navKey={navKey}
      renderExamActions={renderEditLinks}
      dataStatus={<DataStatus savedAt={data.savedAt} status={status} failure={failure} onRefresh={refresh} />}
    />
  );
};

export default LiveLookup;
