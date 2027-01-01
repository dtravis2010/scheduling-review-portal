import { lazy, Suspense, useEffect, useLayoutEffect, useState } from 'react';
import FindExam from './lookup/FindExam';
import ErrorBoundary from './ErrorBoundary';
import './lookup/lookup.css';
import SiteHeader from './ui/SiteHeader';
import HelpPage from './ui/HelpPage';
import { isLiveHomeAlias, isReviewHash, REVIEW_HASH, reviewHash } from './ui/routes';
import { canLeave, hasNavGuard } from './ui/navGuard';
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
// The live site is a supervisor tool: update the cards, export them and upload
// the files through the Power Automate flows. It opens on Edit exams, which has
// its own search. The read-only Find an exam page (src/lookup/LiveLookup.jsx) is
// not part of the live build; to bring it back, lazy-load it here and route
// #find to it again.

// One-item-at-a-time review of suggested card fixes (live builds only; reads Firestore).
const ChangeReview =
  import.meta.env.VITE_DATA_MODE === 'live' ? lazy(() => import('./changeReview/ChangeReview.jsx')) : null;

// The practice copy (npm run dev:sandbox) says so on every page. A production
// build refuses to run with VITE_SANDBOX set, so this is never in one.
const SandboxRibbon =
  import.meta.env.VITE_SANDBOX === '1' ? lazy(() => import('./ui/SandboxRibbon.jsx')) : null;

const FIND_LINK = { id: 'find', label: 'Find an exam', href: '#find' };
const HELP_LINK = { id: 'help', label: 'Help', href: '#help' };
const SAMPLE_LINKS = [FIND_LINK, { id: 'review', label: 'Edit exams', href: REVIEW_HASH }, HELP_LINK];
const LIVE_HOME = reviewHash('SCH');
const LIVE_LINKS = [
  { id: 'review', label: 'Edit exams', href: LIVE_HOME },
  {
    id: 'change-review',
    label: 'Review suggested changes',
    links: [
      { id: 'change-review-sch', label: 'Scheduling', href: '#change-review' },
      { id: 'change-review-cr', label: 'Clinical review', href: '#change-review/cr' },
    ],
  },
  HELP_LINK,
];

const SITE = 'Scheduling Review Portal';
const FIND_TITLE = 'Find an exam';
const ROUTE_TITLE = {
  review: 'Edit exams',
  'change-review-sch': 'Review suggested changes: Scheduling',
  'change-review-cr': 'Review suggested changes: Clinical review',
  help: 'Help',
};
const EDITING_TITLE = {
  edit: 'Edit an exam',
  new: 'Add an exam',
  history: 'Exam history',
  attention: 'Needs attention',
  drafts: 'My drafts',
  supervisors: 'Supervisors',
  'sign-in': 'Supervisor sign-in',
};

// `nav` counts real hash navigations. Find an exam rewrites the address to
// #find/<id> with history.replaceState / pushState (no hashchange), so the
// stored hash can lag behind the address bar; passing `nav` to the lookup makes
// any followed #find link (or the browser's Back) open, even one whose hash
// matches the stale stored value. The lookup is not remounted, so the search
// typed so far is kept.
//
// A page with unsaved work (the card editor) registers a guard in
// ui/navGuard.js. Before the address takes the site to a different page, the
// guard is asked; on "stay" the address is put back and nothing is swapped, so
// the page and its unsaved work are still mounted.
const useHashRoute = () => {
  const [route, setRoute] = useState(() => ({ hash: window.location.hash, nav: 0 }));
  useEffect(() => {
    let shown = window.location.hash; // the address the page on screen belongs to
    let asking = false;
    const onChange = async (e) => {
      if (hasNavGuard() && pageKeyOf(window.location.hash) !== pageKeyOf(shown)) {
        // A second move while the question is open: its answer settles both.
        if (asking) return;
        asking = true;
        // Where this move came from. `shown` is not always that: a page can
        // refuse a move between its own sections and put its address back
        // without an event (Edit exams does), after this listener has already
        // taken note of the refused address.
        const from = hashOfUrl(e?.oldURL) ?? shown;
        let leave = true;
        try {
          leave = await canLeave();
        } finally {
          asking = false;
        }
        if (!leave) {
          // replaceState fires no hashchange, so this does not come back here.
          window.history.replaceState(null, '', from || window.location.pathname + window.location.search);
          shown = from;
          return;
        }
      }
      shown = window.location.hash;
      setRoute((r) => ({ hash: shown, nav: r.nav + 1 }));
    };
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

// Which editing-preview page an address names; null for none, or for a badly
// encoded one (parseEditingHash throws on those).
const editingRouteOf = (hash) => {
  try {
    return parseEditingHash(hash);
  } catch {
    return null;
  }
};

// The page an address opens. Anything not recognised opens Find an exam.
const pageOf = (hash) => {
  if (isReviewHash(hash)) return 'review';
  const plain = hash.toLowerCase().replace(/\/+$/, '');
  if (plain === '#help') return 'help';
  if (plain === '#change-review') return 'change-review-sch';
  if (plain === '#change-review/cr') return 'change-review-cr';
  return 'find';
};

// The same, counting each editing-preview page as its own page.
// The "#..." part of a full address, or null when there is no address to read.
const hashOfUrl = (url) => {
  if (!url) return null;
  try {
    return new URL(url).hash;
  } catch {
    return null;
  }
};

// On the live site every address that is not another page opens Edit exams,
// including old #find links.
const livePageOf = (hash) => (isLiveHomeAlias(hash) ? 'review' : pageOf(hash));

const pageKeyOf = (hash) => {
  // Live: the home address is Edit exams, whose own sections it handles itself.
  if (import.meta.env.VITE_DATA_MODE === 'live') return livePageOf(hash);
  const editing = editingRouteOf(hash);
  return editing ? `editing-${editing.name}` : pageOf(hash);
};

// Names the browser tab, before the page is painted, so it is right while the
// page's own code still loads. Find an exam passes no title: it adds the open
// exam's name itself, once it is on screen.
const usePageFrame = (page, title) => {
  useLayoutEffect(() => {
    document.title = title ? `${title} – ${SITE}` : FIND_TITLE;
  }, [title]);
  // A new page starts at its top, not where the last one was scrolled to.
  useEffect(() => { document.documentElement.scrollTop = 0; }, [page]);
};

const Frame = ({ links, current, homeHref, children }) => (
  <>
    <SiteHeader links={links} current={current} homeHref={homeHref} />
    {SandboxRibbon && (
      <Suspense fallback={null}>
        <SandboxRibbon />
      </Suspense>
    )}
    {children}
  </>
);

const Loading = ({ children }) => (
  <main className="lookup-page">
    <p className="page-loading" role="status">
      <span className="spinner" aria-hidden="true" /> {children}
    </p>
  </main>
);

const ReviewToolsOff = () => (
  <main className="lookup-page">
    <EditingHub />
    <section className="notice-panel" aria-labelledby="review-off-title">
      <h2 id="review-off-title">This is a preview with made-up exams</h2>
      <p>
        The tools that change the live guidance are turned off here, so you can try things safely.
        Nothing you do in this preview changes any real scheduling guidance.
      </p>
    </section>
  </main>
);

const renderExamFooter = (exam) => <ExamFooter exam={exam} />;

const Lookup = ({ initialExamId, navKey }) => {
  const { exams } = useEditing();
  // Until the published set loads, show the sample data the lookup ships with.
  return (
    <FindExam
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
const SampleRoutes = () => {
  const { hash, nav } = useHashRoute();
  const editing = editingRouteOf(hash);
  const page = editing ? `editing-${editing.name}` : pageOf(hash);
  usePageFrame(page, editing ? EDITING_TITLE[editing.name] : { review: 'Edit exams', help: 'Help' }[page]);

  let body;
  if (editing) {
    body = (
      <ErrorBoundary key="edit">
        <main className="lookup-page">
          <EditingRoute hash={hash} />
        </main>
      </ErrorBoundary>
    );
  } else if (page === 'review') {
    body = <ErrorBoundary key="review-off"><ReviewToolsOff /></ErrorBoundary>;
  } else if (page === 'help') {
    body = <ErrorBoundary key="help"><HelpPage isSample /></ErrorBoundary>;
  } else {
    body = (
      <ErrorBoundary key="find">
        <Lookup initialExamId={parseFindHash(hash)} navKey={nav} />
      </ErrorBoundary>
    );
  }
  const current = editing ? 'review' : page;
  return (
    <Frame links={SAMPLE_LINKS} current={current}>
      <AccountBar />
      {body}
    </Frame>
  );
};

const LiveRoutes = () => {
  const { hash } = useHashRoute();
  const page = livePageOf(hash);
  usePageFrame(page, ROUTE_TITLE[page]);

  let body;
  if (page === 'change-review-sch' || page === 'change-review-cr') {
    body = (
      <ErrorBoundary key="change-review">
        <Suspense fallback={<Loading>Loading the suggested changes…</Loading>}>
          <ChangeReview key={page} page={page === 'change-review-cr' ? 'CR' : 'SCH'} />
        </Suspense>
      </ErrorBoundary>
    );
  } else if (page === 'review') {
    // One mount for every #review/... address (and every unknown one): App
    // reads the rest of it.
    body = (
      <ErrorBoundary key="review">
        <Suspense fallback={<Loading>Loading the exam cards…</Loading>}>
          <main>
            <ReviewTools />
          </main>
        </Suspense>
      </ErrorBoundary>
    );
  } else {
    body = <ErrorBoundary key="help"><HelpPage isLive /></ErrorBoundary>;
  }
  return <Frame links={LIVE_LINKS} current={page} homeHref={LIVE_HOME}>{body}</Frame>;
};

const SampleHome = () => (
  <EditingProvider>
    <SampleRoutes />
  </EditingProvider>
);

// The env check is inline (not `ReviewTools ? …`), so Vite turns it into a
// constant and each build drops the other mode's routes and their imports.
const Home = () => (import.meta.env.VITE_DATA_MODE === 'live' ? <LiveRoutes /> : <SampleHome />);

export default Home;
