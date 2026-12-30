// src/editor/SearchPicker.jsx — type to search a long list and add from it.
// Follows the ARIA combobox pattern: arrow keys move through the matches,
// Enter adds the highlighted one, Esc closes the list.
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Said } from './parts';

const SHOWN = 50;

// items: [{ id, name, detail, chosen }]; `chosen` ones are marked and can't be added twice.
export const SearchPicker = ({ label, hint, placeholder, items, onPick, children }) => {
  const id = useId();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [said, setSaid] = useState('');
  const listRef = useRef(null);

  const matches = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return items.filter((it) => {
      const hay = `${it.name} ${it.detail || ''}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }, [items, query]);
  const shown = matches.slice(0, SHOWN);

  useEffect(() => {
    if (active >= 0) listRef.current?.children[active]?.scrollIntoView?.({ block: 'nearest' });
  }, [active]);

  const close = () => { setOpen(false); setActive(-1); };
  const pick = (item) => {
    if (!item || item.chosen) return;
    onPick(item);
    setSaid(`Added ${item.name}.`);
    setQuery('');
    close();
  };
  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!shown.length) return;
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive(!open || active < 0 ? (step > 0 ? 0 : shown.length - 1) : (active + step + shown.length) % shown.length);
      setOpen(true);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (open) pick(shown[active] || (shown.length === 1 ? shown[0] : null));
    } else if (e.key === 'Escape' && open) {
      // Only the list closes, not a window the editor may be in.
      e.stopPropagation();
      close();
    }
  };

  return (
    <div className="ed-picker ui-field" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) close(); }}>
      <label className="ui-label" htmlFor={id}>{label}</label>
      {hint && <div className="ui-hint" id={`${id}-hint`}>{hint}</div>}
      <div className="ed-picker-box">
        <input
          id={id}
          type="text"
          className="ui-input"
          role="combobox"
          autoComplete="off"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={open ? `${id}-list` : undefined}
          aria-activedescendant={open && active >= 0 ? `${id}-opt-${active}` : undefined}
          aria-describedby={hint ? `${id}-hint` : undefined}
          placeholder={placeholder}
          value={query}
          onChange={(e) => { setQuery(e.target.value); setActive(-1); setOpen(true); }}
          onClick={() => setOpen(true)}
          onKeyDown={onKeyDown}
        />
        {open && (
          <div className="ed-picker-pop">
            <ul id={`${id}-list`} ref={listRef} role="listbox" aria-label={label}>
              {shown.map((it, i) => (
                <li
                  key={it.id}
                  id={`${id}-opt-${i}`}
                  role="option"
                  aria-selected={i === active}
                  aria-disabled={it.chosen || undefined}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(it)}
                >
                  <span>{it.name}{it.detail && <small>{it.detail}</small>}</span>
                  {it.chosen && <span className="ui-chip ui-chip--ok">On this card</span>}
                </li>
              ))}
            </ul>
            {matches.length !== shown.length && <p className="ui-hint">Showing {SHOWN} of {matches.length}. Keep typing to narrow it down.</p>}
            {!matches.length && <p className="ui-hint">Nothing matches &ldquo;{query}&rdquo;.</p>}
          </div>
        )}
      </div>
      {children}
      <Said>{open && query ? `${matches.length} found` : said}</Said>
    </div>
  );
};
