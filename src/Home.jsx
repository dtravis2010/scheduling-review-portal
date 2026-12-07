import { lazy, Suspense, useEffect, useState } from 'react';
import FindExam from './lookup/FindExam';
import ErrorBoundary from './ErrorBoundary';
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

// One-item-at-a-time review of suggested card fixes (live builds only; reads Firestore).
const ChangeReview =
  import.meta.env.VITE_DATA_MODE === 'live' ? lazy(() => import('./changeReview/ChangeReview.jsx')) : null;

const REVIEW_HASH = '#review';
const CHANGE_REVIEW_HASH = '#change-review';
const CHANGE_REVIEW_CR_HASH = '#change-review/cr';
// Shown in live builds next to "Edit / Review tools" and on the review pages.
const CHANGE_REVIEW_LINKS = [
  { href: CHANGE_REVIEW_HASH, label: 'Review changes: Scheduling' },
  { href: CHANGE_REVIEW_CR_HASH, label: 'Review changes: Clinical review' },
];

const ToolLinks = ({ current }) => (
  <nav className="lookup-nav" aria-label="Tools">
    {CHANGE_REVIEW_LINKS.map((l) => (
      <a key={l.href} className="secondary-link" href={l.href} aria-current={current === l.href ? 'page' : undefined}>
        {l.label}
      </a>
    ))}
    <a className="secondary-link" href={REVIEW_HASH} aria-current={current === REVIEW_HASH ? 'page' : undefined}>
      Edit / Review tools
    </a>
  </nav>
);

// `nav` counts real hash navigations. Find an exam rewrites the address to
// #find/<id> with history.replaceState / pushState (no hashchange), so the
// stored hash can lag behind the address bar; passing `nav` to the lookup makes
// any followed #find link (or the browser's Back) open, even one whose hash
// matches the stale stored value. The lookup is not remounted, so the search
// typed so far is kept.
const useHashRoute = () => {
  const [route, setRoute] = useState(() => ({ hash: window.location.hash, nav: 0 }));
  useEffect(() => {
    const onChange = () => setRoute((r) => ({ hash: window.location.hash, nav: r.nav + 1 }));
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
};

// "#find/<id>"; also "#Find/<ID>/" as typed or pasted by hand (FindExam
// matches the id in any letter case).
const parseFindHash = (hash) => {
  const m = /^#find\/(.*?)\/*$/i.exec(hash);
  if (!m || !m[1]) return '';
  // A badly encoded link (#find/%E0%A4%A) must not crash the page: use it as
  // typed, which matches no exam, so the list shows with a note.
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return m[1];
  }
};

const BackLink = () => (
  <a className="secondary-link" href="#find">
    ← Back to Find an exam
  </a>
);

// The links above a tools page, in a landmark (header) like the rest of the page.
const ToolsBar = ({ children, tools = false }) => (
  <header className={`lookup-page lookup-page--bar${tools ? ' lookup-page--tools' : ''}`}>{children}</header>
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

const Lookup = ({ initialExamId, navKey }) => {
  const { exams } = useEditing();
  // Until the published set loads, show the sample data the lookup ships with.
  return (
    <FindExam
      reviewHref={REVIEW_HASH}
      exams={exams || undefined}
      initialExamId={initialExamId}
      navKey={navKey}
      renderExamFooter={renderExamFooter}
    />
  );
};

// Each route has its own error boundary (keyed by route), so a part that fails
// to draw shows "Reload the page" instead of a blank page, and leaving the
// route clears it.
const Routes = () => {
  const { hash, nav } = useHashRoute();

  if (parseEditingHash(hash)) {
    return (
      <ErrorBoundary key="edit">
        <main className="lookup-page">
          <BackLink />
          <EditingRoute hash={hash} />
        </main>
      </ErrorBoundary>
    );
  }

  if (hash === REVIEW_HASH) {
    if (!ReviewTools) {
      return (
        <ErrorBoundary key="review-off">
          <ReviewToolsOff />
        </ErrorBoundary>
      );
    }
    return (
      <>
        <ToolsBar>
          <BackLink />
          <EditingHub />
        </ToolsBar>
        <ErrorBoundary key="review">
          <Suspense fallback={<p className="lookup-page" role="status">Loading edit and review tools…</p>}>
            <main>
              <ReviewTools />
            </main>
          </Suspense>
        </ErrorBoundary>
      </>
    );
  }

  return (
    <ErrorBoundary key="find">
      <Lookup initialExamId={parseFindHash(hash)} navKey={nav} />
    </ErrorBoundary>
  );
};

const LiveRoutes = () => {
  const { hash, nav } = useHashRoute();
  if ((hash === CHANGE_REVIEW_HASH || hash === CHANGE_REVIEW_CR_HASH) && ChangeReview) {
    return (
      <>
        <ToolsBar tools>
          <BackLink />
          <ToolLinks current={hash} />
        </ToolsBar>
        <ErrorBoundary key="change-review">
          <Suspense fallback={<p className="lookup-page" role="status">Loading the review…</p>}>
            <ChangeReview key={hash} page={hash === CHANGE_REVIEW_CR_HASH ? 'CR' : 'SCH'} />
          </Suspense>
        </ErrorBoundary>
      </>
    );
  }
  if (hash === REVIEW_HASH) {
    return (
      <>
        <ToolsBar tools>
          <BackLink />
          <ToolLinks current={hash} />
        </ToolsBar>
        <ErrorBoundary key="review">
          <Suspense fallback={<p className="lookup-page" role="status">Loading edit and review tools…</p>}>
            <main>
              <ReviewTools />
            </main>
          </Suspense>
        </ErrorBoundary>
      </>
    );
  }
  return (
    <ErrorBoundary key="find">
      <Suspense fallback={<p className="lookup-page" role="status">Loading exam guidance…</p>}>
        <LiveLookup reviewHref={REVIEW_HASH} extraLinks={CHANGE_REVIEW_LINKS} initialExamId={parseFindHash(hash)} navKey={nav} />
      </Suspense>
    </ErrorBoundary>
  );
};

// The env check is inline (not `LiveLookup ? …`), so Vite turns it into a
// constant and each build drops the other mode's routes and their imports.
const Home = () => (import.meta.env.VITE_DATA_MODE === 'live' ? <LiveRoutes /> : <SampleHome />);

const SampleHome = () => (
  <EditingProvider>
    <AccountBar />
    <Routes />
  </EditingProvider>
);

export default Home;
