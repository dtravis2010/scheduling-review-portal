// src/review/page/useKeepFocus.js — when the card someone is working in leaves
// the list (Review done, deleted), the browser drops the keyboard focus to the
// top of the page. This moves it to the card that took its place instead.
import { useEffect, useRef } from 'react';
import { PANEL_ID } from './messages';

const DIALOG = '[role="dialog"], [role="alertdialog"]';
const cardNode = (key) => [...document.querySelectorAll('[data-card]')].find((n) => n.dataset.card === key);

/** Focus a card's open / close button (its wrapper until the card has one). */
export const focusCard = (node, options) => (node?.querySelector('.xc-toggle') || node)?.focus(options);

/**
 * order: every card key of the section, in list order. shown: the keys on screen.
 */
export const useKeepFocus = (order, shown) => {
  const workingIn = useRef(null);
  const lastOrder = useRef(order);

  // Which card was last clicked or focused. Going anywhere else forgets it; a
  // question asked by the card doesn't count as going elsewhere.
  useEffect(() => {
    const note = (e) => {
      const node = e.target instanceof Element ? e.target : null;
      if (node?.closest(DIALOG)) return;
      workingIn.current = node?.closest('[data-card]')?.dataset.card ?? null;
    };
    document.addEventListener('focusin', note);
    document.addEventListener('pointerdown', note);
    return () => {
      document.removeEventListener('focusin', note);
      document.removeEventListener('pointerdown', note);
    };
  }, []);

  useEffect(() => {
    const before = lastOrder.current;
    lastOrder.current = order;
    const gone = workingIn.current;
    if (!gone || shown.includes(gone)) return;
    const at = before.indexOf(gone);
    const onScreen = new Set(shown);
    workingIn.current = null;
    if (at < 0 || (document.activeElement && document.activeElement !== document.body)) return;
    const next = before.slice(at + 1).find((k) => onScreen.has(k)) ?? before.slice(0, at).findLast((k) => onScreen.has(k));
    if (next) {
      focusCard(cardNode(next));
      return;
    }
    const panel = document.getElementById(PANEL_ID);
    (panel?.querySelector('.ep-results-count') || panel)?.focus();
  }, [order, shown]);
};
