// navGuard.js — lets a page with unsaved work have a say before the site
// leaves it for another page (a header link, a typed address, Back / Forward).
//
// The page with the work registers one function; Home.jsx asks it before it
// swaps pages, and puts the address back if the answer is "stay".
//
//   const stop = setNavGuard(async () => {
//     if (!hasUnsavedWork()) return true;           // fine to leave
//     return confirmDialog({ title: 'Leave without saving?', … });
//   });
//   …
//   stop();                                         // on unmount
//
// Only moves from one page to another are asked about here (Edit exams ->
// Find an exam). Moves inside a page (one Edit exams section to another) are
// that page's own business. Reloading or closing the tab is still the page's
// own `beforeunload` handler.

let guard = null;

/** Register the guard. Returns a function that removes it (only if it is still the current one). */
export const setNavGuard = (fn) => {
  guard = typeof fn === 'function' ? fn : null;
  return () => {
    if (guard === fn) guard = null;
  };
};

export const hasNavGuard = () => guard !== null;

/** True when it is fine to leave. A guard that throws never traps anyone on the page. */
export const canLeave = async () => {
  if (!guard) return true;
  try {
    return (await guard()) !== false;
  } catch {
    return true;
  }
};
