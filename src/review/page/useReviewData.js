// src/review/page/useReviewData.js — everything the Edit exams page listens to.
import { useEffect, useState } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from '../../firebase';
import { toDocId } from '../../docIds';
import { cardHash, portalCardHtml } from '../../publish/canonical';
import { CONNECTION_ERROR_MSG } from './messages';

const toMap = (snapshot) => {
  const map = {};
  snapshot.forEach((d) => { map[d.id] = d.data(); });
  return map;
};

// An EMPTY snapshot from the cache means "offline", not "there is nothing":
// Firestore raises one (~10s after load) through the success callback when there
// is no network. Listeners that must tell the two apart use
// includeMetadataChanges, because the switch to a server snapshot of an empty
// collection is a metadata-only event that is suppressed by default.
const emptyOffline = (snapshot) => snapshot.empty && !!snapshot.metadata?.fromCache;
const WITH_METADATA = { includeMetadataChanges: true };

// Hashes by card HTML, so a snapshot re-hashes only the cards that changed.
const hashCache = new Map();
const hashOf = async (html) => {
  let hash = hashCache.get(html);
  if (hash === undefined) {
    hash = await cardHash(html);
    if (hashCache.size > 3000) hashCache.clear();
    hashCache.set(html, hash);
  }
  return hash;
};

const useBrowserOffline = () => {
  const [offline, setOffline] = useState(() => typeof navigator !== 'undefined' && navigator.onLine === false);
  useEffect(() => {
    const on = () => setOffline(false);
    const off = () => setOffline(true);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return offline;
};

export const useReviewData = () => {
  const [reviewsDB, setReviewsDB] = useState({});
  const [dbProcedures, setDbProcedures] = useState([]);
  const [isLoading, setIsLoading] = useState(true); // until the first server-backed cards snapshot
  const [isOffline, setIsOffline] = useState(false); // last cards snapshot was an empty cache read
  const [connectionError, setConnectionError] = useState('');
  const [entityLinks, setEntityLinks] = useState({}); // { THA: { sch, cr }, ... }
  // 'loading' until a server-backed snapshot lands, then 'ready'; 'error' if the listener failed.
  const [entityLinksStatus, setEntityLinksStatus] = useState('loading');
  const [oosProcedures, setOosProcedures] = useState({}); // { 'CT BIOPSIES': { name, modalityId }, ... }
  const [oosStatus, setOosStatus] = useState('loading');
  const [tipSheetsBank, setTipSheetsBank] = useState([]); // [{ id, displayName, category, filename, url }]
  const [publishState, setPublishState] = useState({}); // card doc id → { publishedHash, approvedHash, approvedBy, approvedAt }
  const [publishStateError, setPublishStateError] = useState(false);
  const [botPublishState, setBotPublishState] = useState({}); // bot RowKey → { publishedHash }
  const [botPublishStatus, setBotPublishStatus] = useState('loading');
  const [cardHashes, setCardHashes] = useState({}); // card doc id → cardHash of the stored card
  const browserOffline = useBrowserOffline();

  useEffect(() => {
    const failed = (name, then) => (error) => {
      console.error(`Error reading ${name} from Firebase:`, error);
      then?.();
    };
    const markReady = (s) => (s === 'error' ? s : 'ready');
    const stops = [
      onSnapshot(collection(db, 'reviews'), (snapshot) => setReviewsDB(toMap(snapshot)),
        failed('reviews', () => setConnectionError(CONNECTION_ERROR_MSG))),

      // connectionError is never cleared here: a listener that failed is torn
      // down for good, so this could only hide another listener's error.
      onSnapshot(collection(db, 'procedures'), WITH_METADATA, (snapshot) => {
        const loaded = [];
        snapshot.forEach((d) => { loaded.push(d.data()); });
        setDbProcedures(loaded);
        const offline = emptyOffline(snapshot);
        setIsOffline(offline);
        if (!offline) setIsLoading(false);
      }, failed('procedures', () => {
        setIsLoading(false);
        setConnectionError(CONNECTION_ERROR_MSG);
      })),

      // The card builder takes its facilities and links from this list; saves
      // wait for it (see LINKS_NOT_READY_MSG).
      onSnapshot(collection(db, 'entityLinks'), WITH_METADATA, (snapshot) => {
        setEntityLinks(toMap(snapshot));
        if (!emptyOffline(snapshot)) setEntityLinksStatus(markReady);
      }, failed('entityLinks', () => setEntityLinksStatus('error'))),

      // Part of the bot export, so the export waits for it too.
      onSnapshot(collection(db, 'oosProcedures'), WITH_METADATA, (snapshot) => {
        setOosProcedures(toMap(snapshot));
        if (!emptyOffline(snapshot)) setOosStatus(markReady);
      }, failed('oosProcedures', () => setOosStatus('error'))),

      // Shared titles + links people pick from when adding a tip sheet to a
      // clinical review card.
      onSnapshot(collection(db, 'tipSheets'), (snapshot) => {
        const list = [];
        snapshot.forEach((d) => { list.push({ id: d.id, ...d.data() }); });
        list.sort((a, b) => (a.displayName || '').localeCompare(b.displayName || ''));
        setTipSheetsBank(list);
      }, failed('tipSheets')),

      // publishedHash is set by scripts/verifyPublished.mjs from a fresh list
      // export; approvals are written by this page.
      onSnapshot(collection(db, 'publishState'), (snapshot) => setPublishState(toMap(snapshot)),
        failed('publishState', () => setPublishStateError(true))),
      // What the bot's list already holds. The export compares with it, so it
      // waits for this too: without it every row would count as changed.
      onSnapshot(collection(db, 'botPublishState'), WITH_METADATA, (snapshot) => {
        setBotPublishState(toMap(snapshot));
        if (!emptyOffline(snapshot)) setBotPublishStatus(markReady);
      }, failed('botPublishState', () => setBotPublishStatus('error'))),
    ];
    return () => stops.forEach((stop) => stop());
  }, []);

  // Content hash of every stored card (SharePoint-canonical HTML, SHA-256).
  // Recomputed when a snapshot changes; a stale run is discarded.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const next = {};
      for (const p of dbProcedures) {
        if (!p?.Procedure || !/_(SCH|CR)$/.test(p.Procedure)) continue;
        next[toDocId(p.Procedure)] = await hashOf(portalCardHtml(p));
      }
      if (!cancelled) setCardHashes(next);
    })().catch((e) => console.error('Card hashing failed:', e));
    return () => { cancelled = true; };
  }, [dbProcedures]);

  return {
    reviewsDB, dbProcedures, isLoading, isOffline, connectionError, entityLinks, entityLinksStatus,
    oosProcedures, oosStatus, tipSheetsBank, publishState, publishStateError, botPublishState, botPublishStatus,
    cardHashes, browserOffline,
  };
};
