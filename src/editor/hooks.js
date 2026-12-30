// src/editor/hooks.js — shared behaviour of the card editor: edits against the
// newest value, Undo messages, and lists whose rows can be added, moved, removed.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { dismissToast, toast } from '../ui/feedback';
import { short } from './words';

// edit(fn): fn gets the newest editor value and returns the next one. Undo can
// be pressed long after the row was removed, so it must not work from the
// value that was on screen back then: that would throw away later typing.
export const useEdit = (value, onChange) => {
  const latest = useRef({ value, onChange });
  useLayoutEffect(() => { latest.current = { value, onChange }; });
  return useCallback((fn) => latest.current.onChange(fn(latest.current.value)), []);
};

// offerUndo(text, undo). The messages are taken down when the editor closes:
// by then there is nothing left for Undo to change.
export const useUndo = () => {
  const ids = useRef([]);
  useEffect(() => {
    const open = ids;
    return () => {
      open.current.forEach(dismissToast);
      open.current = [];
    };
  }, []);
  return useCallback((text, undo) => {
    const id = toast(text, { action: { label: 'Undo', onClick: undo } });
    if (id !== null) ids.current.push(id);
  }, []);
};

const focusIn = (box, i, what) => {
  const row = box?.querySelector(`[data-row="${i}"]`);
  if (!row) return false;
  const options = what === 'field' ? [':is(input, textarea)'] : [`[data-act="${what}"]:not(:disabled)`, '[data-act]:not(:disabled)'];
  for (const s of options) {
    const el = row.querySelector(s);
    if (el) { el.focus(); return true; }
  }
  return false;
};

// One list field of the editor value (order options, bullets, tip sheets …).
//   rowName(row, i): what to call a row in button names, e.g. 'With contrast'
//   isBlank(row):    nothing typed yet, so removing it needs no Undo
// The container gets `ref={boxRef}`, each row `data-row={i}`, its buttons `data-act`.
export const useRowList = ({ field, rows, edit, offerUndo, rowName, isBlank }) => {
  const boxRef = useRef(null);
  const focusNext = useRef(null);
  const [said, setSaid] = useState('');

  // Rows are drawn by position, so after a change the focus is put back on the
  // row the person was working with instead of whatever took its place.
  useEffect(() => {
    const next = focusNext.current;
    if (!next) return;
    focusNext.current = null;
    if (!focusIn(boxRef.current, next.row, next.what)) boxRef.current?.querySelector('[data-add]')?.focus();
  });

  const change = (fn) => edit((v) => ({ ...v, [field]: fn(v[field] || []) }));
  const update = (i, next) => change((list) => list.map((r, idx) => (idx === i ? (typeof next === 'object' ? { ...r, ...next } : next) : r)));
  const add = (row, { focus = true } = {}) => {
    if (focus) focusNext.current = { row: rows.length, what: 'field' };
    change((list) => [...list, row]);
  };
  const move = (i, by) => {
    const to = i + by;
    if (to < 0 || to >= rows.length) return;
    focusNext.current = { row: to, what: by < 0 ? 'up' : 'down' };
    setSaid(`Moved ${rowName(rows[i], i)} to place ${to + 1} of ${rows.length}.`);
    change((list) => {
      const next = [...list];
      [next[i], next[to]] = [next[to], next[i]];
      return next;
    });
  };
  const remove = (i) => {
    const gone = rows[i];
    focusNext.current = { row: Math.min(i, rows.length - 2), what: 'remove' };
    change((list) => list.filter((_, idx) => idx !== i));
    if (isBlank(gone)) return;
    offerUndo(`Removed ${short(rowName(gone, i), 60)}.`, () => change((list) => [...list.slice(0, i), gone, ...list.slice(i)]));
  };
  const replaceAll = (next, message) => {
    const old = rows;
    focusNext.current = { row: 0, what: 'field' };
    change(() => next);
    if (old.length) offerUndo(message, () => change(() => old));
  };
  return { boxRef, said, update, add, move, remove, replaceAll };
};
