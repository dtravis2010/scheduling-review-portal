// src/review/page/useStickyHeight.js — tells the open cards and their editors
// how much of the top of the screen the filter bar covers, so what they keep in
// view ("Jump to", the comment) sits below it instead of on top of it.
import { useEffect } from 'react';

const NAME = '--editor-sticky-top';

/** Sets the bar's real height on its parent (the list container); 0 when the bar doesn't stay in view. */
export const useStickyHeight = (barRef) => {
  useEffect(() => {
    const bar = barRef.current;
    const container = bar?.parentElement;
    if (!container) return undefined;
    const measure = () => {
      const covers = getComputedStyle(bar).position === 'sticky' ? bar.offsetHeight : 0;
      container.style.setProperty(NAME, `${covers}px`);
    };
    measure();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    observer?.observe(bar);
    window.addEventListener('resize', measure); // a short window stops the bar sticking without resizing it
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
      container.style.removeProperty(NAME);
    };
  }, [barRef]);
};
