// src/review/page/useReviewRoute.js — keeps the open section and the address in
// step (links, Back / Forward), and asks before an address change would close
// unsaved work.
import { useCallback, useEffect, useRef, useState } from 'react';
import { setNavGuard } from '../../ui/navGuard';
import { isKnownSlug, isLiveHomeAlias, parseReviewHash, REVIEW_HASH, reviewHash, sectionLabel } from '../../ui/routes';

const START = { page: 'SCH', examName: '', edit: false, unknown: '' };
// Does moving from `shown` to `next` close what is on screen? A section change
// does, and so does another exam's Compare page (its cards are drawn afresh).
// A card section keeps cards with work in progress on screen, so a different
// exam there closes nothing.
const sameExam = (a, b) => String(a || '').replace(/\//g, '-').replace(/\s+/g, ' ').trim().toUpperCase()
  === String(b || '').replace(/\//g, '-').replace(/\s+/g, ' ').trim().toUpperCase();
const closesPage = (next, shown) => next.page !== shown.page || (shown.page === 'COMPARE' && !sameExam(next.examName, shown.examName));
const sameAddress = (a, b) => a.page === b.page && a.examName === b.examName && a.edit === b.edit && a.unknown === b.unknown;

// What an address opens, or null when it is not one of ours. unknown: a section
// name that doesn't exist (parseReviewHash shows Scheduling cards for it).
const readAddress = (hash) => {
  const parsed = parseReviewHash(hash);
  if (!parsed) return null;
  let slug = hash.split('/').filter(Boolean)[1] || '';
  try { slug = decodeURIComponent(slug); } catch { /* badly encoded: show it as typed */ }
  const known = isKnownSlug(slug);
  return { ...parsed, unknown: known ? '' : slug };
};

/**
 * @param {() => boolean} hasUnsaved       is there work a section change would lose
 * @param {() => Promise<boolean>} askToLeave   true when the person agrees to lose it
 * @param {(route) => void} onArrive       called before a new address is shown
 * @returns {{ route, go, editorClosed, showAllHistory }}
 *   route: { page, examName, edit, unknown, historyFor, visit }; visit grows on every arrival.
 */
export const useReviewRoute = ({ hasUnsaved, askToLeave, onArrive }) => {
  const [route, setRoute] = useState(() => ({
    ...START, ...readAddress(window.location.hash), historyFor: '', visit: 1,
  }));
  const current = useRef({ route, hash: window.location.hash });
  const asking = useRef(false);
  const agreed = useRef(null); // address the person agreed to leave for

  const show = useCallback((next, hash) => {
    const arrived = { historyFor: '', ...next, visit: current.current.route.visit + 1 };
    current.current = { route: arrived, hash };
    onArrive?.(arrived);
    setRoute(arrived);
  }, [onArrive]);

  const ask = useCallback(async () => {
    if (asking.current) return false; // one question at a time
    asking.current = true;
    try { return await askToLeave(); } finally { asking.current = false; }
  }, [askToLeave]);

  // From a button on this page. historyFor: open History for one exam.
  const go = useCallback(async (hash, { historyFor = '' } = {}) => {
    const next = readAddress(hash);
    if (closesPage(next, current.current.route) && hasUnsaved() && !(await ask())) return;
    show({ ...next, historyFor }, hash);
    // The hashchange this fires finds the address already shown and does nothing.
    if (window.location.hash !== hash) window.location.hash = hash;
  }, [ask, hasUnsaved, show]);

  // Leaving Edit exams for another page: Home.jsx asks this before it closes
  // the page, and puts the address back on "stay".
  useEffect(() => setNavGuard(async () => !hasUnsaved() || ask()), [ask, hasUnsaved]);

  // From a link, Back / Forward or a typed address, between sections.
  // Home.jsx listens too and may hear of a move first, even one refused here;
  // it copes with that itself, so nothing below relies on the order.
  useEffect(() => {
    const onHashChange = () => {
      let { hash } = window.location;
      let next = readAddress(hash);
      // The site's home address (none, an old #find link) is this page's first
      // section: show it as #review, so Back to it and the guard below work.
      if (!next && isLiveHomeAlias(hash)) {
        hash = REVIEW_HASH;
        next = readAddress(hash);
        window.history.replaceState(window.history.state, '', hash);
      }
      if (!next) return; // another page of the site: see the guard above
      const { route: shown, hash: shownHash } = current.current;
      if (sameAddress(next, shown)) {
        current.current.hash = hash;
        return;
      }
      if (agreed.current === hash) {
        agreed.current = null;
      } else if (closesPage(next, shown) && hasUnsaved()) {
        // Put the address back first (replaceState fires no hashchange, so this
        // can't loop), then ask.
        window.history.replaceState(window.history.state, '', shownHash || reviewHash(shown.page));
        ask().then((ok) => {
          if (!ok) return;
          agreed.current = hash;
          window.location.replace(hash);
        });
        return;
      }
      show(next, hash);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [ask, hasUnsaved, show]);

  // The address must not say "/edit" once the editor is closed: a reload or a
  // copied link would open it again. Replaced, so Back is not affected.
  const editorClosed = useCallback(() => {
    const { route: shown } = current.current;
    if (!shown.edit) return;
    const hash = reviewHash(shown.page, shown.examName);
    const next = { ...shown, edit: false };
    current.current = { route: next, hash };
    window.history.replaceState(window.history.state, '', hash);
    setRoute(next);
  }, []);

  // Name the section in the browser tab. After a tick, because Home.jsx names
  // the whole page right after this page is first drawn.
  useEffect(() => {
    const what = route.page === 'COMPARE' && route.examName ? `${sectionLabel(route.page)}: ${route.examName}` : sectionLabel(route.page);
    const timer = setTimeout(() => { document.title = `${what} – Edit exams – Scheduling Review Portal`; }, 0);
    return () => clearTimeout(timer);
  }, [route.page, route.examName]);

  const showAllHistory = useCallback(() => show({ ...START, page: 'HISTORY' }, current.current.hash), [show]);

  return { route, go, editorClosed, showAllHistory };
};
