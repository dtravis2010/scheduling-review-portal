// EntityLinksPage — the "Facilities" tab: which facilities exist, and each
// one's scheduling and clinical review page address. Saved in `entityLinks`,
// one record per facility code: { sch, cr }.
//
// This page is the source of truth for which facilities exist. cardBuilder
// reads the list every time a card is built and:
//   • Sorts the card's facilities alphabetically by code.
//   • Adds any facility on this list that the card is missing (YES, no notes).
//   • Drops any facility on the card that is no longer on this list.
//   • Links the facility code to its page when there is an address for the
//     card's kind (SCH / CR).
// Existing cards pick changes up when they are next saved, or all at once with
// "Rebuild every card" (src/pages/rebuildRun.js).

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { auditedSet, auditedDelete } from './audit';
import { DEFAULT_ENTITIES } from './cardParser';
import { facilityLabel } from './lookup/liveExams';
import { confirmDialog, toast } from './ui/feedback';
import AddFacility from './pages/AddFacility';
import FacilityRow from './pages/FacilityRow';
import OfflineNote from './pages/OfflineNote';
import RebuildCards from './pages/RebuildCards';
import { linkProblem } from './pages/facilityRules';
import { plainError } from './pages/plainError';
import './ui/tokens.css';
import './pages/pages.css';

const linksOf = (record) => ({ sch: record?.sch || '', cr: record?.cr || '' });
const without = (obj, key) => {
  if (!(key in obj)) return obj;
  const next = { ...obj };
  delete next[key];
  return next;
};
const facilities = (n) => `${n} ${n === 1 ? 'facility' : 'facilities'}`;

// `linksLoaded` is false until the entityLinks listener has delivered the real
// list (and stays false if it failed): a rebuild would otherwise run against an
// empty list and strip every facility link, and adding a facility that already
// exists would blank its links.
// onUnsavedChange(true) while a row is unsaved or a rebuild is running, so the
// page around this one can ask before leaving the tab.
export default function EntityLinksPage({ entityLinks, linksLoaded = true, onUnsavedChange }) {
  const idBase = useId();
  const headingRef = useRef(null);
  const savedCount = Object.keys(entityLinks || {}).length;
  // Nothing saved at all (a brand-new install): start from the standard codes.
  // Saving one creates its record.
  const codes = useMemo(() => {
    const fromLinks = Object.keys(entityLinks || {});
    return [...new Set(fromLinks.length > 0 ? fromLinks : DEFAULT_ENTITIES)].sort();
  }, [entityLinks]);

  const [overrides, setOverrides] = useState({}); // code -> { sch, cr } being edited
  // Forget edits to a facility that has left the list (removed in another
  // window): they would overwrite the saved links if it were added again.
  useEffect(() => {
    setOverrides((prev) => {
      const kept = Object.entries(prev).filter(([code]) => codes.includes(code));
      return kept.length === Object.keys(prev).length ? prev : Object.fromEntries(kept);
    });
  }, [codes]);

  const [saving, setSaving] = useState({});
  const [saved, setSaved] = useState({});
  const [errors, setErrors] = useState({});
  const [savingAll, setSavingAll] = useState(false);
  const [rebuilding, setRebuilding] = useState(false);

  const rows = codes.map((code) => {
    const current = linksOf(entityLinks?.[code]);
    const links = overrides[code] || current;
    const sch = linkProblem(links.sch);
    const cr = linkProblem(links.cr);
    return {
      code,
      links,
      dirty: links.sch !== current.sch || links.cr !== current.cr,
      problems: sch || cr ? { sch, cr } : null,
    };
  });
  const dirtyRows = rows.filter((r) => r.dirty);
  const ready = dirtyRows.filter((r) => !r.problems);
  const needFixing = dirtyRows.length - ready.length;
  const holdPage = dirtyRows.length > 0 || rebuilding;

  useEffect(() => {
    onUnsavedChange?.(holdPage);
    if (!holdPage) return undefined;
    const warn = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [holdPage, onUnsavedChange]);
  useEffect(() => () => onUnsavedChange?.(false), [onUnsavedChange]);

  const edit = (code, side, value) => {
    setErrors((prev) => without(prev, code));
    setSaved((prev) => without(prev, code));
    setOverrides((prev) => ({ ...prev, [code]: { ...(prev[code] || linksOf(entityLinks?.[code])), [side]: value } }));
  };

  // True when the row was saved.
  const saveRow = async ({ code, links, problems }) => {
    if (problems) return false;
    const payload = { sch: links.sch.trim(), cr: links.cr.trim() };
    setSaving((prev) => ({ ...prev, [code]: true }));
    setErrors((prev) => without(prev, code));
    let ok = true;
    try {
      await auditedSet('entityLinks', code, payload, { label: code });
      // The row goes back to showing the saved value, so edits from another
      // window aren't hidden; anything typed while it was saving is kept.
      setOverrides((prev) => {
        const now = prev[code];
        const same = now && now.sch.trim() === payload.sch && now.cr.trim() === payload.cr;
        return same ? without(prev, code) : prev;
      });
      setSaved((prev) => ({ ...prev, [code]: true }));
    } catch (e) {
      console.error('Save facility links failed:', e);
      setErrors((prev) => ({ ...prev, [code]: `Not saved. ${plainError(e)}` }));
      ok = false;
    }
    setSaving((prev) => without(prev, code));
    return ok;
  };

  const saveOne = async (row) => {
    if (await saveRow(row)) toast(`Saved ${facilityLabel(row.code)}. Rebuild every card to use the new links.`, { tone: 'ok' });
  };

  const saveAll = async () => {
    setSavingAll(true);
    let done = 0;
    for (const row of ready) if (await saveRow(row)) done += 1;
    setSavingAll(false);
    const failed = ready.length - done;
    if (failed) toast(`${facilities(failed)} not saved. See the message on each one.`, { tone: 'problem' });
    if (done) toast(`Saved ${facilities(done)}. Rebuild every card to use the new links.`, { tone: 'ok' });
  };

  const remove = async (code) => {
    const name = facilityLabel(code);
    const ok = await confirmDialog({
      title: `Remove ${name}?`,
      details: [
        `${name} and its two links come off the facility list now.`,
        'Exam cards keep showing it until they are rebuilt or next saved. Then its answer and notes come off the card.',
        'If you add it again after that, it starts as Offered on every exam with no notes.',
      ],
      confirmLabel: `Remove ${name}`,
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await auditedDelete('entityLinks', code, { label: code });
      setOverrides((prev) => without(prev, code));
      headingRef.current?.focus();
      toast(`Removed ${name}. Rebuild every card to take it off the exams. You can bring it back from History.`, { tone: 'ok' });
    } catch (e) {
      console.error('Remove facility failed:', e);
      setErrors((prev) => ({ ...prev, [code]: `${name} was not removed. ${plainError(e)}` }));
    }
  };

  const onRunningChange = useCallback((v) => setRebuilding(v), []);
  const waiting = !linksLoaded && savedCount === 0;

  return (
    <div className="pages-page">
      <header className="pages-intro">
        <h2 className="pages-h2">Facilities</h2>
        <p>These facilities appear on every exam. Each has a link to its scheduling page and its clinical review page.</p>
      </header>
      <OfflineNote />
      <AddFacility existing={codes} disabled={!linksLoaded} />
      <section className="ui-panel" aria-labelledby={`${idBase}-list`}>
        <h3 id={`${idBase}-list`} ref={headingRef} tabIndex={-1} className="pages-h3">Facility links</h3>
        {waiting ? (
          <p role="status">The facility list has not loaded yet. If this stays, check your connection and reload the page.</p>
        ) : (
          <>
            <p className="pages-count">{facilities(codes.length)}</p>
            {savedCount === 0 && (
              <div className="ui-banner ui-banner--attention"><div>No facilities are saved yet. These are the standard codes; each one joins the list when you save its links.</div></div>
            )}
            <ul className="pages-rows">
              {rows.map((row) => (
                <FacilityRow
                  key={row.code}
                  code={row.code}
                  idBase={`${idBase}-${row.code}`}
                  links={row.links}
                  problems={row.problems}
                  dirty={row.dirty}
                  saving={!!saving[row.code]}
                  saved={!!saved[row.code]}
                  error={errors[row.code]}
                  locked={rebuilding}
                  canRemove={savedCount > 0}
                  onChange={(side, value) => edit(row.code, side, value)}
                  onSave={() => saveOne(row)}
                  onReset={() => { setOverrides((prev) => without(prev, row.code)); setErrors((prev) => without(prev, row.code)); }}
                  onRemove={() => remove(row.code)}
                />
              ))}
            </ul>
            <div className={`facility-saveall${dirtyRows.length ? ' facility-saveall--on' : ''}`}>
              <span role="status">
                {dirtyRows.length > 0 && `${facilities(dirtyRows.length)} with unsaved changes${needFixing ? `, ${needFixing} with an address to fix` : ''}`}
              </span>
              <button type="button" className="ui-btn ui-btn--primary" onClick={saveAll} disabled={ready.length === 0 || savingAll || rebuilding}>
                {savingAll ? 'Saving…' : 'Save all changes'}
              </button>
            </div>
          </>
        )}
      </section>
      <RebuildCards entityLinks={entityLinks} linksLoaded={linksLoaded} unsavedCount={dirtyRows.length} onRunningChange={onRunningChange} />
    </div>
  );
}
