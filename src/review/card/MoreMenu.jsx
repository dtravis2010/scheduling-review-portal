// MoreMenu.jsx — the "More" menu button on an exam card (WAI-ARIA menu button:
// arrows, Home / End, Esc and Tab all work).
import { useEffect, useId, useRef, useState } from 'react';

// items: [{ label, onSelect, danger? }]; danger items are set apart at the end.
const MoreMenu = ({ label, items }) => {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);
  const buttonRef = useRef(null);
  const listRef = useRef(null);
  const startAt = useRef(0);
  const menuId = useId();

  const entries = () => [...(listRef.current?.querySelectorAll('[role="menuitem"]') || [])];

  useEffect(() => {
    if (!open) return undefined;
    entries().at(startAt.current)?.focus();
    const onPointerDown = (e) => { if (!wrapRef.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const openAt = (index) => { startAt.current = index; setOpen(true); };
  const close = () => { setOpen(false); buttonRef.current?.focus(); };

  const onMenuKeyDown = (e) => {
    const all = entries();
    const at = all.indexOf(document.activeElement);
    const next = { ArrowDown: (at + 1) % all.length, ArrowUp: (at - 1 + all.length) % all.length, Home: 0, End: all.length - 1 }[e.key];
    if (next !== undefined) {
      e.preventDefault();
      all[next].focus();
    } else if (e.key === 'Escape') {
      e.stopPropagation();
      close();
    } else if (e.key === 'Tab') {
      setOpen(false);
    }
  };

  if (items.length === 0) return null;
  const ordered = [...items.filter((i) => !i.danger), ...items.filter((i) => i.danger)];
  return (
    <div className="xc-menu" ref={wrapRef}>
      <button
        ref={buttonRef}
        type="button"
        className="ui-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={label}
        onClick={() => (open ? setOpen(false) : openAt(0))}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); openAt(0); }
          if (e.key === 'ArrowUp') { e.preventDefault(); openAt(-1); }
        }}
      >
        More<span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div id={menuId} ref={listRef} role="menu" aria-label={label} className="xc-menu-list" onKeyDown={onMenuKeyDown}>
          {ordered.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              tabIndex={-1}
              className={`xc-menu-item${item.danger ? ' xc-menu-item--danger' : ''}`}
              onClick={() => { close(); item.onSelect(); }}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export default MoreMenu;
