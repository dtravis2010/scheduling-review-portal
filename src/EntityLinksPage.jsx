// EntityLinksPage — manage the canonical entity list AND each entity's SCH/CR
// reference-page URL. Stored in Firestore collection `entityLinks`, keyed by
// entity code, fields { sch, cr }.
//
// This page is the source of truth for which entities exist. Adding a new
// entity here makes it appear in every procedure's Entity Matrix the next
// time the card is built. Click "Regenerate All Cards" to push the change
// across all existing 452 docs at once. New entities default to performs=YES.
//
// cardBuilder reads the entityLinks map and:
//   • Sorts the matrix alphabetically by entity code.
//   • Auto-adds any entity present in entityLinks but missing from the card's
//     stored matrix (defaults to YES, no notes).
//   • Drops any entity in the stored matrix that is no longer in entityLinks.
//   • Wraps each entity abbreviation in <a href="..."> when a URL exists for
//     the card kind (SCH/CR).

import React, { useState, useMemo, useEffect, useId } from 'react';
import { doc, setDoc, collection, getDocs } from 'firebase/firestore';
import { db } from './firebase';
import { auditedSet, auditedDelete, logEvent, logBulk } from './audit';
import { parseCard, parseCRCard, DEFAULT_ENTITIES } from './cardParser';
import { buildCardHTML, buildCRCardHTML } from './cardBuilder';

const ENTITY_CODE_RE = /^[A-Z][A-Z0-9]{1,9}$/;

// A link must be a full web address (https:// or http://). Anything else
// (javascript:, a bare path, a typo) is refused before it can reach a card.
// Returns '' when the value is fine (blank means "no link").
const linkError = (value) => {
  const v = String(value || '').trim();
  if (!v) return '';
  let url;
  try { url = new URL(v); } catch { url = null; }
  if (!url || (url.protocol !== 'https:' && url.protocol !== 'http:')) {
    return 'Enter a full web address starting with https:// (or http://), or leave it blank.';
  }
  return '';
};

// Read by screen readers, not shown.
const srOnly = { position: 'absolute', width: 1, height: 1, padding: 0, margin: -1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap', border: 0 };

// `linksLoaded` is false until the entityLinks listener has delivered the real
// list (and stays false if it failed): Regenerate All would otherwise rebuild
// every card against an empty list and strip all entity links.
export default function EntityLinksPage({ entityLinks, linksLoaded = true }) {
  // Canonical list = sorted keys of entityLinks. If the collection is empty
  // (e.g., brand-new install), seed the visual list from DEFAULT_ENTITIES so
  // the user has something to start from. Once a row is saved the actual
  // doc gets created.
  const seededEntities = useMemo(() => {
    const fromLinks = Object.keys(entityLinks || {});
    const list = fromLinks.length > 0 ? fromLinks : [...DEFAULT_ENTITIES];
    return [...new Set(list)].sort();
  }, [entityLinks]);

  const [draftOverrides, setDraftOverrides] = useState({});

  // Prune draftOverrides for entities that disappeared from entityLinks
  // (e.g. another tab/admin deleted the doc via the live onSnapshot feed).
  // Without this, a stale override would clobber the fresh server value if
  // the entity were later re-added.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDraftOverrides((prev) => {
      let changed = false;
      const next = {};
      for (const k of Object.keys(prev)) {
        if (seededEntities.includes(k)) next[k] = prev[k];
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [seededEntities]);

  const draft = useMemo(() => {
    const next = {};
    for (const e of seededEntities) {
      const current = entityLinks?.[e] || {};
      next[e] = draftOverrides[e] || { sch: current.sch || '', cr: current.cr || '' };
    }
    return next;
  }, [draftOverrides, entityLinks, seededEntities]);

  const [savingRow, setSavingRow] = useState(null);
  const [savedRow, setSavedRow] = useState(null);
  const [regenStatus, setRegenStatus] = useState('');
  const [regenInProgress, setRegenInProgress] = useState(false);
  const [newEntityCode, setNewEntityCode] = useState('');
  const [addError, setAddError] = useState('');
  const [adding, setAdding] = useState(false);
  const newEntityInputId = useId();

  const dirty = useMemo(() => {
    const d = {};
    for (const e of seededEntities) {
      const cur = entityLinks?.[e] || {};
      const drf = draft[e] || {};
      d[e] = (cur.sch || '') !== (drf.sch || '') || (cur.cr || '') !== (drf.cr || '');
    }
    return d;
  }, [entityLinks, draft, seededEntities]);

  const rowErrors = useMemo(() => {
    const out = {};
    for (const e of seededEntities) {
      const sch = linkError(draft[e]?.sch);
      const cr = linkError(draft[e]?.cr);
      if (sch || cr) out[e] = { sch, cr };
    }
    return out;
  }, [draft, seededEntities]);

  const updateField = (entity, side, value) => {
    setDraftOverrides((prev) => {
      const current = entityLinks?.[entity] || {};
      const existing = prev[entity] || { sch: current.sch || '', cr: current.cr || '' };
      return { ...prev, [entity]: { ...existing, [side]: value } };
    });
  };

  const saveRow = async (entity) => {
    if (rowErrors[entity]) return;
    setSavingRow(entity);
    try {
      const payload = { sch: (draft[entity]?.sch || '').trim(), cr: (draft[entity]?.cr || '').trim() };
      await auditedSet('entityLinks', entity, payload, { label: entity });
      // Drop the override now that it's persisted — the row goes back to
      // tracking the live server value, so edits from other tabs aren't
      // masked by a stale local copy (mirrors the delete/prune cleanup).
      setDraftOverrides((prev) => {
        if (!(entity in prev)) return prev;
        const next = { ...prev };
        delete next[entity];
        return next;
      });
      setSavedRow(entity);
      setTimeout(() => setSavedRow(null), 2000);
    } catch (e) {
      console.error('Save failed:', e);
      alert(`Could not save ${entity}: ${e.message || 'unknown error'}`);
    }
    setSavingRow(null);
  };

  const saveAllDirty = async () => {
    for (const e of seededEntities) {
      if (dirty[e] && !rowErrors[e]) await saveRow(e);
    }
  };

  // Add a brand-new entity to the canonical list. Validates code, checks
  // uniqueness, then creates an entityLinks doc with empty URLs.
  const addEntity = async () => {
    const raw = newEntityCode.trim().toUpperCase();
    setAddError('');
    if (!raw) { setAddError('Enter an entity code'); return; }
    if (!ENTITY_CODE_RE.test(raw)) {
      setAddError('Code must be ALL CAPS letters/digits, 2–10 chars, starting with a letter');
      return;
    }
    if (seededEntities.includes(raw)) {
      setAddError(`${raw} already exists`);
      return;
    }
    setAdding(true);
    try {
      await auditedSet('entityLinks', raw, { sch: '', cr: '' }, { label: raw });
      setNewEntityCode('');
    } catch (e) {
      console.error('Add failed:', e);
      setAddError(e.message || 'Add failed');
    }
    setAdding(false);
  };

  // Delete an entity from the canonical list. Does NOT modify existing card
  // matrices in Firestore — those still have rows for the deleted entity until
  // the next Regenerate All Cards (which rebuilds matrices from the current
  // canonical list, dropping orphan rows).
  const deleteEntity = async (entity) => {
    const ok = confirm(
      `Remove ${entity} from the entity list?\n\n` +
      `This deletes the URL config and removes ${entity} from the canonical list. ` +
      `Existing procedure cards will keep their ${entity} matrix row until you click ` +
      `"Regenerate All Cards" — that rebuild will drop the orphan rows.`
    );
    if (!ok) return;
    try {
      await auditedDelete('entityLinks', entity, { label: entity });
      setDraftOverrides((prev) => {
        const next = { ...prev };
        delete next[entity];
        return next;
      });
    } catch (e) {
      console.error('Delete failed:', e);
      alert(`Could not delete ${entity}: ${e.message || 'unknown error'}`);
    }
  };

  // Bulk regenerate every SCH+CR procedure card so:
  //   1. Newly-added entities appear with default YES on every matrix.
  //   2. Removed entities are dropped from every matrix.
  //   3. URL changes propagate to entity-cell anchors.
  //   4. Matrices end up sorted alphabetically.
  // Skips procedure-level OOS docs (their matrix doesn't render anyway).
  const regenerateAllCards = async () => {
    if (!linksLoaded) return;
    if (!confirm('Rebuild EVERY Scheduling and Clinical Review card with the current entity list and links?\n\nAny card whose text changes loses its approval and will need to be approved again before "Export changes" includes it. This takes about a minute.\n\nOnly do this after changing entities or entity links.')) return;
    setRegenInProgress(true);
    setRegenStatus('Loading all procedures...');
    try {
      const snap = await getDocs(collection(db, 'procedures'));
      let updated = 0, skipped = 0;
      const all = [];
      snap.forEach((d) => all.push({ id: d.id, data: d.data() }));
      for (let i = 0; i < all.length; i++) {
        const { id, data } = all[i];
        const isSCH = id.endsWith('_SCH');
        const fieldName = isSCH ? 'Scheduling_x0020_Instructions' : 'Clinical_x0020_Review_x0020_Notes';
        const html = data[fieldName] || '';
        if (!html) { skipped++; continue; }
        const parsed = isSCH ? parseCard(html) : parseCRCard(html);
        if (parsed.outOfScope) { skipped++; continue; }
        const newHTML = isSCH ? buildCardHTML(parsed, entityLinks) : buildCRCardHTML(parsed, entityLinks);
        if (newHTML === html) { skipped++; continue; }
        await setDoc(doc(db, 'procedures', id), { [fieldName]: newHTML }, { merge: true });
        // Per-doc audit with the before HTML already in hand (no extra read):
        // a parser regression here mass-rewrites cards, and these records are
        // the only way History can restore them. Fire-and-forget — logEvent
        // never throws and the sequential setDocs above pace the writes.
        void logEvent({
          coll: 'procedures', docId: id, label: data.Procedure || id,
          action: 'update',
          before: { [fieldName]: html },
          after: { [fieldName]: newHTML },
        });
        updated++;
        if (i % 25 === 0) setRegenStatus(`Updating... ${i + 1}/${all.length} processed, ${updated} written`);
      }
      setRegenStatus(`Done. ${updated} updated, ${skipped} skipped (OOS or empty).`);
      await logBulk('procedures', 'Regenerate all cards', { updated, skipped, total: all.length });
    } catch (e) {
      console.error('Regenerate failed:', e);
      setRegenStatus(`Error: ${e.message || 'unknown'}`);
    }
    setRegenInProgress(false);
  };

  // ─── styles ────────────────────────────────────────────────────────────
  const containerStyle = {
    padding: '24px clamp(12px, 4vw, 36px)',
    color: 'var(--text-primary, #f1f5f9)',
    fontFamily: 'Segoe UI, Arial, sans-serif',
  };
  const headerStyle = { fontSize: '20px', fontWeight: 800, color: 'var(--text-primary, #f1f5f9)', marginBottom: '6px' };
  const subStyle = { fontSize: '13px', color: 'var(--text-muted, #94a3b8)', marginBottom: '20px', maxWidth: '720px', lineHeight: 1.5 };
  // The wrapper scrolls sideways on narrow screens so the link boxes keep a
  // usable width instead of shrinking to a few characters.
  const tableWrapStyle = {
    maxWidth: '1100px', overflowX: 'auto',
    border: '1px solid rgba(255,255,255,0.08)', borderRadius: '8px',
  };
  const tableStyle = {
    width: '100%', minWidth: '720px', borderCollapse: 'collapse',
    background: 'rgba(255,255,255,0.04)',
  };
  const thStyle = {
    textAlign: 'left', padding: '10px 14px', background: 'rgba(0,51,102,0.4)',
    color: '#cbd5e1', fontSize: '12px', textTransform: 'uppercase', letterSpacing: '1px',
    borderBottom: '1px solid rgba(255,255,255,0.1)',
  };
  const tdStyle = { padding: '8px 14px', fontSize: '13px', borderBottom: '1px solid rgba(255,255,255,0.06)', color: 'var(--text-primary, #f1f5f9)' };
  const inputStyle = {
    width: '100%', minWidth: '180px', padding: '6px 10px', fontSize: '12px',
    background: 'rgba(0,0,0,0.25)', color: '#f1f5f9',
    border: '1px solid rgba(255,255,255,0.12)', borderRadius: '4px',
    fontFamily: 'Consolas, monospace',
  };
  const btnStyle = (color, disabled = false) => ({
    padding: '5px 12px', fontSize: '12px', fontWeight: 600, border: 'none',
    borderRadius: '4px', cursor: disabled ? 'not-allowed' : 'pointer',
    background: disabled ? 'rgba(255,255,255,0.08)' : color, color: '#fff',
  });

  return (
    <div style={containerStyle}>
      <div style={headerStyle}>Entity Reference Links</div>
      <div style={subStyle}>
        Manage the canonical entity list. Each entity has two URLs: a Scheduling reference page (rendered as a hyperlink on the entity abbreviation in SCH cards) and a Clinical Review reference page (used on CR cards). Adding a new entity here makes it appear in every procedure's Entity Matrix on next build, sorted alphabetically and defaulting to <strong>performs=YES</strong>. After adding URLs or new entities, click <strong>Regenerate All Cards</strong> to push changes into the ~452 existing procedure docs.
      </div>

      {/* Add Entity form */}
      <div style={{
        display: 'flex', gap: '10px', alignItems: 'center', marginBottom: '16px',
        padding: '12px', background: 'rgba(255,255,255,0.03)',
        border: '1px solid rgba(255,255,255,0.08)', borderRadius: '6px', maxWidth: '640px',
        flexWrap: 'wrap',
      }}>
        <label htmlFor={newEntityInputId} style={{ fontSize: '12px', color: 'var(--text-muted, #94a3b8)', textTransform: 'uppercase', letterSpacing: '1px' }}>New entity code</label>
        <input
          id={newEntityInputId}
          type="text"
          aria-invalid={addError ? true : undefined}
          aria-describedby={addError ? `${newEntityInputId}-err` : undefined}
          placeholder="e.g. THXX"
          value={newEntityCode}
          onChange={(e) => setNewEntityCode(e.target.value.toUpperCase())}
          onKeyDown={(e) => { if (e.key === 'Enter') addEntity(); }}
          style={{ ...inputStyle, width: 'min(100%, 220px)', minWidth: 0, textTransform: 'uppercase' }}
        />
        <button
          onClick={addEntity}
          disabled={adding || !newEntityCode.trim()}
          style={btnStyle('#009543', adding || !newEntityCode.trim())}
        >
          {adding ? 'Adding…' : '+ Add entity'}
        </button>
        {addError && <span id={`${newEntityInputId}-err`} role="alert" style={{ color: '#fca5a5', fontSize: '12px' }}>{addError}</span>}
      </div>

      <div style={tableWrapStyle}>
      <table style={tableStyle}>
        <thead>
          <tr>
            <th style={{ ...thStyle, width: '90px' }}>Entity</th>
            <th style={thStyle}>Scheduling page link</th>
            <th style={thStyle}>Clinical Review page link</th>
            <th style={{ ...thStyle, width: '160px' }}><span style={srOnly}>Actions</span></th>
          </tr>
        </thead>
        <tbody>
          {seededEntities.map((e) => (
            <tr key={e}>
              <td style={{ ...tdStyle, fontWeight: 700, color: '#9bb8d9' }}>{e}</td>
              <td style={tdStyle}>
                <input
                  type="text"
                  style={inputStyle}
                  aria-label={`${e} scheduling page link`}
                  placeholder="https://…"
                  value={draft[e]?.sch || ''}
                  onChange={(ev) => updateField(e, 'sch', ev.target.value)}
                  aria-invalid={rowErrors[e]?.sch ? true : undefined}
                  aria-describedby={rowErrors[e]?.sch ? `${newEntityInputId}-${e}-sch-err` : undefined}
                />
                {rowErrors[e]?.sch && (
                  <div id={`${newEntityInputId}-${e}-sch-err`} role="alert" style={{ color: '#fca5a5', fontSize: '12px', marginTop: '4px' }}>
                    {rowErrors[e].sch}
                  </div>
                )}
              </td>
              <td style={tdStyle}>
                <input
                  type="text"
                  style={inputStyle}
                  aria-label={`${e} clinical review page link`}
                  placeholder="https://…"
                  value={draft[e]?.cr || ''}
                  onChange={(ev) => updateField(e, 'cr', ev.target.value)}
                  aria-invalid={rowErrors[e]?.cr ? true : undefined}
                  aria-describedby={rowErrors[e]?.cr ? `${newEntityInputId}-${e}-cr-err` : undefined}
                />
                {rowErrors[e]?.cr && (
                  <div id={`${newEntityInputId}-${e}-cr-err`} role="alert" style={{ color: '#fca5a5', fontSize: '12px', marginTop: '4px' }}>
                    {rowErrors[e].cr}
                  </div>
                )}
              </td>
              <td style={tdStyle}>
                <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  aria-label={savedRow === e ? `${e} links saved` : `Save ${e} links`}
                  onClick={() => saveRow(e)}
                  disabled={!dirty[e] || savingRow === e || !!rowErrors[e]}
                  style={btnStyle(dirty[e] && !rowErrors[e] ? '#0077c8' : 'rgba(255,255,255,0.08)', !dirty[e] || savingRow === e || !!rowErrors[e])}
                >
                  {savedRow === e ? 'Saved ✓' : savingRow === e ? 'Saving…' : 'Save'}
                </button>
                <button
                  type="button"
                  aria-label={`Delete ${e}`}
                  onClick={() => deleteEntity(e)}
                  style={btnStyle('rgba(220,38,38,0.7)', false)}
                  title={`Remove ${e} from the entity list`}
                >
                  Delete
                </button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>

      <div style={{ marginTop: '20px', display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
        <button
          onClick={saveAllDirty}
          disabled={!seededEntities.some((e) => dirty[e] && !rowErrors[e])}
          style={btnStyle('#009543', !seededEntities.some((e) => dirty[e] && !rowErrors[e]))}
        >
          Save all unsaved rows
        </button>
        <button
          onClick={regenerateAllCards}
          disabled={regenInProgress || !linksLoaded}
          title={linksLoaded ? undefined : 'Waiting for the entity list to load'}
          style={{ ...btnStyle('#e65100', regenInProgress || !linksLoaded), cursor: regenInProgress ? 'wait' : (linksLoaded ? 'pointer' : 'not-allowed') }}
        >
          {regenInProgress ? 'Regenerating…' : 'Regenerate All Cards'}
        </button>
        {!linksLoaded && (
          <span role="status" style={{ fontSize: '13px', color: '#fca5a5' }}>
            Regenerate All Cards is off until the entity list has loaded.
          </span>
        )}
        {regenStatus && (
          <span style={{ fontSize: '13px', color: 'var(--text-muted, #94a3b8)' }}>{regenStatus}</span>
        )}
      </div>
    </div>
  );
}
