// useBotRows.js — builds the bot rows once for an open panel.
import { useEffect, useEffectEvent, useState } from 'react';
import { buildBotPayload } from '../botExport';
import { assumedFacilityCards } from './assumedFacilities';
import { buildFindings, buildSummary, indexCards } from './findings';

/**
 * status: 'waiting' (cards still loading) | 'building' | 'error' | 'empty' | 'ready'
 * outdated: the cards or the out of scope list changed since the rows were built
 */
export const useBotRows = ({ dbProcedures, oosProcedures, ready }) => {
  // Once the cards have loaded, a later drop in the connection doesn't throw the rows away.
  const [started, setStarted] = useState(!!ready);
  if (ready && !started) setStarted(true);
  const [attempt, setAttempt] = useState(0);
  const [data, setData] = useState(null);

  const build = useEffectEvent(() => {
    const inputs = { dbProcedures, oosProcedures };
    try {
      if (!dbProcedures?.length) {
        setData({ status: 'empty', inputs });
        return;
      }
      const built = buildBotPayload({ dbProcedures, oosProcedures });
      if (!built.rows.length) {
        setData({ status: 'empty', inputs });
        return;
      }
      const cards = indexCards(dbProcedures, assumedFacilityCards(dbProcedures));
      setData({
        status: 'ready', inputs, built, cards,
        summary: buildSummary(built, cards),
        findings: buildFindings(built, cards),
      });
    } catch (err) {
      console.error('Export for bot: the rows could not be built:', err);
      setData({ status: 'error', inputs, message: err?.message || String(err) });
    }
  });

  useEffect(() => {
    if (!started) return undefined;
    let cancelled = false;
    // Reading every card is one long step, so the loading message is drawn first.
    const timer = setTimeout(() => { if (!cancelled) build(); }, 30);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [started, attempt]);

  const rebuild = () => {
    setData(null);
    setAttempt((n) => n + 1);
  };

  const inputs = data?.inputs;
  const outdated = !!inputs && (inputs.dbProcedures !== dbProcedures
    || inputs.oosProcedures !== oosProcedures);

  return { ...data, status: data?.status || (started ? 'building' : 'waiting'), outdated, rebuild };
};
