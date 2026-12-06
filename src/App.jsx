import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { db } from './firebase';
import { collection, onSnapshot, doc, writeBatch } from 'firebase/firestore';
import { parseCard, parseCRCard, DEFAULT_ENTITIES } from './cardParser';
import { buildCardHTML, buildCRCardHTML, stripOOSPreserved } from './cardBuilder';
import EditorPanel from './EditorPanel';
import EntityLinksPage from './EntityLinksPage';
import OutOfScopePage from './OutOfScopePage';
import HistoryPage from './HistoryPage';
import { auditedSet, auditedDelete, logEvent, logBulk } from './audit';
import { toDocId, isValidDocId } from './docIds';
import {
  STANDARD_STAT_BULLETS,
  STANDARD_ASAP_BULLETS,
  STANDARD_SPECIAL_NEEDS_BULLETS,
  STANDARD_COVID_BULLETS
} from './standardCallouts';
import { buildBotPayload, downloadJson } from './botExport';
import { applyPerforms, changedPerforms } from './performsSync';
import { cardHash, portalCardHtml } from './publish/canonical';
import { buildChangesExport, cardPublishStatus, formatManifest } from './publish/changes';
import PublishBadges from './publish/PublishBadges';
import { compareRebuild, fullExportHtml } from './publish/roundTrip';
import { changedBotPayload } from './publish/botHash';

// Site reads ONLY from Firestore — legacy bundled JSON loading was removed so old layouts
// can't leak into the UI. Use "+ Upload JSON Batch" to seed Firestore.

const MODALITY_MAP = {
  1: 'CT / NM',
  2: 'MRI',
  3: 'GI & Fluoro',
  4: 'Vascular Ultrasound',
  5: 'General Ultrasound'
};

// Modal: create a brand-new procedure (SCH and/or CR Firestore docs).
const NewProcedureModal = ({ isOpen, onClose, onCreate, existingProcedures }) => {
  const [name, setName] = useState('');
  const [modalityId, setModalityId] = useState(1);
  const [makeSCH, setMakeSCH] = useState(true);
  const [makeCR, setMakeCR] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  React.useEffect(() => {
    if (isOpen) {
      setName('');
      setModalityId(1);
      setMakeSCH(true);
      setMakeCR(true);
      setError('');
      setBusy(false);
    }
  }, [isOpen]);

  // Escape closes the modal (unless a create is in flight)
  React.useEffect(() => {
    if (!isOpen) return;
    const onKey = (e) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, busy, onClose]);

  if (!isOpen) return null;

  const handleSubmit = async () => {
    setError('');
    const trimmed = name.trim().toUpperCase();
    if (!trimmed) {
      setError('Procedure name is required.');
      return;
    }
    if (!makeSCH && !makeCR) {
      setError('Pick at least one of Scheduling or Clinical Review.');
      return;
    }
    // Uniqueness check on the sanitized doc id, not the raw name — slashes
    // become dashes in Firestore ids, so "CT ABD-PLV" and "CT ABD/PLV" are the
    // SAME document and creating one would merge-overwrite the other.
    const existing = (suffix) =>
      existingProcedures.find(p => toDocId(p.Procedure) === toDocId(`${trimmed}${suffix}`));
    const existsSCH = existing('_SCH');
    const existsCR = existing('_CR');
    if (makeSCH && existsSCH) {
      setError(`A scheduling card named "${existsSCH.Procedure}" already exists.`);
      return;
    }
    if (makeCR && existsCR) {
      setError(`A clinical review card named "${existsCR.Procedure}" already exists.`);
      return;
    }

    setBusy(true);
    try {
      await onCreate({ baseName: trimmed, modalityId, makeSCH, makeCR });
      onClose();
    } catch (e) {
      setError(e.message || 'Create failed.');
    } finally {
      setBusy(false);
    }
  };

  const overlayStyle = {
    position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)',
    display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100
  };
  const modalStyle = {
    background: 'var(--card-bg, #0f172a)',
    border: '1px solid rgba(255,255,255,0.12)',
    borderRadius: '0.75rem', padding: '1.5rem',
    width: 'min(520px, 90vw)', boxShadow: '0 20px 60px rgba(0,0,0,0.5)'
  };
  const labelStyle = { fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: '#60a5fa', fontWeight: 700, marginBottom: 6, display: 'block' };
  const inputStyle = {
    width: '100%', background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(255,255,255,0.1)',
    borderRadius: '0.375rem', padding: '0.5rem 0.75rem', color: 'var(--text-primary, #f1f5f9)',
    fontSize: '0.9rem', fontFamily: 'inherit'
  };

  return (
    <div style={overlayStyle} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div style={modalStyle}>
        <h2 style={{ margin: 0, marginBottom: '1rem', fontSize: '1.25rem', color: 'var(--text-primary, #f1f5f9)' }}>+ New Procedure</h2>

        <div style={{ marginBottom: '1rem' }}>
          <label style={labelStyle}>Procedure Name</label>
          <input
            style={inputStyle}
            placeholder="e.g. CT HEAD"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !busy) handleSubmit(); }}
            autoFocus
          />
          <div style={{ fontSize: '0.7rem', color: 'var(--text-muted, #94a3b8)', marginTop: 4 }}>
            Use ALL CAPS. The system appends _SCH and _CR automatically.
          </div>
        </div>

        <div style={{ marginBottom: '1rem' }}>
          <label style={labelStyle}>Modality</label>
          <select
            style={{ ...inputStyle, cursor: 'pointer' }}
            value={modalityId}
            onChange={(e) => setModalityId(Number(e.target.value))}
          >
            <option value={1}>CT / NM</option>
            <option value={2}>MRI</option>
            <option value={3}>GI & Fluoro</option>
            <option value={4}>Vascular Ultrasound</option>
            <option value={5}>General Ultrasound</option>
          </select>
        </div>

        <div style={{ marginBottom: '1rem' }}>
          <label style={labelStyle}>Create</label>
          <div style={{ display: 'flex', gap: '1rem' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: '0.9rem', color: 'var(--text-primary, #f1f5f9)' }}>
              <input type="checkbox" checked={makeSCH} onChange={(e) => setMakeSCH(e.target.checked)} />
              Scheduling card
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: '0.9rem', color: 'var(--text-primary, #f1f5f9)' }}>
              <input type="checkbox" checked={makeCR} onChange={(e) => setMakeCR(e.target.checked)} />
              Clinical Review card
            </label>
          </div>
        </div>

        {error && (
          <div style={{ background: 'rgba(248,113,113,0.15)', border: '1px solid rgba(248,113,113,0.4)', color: '#fca5a5', padding: '0.5rem 0.75rem', borderRadius: '0.375rem', marginBottom: '1rem', fontSize: '0.85rem' }}>
            {error}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
          <button type="button" className="btn" onClick={onClose} disabled={busy} style={{ background: 'rgba(255,255,255,0.08)', color: 'var(--text-muted)' }}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" onClick={handleSubmit} disabled={busy}>
            {busy ? 'Creating…' : 'Create Procedure'}
          </button>
        </div>
      </div>
    </div>
  );
};

// Map ModalityId → display name (used for new-card defaults)
const MODALITY_SHORT = {
  1: 'CT',
  2: 'MRI',
  3: 'GI / Fluoro',
  4: 'Vascular Ultrasound',
  5: 'Ultrasound'
};

// Banner shown when a Firestore listener hits its (terminal) error callback.
const CONNECTION_ERROR_MSG = 'Live connection to the database failed. Reload the page to reconnect — if this keeps happening, check your internet connection or Firestore permissions.';

// Tabs as real <button>s so keyboard users can Tab + Enter through them.
const TabButton = ({ active, onClick, children, style }) => (
  <button
    type="button"
    className={`tab ${active ? 'active' : ''}`}
    onClick={onClick}
    style={style}
  >
    {children}
  </button>
);

// Memoized HTML content to prevent re-renders when typing in comments.
// Card HTML embeds header images with SharePoint-relative paths
// (/sites/VCCEnterprise/...) that only resolve on the live SharePoint host —
// in this review portal every one 404s and renders a broken-image icon. We
// hide any image that fails to load so the cards stay clean; the images still
// appear correctly once the HTML is published back to SharePoint.
const HtmlContent = React.memo(({ html }) => {
  const ref = React.useRef(null);

  React.useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const imgs = root.querySelectorAll('img');
    const hide = (img) => {
      img.style.display = 'none';
      // Collapse the fixed-width header image cell so the title can use the
      // full width instead of leaving an empty gap on the right.
      const cell = img.closest('td');
      if (cell && !cell.textContent.trim()) cell.style.width = '0';
    };
    imgs.forEach((img) => {
      if (img.complete && img.naturalWidth === 0) hide(img);
      else img.addEventListener('error', () => hide(img), { once: true });
    });
  }, [html]);

  if (!html) {
    return (
      <div style={{ color: 'var(--text-muted)', fontStyle: 'italic', padding: '1rem' }}>No content available for this view.</div>
    );
  }
  return <div ref={ref} dangerouslySetInnerHTML={{ __html: html }} />;
});

// Component for an individual Procedure item
const ProcedureCard = React.memo(({ group, page, reviewData, onUpdateReview, onSaveProcedureContent, onDeleteProcedure, onViewHistory, entityLinks, tipSheetsBank, contentHash, publishState, onApprove }) => {
  const [comment, setComment] = useState('');
  const [savedStatus, setSavedStatus] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [editorState, setEditorState] = useState(null);
  const [editorSaved, setEditorSaved] = useState(false);
  const [editorError, setEditorError] = useState('');
  // The entity Performs answers as last saved, to see which ones this edit changed.
  const savedMatrix = React.useRef([]);
  const [syncNote, setSyncNote] = useState('');

  const item = page === 'SCH' ? group.schItem : group.crItem;
  const dbKey = `${group.baseName}_${page}`.replace(/\//g, '-');
  const isFinished = reviewData?.isFinished || false;
  const canEdit = !!item; // Both SCH and CR are editable now
  const savedComment = reviewData?.comment ?? '';
  const hasUnsavedComment = comment !== savedComment;

  // Sync the local text box with the Firebase database
  useEffect(() => {
    // `?? ''` guards the controlled textarea against a null comment (e.g. a
    // History restore of a record captured before the field existed).
    if (reviewData?.comment !== undefined && (reviewData?.comment ?? '') !== comment) {
      setComment(reviewData.comment ?? '');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reviewData?.comment]);

  // Audit label keeps the raw (slash-containing) name so the per-card History
  // filter matches both review and content records for the same procedure.
  const auditLabel = `${group.baseName}_${page}`;

  const handleSave = () => {
    onUpdateReview(dbKey, { comment, isFinished }, auditLabel);
    setSavedStatus(true);
    setTimeout(() => setSavedStatus(false), 2000);
  };

  const handleToggleFinished = () => {
    onUpdateReview(dbKey, { comment, isFinished: !isFinished }, auditLabel);
  };

  // Pick the right HTML field based on which page we're on
  const contentHTML = page === 'SCH'
    ? item?.Scheduling_x0020_Instructions
    : item?.Clinical_x0020_Review_x0020_Notes;

  const enterEditMode = () => {
    try {
      const parsed = page === 'SCH' ? parseCard(contentHTML || '') : parseCRCard(contentHTML || '');
      // Pre-fill procedure name from baseName if parser missed it
      if (!parsed.procedureName) parsed.procedureName = group.baseName;
      setEditorState(parsed);
      savedMatrix.current = parsed.entityMatrix || [];
      setSyncNote('');
      setEditorError('');
      setEditMode(true);
    } catch (e) {
      console.error('Parser error:', e);
      setEditorError('Could not parse this card into structured fields. Try again or report.');
    }
  };

  const cancelEdit = () => {
    setEditMode(false);
    setEditorState(null);
    setEditorError('');
  };

  const saveEdit = async () => {
    if (!editorState) return false;
    try {
      const newHTML = page === 'SCH' ? buildCardHTML(editorState, entityLinks) : buildCRCardHTML(editorState, entityLinks);
      const fieldName = page === 'SCH' ? 'Scheduling_x0020_Instructions' : 'Clinical_x0020_Review_x0020_Notes';
      await onSaveProcedureContent(item.Procedure, fieldName, newHTML);

      // One shared Performs answer per entity: entities whose YES / NO / OOS
      // changed in this edit get the same answer on the sibling card (SCH <->
      // CR). Notes stay with their own card; untouched entities are left alone.
      const changes = editorState.outOfScope ? new Map() : changedPerforms(savedMatrix.current, editorState.entityMatrix || []);
      const siblingForSync = page === 'SCH' ? group.crItem : group.schItem;
      if (changes.size && siblingForSync) {
        const sibIsSch = page !== 'SCH';
        const sibHTML = sibIsSch
          ? (siblingForSync.Scheduling_x0020_Instructions || '')
          : (siblingForSync.Clinical_x0020_Review_x0020_Notes || siblingForSync.Scheduling_x0020_Instructions || '');
        const sibParsed = sibIsSch ? parseCard(sibHTML) : parseCRCard(sibHTML);
        const { matrix, updated } = applyPerforms(sibParsed.entityMatrix || [], changes);
        if (updated.length) {
          const sibData = { ...sibParsed, procedureName: sibParsed.procedureName || group.baseName, entityMatrix: matrix };
          await onSaveProcedureContent(
            siblingForSync.Procedure,
            sibIsSch ? 'Scheduling_x0020_Instructions' : 'Clinical_x0020_Review_x0020_Notes',
            sibIsSch ? buildCardHTML(sibData, entityLinks) : buildCRCardHTML(sibData, entityLinks),
          );
          setSyncNote(`Also updated on the ${sibIsSch ? 'Scheduling' : 'Clinical Review'} card: ${updated.join(', ')}. That card needs approving again before it is published.`);
        }
      }
      savedMatrix.current = editorState.entityMatrix || [];

      // Auto-couple OOS state to the sibling card. When OOS is checked on either
      // SCH or CR, the other side should also display as OOS so the procedure
      // shows the same status across both pages. We only propagate
      // outOfScope=true (we never auto-uncheck the sibling) to avoid silently
      // wiping the sibling's content.
      if (editorState.outOfScope) {
        const siblingPage = page === 'SCH' ? 'CR' : 'SCH';
        const siblingItem = page === 'SCH' ? group.crItem : group.schItem;
        if (siblingItem) {
          const siblingHTML = siblingPage === 'SCH'
            ? (siblingItem.Scheduling_x0020_Instructions || '')
            : (siblingItem.Clinical_x0020_Review_x0020_Notes || '');
          const siblingParsed = siblingPage === 'SCH'
            ? parseCard(siblingHTML)
            : parseCRCard(siblingHTML);
          const siblingData = {
            ...siblingParsed,
            procedureName: siblingParsed.procedureName || group.baseName,
            outOfScope: true,
            outOfScopeReason: editorState.outOfScopeReason || ''
          };
          const siblingNewHTML = siblingPage === 'SCH'
            ? buildCardHTML(siblingData, entityLinks)
            : buildCRCardHTML(siblingData, entityLinks);
          const siblingField = siblingPage === 'SCH'
            ? 'Scheduling_x0020_Instructions'
            : 'Clinical_x0020_Review_x0020_Notes';
          await onSaveProcedureContent(siblingItem.Procedure, siblingField, siblingNewHTML);
        }

        // Auto-finish review state when OOS is set. OOS procs need no review
        // attention so we mark BOTH SCH and CR review docs as finished.
        // updateReviewInDB writes with { merge: true }, so passing only
        // { isFinished: true } leaves existing comments intact. Like the
        // OOS-to-sibling propagation above, we never auto-unfinish —
        // unchecking OOS leaves isFinished alone.
        const baseId = group.baseName.replace(/\//g, '-');
        await onUpdateReview(`${baseId}_SCH`, { isFinished: true }, `${group.baseName}_SCH`);
        await onUpdateReview(`${baseId}_CR`,  { isFinished: true }, `${group.baseName}_CR`);
        // isFinished is derived from reviewData (see top of component); the
        // onUpdateReview writes above propagate back via onSnapshot, so the
        // finished state updates on its own — no local setter needed.
      }

      setEditorSaved(true);
      setTimeout(() => setEditorSaved(false), 2500);
      // Stay in edit mode so user can keep tweaking
      return true;
    } catch (e) {
      console.error(e);
      setEditorError('Save failed: ' + (e.message || 'unknown error'));
      return false;
    }
  };

  const saveAndClose = async () => {
    const ok = await saveEdit();
    if (ok) {
      setEditMode(false);
      setEditorState(null);
      setEditorError('');
    }
  };

  const handleDeleteProcedure = async () => {
    const both = !!(group.schItem && group.crItem);
    const msg = both
      ? `Delete the entire "${group.baseName}" procedure?\n\nThis removes BOTH the Scheduling and Clinical Review entries from the database. Cannot be undone.`
      : `Delete "${group.baseName}_${page}" from the database?\n\nCannot be undone.`;
    if (!window.confirm(msg)) return;
    try {
      await onDeleteProcedure(group.baseName, both);
    } catch (e) {
      console.error(e);
      alert('Delete failed: ' + (e.message || 'unknown error'));
    }
  };

  return (
    <div className={`procedure-card ${isFinished ? 'finished' : ''}`}>
      <div className="procedure-header">
        <h2 className="procedure-title">{group.baseName}</h2>
        <div className="procedure-tags">
          <span className="tag">Entity {group.Entity0Id}</span>
          <span className="tag">{MODALITY_MAP[group.ModalityId] || `Modality ${group.ModalityId}`}</span>
          {!editMode && onApprove && (
            <PublishBadges
              page={page}
              hash={contentHash}
              state={publishState}
              onApprove={(who, hash) => onApprove(item.Procedure, who, hash)}
            />
          )}
          {canEdit && (
            <button
              type="button"
              className="btn"
              onClick={editMode ? cancelEdit : enterEditMode}
              style={{
                padding: '0.25rem 0.75rem',
                background: editMode ? 'rgba(248,113,113,0.18)' : 'rgba(96,165,250,0.18)',
                border: `1px solid ${editMode ? 'rgba(248,113,113,0.4)' : 'rgba(96,165,250,0.4)'}`,
                color: editMode ? '#fca5a5' : '#93c5fd',
                fontSize: '0.8rem',
                fontWeight: 600,
                borderRadius: '999px',
                cursor: 'pointer'
              }}
            >
              {editMode ? '✕ Cancel' : '✏ Edit'}
            </button>
          )}
          {!editMode && (
            <button
              type="button"
              className="btn"
              onClick={handleDeleteProcedure}
              title={`Delete this procedure from the database`}
              style={{
                padding: '0.25rem 0.75rem',
                background: 'rgba(248,113,113,0.12)',
                border: '1px solid rgba(248,113,113,0.35)',
                color: '#fca5a5',
                fontSize: '0.8rem',
                fontWeight: 600,
                borderRadius: '999px',
                cursor: 'pointer'
              }}
            >
              🗑 Delete
            </button>
          )}
          {!editMode && onViewHistory && (
            <button
              type="button"
              className="btn"
              onClick={() => onViewHistory(group.baseName)}
              title="View this procedure's change history"
              style={{
                padding: '0.25rem 0.75rem',
                background: 'rgba(168,85,247,0.12)',
                border: '1px solid rgba(168,85,247,0.35)',
                color: '#d8b4fe',
                fontSize: '0.8rem',
                fontWeight: 600,
                borderRadius: '999px',
                cursor: 'pointer'
              }}
            >
              🕓 History
            </button>
          )}
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', marginLeft: 'auto', background: isFinished ? 'rgba(52, 211, 153, 0.2)' : 'rgba(255, 255, 255, 0.1)', padding: '0.25rem 0.75rem', borderRadius: '999px', fontSize: '0.875rem' }}>
            <input
              type="checkbox"
              checked={!!isFinished}
              onChange={handleToggleFinished}
              style={{ cursor: 'pointer' }}
            />
            {isFinished ? 'Finished' : 'Mark as Done'}
          </label>
        </div>
      </div>

      {editMode && editorState ? (
        <div>
          {editorError && (
            <div style={{ background: 'rgba(248,113,113,0.15)', border: '1px solid rgba(248,113,113,0.4)', color: '#fca5a5', padding: '0.5rem 0.75rem', borderRadius: '0.375rem', marginBottom: '1rem' }}>
              {editorError}
            </div>
          )}
          <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', margin: '0 0 0.75rem' }}>
            Changing an entity&rsquo;s YES / NO / OOS here also changes it on the {page === 'SCH' ? 'Clinical Review' : 'Scheduling'} card when you save. Notes stay on this card.
          </p>
          {syncNote && <p role="status" style={{ color: '#86efac', fontSize: '0.85rem', margin: '0 0 0.75rem' }}>{syncNote}</p>}
          <EditorPanel value={editorState} onChange={setEditorState} kind={page} tipSheetsBank={tipSheetsBank} />
          <details style={{ marginBottom: '1rem' }}>
            <summary style={{ cursor: 'pointer', color: 'var(--text-muted)', fontSize: '0.85rem', marginBottom: '0.5rem' }}>Live preview (click to expand)</summary>
            <div className="html-content legacy-content-wrapper" style={{ border: '1px solid rgba(255,255,255,0.1)', borderRadius: '0.5rem', padding: '1rem', background: '#fff' }}>
              <HtmlContent html={page === 'SCH' ? buildCardHTML(editorState, entityLinks) : buildCRCardHTML(editorState, entityLinks)} />
            </div>
          </details>
          <div className="button-group">
            <span className={`saved-status ${editorSaved ? 'visible' : ''}`}>✓ Saved to Database</span>
            <button type="button" className="btn" onClick={cancelEdit} style={{ background: 'rgba(255,255,255,0.08)', color: 'var(--text-muted)' }} title="Discard unsaved changes and close the editor">
              Discard &amp; Close
            </button>
            <button type="button" className="btn" onClick={saveEdit} style={{ background: 'rgba(96,165,250,0.18)', border: '1px solid rgba(96,165,250,0.4)', color: '#93c5fd' }} title="Save changes and keep editing">
              Save
            </button>
            <button type="button" className="btn btn-primary" onClick={saveAndClose} title="Save changes and close the editor">
              ✓ Done
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="html-content legacy-content-wrapper">
            <HtmlContent html={contentHTML} />
          </div>
          <div className="comment-section">
            <label className="comment-label">Reviewer Comments</label>
            <textarea
              placeholder="Add your comments here for changes, notes, etc..."
              value={comment}
              onChange={(e) => setComment(e.target.value)}
            />
            <div className="button-group">
              {hasUnsavedComment && (
                <span className="unsaved-status">● Unsaved changes</span>
              )}
              <span className={`saved-status ${savedStatus ? 'visible' : ''}`}>
                ✓ Saved to Database
              </span>
              <button
                className="btn btn-primary"
                onClick={handleSave}
                disabled={!hasUnsavedComment}
                title={hasUnsavedComment ? 'Save this comment to the database' : 'No changes to save'}
              >
                Save Comment
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
});

export default function App() {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedModality, setSelectedModality] = useState('All');
  const [activePage, setActivePage] = useState('SCH'); // 'SCH', 'CR', 'ENTITY_LINKS', 'OOS', or 'HISTORY'
  const [historyFilter, setHistoryFilter] = useState(''); // pre-seeds the History search when jumping from a card
  const [activeTab, setActiveTab] = useState('pending'); // 'pending' or 'finished'
  const [reviewsDB, setReviewsDB] = useState({});
  const [dbProcedures, setDbProcedures] = useState([]);
  const [entityLinks, setEntityLinks] = useState({}); // { THA: {sch, cr}, ... }
  const [oosProcedures, setOosProcedures] = useState({}); // { 'CT BIOPSIES': {name, modalityId}, ... }
  const [tipSheetsBank, setTipSheetsBank] = useState([]); // [{ id, displayName, category, filename, url }]
  const [publishState, setPublishState] = useState({}); // procedure doc id → { publishedHash, approvedHash, approvedBy, approvedAt }
  const [botPublishState, setBotPublishState] = useState({}); // bot RowKey → { publishedHash }
  const [cardHashes, setCardHashes] = useState({}); // procedure doc id → cardHash of the stored card
  const [isUploading, setIsUploading] = useState(false);
  const [showNewModal, setShowNewModal] = useState(false);
  const [isLoading, setIsLoading] = useState(true); // true until the first server-backed procedures snapshot lands
  const [isOffline, setIsOffline] = useState(false); // last procedures snapshot was an empty cache read
  const [connectionError, setConnectionError] = useState('');

  // Sync with Firestore
  useEffect(() => {
    const unsubReviews = onSnapshot(collection(db, "reviews"), (snapshot) => {
      const dataStore = {};
      snapshot.forEach(doc => {
        dataStore[doc.id] = doc.data();
      });
      setReviewsDB(dataStore);
    }, (error) => {
      console.error("Error reading reviews from Firebase:", error);
      setConnectionError(CONNECTION_ERROR_MSG);
    });

    // includeMetadataChanges: the offline -> online transition on an EMPTY
    // collection is a metadata-only event (fromCache true -> false, no doc
    // changes) that Firestore suppresses by default — without it the
    // "waiting for connection" state below could never clear.
    const unsubProcedures = onSnapshot(collection(db, "procedures"), { includeMetadataChanges: true }, (snapshot) => {
      const loaded = [];
      snapshot.forEach(doc => {
        loaded.push(doc.data());
      });
      setDbProcedures(loaded);
      // With no network Firestore still raises an EMPTY snapshot from cache
      // (~10s after load, via the success callback — no error). That means
      // "offline", not "the database is empty": stay in the loading state
      // until a server-backed snapshot arrives.
      const offlineEmpty = snapshot.empty && snapshot.metadata.fromCache;
      setIsOffline(offlineEmpty);
      if (!offlineEmpty) setIsLoading(false);
      // Deliberately NOT clearing connectionError here: an errored listener is
      // torn down for good, so this callback could only ever be hiding an
      // error raised by a *different* listener (e.g. reviews).
    }, (error) => {
      console.error("Error reading procedures from Firebase:", error);
      setIsLoading(false);
      setConnectionError(CONNECTION_ERROR_MSG);
    });

    // Subscribe to entityLinks — keyed by entity code, fields { sch, cr }.
    // Used by cardBuilder to wrap entity abbreviations in <a> tags.
    const unsubEntityLinks = onSnapshot(collection(db, "entityLinks"), (snapshot) => {
      const map = {};
      snapshot.forEach(d => { map[d.id] = d.data(); });
      setEntityLinks(map);
    }, (error) => {
      console.error("Error reading entityLinks from Firebase:", error);
    });

    // Subscribe to oosProcedures — keyed by procedure name, fields { name, modalityId }.
    // Folded into a single OUT_OF_SCOPE_PROCEDURES_SCH SharePoint row on export.
    const unsubOos = onSnapshot(collection(db, "oosProcedures"), (snapshot) => {
      const map = {};
      snapshot.forEach(d => { map[d.id] = d.data(); });
      setOosProcedures(map);
    }, (error) => {
      console.error("Error reading oosProcedures from Firebase:", error);
    });

    // Subscribe to tipSheets — shared bank of CR tip-sheet titles + URLs that
    // schedulers pick from when adding a Pertinent Tip Sheet to a CR card.
    const unsubTips = onSnapshot(collection(db, "tipSheets"), (snapshot) => {
      const list = [];
      snapshot.forEach(d => { list.push({ id: d.id, ...d.data() }); });
      list.sort((a, b) => (a.displayName || '').localeCompare(b.displayName || ''));
      setTipSheetsBank(list);
    }, (error) => {
      console.error("Error reading tipSheets from Firebase:", error);
    });

    // Per-card publish state ("Export changes"): publishedHash is set by
    // scripts/verifyPublished.mjs from a fresh list export, approvals here.
    const unsubPublish = onSnapshot(collection(db, "publishState"), (snapshot) => {
      const map = {};
      snapshot.forEach(d => { map[d.id] = d.data(); });
      setPublishState(map);
    }, (error) => {
      console.error("Error reading publishState from Firebase:", error);
    });
    const unsubBotPublish = onSnapshot(collection(db, "botPublishState"), (snapshot) => {
      const map = {};
      snapshot.forEach(d => { map[d.id] = d.data(); });
      setBotPublishState(map);
    }, (error) => {
      console.error("Error reading botPublishState from Firebase:", error);
    });

    return () => {
      unsubPublish();
      unsubBotPublish();
      unsubReviews();
      unsubProcedures();
      unsubEntityLinks();
      unsubOos();
      unsubTips();
    };
  }, []);

  // Content hash of every stored card (SharePoint-canonical HTML, SHA-256).
  // Recomputed when a snapshot changes; a stale run is discarded.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const next = {};
      for (const p of dbProcedures) {
        if (!p?.Procedure || !/_(SCH|CR)$/.test(p.Procedure)) continue;
        next[toDocId(p.Procedure)] = await cardHash(portalCardHtml(p));
      }
      if (!cancelled) setCardHashes(next);
    })().catch((e) => console.error('Card hashing failed:', e));
    return () => { cancelled = true; };
  }, [dbProcedures]);

  const handleFileUpload = async (event) => {
    const file = event.target.files[0];
    if (!file) return;

    setIsUploading(true);
    try {
      const text = await file.text();
      let jsonData;
      try {
        jsonData = JSON.parse(text);
      } catch (parseErr) {
        alert(`"${file.name}" is not valid JSON:\n${parseErr.message}`);
        return;
      }
      if (!Array.isArray(jsonData)) {
        alert("JSON file must contain an array of procedures");
        return;
      }
      const nonObjects = jsonData.filter(i => i === null || typeof i !== 'object' || Array.isArray(i)).length;
      if (nonObjects > 0) {
        alert(`Upload cancelled — ${nonObjects} entr${nonObjects === 1 ? 'y is' : 'ies are'} not a procedure object (null, a number, text or a nested array). Fix the file and try again.`);
        return;
      }
      const withName = jsonData.filter(i => i?.Procedure);
      if (withName.length === 0) {
        alert('No items with a "Procedure" field were found in this file — nothing to upload.');
        return;
      }
      // Every page keys a procedure by `${baseName}_${SCH|CR}`, so a name
      // without that suffix would be written under one id and read under
      // another (orphaned review, undeletable card). Reject the file rather
      // than seed a doc nothing can reach. Same for ids Firestore refuses.
      const invalid = withName.filter(i =>
        typeof i.Procedure !== 'string' ||
        !/_(SCH|CR)$/.test(i.Procedure) ||
        !isValidDocId(toDocId(i.Procedure)));
      if (invalid.length > 0) {
        const sample = invalid.slice(0, 5).map(i => `  • ${JSON.stringify(i.Procedure)}`).join('\n');
        const more = invalid.length > 5 ? `\n  …and ${invalid.length - 5} more` : '';
        alert(`Upload cancelled — ${invalid.length} item${invalid.length === 1 ? ' has' : 's have'} an invalid "Procedure" name. Each must be text ending in _SCH or _CR (and not ".", ".." or __name__):\n${sample}${more}`);
        return;
      }
      const validCount = withName.length;

      // Snapshot the reviewer comments this upload is about to wipe — the
      // procedure HTML can be re-uploaded from the JSON file, but the comments
      // exist nowhere else, so the bulk audit record preserves them.
      const clearedComments = [];
      for (const item of jsonData) {
        if (!item?.Procedure) continue;
        const cleanId = item.Procedure.replace(/\//g, '-');
        const prev = reviewsDB[cleanId];
        if (prev?.comment) clearedComments.push({ procedure: item.Procedure, comment: prev.comment });
      }

      // Uploading resets review status and clears comments — make sure the
      // user knows before anything is written.
      const warnComments = clearedComments.length > 0
        ? `\n⚠ ${clearedComments.length} existing reviewer comment${clearedComments.length === 1 ? '' : 's'} will be cleared (a copy is kept in History).`
        : '';
      const proceed = window.confirm(
        `Upload ${validCount} procedure${validCount === 1 ? '' : 's'} from "${file.name}"?\n\n` +
        `Matching procedures will be overwritten and their review status reset to Pending.${warnComments}`
      );
      if (!proceed) return;

      // Chunk uploads to avoid 500 op limit on Firestore batched writes
      const chunkSize = 200; // Lower chunk size to account for review clears (2 ops per item)
      let count = 0;
      try {
        // Only the pre-validated items — every one of these has a string
        // Procedure with a _SCH/_CR suffix that maps to a legal doc id.
        for (let i = 0; i < withName.length; i += chunkSize) {
          const chunk = withName.slice(i, i + chunkSize);
          const batch = writeBatch(db);

          chunk.forEach(item => {
            const cleanId = toDocId(item.Procedure);
            const docRef = doc(db, 'procedures', cleanId);
            batch.set(docRef, item, { merge: true });

            // Clear the reviewer comment/notes for this procedure
            const reviewRef = doc(db, 'reviews', cleanId);
            batch.set(reviewRef, { comment: '', isFinished: false }, { merge: true });
          });

          await batch.commit();
          count += chunk.length;
        }
      } finally {
        // Earlier chunks commit even if a later one throws — record whatever
        // actually landed so a partial upload doesn't vanish from History.
        if (count > 0) {
          await logBulk('procedures', `Batch JSON upload (${count} procedures)`, {
            proceduresUploaded: count,
            reviewsCleared: count,
            clearedComments,
          });
        }
      }
      alert(`Successfully uploaded ${count} procedures! Reviewer notes have been cleared for uploaded items.`);
    } catch (e) {
      console.error(e);
      alert(`Upload failed: ${e.message || 'unknown error'}\nSome items may already have been written — check the History tab.`);
    } finally {
      setIsUploading(false);
      event.target.value = null; // reset input so the same file can be picked again
    }
  };

  const updateReviewInDB = async (procedureKey, updateData, label) => {
    try {
      // reviewsDB mirrors the reviews collection live via onSnapshot, so pass
      // it as the audit `before` — skipping auditedSet's pre-read keeps this
      // hot path (checkbox toggles, comment saves) at one write round-trip and
      // lets Firestore's latency compensation flip the UI instantly.
      await auditedSet('reviews', procedureKey, updateData, {
        label: label || procedureKey,
        before: reviewsDB[procedureKey] ?? null,
      });
    } catch (error) {
      console.error("Error updating database:", error);
      alert("Error saving to database! Check your Firebase rules.");
    }
  };

  // Persist edited content (HTML for either Scheduling_x0020_Instructions or
  // Clinical_x0020_Review_x0020_Notes) back to the procedures collection.
  const saveProcedureContent = useCallback(async (procedureName, fieldName, newHTML) => {
    const cleanId = procedureName.replace(/\//g, '-');
    await auditedSet('procedures', cleanId, { [fieldName]: newHTML }, { label: procedureName });
  }, []);

  // Approve a card for publish: ties the approver's name to the card's current
  // content hash. Name-only (the live portal has no sign-in).
  const approveForPublish = useCallback(async (procedureName, approvedBy, hash) => {
    const id = toDocId(procedureName);
    await auditedSet('publishState', id, {
      procedure: procedureName,
      approvedHash: hash,
      approvedBy,
      approvedAt: new Date().toISOString(),
    }, { label: `${procedureName} (approve for publish)`, before: publishState[id] ?? null });
  }, [publishState]);

  // Build default v12 SCH/CR HTML for a brand-new procedure and write to Firestore.
  const createNewProcedure = useCallback(async ({ baseName, modalityId, makeSCH, makeCR }) => {
    const modalityShort = MODALITY_SHORT[modalityId] || 'CT';
    const defaultEntityMatrix = DEFAULT_ENTITIES.map(e => ({ entity: e, performs: 'YES', notes: '' }));

    const writes = [];

    if (makeSCH) {
      const schData = {
        outOfScope: false,
        outOfScopeReason: '',
        procedureName: baseName,
        modality: modalityShort,
        modalityDescription: '',
        headerImage: '',
        orderOptions: [],
        sharedEntityNotes: [],
        entityMatrix: defaultEntityMatrix,
        stat: [...STANDARD_STAT_BULLETS],
        asap: [...STANDARD_ASAP_BULLETS],
        specialNeeds: [...STANDARD_SPECIAL_NEEDS_BULLETS],
        covid: [...STANDARD_COVID_BULLETS]
      };
      const schHtml = buildCardHTML(schData, entityLinks);
      const schProc = `${baseName}_SCH`;
      const schId = schProc.replace(/\//g, '-');
      writes.push({
        id: schId,
        proc: schProc,
        data: {
          Entity0Id: 24,
          ModalityId: modalityId,
          Procedure: schProc,
          Scheduling_x0020_Instructions: schHtml,
          Clinical_x0020_Review_x0020_Notes: ''
        }
      });
    }

    if (makeCR) {
      const crData = {
        outOfScope: false,
        outOfScopeReason: '',
        procedureName: baseName,
        modality: modalityShort,
        modalityDescription: '',
        headerImage: '',
        description: '',
        epicOrderables: [],
        tipSheets: [],
        standardCRNotes: '',
        entityMatrix: defaultEntityMatrix
      };
      const crHtml = buildCRCardHTML(crData, entityLinks);
      const crProc = `${baseName}_CR`;
      const crId = crProc.replace(/\//g, '-');
      writes.push({
        id: crId,
        proc: crProc,
        data: {
          Entity0Id: 24,
          ModalityId: modalityId,
          Procedure: crProc,
          Scheduling_x0020_Instructions: '',
          Clinical_x0020_Review_x0020_Notes: crHtml
        }
      });
    }

    const batch = writeBatch(db);
    for (const w of writes) {
      batch.set(doc(db, 'procedures', w.id), w.data, { merge: true });
      batch.set(doc(db, 'reviews', w.id), { comment: '', isFinished: false }, { merge: true });
    }
    await batch.commit();
    // The merge:true set above can land on an existing doc (e.g. a name that
    // sanitizes to the same id, or a stale duplicate check) — log that as the
    // update it really is, with the in-memory doc as `before`, instead of
    // asserting a brand-new create. Logs run in parallel; logEvent never throws.
    await Promise.all(writes.map((w) => {
      const existing = dbProcedures.find(p => p.Procedure?.replace(/\//g, '-') === w.id);
      const before = existing
        ? Object.fromEntries(Object.keys(w.data).filter(k => k in existing).map(k => [k, existing[k]]))
        : null;
      return logEvent({
        coll: 'procedures', docId: w.id, label: w.proc,
        action: existing ? 'update' : 'create',
        before, after: w.data,
      });
    }));
  }, [entityLinks, dbProcedures]);

  // Delete a procedure (and optionally its sibling on the other page) from
  // both procedures and reviews collections.
  // Attempts every target, then rethrows a combined error so the card's
  // "Delete failed" alert actually fires. If a procedure delete is rejected
  // its review doc is left alone — wiping the comment/Done flag of a card
  // that still exists would be worse than leaving both in place.
  const deleteProcedure = useCallback(async (baseName, deleteBoth) => {
    const targets = deleteBoth ? [`${baseName}_SCH`, `${baseName}_CR`] : [`${baseName}_${activePage}`];
    const failures = [];
    for (const proc of targets) {
      const cleanId = proc.replace(/\//g, '-');
      try {
        await auditedDelete('procedures', cleanId, { label: proc });
      } catch (e) {
        console.warn(`procedures/${cleanId} delete:`, e.message);
        failures.push(`${proc}: ${e.message || 'delete rejected'}`);
        continue;
      }
      try {
        await auditedDelete('reviews', cleanId, { label: proc });
      } catch (e) {
        console.warn(`reviews/${cleanId} delete:`, e.message);
        failures.push(`${proc} (review): ${e.message || 'delete rejected'}`);
      }
    }
    if (failures.length > 0) {
      throw new Error(failures.join('\n'));
    }
  }, [activePage]);

  // Jump to the History tab pre-filtered to one procedure (used by the per-card
  // 🕓 History shortcut).
  const viewHistoryFor = useCallback((label) => {
    setHistoryFilter(label);
    setActivePage('HISTORY');
  }, []);

  const { groupedData, availableModalities, pageTotal } = useMemo(() => {
    const groups = {};
    const mods = new Set();

    dbProcedures.forEach(item => {
      if (!item || !item.Procedure) return;
      if (item.ModalityId !== undefined && item.ModalityId !== null) {
        mods.add(item.ModalityId);
      }

      const isCR = item.Procedure.endsWith('_CR');
      const baseName = item.Procedure.replace(/_CR$|_SCH$/, '');

      if (!groups[baseName]) {
        groups[baseName] = {
          baseName,
          schItem: null,
          crItem: null,
          Entity0Id: item.Entity0Id,
          ModalityId: item.ModalityId
        };
      }

      if (isCR) {
        groups[baseName].crItem = item;
      } else {
        groups[baseName].schItem = item;
      }
    });

    // How many groups have a card for this page at all — before the search /
    // modality filters — so the empty state can tell "nothing on this page"
    // apart from "nothing matches your filter".
    let pageTotal = 0;

    const filtered = Object.values(groups).filter(group => {
      // Only show procedures that have content for the active page
      const item = activePage === 'SCH' ? group.schItem : group.crItem;
      if (!item) return false;
      pageTotal++;

      const term = searchTerm.toLowerCase();
      const inBaseName = group.baseName.toLowerCase().includes(term);
      const fieldHTML = activePage === 'SCH'
        ? item.Scheduling_x0020_Instructions
        : item.Clinical_x0020_Review_x0020_Notes;
      // Strip the hidden OOS data island first — otherwise OOS cards match
      // searches for text that is nowhere visible on the card.
      const inContent = fieldHTML ? stripOOSPreserved(fieldHTML).toLowerCase().includes(term) : false;
      const matchesSearch = inBaseName || inContent;

      const matchesModality = selectedModality === 'All' || group.ModalityId?.toString() === selectedModality;

      return matchesSearch && matchesModality;
    });

    return {
      groupedData: filtered,
      availableModalities: Array.from(mods).sort(),
      pageTotal
    };
  }, [searchTerm, selectedModality, activePage, dbProcedures]);

  const displayedData = useMemo(() => {
    return groupedData.filter(group => {
      const dbKey = `${group.baseName}_${activePage}`.replace(/\//g, '-');
      const isFinished = !!(reviewsDB[dbKey]?.isFinished);
      return activeTab === 'finished' ? isFinished : !isFinished;
    });
  }, [groupedData, reviewsDB, activeTab, activePage]);

  const exportCommentsToCSV = () => {
    let csvContent = "Procedure,Page,Finished,Comment\n";

    groupedData.forEach(group => {
      const dbKey = `${group.baseName}_${activePage}`.replace(/\//g, '-');
      const reviewData = reviewsDB[dbKey] || {};
      const comment = reviewData.comment || '';
      const isFinished = reviewData.isFinished || false;
      const pageLabel = activePage === 'SCH' ? 'Scheduling' : 'Clinical Review';

      const escapedComment = comment.replace(/"/g, '""');
      csvContent += `"${group.baseName}","${pageLabel}","${isFinished ? 'Yes' : 'No'}","${escapedComment}"\n`;
    });

    if (groupedData.length === 0) {
      alert("No procedures to export!");
      return;
    }

    // BOM so Excel opens the file as UTF-8 instead of mangling accents/symbols
    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", "scheduling-review-data.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };


  // Export every card + the OOS list as rows for the THR Scheduling Knowledge list
  // (the store the THR Connect bot reads). Upload the file to the Power Automate
  // flow "Load THR Scheduling Knowledge (upload JSON)". Rules / reference terms /
  // sites in that list are untouched by this export.
  // changedOnly: keep only rows whose content hash differs from the one recorded
  // for that RowKey (botPublishState, set by scripts/verifyBotPublished.mjs).
  const exportForBot = async (changedOnly = false) => {
    if (dbProcedures.length === 0) {
      alert("No procedures in the database yet. Upload a JSON Batch first.");
      return;
    }
    const built = buildBotPayload({ dbProcedures, oosProcedures });
    const { stats } = built;
    let payload = built.payload;
    let unchangedNote = '';
    if (changedOnly) {
      const changed = await changedBotPayload({ rows: built.rows, payload, botPublishState });
      payload = changed.payload;
      unchangedNote = `\n${changed.unchanged} unchanged row${changed.unchanged === 1 ? '' : 's'} left out.`;
    }
    if (payload.length === 0) {
      alert(changedOnly ? `No bot rows changed since the last verified load.${unchangedNote}` : 'Nothing to export for the bot.');
      return;
    }
    downloadJson(payload, `Bot_Rows_${changedOnly ? 'changes_' : ''}${stats.exportDate}.json`);
    const skipped = stats.skipped.length ? `\n\nSkipped ${stats.skipped.length}:\n${stats.skipped.slice(0, 8).join('\n')}${stats.skipped.length > 8 ? '\n…' : ''}` : '';
    const listed = (label, items) => (items?.length ? `\n\n${label} ${items.length}:\n${items.slice(0, 8).join('\n')}${items.length > 8 ? '\n…' : ''}` : '');
    const extra = listed('Kept as separate rows (different cards that share a mapped name):', stats.separated) + listed('Combined (same name twice):', stats.merges);
    const head = changedOnly
      ? `Bot export (changes only) ready: ${payload.length} row${payload.length === 1 ? '' : 's'}.${unchangedNote}`
      : `Bot export ready: ${stats.exams} exams, ${stats.outOfScope} out-of-scope rows (${stats.needsReview} marked Needs review).`;
    alert(`${head}\n\nUpload the file to the flow "Load THR Scheduling Knowledge (upload JSON)", then record what landed with scripts/verifyBotPublished.mjs.${extra}${skipped}`);
  };

  const downloadPrettyJson = (obj, fileName) => {
    const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const exportPageOrWarn = () => {
    if (activePage !== 'SCH' && activePage !== 'CR') {
      alert('Open the Scheduling or Clinical Review tab first — the export is for the cards on that tab.');
      return null;
    }
    if (dbProcedures.length === 0) {
      alert("No procedures in the database yet. Upload a JSON Batch first.");
      return null;
    }
    return activePage;
  };

  // "Export changes": only cards that are approved AND changed since publish,
  // stored HTML in SharePoint-canonical form plus ContentHash (flow v2 writes it
  // to a hidden list column). Published state is recorded afterwards by
  // scripts/verifyPublished.mjs from a fresh list export — not by this button.
  const exportChangesJSON = () => {
    const page = exportPageOrWarn();
    if (!page) return;
    const { rows, manifest } = buildChangesExport({ procedures: dbProcedures, page, hashes: cardHashes, publishState });
    // Stored HTML is sent as approved; flag cards whose entity links are out of
    // date so they can be regenerated (and re-approved) if that matters.
    if (Object.keys(entityLinks).length > 0) {
      manifest.staleLinks = rows
        .filter((r) => {
          const c = compareRebuild(dbProcedures.find((p) => p.Procedure === r.Procedure), entityLinks);
          return c.linksChanged && !c.textChanged;
        })
        .map((r) => r.Procedure);
    }
    const stamp = new Date().toISOString().slice(0, 10);
    const fileName = `Update_${page}_changes_${stamp}.json`;
    if (rows.length === 0) {
      alert(`Nothing to publish on ${page === 'SCH' ? 'Scheduling' : 'Clinical Review'}: no card is both approved and changed.\n\n${formatManifest(manifest)}`);
      return;
    }
    downloadPrettyJson(rows, fileName);
    alert(`${formatManifest(manifest, fileName)}\n\nUpload the file to the flow, then run scripts/verifyPublished.mjs on a fresh list export to record what was published.`);
  };

  // "Export all (full)" — every card on the page. For emergencies and the one
  // controlled canonical republish: the flow rewrites every row it gets.
  // Sends the stored HTML (a rebuild loses text on some cards) unless a rebuild
  // only refreshes entity links. The Clinical_x0020_Review_x0020_Notes column is
  // a legacy field that must always be empty in the upload payload, otherwise
  // the flow ignores the CR HTML stored there and silently writes blanks.
  const exportPowerAutomateJSON = async () => {
    const page = exportPageOrWarn();
    if (!page) return;
    const suffix = `_${page}`;
    const cards = dbProcedures.filter(p => p.Procedure && p.Procedure.endsWith(suffix));
    if (cards.length === 0) {
      alert(`No ${page} procedures found in the database to export.`);
      return;
    }
    if (!window.confirm(`Export ALL ${cards.length} ${page} cards?\n\nThe flow will rewrite every one of them in SharePoint. Use "Export changes" for normal publishing.`)) return;
    let rebuilt = 0;
    const items = [];
    for (const p of cards) {
      let html;
      try {
        const out = fullExportHtml(p, entityLinks);
        html = out.html;
        if (out.source === 'rebuilt') rebuilt++;
      } catch (err) {
        console.warn(`Export: could not check ${p.Procedure}, using stored HTML`, err);
        html = portalCardHtml(p);
      }
      items.push({
        Entity0Id: p.Entity0Id ?? 24,
        ModalityId: p.ModalityId,
        Procedure: p.Procedure,
        Scheduling_x0020_Instructions: html,
        Clinical_x0020_Review_x0020_Notes: '',
        ContentHash: await cardHash(html),
      });
    }
    const stamp = new Date().toISOString().slice(0, 10);
    downloadPrettyJson(items, `Update_${page}_${stamp}.json`);
    if (rebuilt > 0) console.info(`Full export: ${rebuilt} card(s) rebuilt to refresh entity links.`);
  };

  // Counts for the publish summary line under the Pending / Finished tabs.
  const publishSummary = useMemo(() => {
    const out = { changed: 0, ready: 0, approvalVoid: 0 };
    for (const p of dbProcedures) {
      if (!p?.Procedure?.endsWith(`_${activePage}`)) continue;
      const id = toDocId(p.Procedure);
      const st = cardPublishStatus(cardHashes[id], publishState[id]);
      if (st.changed) out.changed++;
      if (st.ready) out.ready++;
      if (st.approvalVoid) out.approvalVoid++;
    }
    return out;
  }, [dbProcedures, activePage, cardHashes, publishState]);

  return (
    <div className="app-container">
      <NewProcedureModal
        isOpen={showNewModal}
        onClose={() => setShowNewModal(false)}
        onCreate={createNewProcedure}
        existingProcedures={dbProcedures}
      />
      <div className="header">
        <h1>Scheduling Review Portal</h1>
        <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <label
            style={{
              padding: '0.5rem 1rem',
              background: 'rgba(255, 255, 255, 0.1)',
              borderRadius: '0.5rem',
              cursor: isUploading ? 'not-allowed' : 'pointer',
              opacity: isUploading ? 0.6 : 1,
              border: '1px solid rgba(255, 255, 255, 0.1)',
              fontWeight: 600,
              fontSize: '0.9rem'
            }}
          >
            {isUploading ? 'Uploading to DB...' : '+ Upload JSON Batch'}
            <input
              type="file"
              accept=".json"
              onChange={handleFileUpload}
              style={{ display: 'none' }}
              disabled={isUploading}
            />
          </label>
          <button
            type="button"
            className="btn"
            onClick={() => setShowNewModal(true)}
            title="Create a brand-new procedure"
            style={{ background: 'rgba(34,197,94,0.18)', border: '1px solid rgba(34,197,94,0.4)', color: '#86efac', fontWeight: 600 }}
          >
            + New Procedure
          </button>
          {/* These export the Scheduling or Clinical Review cards of the tab you're on,
              so they only make sense on those two tabs. */}
          {(activePage === 'SCH' || activePage === 'CR') && (<>
            <button className="btn" onClick={exportCommentsToCSV} title="Export reviewer comments + finished status as CSV" style={{ background: 'rgba(255,255,255,0.08)', color: 'var(--text-primary)' }}>
              Comments CSV
            </button>
            <button className="btn btn-primary" onClick={exportChangesJSON} title="Download only the cards on this tab that are approved AND changed since the last publish (with ContentHash), for the Power Automate flow">
              ↓ Export changes
            </button>
            <button className="btn" onClick={exportPowerAutomateJSON} title="Emergency only: download EVERY card on this tab; the flow rewrites all of them" style={{ background: 'rgba(255,255,255,0.08)', color: 'var(--text-primary)' }}>
              Export all (full)
            </button>
          </>)}
          <button className="btn" onClick={() => exportForBot(false)} title="Download every card + the OOS list as rows for the THR Scheduling Knowledge list (what the THR Connect bot reads)" style={{ background: 'rgba(96,165,250,0.18)', border: '1px solid rgba(96,165,250,0.4)', color: '#bfdbfe', fontWeight: 600 }}>
            ↓ Export for bot
          </button>
          <button className="btn" onClick={() => exportForBot(true)} title="Bot rows that changed since the last verified load only (same row shape)" style={{ background: 'rgba(96,165,250,0.08)', border: '1px solid rgba(96,165,250,0.3)', color: '#bfdbfe' }}>
            Bot: changes only
          </button>
        </div>
      </div>

      <p className="live-data-note" role="note">
        <strong>These tools change the live guidance.</strong> Saving a card, ticking Done, or changing an
        out-of-scope entry updates what every supervisor sees right away. There is no undo here; check before saving.
      </p>

      {connectionError && (
        <div className="error-banner" role="alert">
          ⚠ {connectionError}
        </div>
      )}

      <div className="tabs" style={{ marginBottom: '1.5rem' }}>
        <TabButton
          active={activePage === 'SCH'}
          onClick={() => { setActivePage('SCH'); setActiveTab('pending'); }}
          style={{ fontWeight: 700, fontSize: '1rem' }}
        >
          Scheduling
        </TabButton>
        <TabButton
          active={activePage === 'CR'}
          onClick={() => { setActivePage('CR'); setActiveTab('pending'); }}
          style={{ fontWeight: 700, fontSize: '1rem' }}
        >
          Clinical Review
        </TabButton>
        <TabButton
          active={activePage === 'ENTITY_LINKS'}
          onClick={() => setActivePage('ENTITY_LINKS')}
          style={{ fontWeight: 700, fontSize: '1rem' }}
        >
          Entity Links
        </TabButton>
        <TabButton
          active={activePage === 'OOS'}
          onClick={() => setActivePage('OOS')}
          style={{ fontWeight: 700, fontSize: '1rem' }}
        >
          Out of Scope
        </TabButton>
        <TabButton
          active={activePage === 'HISTORY'}
          onClick={() => { setHistoryFilter(''); setActivePage('HISTORY'); }}
          style={{ fontWeight: 700, fontSize: '1rem' }}
        >
          History
        </TabButton>
      </div>

      {activePage === 'ENTITY_LINKS' && (
        <EntityLinksPage entityLinks={entityLinks} />
      )}
      {activePage === 'OOS' && (
        <OutOfScopePage oosProcedures={oosProcedures} />
      )}
      {activePage === 'HISTORY' && (
        <HistoryPage initialSearch={historyFilter} />
      )}
      {activePage !== 'ENTITY_LINKS' && activePage !== 'OOS' && activePage !== 'HISTORY' && (<>

      <div style={{ display: 'flex', gap: '1rem', marginBottom: '2rem', flexWrap: 'wrap' }}>
        <div style={{ position: 'relative', flex: 1, minWidth: '220px' }}>
          <input
            type="text"
            className="search-bar"
            placeholder="Filter procedures or instructions..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            style={{ marginBottom: 0, width: '100%', paddingRight: '2.75rem' }}
          />
          {searchTerm && (
            <button
              type="button"
              className="search-clear"
              onClick={() => setSearchTerm('')}
              title="Clear search"
              aria-label="Clear search"
            >
              ✕
            </button>
          )}
        </div>
        <select
          className="search-bar"
          value={selectedModality}
          onChange={(e) => setSelectedModality(e.target.value)}
          style={{ marginBottom: 0, width: 'auto', minWidth: '150px', cursor: 'pointer' }}
        >
          <option value="All">All Modalities</option>
          {availableModalities.map(modId => {
            const label = MODALITY_MAP[modId] || `Modality ${modId}`;
            return (
              <option key={modId} value={modId}>{label}</option>
            );
          })}
        </select>
      </div>

      <div className="tabs" style={{ marginBottom: '1.5rem' }}>
        <TabButton active={activeTab === 'pending'} onClick={() => setActiveTab('pending')}>
          Pending Reviews ({groupedData.filter(g => {
            const dbKey = `${g.baseName}_${activePage}`.replace(/\//g, '-');
            return !reviewsDB[dbKey]?.isFinished;
          }).length})
        </TabButton>
        <TabButton active={activeTab === 'finished'} onClick={() => setActiveTab('finished')}>
          Finished ({groupedData.filter(g => {
            const dbKey = `${g.baseName}_${activePage}`.replace(/\//g, '-');
            return reviewsDB[dbKey]?.isFinished;
          }).length})
        </TabButton>
      </div>

      <div style={{ marginTop: '-0.75rem', marginBottom: '1rem', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
        Publish: {publishSummary.changed} changed since publish · {publishSummary.ready} approved and ready for <strong>Export changes</strong>
        {publishSummary.approvalVoid > 0 && ` · ${publishSummary.approvalVoid} edited after approval`}
      </div>

      <div className="procedure-list">
        {displayedData.slice(0, 100).map((group, index) => {
          const dbKey = `${group.baseName}_${activePage}`.replace(/\//g, '-');
          return (
            <ProcedureCard
              key={`${group.baseName}-${activePage}-${index}`}
              group={group}
              page={activePage}
              reviewData={reviewsDB[dbKey]}
              onUpdateReview={updateReviewInDB}
              onSaveProcedureContent={saveProcedureContent}
              onDeleteProcedure={deleteProcedure}
              onViewHistory={viewHistoryFor}
              entityLinks={entityLinks}
              tipSheetsBank={tipSheetsBank}
              contentHash={cardHashes[dbKey]}
              publishState={publishState[dbKey]}
              onApprove={approveForPublish}
            />
          );
        })}
        {displayedData.length > 100 && (
          <div style={{ textAlign: 'center', margin: '2rem 0', color: 'var(--text-muted)' }}>
            Showing 100 of {displayedData.length} results. Please use the search bar to find more.
          </div>
        )}
        {isLoading && (
          <div className="list-status">
            <span className="spinner" aria-hidden="true" />
            {isOffline
              ? 'Waiting for the database connection… check your internet connection.'
              : 'Loading procedures from the database…'}
          </div>
        )}
        {/* When a listener has failed the red banner above already explains it —
            don't also claim the database is empty under it. */}
        {!isLoading && !connectionError && displayedData.length === 0 && (
          pageTotal === 0 ? (
            <div className="list-status">
              {dbProcedures.length === 0
                ? 'The database is empty.'
                : `No ${activePage === 'SCH' ? 'Scheduling' : 'Clinical Review'} procedures in the database yet.`}
              {' '}Use <strong>+ Upload JSON Batch</strong> or <strong>+ New Procedure</strong> above to add {dbProcedures.length === 0 ? 'procedures' : 'one'}.
            </div>
          ) : (searchTerm || selectedModality !== 'All') && groupedData.length > 0 ? (
            // The filter matched, the matches are just all on the other tab —
            // don't tell the user to clear a filter that is working.
            <div className="list-status">
              {groupedData.length === 1
                ? 'The 1 matching procedure is'
                : `All ${groupedData.length} matching procedures are`} on the {activeTab === 'pending' ? 'Finished' : 'Pending Reviews'} tab.
              <button
                type="button"
                className="btn"
                onClick={() => setActiveTab(activeTab === 'pending' ? 'finished' : 'pending')}
                style={{ marginLeft: '0.75rem', background: 'rgba(255,255,255,0.08)', color: 'var(--text-main)' }}
              >
                Go there
              </button>
            </div>
          ) : (searchTerm || selectedModality !== 'All') ? (
            <div className="list-status">
              No procedures match your search or modality filter.
              <button
                type="button"
                className="btn"
                onClick={() => { setSearchTerm(''); setSelectedModality('All'); }}
                style={{ marginLeft: '0.75rem', background: 'rgba(255,255,255,0.08)', color: 'var(--text-main)' }}
              >
                Clear filters
              </button>
            </div>
          ) : (
            <div className="list-status">
              {activeTab === 'pending'
                ? 'Nothing pending — every procedure on this page is finished. 🎉'
                : 'No finished procedures yet. Mark a card as Done and it will move here.'}
            </div>
          )
        )}
      </div>
      </>)}
    </div>
  );
}
