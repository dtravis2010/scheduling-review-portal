// src/review/page/useReviewRoute.js — keeps the open section and the address in
// step (links, Back / Forward), and asks before an address change would close
// unsaved work.
import { useCallback, useEffect, useRef, useState } from 'react';
import { setNavGuard } from '../../ui/navGuard';
import { parseReviewHash, reviewHash } from '../../ui/routes';

const START = { page: 'SCH', examName: '', edit: false };
const sameAddress = (a, b) => a.page === b.page && a.examName === b.examName && a.edit === b.edit;

/**
 * @param {() => boolean} hasUnsaved       is there work a section change would lose
 * @param {() => Promise<boolean>} askToLeave   true when the person agrees to lose it
 * @param {(route) => void} onArrive       called before a new address is shown
 * @returns {{ route, go, showAllHistory }}
 *   route: { page, examName, edit, historyFor, visit }; visit grows on every arrival.
 */
export const useReviewRoute = ({ hasUnsaved, askToLeave, onArrive }) => {
  const [route, setRoute] = useState(() => ({
    ...START, ...parseReviewHash(window.location.hash), historyFor: '', visit: 1,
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
    const next = parseReviewHash(hash);
    if (next.page !== current.current.route.page && hasUnsaved() && !(await ask())) return;
    show({ ...next, historyFor }, hash);
    // The hashchange this fires finds the address already shown and does nothing.
    if (window.location.hash !== hash) window.location.hash = hash;
  }, [ask, hasUnsaved, show]);

  // Leaving Edit exams for another page: Home.jsx asks this before it closes
  // the page, and puts the address back on "stay".
  useEffect(() => setNavGuard(async () => !hasUnsaved() || ask()), [ask, hasUnsaved]);

  // From a link, Back / Forward or a typed address, between sections. Capture
  // phase, so a refused move is put back before Home.jsx takes note of it.
  useEffect(() => {
    const onHashChange = (e) => {
      const { hash } = window.location;
      const next = parseReviewHash(hash);
      if (!next) return; // another page of the site: see the guard above
      const { route: shown, hash: shownHash } = current.current;
      if (sameAddress(next, shown)) {
        current.current.hash = hash;
        return;
      }
      if (agreed.current === hash) {
        agreed.current = null;
      } else if (next.page !== shown.page && hasUnsaved()) {
        // Put the address back first (replaceState fires no hashchange, so this
        // can't loop), then ask.
        e.stopImmediatePropagation();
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
    window.addEventListener('hashchange', onHashChange, true);
    return () => window.removeEventListener('hashchange', onHashChange, true);
  }, [ask, hasUnsaved, show]);

  const showAllHistory = useCallback(() => show({ ...START, page: 'HISTORY' }, current.current.hash), [show]);

  return { route, go, showAllHistory };
};
