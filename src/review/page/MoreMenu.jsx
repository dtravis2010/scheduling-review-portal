// src/review/page/MoreMenu.jsx — the "More" menu button next to the main actions.
//   items: [{ id, label, hint, onSelect, disabled, emergency }]
// A disabled item stays reachable, so its hint can say why it is off.
import { useEffect, useId, useRef, useState } from 'react';

export default function MoreMenu({ items }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const buttonRef = useRef(null);
  const focusLast = useRef(false);
  const uid = useId();
  const entries = () => [...(rootRef.current?.querySelectorAll('[role="menuitem"]') || [])];

  const show = (last = false) => {
    focusLast.current = last;
    setOpen(true);
  };
  const close = (returnFocus = true) => {
    setOpen(false);
    if (returnFocus) buttonRef.current?.focus();
  };

  useEffect(() => {
    if (!open) return undefined;
    const list = [...rootRef.current.querySelectorAll('[role="menuitem"]')];
    list[focusLast.current ? list.length - 1 : 0]?.focus();
    const outside = (e) => { if (!rootRef.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  const onMenuKey = (e) => {
    const list = entries();
    const at = list.indexOf(document.activeElement);
    const to = { ArrowDown: (at + 1) % list.length, ArrowUp: (at - 1 + list.length) % list.length, Home: 0, End: list.length - 1 }[e.key];
    if (to !== undefined) {
      e.preventDefault();
      list[to].focus();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === 'Tab') {
      close(false);
    }
  };

  const drawItem = (item) => (
    <button
      key={item.id}
      type="button"
      role="menuitem"
      tabIndex={-1}
      className={`ep-menu-item${item.emergency ? ' ep-menu-item--emergency' : ''}`}
      aria-labelledby={`${uid}-${item.id}`}
      aria-describedby={`${uid}-${item.id}-hint`}
      aria-disabled={item.disabled || undefined}
      onClick={() => {
        if (item.disabled) return;
        close();
        item.onSelect();
      }}
    >
      <span id={`${uid}-${item.id}`} className="ep-menu-label">{item.label}</span>
      <span id={`${uid}-${item.id}-hint`} className="ep-menu-hint">{item.hint}</span>
    </button>
  );
  const emergency = items.filter((i) => i.emergency);

  return (
    <div className="ep-more" ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className="ui-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? `${uid}-menu` : undefined}
        onClick={() => (open ? close() : show())}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
          e.preventDefault();
          show(e.key === 'ArrowUp');
        }}
      >
        More <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div id={`${uid}-menu`} className="ep-menu" role="menu" aria-label="More" onKeyDown={onMenuKey}>
          {items.filter((i) => !i.emergency).map(drawItem)}
          {emergency.length > 0 && (
            <div role="group" aria-label="Emergency only" className="ep-menu-emergency">
              <div className="ep-menu-heading" aria-hidden="true">Emergency only</div>
              {emergency.map(drawItem)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
