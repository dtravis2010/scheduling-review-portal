// WizardDialog.jsx — the window around the steps: focus, Esc, scrolling, layout.
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Drawn at the end of <body>, so no page style around the button that opened it
// can clip it or put it behind something.
export default function WizardDialog({ title, onClose, boxRef, children }) {
  const titleRef = useRef(null);

  useEffect(() => {
    const before = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    titleRef.current?.focus();
    return () => {
      document.body.style.overflow = overflow;
      if (before && before !== document.body && document.contains(before)) before.focus();
    };
  }, []);

  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key !== 'Tab') return;
    const items = [...boxRef.current.querySelectorAll(FOCUSABLE)];
    const first = items[0];
    const last = items[items.length - 1];
    const now = document.activeElement;
    if (e.shiftKey && (now === first || now === titleRef.current || now === boxRef.current)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && now === last) {
      e.preventDefault();
      first.focus();
    }
  };

  return createPortal(
    // A click beside the panel neither closes it nor takes the keyboard out of it.
    <div className="ui-dialog-backdrop bew-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) e.preventDefault(); }}>
      <div ref={boxRef} className="bew-dialog" role="dialog" aria-modal="true" aria-labelledby="bew-title" tabIndex={-1} onKeyDown={onKeyDown}>
        <header className="bew-header">
          <h2 id="bew-title" ref={titleRef} tabIndex={-1}>{title}</h2>
          <button type="button" className="ui-btn" onClick={onClose}>Close</button>
        </header>
        {children}
      </div>
    </div>,
    document.body,
  );
}
