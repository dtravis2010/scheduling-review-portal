// useReviewComment.js — the review comment on one card: what is typed, what is
// saved, and what happens when someone else saves a different one.
import { useState } from 'react';
import { plainError } from '../../reviewHelpers';

export const useReviewComment = ({ saved, onSave }) => {
  const [text, setText] = useState(saved);
  const [seen, setSeen] = useState(saved);
  // Someone else saved a different comment while this one had unsaved text.
  const [conflict, setConflict] = useState(false);
  // 'idle' | 'saving' | 'saved' | 'error'
  const [status, setStatus] = useState('idle');
  const [error, setError] = useState('');

  // A comment saved elsewhere is adopted only when this box holds no unsaved
  // text of its own; otherwise the person's typing is kept and they are told.
  // Done while rendering, so a card never flashes as "unsaved" as comments load.
  if (saved !== seen) {
    setSeen(saved);
    if (saved === text) {
      setConflict(false);
    } else if (text === seen) {
      setText(saved);
      setConflict(false);
    } else {
      setConflict(true);
    }
  }

  const change = (next) => {
    setText(next);
    if (status !== 'saving') setStatus('idle');
    setError('');
  };

  const save = async () => {
    if (status === 'saving') return;
    setStatus('saving');
    setError('');
    try {
      await onSave(text);
      setStatus('saved');
      setConflict(false);
      setTimeout(() => setStatus((s) => (s === 'saved' ? 'idle' : s)), 2500);
    } catch (e) {
      setStatus('error');
      setError(`Couldn't save your comment. ${plainError(e)}`);
    }
  };

  return {
    text, saved, status, error, conflict, change, save,
    unsaved: text !== saved,
    takeSaved: () => { change(saved); setConflict(false); },
    keepMine: () => setConflict(false),
  };
};
