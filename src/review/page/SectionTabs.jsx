// src/review/page/SectionTabs.jsx — the sections of Edit exams. Arrow keys,
// Home and End move between tabs; Enter or Space opens one (opening can ask
// about unsaved work, so moving the focus alone doesn't switch).
import { useEffect, useRef } from 'react';
import { REVIEW_SECTIONS } from '../../ui/routes';
import { PANEL_ID, tabId } from './messages';
import ScrollStrip from './ScrollStrip';

export default function SectionTabs({ page, onOpen }) {
  const stripRef = useRef(null);

  // Keep the open tab in view inside its own strip (phones), without moving the page.
  useEffect(() => {
    const strip = stripRef.current;
    const tab = strip?.querySelector('[aria-selected="true"]');
    if (!tab) return;
    const left = tab.offsetLeft - strip.offsetLeft;
    if (left < strip.scrollLeft + 44 || left + tab.offsetWidth > strip.scrollLeft + strip.clientWidth - 44) {
      strip.scrollLeft = left - 48; // clear of the arrow
    }
  }, [page]);

  const onKeyDown = (e) => {
    const tabs = [...stripRef.current.querySelectorAll('[role="tab"]')];
    const at = tabs.indexOf(document.activeElement);
    const to = {
      ArrowRight: (at + 1) % tabs.length,
      ArrowLeft: (at - 1 + tabs.length) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    tabs[to].focus();
  };

  return (
    <ScrollStrip className="ep-tabs" role="tablist" aria-label="Sections" stripRef={stripRef} onKeyDown={onKeyDown}>
      {REVIEW_SECTIONS.map((s, i) => (
        <button
          key={s.page}
          type="button"
          role="tab"
          id={tabId(s.page)}
          className="ep-tab"
          aria-selected={page === s.page}
          aria-controls={page === s.page ? PANEL_ID : undefined}
          // On a page with no tab of its own (Compare), the first tab takes the Tab key.
          tabIndex={page === s.page || (i === 0 && !REVIEW_SECTIONS.some((t) => t.page === page)) ? 0 : -1}
          onClick={() => onOpen(s.page)}
        >
          {s.label}
        </button>
      ))}
    </ScrollStrip>
  );
}
