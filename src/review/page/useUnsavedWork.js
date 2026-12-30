// src/review/page/useUnsavedWork.js — which cards hold an open editor or unsaved
// text, and the question asked before that work would be lost.
import { useCallback, useEffect, useRef, useState } from 'react';
import { confirmDialog } from '../../ui/feedback';
import { PAGE_CARD } from './resultText';

const FIELDS = ['name', 'editorOpen', 'editorDirty', 'commentDirty'];
const isDirty = (c) => c.editorDirty || c.commentDirty;
const describe = (c) => {
  const [, exam, page] = /^(.*)_(SCH|CR)$/.exec(c.name) || [null, c.name, ''];
  const what = [c.editorDirty && 'card edits', c.commentDirty && 'comment'].filter(Boolean).join(' and ');
  return `${exam}${page ? ` ${PAGE_CARD[page]} card` : ''}: ${what}`;
};

export const useUnsavedWork = () => {
  // dbKey → { name, editorOpen, editorDirty, commentDirty }
  const [cardStates, setCardStates] = useState({});
  const cards = useRef(cardStates);
  const [facilitiesUnsaved, reportFacilities] = useState(false);
  const facilities = useRef(false);
  useEffect(() => {
    cards.current = cardStates;
    facilities.current = facilitiesUnsaved;
  }, [cardStates, facilitiesUnsaved]);

  // Called by every card on mount / change / unmount.
  const reportCardState = useCallback((key, st) => {
    setCardStates((prev) => {
      const cur = prev[key];
      if (!st || !(st.editorOpen || isDirty(st))) {
        if (!cur) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      }
      return cur && FIELDS.every((f) => cur[f] === st[f]) ? prev : { ...prev, [key]: st };
    });
  }, []);

  const hasUnsaved = useCallback(() => facilities.current || Object.values(cards.current).some(isDirty), []);

  /** Resolves true when the person agrees to lose the unsaved work. */
  const askToLeave = useCallback(() => confirmDialog({
    title: 'Leave without saving?',
    body: 'These changes are not saved and will be lost:',
    details: [
      ...Object.values(cards.current).filter(isDirty).map(describe),
      ...(facilities.current ? ['Facilities: links you changed, or a rebuild that is still running'] : []),
    ],
    confirmLabel: 'Leave without saving',
    cancelLabel: 'Stay here',
    tone: 'danger',
  }), []);

  // Warn before closing / reloading the page while anything is unsaved.
  const anyDirty = facilitiesUnsaved || Object.values(cardStates).some(isDirty);
  useEffect(() => {
    if (!anyDirty) return undefined;
    const onBeforeUnload = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [anyDirty]);

  /** Does this card hold an open editor or unsaved text right now? */
  const isBusy = useCallback((matches) => Object.keys(cards.current).some(matches), []);

  return { cardStates, reportCardState, reportFacilities, hasUnsaved, askToLeave, isBusy };
};
