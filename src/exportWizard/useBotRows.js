// useBotRows.js — builds the bot rows once for an open panel.
import { useEffect, useEffectEvent, useState } from 'react';
import { buildBotPayload } from '../botExport';
import { assumedFacilityCards } from './assumedFacilities';
import { changedRowsInSlices, hasRecord } from './exportFile';
import { buildFindings, buildSummary, indexCards } from './findings';

const CHECKING = { status: 'checking', done: 0, total: 0 };

/**
 * status: 'waiting' (cards still loading) | 'building' | 'error' | 'empty' | 'ready'
 * changed: { status: 'checking', done, total } | { status: 'ready', payload, unchanged } | { status: 'error' }
 * outdated: the cards, the out of scope list or the record changed since the rows were built
 */
export const useBotRows = ({ dbProcedures, oosProcedures, botPublishState, ready }) => {
  // Once the cards have loaded, a later drop in the connection doesn't throw the rows away.
  const [started, setStarted] = useState(!!ready);
  if (ready && !started) setStarted(true);
  const [attempt, setAttempt] = useState(0);
  const [data, setData] = useState(null);
  const [changed, setChanged] = useState(CHECKING);

  const build = useEffectEvent(async (isCancelled) => {
    const inputs = { dbProcedures, oosProcedures, botPublishState };
    let built;
    try {
      if (!dbProcedures?.length) {
        setData({ status: 'empty', inputs });
        return;
      }
      built = buildBotPayload({ dbProcedures, oosProcedures });
      if (!built.rows.length) {
        setData({ status: 'empty', inputs });
        return;
      }
      const cards = indexCards(dbProcedures, assumedFacilityCards(dbProcedures));
      setData({
        status: 'ready', inputs, built, cards,
        summary: buildSummary(built, cards),
        findings: buildFindings(built, cards),
        recordExists: hasRecord(botPublishState),
      });
    } catch (err) {
      console.error('Export for bot: the rows could not be built:', err);
      setData({ status: 'error', inputs, message: err?.message || String(err) });
      return;
    }
    try {
      const result = await changedRowsInSlices({
        rows: built.rows, payload: built.payload, botPublishState, isCancelled,
        onProgress: (done, total) => { if (!isCancelled()) setChanged({ status: 'checking', done, total }); },
      });
      if (result) setChanged({ status: 'ready', ...result });
    } catch (err) {
      console.error('Export for bot: could not work out which rows changed:', err);
      if (!isCancelled()) setChanged({ status: 'error' });
    }
  });

  useEffect(() => {
    if (!started) return undefined;
    let cancelled = false;
    // Reading every card is one long step, so the loading message is drawn first.
    const timer = setTimeout(() => build(() => cancelled), 30);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [started, attempt]);

  const rebuild = () => {
    setData(null);
    setChanged(CHECKING);
    setAttempt((n) => n + 1);
  };

  const inputs = data?.inputs;
  const outdated = !!inputs && (inputs.dbProcedures !== dbProcedures
    || inputs.oosProcedures !== oosProcedures || inputs.botPublishState !== botPublishState);

  return { ...data, status: data?.status || (started ? 'building' : 'waiting'), changed, outdated, rebuild };
};
