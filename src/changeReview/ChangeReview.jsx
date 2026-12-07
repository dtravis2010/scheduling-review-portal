// ChangeReview.jsx — live wrapper for the Change review page (#change-review).
// Wires Firestore to ChangeReviewView and keeps track of saves the server has not confirmed yet
// (this component stays mounted while the reviewer moves between items, so nothing is lost).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ChangeReviewView from './ChangeReviewView';
import { groupsForPage } from './reviewLogic';
import { saveDecision, saveDecisions, watchDecisions, watchGroups } from './reviewStore';
import './changeReview.css';

/** After this long without a server confirmation, tell the reviewer the answer is not saved yet. */
const SLOW_MS = 5000;

// Data that only came from the local cache (e.g. offline at start) does not count as loaded: an empty
// cache must never look like "no answers yet". Once loaded, later snapshots (local echoes) are used.
const fromServerOrLoaded = (next, meta) => (prev) => (prev === null && meta?.fromCache ? null : next);

const ChangeReview = ({ page = 'SCH' }) => {
  const [groups, setGroups] = useState(null);
  const [decisions, setDecisions] = useState(null);
  const [unconfirmed, setUnconfirmed] = useState([]); // ids with hasPendingWrites in the last snapshot
  const [saves, setSaves] = useState({}); // itemId -> { token, slow }
  const [loadError, setLoadError] = useState('');
  const tokens = useRef(0);

  useEffect(() => {
    const fail = (e) => {
      console.error('Change review: could not load', e);
      setLoadError('Could not load answers. Reload the page.');
    };
    const offGroups = watchGroups((list, meta) => setGroups(fromServerOrLoaded(list, meta)), fail);
    const offDecisions = watchDecisions((out, meta) => {
      setDecisions(fromServerOrLoaded(out, meta));
      setUnconfirmed(meta?.pendingIds || []);
    }, fail);
    return () => { offGroups(); offDecisions(); };
  }, []);

  // Marks records as saving until their write settles; after SLOW_MS they are flagged as slow.
  const track = useCallback((records, promise) => {
    const token = ++tokens.current;
    const ids = records.map((r) => r.itemId);
    const update = (fn) => setSaves((s) => {
      const out = { ...s };
      for (const id of ids) {
        const v = fn(out[id]);
        if (v) out[id] = v; else delete out[id];
      }
      return out;
    });
    update(() => ({ token, slow: false }));
    const timer = setTimeout(() => update((v) => (v && v.token === token ? { ...v, slow: true } : v)), SLOW_MS);
    const done = () => {
      clearTimeout(timer);
      update((v) => (v && v.token === token ? null : v));
    };
    promise.then(done, done);
    return promise;
  }, []);

  // The view does not wait for these: the answer shows at once (local echo) and the page moves on.
  const save = useCallback((rec) => track([rec], new Promise((resolve) => resolve(saveDecision(rec)))), [track]);
  const saveMany = useCallback((recs) => track(recs, new Promise((resolve) => resolve(saveDecisions(recs)))), [track]);

  const pending = useMemo(() => {
    const out = {};
    for (const id of unconfirmed) out[id] = 'saving';
    for (const [id, v] of Object.entries(saves)) out[id] = v.slow ? 'slow' : 'saving';
    return out;
  }, [unconfirmed, saves]);
  const anyPending = Object.keys(pending).length > 0;

  useEffect(() => {
    if (!anyPending) return undefined;
    const warn = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [anyPending]);

  return (
    <ChangeReviewView
      page={page}
      groups={groups === null ? null : groupsForPage(groups, page)}
      decisions={decisions}
      pending={pending}
      loading={groups === null && !loadError}
      loadError={loadError}
      onSave={save}
      onSaveMany={saveMany}
    />
  );
};

export default ChangeReview;
