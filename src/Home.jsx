import { lazy, Suspense, useEffect, useState } from 'react';
import FindExam from './lookup/FindExam';
import './lookup/lookup.css';
import { EditingProvider } from './editing/EditingContext';
import { useEditing } from './editing/context';
import EditingRoute from './editing/EditingRoute';
import EditingHub from './editing/EditingHub';
import AccountBar from './editing/AccountBar';
import ExamFooter from './editing/ExamFooter';
import { parseEditingHash } from './editing/routes';
import './editing/editing.css';

// Data mode is chosen at build time:
//   sample (default): fictional sample exams only. The existing Edit / Review
//                     tools are left out and Firebase is never bundled, so the
//                     build cannot read or write the live database.
//   live:             VITE_DATA_MODE=live npm run build — also includes the
//                     existing Edit / Review tools, which use live Firestore.
// Keep the env check inline: Vite replaces it with a constant, so the bundler
// drops the import. Moving it into a variable from another module stops that.
const ReviewTools =
  import.meta.env.VITE_DATA_MODE === 'live' ? lazy(() => import('./App.jsx')) : null;
// Live builds search the real exam cards (read-only). Supervisor sign-in and
// drafts (src/editing) stay preview-only until they have a real backend, so the
// live site edits through the existing Edit / Review tools.
const LiveLookup =
  import.meta.env.VITE_DATA_MODE === 'live' ? lazy(() => import('./lookup/LiveLookup.jsx')) : null;

const REVIEW_HASH = '#review';

const useHashRoute = () => {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const onChange = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return hash;
};

const BackLink = () => (
  <a className="secondary-link" href="#find">
    ← Back to Find an exam
  </a>
);

const ReviewToolsOff = () => (
  <main className="lookup-page">
    <BackLink />
    <EditingHub />
    <section className="notice-panel" aria-labelledby="review-off-title">
      <h1 id="review-off-title">The older review tools are off in this preview</h1>
      <p>
        This preview uses made-up sample exams so it can be tried safely. The older
        review tools change live data, so they are turned off here.
      </p>
      <p>Nothing you do in this preview changes any real scheduling guidance.</p>
    </section>
  </main>
);

const renderExamFooter = (exam) => <ExamFooter exam={exam} />;

const Lookup = ({ initialExamId }) => {
  const { exams } = useEditing();
  // Until the published set loads, show the sample data the lookup ships with.
  return (
    <FindExam
      key={initialExamId}
      reviewHref={REVIEW_HASH}
      exams={exams || undefined}
      initialExamId={initialExamId}
      renderExamFooter={renderExamFooter}
    />
  );
};

const Routes = () => {
  const hash = useHashRoute();

  if (parseEditingHash(hash)) {
    return (
      <main className="lookup-page">
        <BackLink />
        <EditingRoute hash={hash} />
      </main>
    );
  }

  if (hash === REVIEW_HASH) {
    if (!ReviewTools) return <ReviewToolsOff />;
    return (
      <>
        <div className="lookup-page lookup-page--bar">
          <BackLink />
          <EditingHub />
        </div>
        <Suspense fallback={<p className="lookup-page">Loading edit and review tools…</p>}>
          <ReviewTools />
        </Suspense>
      </>
    );
  }

  const examMatch = /^#find\/(.+)$/.exec(hash);
  return <Lookup initialExamId={examMatch ? decodeURIComponent(examMatch[1]) : ''} />;
};

const LiveRoutes = () => {
  const hash = useHashRoute();
  if (hash === REVIEW_HASH) {
    return (
      <>
        <div className="lookup-page lookup-page--bar">
          <BackLink />
        </div>
        <Suspense fallback={<p className="lookup-page">Loading edit and review tools…</p>}>
          <ReviewTools />
        </Suspense>
      </>
    );
  }
  const examMatch = /^#find\/(.+)$/.exec(hash);
  return (
    <Suspense fallback={<p className="lookup-page">Loading exam guidance…</p>}>
      <LiveLookup reviewHref={REVIEW_HASH} initialExamId={examMatch ? decodeURIComponent(examMatch[1]) : ''} />
    </Suspense>
  );
};

const Home = () => (LiveLookup ? <LiveRoutes /> : <SampleHome />);

const SampleHome = () => (
  <EditingProvider>
    <AccountBar />
    <Routes />
  </EditingProvider>
);

export default Home;
