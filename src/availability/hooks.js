// src/availability/hooks.js: screen width, element height and arrow keys.
import { useCallback, useEffect, useSyncExternalStore } from 'react';

// Below this the grid is replaced by stacked lists.
const NARROW = '(max-width: 799px)';
const narrowQuery = () => (typeof window.matchMedia === 'function' ? window.matchMedia(NARROW) : null);

const subscribeNarrow = (onChange) => {
  const query = narrowQuery();
  query?.addEventListener('change', onChange);
  return () => query?.removeEventListener('change', onChange);
};
export const useNarrow = () => useSyncExternalStore(subscribeNarrow, () => !!narrowQuery()?.matches);

// Publishes an element's height as a CSS variable on its parent, so the grid's
// box can fill what is left of the window under the controls.
export const useHeightVariable = (ref, name) => {
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver !== 'function') return undefined;
    const observer = new ResizeObserver(() => {
      el.parentElement?.style.setProperty(name, `${Math.ceil(el.getBoundingClientRect().height)}px`);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, name]);
};

const buttonsIn = (row) => [...row.querySelectorAll('button')];

// The first button of the row's cell at a column, or of its last cell when the
// row is shorter (a whole card out of scope).
const buttonAtColumn = (row, column) =>
  row.cells[Math.min(column, row.cells.length - 1)].querySelector('button');

/**
 * The grid holds thousands of buttons, so it is one Tab stop: arrow keys move
 * between its buttons (Home / End along the row, with Ctrl to the first or last
 * exam, Page Up / Page Down ten exams at a time). Every button is drawn with
 * tabIndex -1; the current one is switched to 0 here, on the element itself,
 * so moving does not redraw anything.
 */
export const useGridKeys = (bodyRef, rows) => {
  const setCurrent = useCallback((button) => {
    const body = bodyRef.current;
    if (!body || !button) return;
    body.querySelectorAll('button[tabindex="0"]').forEach((b) => { b.tabIndex = -1; });
    button.tabIndex = 0;
  }, [bodyRef]);

  // A filter may have removed the current button: keep exactly one Tab stop.
  useEffect(() => {
    const body = bodyRef.current;
    if (body && !body.querySelector('button[tabindex="0"]')) setCurrent(body.querySelector('button'));
  }, [bodyRef, rows, setCurrent]);

  const onFocus = useCallback((e) => {
    if (e.target.tagName === 'BUTTON') setCurrent(e.target);
  }, [setCurrent]);

  const onKeyDown = useCallback((e) => {
    const button = e.target.closest?.('button');
    if (!button || e.altKey || e.metaKey || e.shiftKey) return;
    const row = button.closest('tr');
    const inRow = buttonsIn(row);
    const all = [...bodyRef.current.rows];
    const goToRow = (index, column) => buttonAtColumn(all[Math.min(all.length - 1, Math.max(0, index))], column);
    const at = all.indexOf(row);
    const column = button.closest('th, td').cellIndex;
    const place = inRow.indexOf(button);
    let next;
    switch (e.key) {
      case 'ArrowRight': next = inRow[place + 1]; break;
      case 'ArrowLeft': next = inRow[place - 1]; break;
      case 'ArrowDown': next = goToRow(at + 1, column); break;
      case 'ArrowUp': next = goToRow(at - 1, column); break;
      case 'PageDown': next = goToRow(at + 10, column); break;
      case 'PageUp': next = goToRow(at - 10, column); break;
      case 'Home': next = e.ctrlKey ? goToRow(0, 0) : inRow[0]; break;
      case 'End': next = e.ctrlKey ? goToRow(all.length - 1, column) : inRow.at(-1); break;
      default: return;
    }
    e.preventDefault();
    if (next && next !== button) next.focus();
  }, [bodyRef]);

  return { onFocus, onKeyDown };
};
