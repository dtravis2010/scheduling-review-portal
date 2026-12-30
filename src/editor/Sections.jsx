// src/editor/Sections.jsx — the editor's titled, collapsible sections and the
// "Jump to" strip that stays in reach while scrolling.
import { useId, useState } from 'react';
import { plural } from './words';

// sections: [{ id, title, where, summary, changes, content }]
//   where    one line saying where this part shows up on the card
//   summary  what the section holds, shown while it is closed
//   changes  how many things in it differ from the saved card
export const Sections = ({ sections, startOpen }) => {
  const uid = useId();
  const [open, setOpen] = useState(() => new Set(startOpen));
  const allOpen = sections.every((s) => open.has(s.id));

  const toggle = (id) => setOpen((was) => {
    const next = new Set(was);
    if (!next.delete(id)) next.add(id);
    return next;
  });
  const jump = (id) => {
    setOpen((was) => new Set(was).add(id));
    const heading = document.getElementById(`${uid}-${id}-button`);
    // Focus first: it must not undo the scroll that follows.
    heading?.focus({ preventScroll: true });
    heading?.closest('section')?.scrollIntoView?.({ block: 'start' });
  };

  return (
    <>
      <nav className="ed-jump" aria-label="Jump to a section">
        <span className="ed-jump-title" aria-hidden="true">Jump to</span>
        <ul>
          {sections.map((s) => (
            <li key={s.id}>
              <button type="button" className="ui-btn ui-btn--quiet" onClick={() => jump(s.id)} aria-label={`Jump to ${s.title}${s.changes ? ', changed' : ''}`}>
                {s.title}{s.changes > 0 && <span className="ed-dot" aria-hidden="true" title="Changed" />}
              </button>
            </li>
          ))}
        </ul>
        <button type="button" className="ui-btn ed-open-all" onClick={() => setOpen(new Set(allOpen ? [] : sections.map((s) => s.id)))}>
          {allOpen ? 'Close all' : 'Open all'}
        </button>
      </nav>
      {sections.map((s) => {
        const isOpen = open.has(s.id);
        return (
          <section key={s.id} className="ed-section" aria-labelledby={`${uid}-${s.id}-button`}>
            <div className="ed-section-head">
              <h3>
                <button
                  type="button"
                  id={`${uid}-${s.id}-button`}
                  aria-expanded={isOpen}
                  aria-controls={isOpen ? `${uid}-${s.id}` : undefined}
                  onClick={() => toggle(s.id)}
                >
                  <span className="ed-chevron" aria-hidden="true" />
                  {s.title}
                </button>
              </h3>
              {s.changes > 0 && <span className="ui-chip ui-chip--info">{plural(s.changes, 'change')}</span>}
              {!isOpen && <span className="ed-summary">{s.summary}</span>}
            </div>
            {isOpen && (
              <div id={`${uid}-${s.id}`} className="ed-section-body">
                <p className="ui-hint">{s.where}</p>
                {s.content}
              </div>
            )}
          </section>
        );
      })}
    </>
  );
};
