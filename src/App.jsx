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
  STANDARD_SPECIAL_NEEDS_BULLETS
} from './standardCallouts';
import { buildBotPayload, downloadJson } from './botExport';
import { applyPerforms, changedPerforms } from './performsSync';
import { cardHash, portalCardHtml } from './publish/canonical';
import { buildChangesExport, cardPublishStatus, formatManifest } from './publish/changes';
import PublishBadges from './publish/PublishBadges';
import { compareRebuild, fullExportHtml } from './publish/roundTrip';
import { changedBotPayload } from './publish/botHash';
import {
  approvalWho, deleteConfirmText, matchesPublishFilter, matrixMismatches, mismatchSummary,
  otherPage, pageName, plainError, PUBLISH_FILTERS, sameEditorState, saveConfirmText,
} from './reviewHelpers';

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
// A real dialog: labelled, Escape closes, Tab stays inside, focus goes back to
// the button that opened it, and it scrolls in short windows / at 200% zoom.
const NewProcedureModal = ({ isOpen, onClose, onCreate, existingProcedures }) => {
  const [name, setName] = useState('');
  const [modalityId, setModalityId] = useState(1);
  const [makeSCH, setMakeSCH] = useState(true);
  const [makeCR, setMakeCR] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const dialogRef = React.useRef(null);
  const uid = React.useId();
  const ids = { title: `${uid}-title`, name: `${uid}-name`, hint: `${uid}-hint`, modality: `${uid}-modality` };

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

  // Return focus to whatever opened the dialog when it closes.
  React.useEffect(() => {
    if (!isOpen) return;
    const opener = document.activeElement;
    return () => { if (opener && typeof opener.focus === 'function') opener.focus(); };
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

  // Keep Tab / Shift+Tab inside the dialog.
  const trapTab = (e) => {
    if (e.key !== 'Tab' || !dialogRef.current) return;
    const focusable = [...dialogRef.current.querySelectorAll('input, select, button, textarea, [tabindex]:not([tabindex="-1"])')]
      .filter((el) => !el.disabled);
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };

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
      setError(`Couldn't create the procedure. ${plainError(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const overlayStyle = {
    position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)',
    display: 'flex', alignItems: 'flex-start', justifyContent: 'center', zIndex: 100,
    overflowY: 'auto', padding: '1rem'
  };
  const modalStyle = {
    background: 'var(--card-bg, #0f172a)',
    border: '1px solid rgba(255,255,255,0.12)',
    borderRadius: '0.75rem', padding: '1.5rem',
    width: 'min(520px, 100%)', boxShadow: '0 20px 60px rgba(0,0,0,0.5)',
    maxHeight: 'calc(100dvh - 2rem)', overflowY: 'auto', margin: 'auto'
  };
  const labelStyle = { fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: '#60a5fa', fontWeight: 700, marginBottom: 6, display: 'block' };
  const inputStyle = {
    width: '100%', background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(148,163,184,0.6)',
    borderRadius: '0.375rem', padding: '0.5rem 0.75rem', color: 'var(--text-primary, #f1f5f9)',
    fontSize: '0.9rem', fontFamily: 'inherit'
  };

  return (
    <div style={overlayStyle} onClick={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div
        ref={dialogRef}
        style={modalStyle}
        role="dialog"
        aria-modal="true"
        aria-labelledby={ids.title}
        onKeyDown={trapTab}
      >
        <h2 id={ids.title} style={{ margin: 0, marginBottom: '1rem', fontSize: '1.25rem', color: 'var(--text-primary, #f1f5f9)' }}>New procedure</h2>

        <div style={{ marginBottom: '1rem' }}>
          <label htmlFor={ids.name} style={labelStyle}>Procedure Name</label>
          <input
            id={ids.name}
            style={inputStyle}
            placeholder="e.g. CT HEAD"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !busy) handleSubmit(); }}
            aria-describedby={ids.hint}
            autoFocus
          />
          <div id={ids.hint} style={{ fontSize: '0.8rem', color: 'var(--text-muted, #94a3b8)', marginTop: 4 }}>
            Use ALL CAPS. The portal adds _SCH and _CR to the name for you.
          </div>
        </div>

        <div style={{ marginBottom: '1rem' }}>
          <label htmlFor={ids.modality} style={labelStyle}>Modality</label>
          <select
            id={ids.modality}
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

        <fieldset style={{ marginBottom: '1rem', border: 0, padding: 0 }}>
          <legend style={labelStyle}>Create</legend>
          <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: '0.9rem', color: 'var(--text-primary, #f1f5f9)' }}>
              <input type="checkbox" checked={makeSCH} onChange={(e) => setMakeSCH(e.target.checked)} />
              Scheduling card
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: '0.9rem', color: 'var(--text-primary, #f1f5f9)' }}>
              <input type="checkbox" checked={makeCR} onChange={(e) => setMakeCR(e.target.checked)} />
              Clinical Review card
            </label>
          </div>
        </fieldset>

        {error && (
          <div role="alert" style={{ background: 'rgba(248,113,113,0.15)', border: '1px solid rgba(248,113,113,0.4)', color: '#fca5a5', padding: '0.5rem 0.75rem', borderRadius: '0.375rem', marginBottom: '1rem', fontSize: '0.85rem' }}>
            {error}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', flexWrap: 'wrap' }}>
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
const CONNECTION_ERROR_MSG = 'Lost the connection to the guidance database. Reload the page to reconnect. If it keeps happening, tell the portal owner.';
// Entity Links feed every card save (the builder takes its entity list and
// links from it). Saving before it has loaded, or after it failed, would strip
// every entity link from the card, so saves wait for it.
const LINKS_ERROR_MSG = 'Couldn\u2019t load the Entity Links list. Saving cards, copying YES / NO / OOS to the matching card, and Regenerate All Cards are turned off, because saving without that list would remove the entity links from the card. Reload the page. If it keeps happening, tell the portal owner.';
const LINKS_NOT_READY_MSG = 'The Entity Links list hasn\u2019t loaded yet, so this card can\u2019t be saved: saving now would remove its entity links. Wait a moment and try again, or reload the page.';
const PUBLISH_ERROR_MSG = 'Couldn\u2019t load which cards are approved and published. \u201cChanged since publish\u201d, approvals and Export changes may be wrong until you reload the page. If it keeps happening, tell the portal owner.';

// The reason an out-of-scope banner shows: a blank reason shows the card
// builder's default text, so blank and the default count as the same reason.
const DEFAULT_OOS_REASON = 'This procedure is Out of Scope for all entities. Transfer to entities.';
const shownOosReason = (reason) => (reason || '').trim() || DEFAULT_OOS_REASON;

// Spreadsheet cell for the comments CSV: quotes doubled, and a leading
// = + - @ (or tab / carriage return) neutralised with a ' so Excel shows the
// text instead of running it as a formula.
const csvCell = (value) => {
  let text = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
};

// Visible text of a card for the search box: markup, the hidden OOS data
// island and entities like &amp; don't count. Parsed in an inert document
// (nothing in the card runs or loads) and cached per HTML string.
const visibleTextCache = new Map();
let searchDoc = null;
const visibleText = (html) => {
  if (!html) return '';
  let text = visibleTextCache.get(html);
  if (text === undefined) {
    if (visibleTextCache.size > 3000) visibleTextCache.clear();
    if (!searchDoc) searchDoc = document.implementation.createHTMLDocument('');
    const div = searchDoc.createElement('div');
    div.innerHTML = stripOOSPreserved(html);
    div.querySelectorAll('style, script').forEach((n) => n.remove());
    text = (div.textContent || '').replace(/\s+/g, ' ').toLowerCase();
    visibleTextCache.set(html, text);
  }
  return text;
};

// Tabs as real <button>s so keyboard users can Tab + Enter through them;
// role="tab" + aria-selected tells screen readers which one is open.
const TabButton = ({ active, onClick, children, style }) => (
  <button
    type="button"
    role="tab"
    aria-selected={active}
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

// Parsed card matrices keyed by HTML, so the SCH ≠ CR check doesn't re-parse
// every card on every snapshot.
const parseCache = new Map();
const cachedParse = (parse, html) => {
  const key = `${parse === parseCard ? 'S' : 'C'}:${html}`;
  if (!parseCache.has(key)) {
    if (parseCache.size > 3000) parseCache.clear();
    const parsed = parse(html);
    parseCache.set(key, { outOfScope: !!parsed.outOfScope, entityMatrix: parsed.entityMatrix || [] });
  }
  return parseCache.get(key);
};

// Small pill buttons in a card header.
const pillBtn = (bg, border, color) => ({
  padding: '0.25rem 0.75rem', background: bg, border: `1px solid ${border}`, color,
  fontSize: '0.8rem', fontWeight: 600, borderRadius: '999px', cursor: 'pointer'
});

const inlineError = { background: 'rgba(248,113,113,0.15)', border: '1px solid rgba(248,113,113,0.4)', color: '#fca5a5', padding: '0.5rem 0.75rem', borderRadius: '0.375rem', marginBottom: '1rem' };

// Component for an individual Procedure item
// entityLinksReady: the Entity Links list has loaded (saves wait for it).
// onCardState(dbKey, state | null): tells App whether this card has an open
// editor or unsaved text, so App can keep it on screen and warn before a tab
// switch or page close would throw that work away.
export const ProcedureCard = React.memo(({ group, page, reviewData, onUpdateReview, onSaveProcedureContent, onDeleteProcedure, onViewHistory, entityLinks, entityLinksReady = true, onCardState, tipSheetsBank, contentHash, publishState, siblingHash, siblingPublishState, mismatches, onApprove }) => {
  const [comment, setComment] = useState('');
  // Comment save: 'idle' | 'saving' | 'saved' | 'error'
  const [commentStatus, setCommentStatus] = useState('idle');
  const [commentError, setCommentError] = useState('');
  // Someone else saved a different comment while this one had unsaved text.
  const [remoteConflict, setRemoteConflict] = useState(false);
  const lastRemoteComment = React.useRef('');
  const [cardError, setCardError] = useState('');
  const [editMode, setEditMode] = useState(false);
  const [editorState, setEditorState] = useState(null);
  // What the editor held when it opened (or after the last good save), and the
  // stored card HTML at that point — to skip no-op saves and spot other edits.
  const [editStart, setEditStart] = useState(null);
  const editBaseHtml = React.useRef('');
  const [editorSaved, setEditorSaved] = useState(false);
  const [editorError, setEditorError] = useState('');
  const [saving, setSaving] = useState(false);
  const [slowSave, setSlowSave] = useState(false);
  const savingRef = React.useRef(false);
  // The entity Performs answers as last saved, to see which ones this edit changed.
  const savedMatrix = React.useRef([]);
  const [syncNote, setSyncNote] = useState('');
  const uid = React.useId();

  const item = page === 'SCH' ? group.schItem : group.crItem;
  const sibling = page === 'SCH' ? group.crItem : group.schItem;
  const sibPage = otherPage(page);
  const dbKey = `${group.baseName}_${page}`.replace(/\//g, '-');
  const isFinished = reviewData?.isFinished || false;
  const canEdit = !!item; // Both SCH and CR are editable now
  const savedComment = reviewData?.comment ?? '';
  const hasUnsavedComment = comment !== savedComment;
  const cardName = `${group.baseName}_${page}`;
  const siblingName = `${group.baseName}_${sibPage}`;
  const thisStatus = cardPublishStatus(contentHash, publishState);
  const editorChanged = !!editorState && !sameEditorState(editorState, editStart);
  // A card whose entity links are out of date can be saved without other edits,
  // to refresh the links (the export notice tells supervisors to do this).
  const linksStale = useMemo(() => {
    if (!editStart || !item) return false;
    try { return compareRebuild(item, entityLinks).linksChanged; } catch { return false; }
  }, [editStart, item, entityLinks]);
  const editorDirty = editorChanged || (!!editorState && linksStale);

  // Report open editor / unsaved work to App (see onCardState above).
  useEffect(() => {
    onCardState?.(dbKey, { name: cardName, editorOpen: editMode, editorDirty: editMode && editorChanged, commentDirty: hasUnsavedComment });
  }, [onCardState, dbKey, cardName, editMode, editorChanged, hasUnsavedComment]);
  useEffect(() => () => onCardState?.(dbKey, null), [onCardState, dbKey]);

  // Sync the local text box with the database. A remote change is adopted only
  // when this box holds no unsaved text of its own; otherwise the person's
  // typing is kept and they are told someone else saved a different comment.
  useEffect(() => {
    // `?? ''` guards the controlled textarea against a null comment (e.g. a
    // History restore of a record captured before the field existed).
    const remote = reviewData?.comment ?? '';
    const previous = lastRemoteComment.current;
    lastRemoteComment.current = remote;
    if (remote === comment) {
      setRemoteConflict(false);
    } else if (comment === previous) {
      setComment(remote);
      setRemoteConflict(false);
    } else {
      setRemoteConflict(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reviewData?.comment]);

  // Audit label keeps the raw (slash-containing) name so the per-card History
  // filter matches both review and content records for the same procedure.
  const auditLabel = cardName;

  const handleSave = async () => {
    if (commentStatus === 'saving') return;
    setCommentStatus('saving');
    setCommentError('');
    try {
      await onUpdateReview(dbKey, { comment }, auditLabel);
      setCommentStatus('saved');
      setRemoteConflict(false);
      setTimeout(() => setCommentStatus((s) => (s === 'saved' ? 'idle' : s)), 2500);
    } catch (e) {
      setCommentStatus('error');
      setCommentError(`Couldn't save your comment. ${plainError(e)}`);
    }
  };

  // Writes the Review done flag. A typed but unsaved comment is saved with it:
  // ticking moves the card to the other list, which would otherwise lose it.
  const handleToggleFinished = async () => {
    setCardError('');
    try {
      const update = hasUnsavedComment ? { comment, isFinished: !isFinished } : { isFinished: !isFinished };
      await onUpdateReview(dbKey, update, auditLabel);
    } catch (e) {
      setCardError(`Couldn't change Review done. ${plainError(e)}`);
    }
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
      setEditStart(structuredClone(parsed));
      editBaseHtml.current = contentHTML || '';
      savedMatrix.current = parsed.entityMatrix || [];
      setSyncNote('');
      setEditorError('');
      setCardError('');
      setEditMode(true);
    } catch (e) {
      console.error('Parser error:', e);
      setCardError(`This card's layout couldn't be opened in the editor. Nothing was changed. Tell the portal owner the card name (${cardName}).`);
    }
  };

  const closeEditor = () => {
    setEditMode(false);
    setEditorState(null);
    setEditStart(null);
    setEditorError('');
    setSlowSave(false);
  };

  const cancelEdit = () => {
    if (savingRef.current) return;
    if (editorChanged && !window.confirm(`Discard your unsaved changes to ${cardName}?`)) return;
    closeEditor();
  };

  // Saves the edit. Returns true when everything landed (or there was nothing
  // to save), false otherwise.
  const saveEdit = async () => {
    if (!editorState || savingRef.current) return false;
    // Nothing changed since the editor opened (or since the last save): don't
    // rewrite the card — a rebuild would change its hash and void approvals.
    if (!editorDirty) return true;
    if (!entityLinksReady) {
      setEditorError(LINKS_NOT_READY_MSG);
      return false;
    }

    const sibIsSch = sibPage === 'SCH';
    const sibField = sibIsSch ? 'Scheduling_x0020_Instructions' : 'Clinical_x0020_Review_x0020_Notes';
    const fieldName = page === 'SCH' ? 'Scheduling_x0020_Instructions' : 'Clinical_x0020_Review_x0020_Notes';

    // One shared Performs answer per entity: entities whose YES / NO / OOS
    // changed in this edit get the same answer on the sibling card (SCH <->
    // CR). Notes stay with their own card; untouched entities are left alone.
    const changes = editorState.outOfScope ? new Map() : changedPerforms(savedMatrix.current, editorState.entityMatrix || []);
    let syncPlan = null;
    if (changes.size && sibling) {
      const sibHTML = sibIsSch
        ? (sibling.Scheduling_x0020_Instructions || '')
        : (sibling.Clinical_x0020_Review_x0020_Notes || sibling.Scheduling_x0020_Instructions || '');
      const sibParsed = sibIsSch ? parseCard(sibHTML) : parseCRCard(sibHTML);
      const { matrix, updated } = applyPerforms(sibParsed.entityMatrix || [], changes);
      if (updated.length) syncPlan = { sibParsed, matrix, updated };
    }

    // Out of scope is copied to the sibling card (never auto-unchecked). A
    // sibling that is already out of scope with the same reason is left alone
    // (no rewrite, so its approval stands); a different reason is replaced
    // only after the confirm below says so.
    let oosSiblingParsed = null;
    let oosReasonReplaced = '';
    if (editorState.outOfScope && sibling) {
      const siblingHTML = sibIsSch
        ? (sibling.Scheduling_x0020_Instructions || '')
        : (sibling.Clinical_x0020_Review_x0020_Notes || '');
      const parsedSibling = sibIsSch ? parseCard(siblingHTML) : parseCRCard(siblingHTML);
      const sameReason = shownOosReason(parsedSibling.outOfScopeReason) === shownOosReason(editorState.outOfScopeReason);
      if (!parsedSibling.outOfScope || !sameReason) {
        oosSiblingParsed = parsedSibling;
        if (parsedSibling.outOfScope) oosReasonReplaced = (parsedSibling.outOfScopeReason || '').trim();
      }
    }
    // Review done is set automatically only when the card first becomes out of
    // scope, so a later save doesn't undo someone unticking it.
    const oosFirstTime = !!editorState.outOfScope && !editStart?.outOfScope;

    const siblingStatus = cardPublishStatus(siblingHash, siblingPublishState);
    let confirmText = saveConfirmText({
      cardName,
      thisApproval: thisStatus.approved ? publishState : null,
      siblingName,
      siblingPage: sibPage,
      siblingUpdated: syncPlan ? syncPlan.updated : [],
      siblingApproval: siblingStatus.approved ? siblingPublishState : null,
      oosOverwritesSibling: !!oosSiblingParsed,
      oosMarksDone: oosFirstTime,
      storedChanged: (contentHTML || '') !== editBaseHtml.current,
    });
    if (oosSiblingParsed?.outOfScope) {
      const line = `${siblingName} is already out of scope with a different reason${oosReasonReplaced ? ` ("${oosReasonReplaced}")` : ''}. It will get this card's reason instead.`;
      confirmText = confirmText ? `${line}\n\n${confirmText}` : `${line}\n\nSave anyway?`;
    }
    if (confirmText && !window.confirm(confirmText)) return false;

    savingRef.current = true;
    setSaving(true);
    setSlowSave(false);
    setEditorError('');
    const slowTimer = setTimeout(() => setSlowSave(true), 8000);
    const snapshot = editorState;
    try {
      const newHTML = page === 'SCH' ? buildCardHTML(snapshot, entityLinks) : buildCRCardHTML(snapshot, entityLinks);
      try {
        await onSaveProcedureContent(item.Procedure, fieldName, newHTML);
      } catch (e) {
        console.error(e);
        setEditorError(`Couldn't save ${cardName}. ${plainError(e)}`);
        return false;
      }
      editBaseHtml.current = newHTML;

      // Follow-up writes: this card is already saved, so say exactly what did
      // not land instead of a single "Save failed".
      const problems = [];
      const notes = [];
      if (syncPlan) {
        try {
          const sibData = { ...syncPlan.sibParsed, procedureName: syncPlan.sibParsed.procedureName || group.baseName, entityMatrix: syncPlan.matrix };
          await onSaveProcedureContent(
            sibling.Procedure,
            sibField,
            sibIsSch ? buildCardHTML(sibData, entityLinks) : buildCRCardHTML(sibData, entityLinks),
          );
          notes.push(`Also updated on the ${pageName(sibPage)} card: ${syncPlan.updated.join(', ')}.${siblingStatus.approved ? ` Its approval (${approvalWho(siblingPublishState)}) was voided.` : ''}`);
          savedMatrix.current = snapshot.entityMatrix || [];
        } catch (e) {
          console.error(e);
          problems.push(`Saved this card, but couldn't update the matching ${pageName(sibPage)} card (${siblingName}), so its YES / NO / OOS for ${syncPlan.updated.join(', ')} may now differ. Click Save again to retry. ${plainError(e)}`);
        }
      } else {
        savedMatrix.current = snapshot.entityMatrix || [];
      }

      if (snapshot.outOfScope) {
        if (oosSiblingParsed) {
          try {
            const siblingData = {
              ...oosSiblingParsed,
              procedureName: oosSiblingParsed.procedureName || group.baseName,
              outOfScope: true,
              outOfScopeReason: snapshot.outOfScopeReason || ''
            };
            await onSaveProcedureContent(sibling.Procedure, sibField, sibIsSch ? buildCardHTML(siblingData, entityLinks) : buildCRCardHTML(siblingData, entityLinks));
          } catch (e) {
            console.error(e);
            problems.push(`Saved this card, but couldn't mark the ${pageName(sibPage)} card (${siblingName}) out of scope. Click Save again to retry. ${plainError(e)}`);
          }
        }
        // Auto-finish review state when OOS is set. OOS procs need no review
        // attention so we mark BOTH SCH and CR review docs as finished.
        // updateReviewInDB writes with { merge: true }, so passing only
        // { isFinished: true } leaves existing comments intact. We never
        // auto-unfinish — unchecking OOS leaves isFinished alone. Only on the
        // first switch to out of scope (oosFirstTime). The card stays on
        // screen while its editor is open (App keeps it), so a plain Save
        // doesn't make it vanish mid-edit.
        if (oosFirstTime) {
          const baseId = group.baseName.replace(/\//g, '-');
          try {
            await onUpdateReview(`${baseId}_SCH`, { isFinished: true }, `${group.baseName}_SCH`);
            await onUpdateReview(`${baseId}_CR`, { isFinished: true }, `${group.baseName}_CR`);
          } catch (e) {
            console.error(e);
            problems.push(`Saved, but couldn't mark both cards "Review done". Tick it on each card. ${plainError(e)}`);
          }
        }
      }

      if (thisStatus.approved) notes.push('Approval voided: approve this card again when you are done.');
      setSyncNote(notes.join(' '));
      if (problems.length) {
        // editStart is left as it was, so Save stays available for a retry.
        setEditorError(problems.join('\n'));
        return false;
      }
      setEditStart(structuredClone(snapshot));
      setEditorSaved(true);
      setTimeout(() => setEditorSaved(false), 2500);
      return true;
    } finally {
      clearTimeout(slowTimer);
      savingRef.current = false;
      setSaving(false);
      setSlowSave(false);
    }
  };

  const saveAndClose = async () => {
    const ok = await saveEdit();
    if (ok) closeEditor();
  };

  // Deletes only this tab's card. The sibling card stays; it can be deleted
  // from its own tab.
  const handleDeleteProcedure = async () => {
    const keep = sibling
      ? `\n\nThe ${pageName(sibPage)} card (${siblingName}) is kept. Delete it from the ${pageName(sibPage)} tab if it should go too.`
      : '';
    if (!window.confirm(deleteConfirmText(cardName) + keep)) return;
    setCardError('');
    try {
      await onDeleteProcedure(group.baseName, false);
    } catch (e) {
      console.error(e);
      setCardError(`Couldn't delete ${cardName}. ${plainError(e)}`);
    }
  };

  const commentId = `${uid}-comment`;
  const mismatchCount = mismatches?.length || 0;

  return (
    <div className={`procedure-card ${isFinished ? 'finished' : ''}`}>
      <div className="procedure-header">
        <h2 className="procedure-title">{group.baseName}</h2>
        <div className="procedure-tags">
          <span className="tag">Entity {group.Entity0Id}</span>
          <span className="tag">{MODALITY_MAP[group.ModalityId] || `Modality ${group.ModalityId}`}</span>
          {mismatchCount > 0 && (
            <span className="tag tag-mismatch" title={mismatchSummary(mismatches)}>
              SCH ≠ CR ({mismatchCount})
            </span>
          )}
          {onApprove && (
            <PublishBadges
              page={page}
              hash={contentHash}
              state={publishState}
              readOnly={editMode}
              onApprove={(who, hash) => onApprove(item.Procedure, who, hash)}
            />
          )}
          {canEdit && (
            <button
              type="button"
              className="btn"
              onClick={editMode ? cancelEdit : enterEditMode}
              disabled={saving}
              aria-label={editMode ? `Close the editor for ${cardName}` : `Edit ${cardName}`}
              style={editMode
                ? pillBtn('rgba(248,113,113,0.18)', 'rgba(248,113,113,0.4)', '#fca5a5')
                : pillBtn('rgba(96,165,250,0.18)', 'rgba(96,165,250,0.4)', '#93c5fd')}
            >
              {editMode ? <><span aria-hidden="true">✕ </span>Close editor</> : <><span aria-hidden="true">✏ </span>Edit</>}
            </button>
          )}
          {!editMode && onViewHistory && (
            <button
              type="button"
              className="btn"
              onClick={() => onViewHistory(group.baseName)}
              title="View this procedure's change history"
              aria-label={`History for ${group.baseName}`}
              style={pillBtn('rgba(168,85,247,0.12)', 'rgba(168,85,247,0.35)', '#d8b4fe')}
            >
              <span aria-hidden="true">🕓 </span>History
            </button>
          )}
          <label
            title="Your own review checklist. Separate from Approve for publish."
            style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', marginLeft: 'auto', background: isFinished ? 'rgba(52, 211, 153, 0.2)' : 'rgba(255, 255, 255, 0.1)', padding: '0.25rem 0.75rem', borderRadius: '999px', fontSize: '0.875rem' }}
          >
            <input
              type="checkbox"
              checked={!!isFinished}
              onChange={handleToggleFinished}
              style={{ cursor: 'pointer' }}
            />
            Review done
          </label>
          {!editMode && (
            <button
              type="button"
              className="btn"
              onClick={handleDeleteProcedure}
              title="Remove this card from the portal (SharePoint is not changed)"
              aria-label={`Delete ${cardName}`}
              style={pillBtn('rgba(248,113,113,0.12)', 'rgba(248,113,113,0.35)', '#fca5a5')}
            >
              <span aria-hidden="true">🗑 </span>Delete
            </button>
          )}
        </div>
      </div>

      {mismatchCount > 0 && (
        <p className="mismatch-note">
          Scheduling and Clinical Review cards disagree on YES / NO / OOS for:{' '}
          {mismatches.map((m) => `${m.entity} (Scheduling ${m.sch}, Clinical Review ${m.cr})`).join('; ')}.
        </p>
      )}

      {cardError && <div role="alert" style={inlineError}>{cardError}</div>}

      {editMode && editorState ? (
        <div>
          {editorError && (
            <div role="alert" style={{ ...inlineError, whiteSpace: 'pre-line' }}>
              {editorError}
            </div>
          )}
          {thisStatus.approved && (
            <p className="approval-warning">
              Approved for publish by {approvalWho(publishState)}. Saving any change voids this approval; approve it again before Export changes.
            </p>
          )}
          <p style={{ color: 'var(--text-muted)', fontSize: '0.875rem', margin: '0 0 0.75rem' }}>
            Changing an entity&rsquo;s YES / NO / OOS here also changes it on the {pageName(sibPage)} card ({siblingName}) when you save, and voids that card&rsquo;s approval. You&rsquo;ll be asked first. Notes stay on this card.
          </p>
          {syncNote && <p role="status" style={{ color: '#86efac', fontSize: '0.875rem', margin: '0 0 0.75rem' }}>{syncNote}</p>}
          {!entityLinksReady && (
            <div role="alert" style={inlineError}>{LINKS_NOT_READY_MSG}</div>
          )}
          <EditorPanel value={editorState} onChange={setEditorState} kind={page} tipSheetsBank={tipSheetsBank} entityLinks={entityLinksReady ? entityLinks : null} />
          <details style={{ marginBottom: '1rem' }}>
            <summary style={{ cursor: 'pointer', color: 'var(--text-muted)', fontSize: '0.875rem', marginBottom: '0.5rem' }}>Live preview (click to expand)</summary>
            <div className="html-content legacy-content-wrapper" style={{ border: '1px solid rgba(255,255,255,0.1)', borderRadius: '0.5rem', padding: '1rem', background: '#fff' }}>
              <HtmlContent html={page === 'SCH' ? buildCardHTML(editorState, entityLinks) : buildCRCardHTML(editorState, entityLinks)} />
            </div>
          </details>
          <div className="button-group" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
            <span role="status" className="save-state">
              {saving
                ? (slowSave ? 'Still saving. Your connection may be down; keep this page open and it will finish when you are back online.' : 'Saving…')
                : editorSaved ? '✓ Saved' : (!editorDirty ? 'No unsaved changes' : '')}
            </span>
            <button type="button" className="btn" onClick={cancelEdit} disabled={saving} style={{ background: 'rgba(255,255,255,0.08)', color: 'var(--text-muted)' }} title={editorDirty ? 'Throw away your unsaved changes and close the editor' : 'Close the editor'}>
              {editorDirty ? 'Discard & Close' : 'Close'}
            </button>
            <button type="button" className="btn" onClick={saveEdit} disabled={saving || !editorDirty || !entityLinksReady} style={{ background: 'rgba(96,165,250,0.18)', border: '1px solid rgba(96,165,250,0.4)', color: '#93c5fd' }} title={editorDirty ? 'Save changes and keep editing' : 'Nothing to save yet'}>
              {saving ? 'Saving…' : 'Save'}
            </button>
            <button type="button" className="btn btn-primary" onClick={saveAndClose} disabled={saving || !editorDirty || !entityLinksReady} title={editorDirty ? 'Save changes and close the editor' : 'Nothing to save yet'}>
              {saving ? 'Saving…' : '✓ Save & close'}
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="html-content legacy-content-wrapper">
            <HtmlContent html={contentHTML} />
          </div>
          <div className="comment-section">
            <label className="comment-label" htmlFor={commentId}>Reviewer comments for {cardName}</label>
            <textarea
              id={commentId}
              placeholder="Add your comments here for changes, notes, etc..."
              value={comment}
              onChange={(e) => { setComment(e.target.value); if (commentStatus === 'error') setCommentStatus('idle'); }}
            />
            {remoteConflict && (
              <div className="comment-conflict" role="status">
                Someone else saved a different comment on this card while you were typing.
                <button type="button" className="btn btn-secondary" onClick={() => { setComment(savedComment); setRemoteConflict(false); }}>
                  Use their version
                </button>
                <button type="button" className="btn btn-secondary" onClick={() => setRemoteConflict(false)}>
                  Keep mine
                </button>
              </div>
            )}
            {commentError && <div role="alert" style={{ ...inlineError, marginBottom: 0 }}>{commentError}</div>}
            <div className="button-group" style={{ alignItems: 'center' }}>
              {hasUnsavedComment && commentStatus !== 'saving' && (
                <span className="unsaved-status">● Unsaved changes</span>
              )}
              <span role="status" className="save-state">
                {commentStatus === 'saving' ? 'Saving…' : commentStatus === 'saved' ? '✓ Saved' : ''}
              </span>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleSave}
                disabled={!hasUnsavedComment || commentStatus === 'saving'}
                title={hasUnsavedComment ? 'Save this comment' : 'No changes to save'}
              >
                {commentStatus === 'saving' ? 'Saving…' : 'Save Comment'}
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
  const [historyFor, setHistoryFor] = useState(''); // base name when History is opened from a card (exact match)
  const [activeTab, setActiveTab] = useState('pending'); // 'pending' or 'finished'
  const [reviewsDB, setReviewsDB] = useState({});
  const [dbProcedures, setDbProcedures] = useState([]);
  const [entityLinks, setEntityLinks] = useState({}); // { THA: {sch, cr}, ... }
  // 'loading' until a server-backed snapshot lands, then 'ready'; 'error' if the listener failed.
  const [entityLinksStatus, setEntityLinksStatus] = useState('loading');
  const [publishStateError, setPublishStateError] = useState(false);
  // Cards with an open editor or unsaved text: dbKey → { name, editorOpen, editorDirty, commentDirty }.
  const [cardStates, setCardStates] = useState({});
  const cardStatesRef = React.useRef(cardStates);
  useEffect(() => { cardStatesRef.current = cardStates; }, [cardStates]);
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
  // Result of the last upload / export, shown on the page instead of a pop-up
  // so it can be read again and copied: { kind: 'info' | 'error', text }.
  const [notice, setNotice] = useState(null);
  const [uploadSlow, setUploadSlow] = useState(false);
  const [browserOffline, setBrowserOffline] = useState(() => typeof navigator !== 'undefined' && navigator.onLine === false);
  const [publishFilter, setPublishFilter] = useState('all');
  const [onlyMismatch, setOnlyMismatch] = useState(false);
  const fileInputRef = React.useRef(null);

  // Page-level offline warning (Firestore keeps queued writes in memory only).
  useEffect(() => {
    const on = () => setBrowserOffline(false);
    const off = () => setBrowserOffline(true);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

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
    // Saves wait for it (see LINKS_NOT_READY_MSG). An empty from-cache snapshot
    // means "offline", not "no entities" (same as procedures above), hence
    // includeMetadataChanges to see the switch to a server snapshot.
    const unsubEntityLinks = onSnapshot(collection(db, "entityLinks"), { includeMetadataChanges: true }, (snapshot) => {
      const map = {};
      snapshot.forEach(d => { map[d.id] = d.data(); });
      setEntityLinks(map);
      if (!(snapshot.empty && snapshot.metadata?.fromCache)) {
        setEntityLinksStatus((s) => (s === 'error' ? s : 'ready'));
      }
    }, (error) => {
      console.error("Error reading entityLinks from Firebase:", error);
      setEntityLinksStatus('error');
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
      setPublishStateError(true);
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
    const fail = (text) => setNotice({ kind: 'error', text });

    setIsUploading(true);
    setNotice(null);
    let slowTimer = null;
    try {
      const text = await file.text();
      let jsonData;
      try {
        jsonData = JSON.parse(text);
      } catch (parseErr) {
        fail(`"${file.name}" is not a valid JSON file, so nothing was uploaded.\n(Details: ${parseErr.message})`);
        return;
      }
      if (!Array.isArray(jsonData)) {
        fail(`"${file.name}" must contain a list of procedures. Nothing was uploaded.`);
        return;
      }
      const nonObjects = jsonData.filter(i => i === null || typeof i !== 'object' || Array.isArray(i)).length;
      if (nonObjects > 0) {
        fail(`Upload cancelled — ${nonObjects} entr${nonObjects === 1 ? 'y is' : 'ies are'} not a procedure object (null, a number, text or a nested array). Fix the file and try again.`);
        return;
      }
      const withName = jsonData.filter(i => i?.Procedure);
      if (withName.length === 0) {
        fail('No items with a "Procedure" field were found in this file — nothing to upload.');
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
        fail(`Upload cancelled — ${invalid.length} item${invalid.length === 1 ? ' has' : 's have'} an invalid "Procedure" name. Each must be text ending in _SCH or _CR (and not ".", ".." or __name__):\n${sample}${more}`);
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
      // Cards in the file that are approved for publish right now: an upload
      // that changes them voids that approval.
      const approvedInFile = withName.filter((i) => {
        const id = toDocId(i.Procedure);
        return cardPublishStatus(cardHashes[id], publishState[id]).approved;
      }).length;

      // Uploading resets review status and clears comments — make sure the
      // user knows before anything is written.
      const warnComments = clearedComments.length > 0
        ? `\n⚠ ${clearedComments.length} existing reviewer comment${clearedComments.length === 1 ? '' : 's'} will be cleared (a copy is kept in History).`
        : '';
      const warnApproved = approvedInFile > 0
        ? `\n⚠ ${approvedInFile} of these card${approvedInFile === 1 ? ' is' : 's are'} approved for publish right now.`
        : '';
      const proceed = window.confirm(
        `Upload ${validCount} procedure${validCount === 1 ? '' : 's'} from "${file.name}" into the live portal?\n\n` +
        `Matching procedures will be overwritten and their review status reset to "To review".${warnComments}\n` +
        `Cards whose content changes will show "Changed since publish" and lose any approval.${warnApproved}`
      );
      if (!proceed) return;

      // Chunk uploads to avoid 500 op limit on Firestore batched writes
      const chunkSize = 200; // Lower chunk size to account for review clears (2 ops per item)
      let count = 0;
      slowTimer = setTimeout(() => setUploadSlow(true), 30000);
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
      } catch (e) {
        console.error(e);
        const rest = validCount - count;
        fail(count > 0
          ? `Uploaded ${count} of ${validCount} procedures, then stopped. The other ${rest} were not saved. ${plainError(e)}\nUpload the same file again to finish — the ones already uploaded are just written again.`
          : `Upload failed; nothing was saved. ${plainError(e)}`);
        return;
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
      setNotice({ kind: 'info', text: `Uploaded ${count} procedure${count === 1 ? '' : 's'} from "${file.name}". Reviewer comments were cleared for those cards.` });
    } catch (e) {
      console.error(e);
      fail(`Upload failed. ${plainError(e)}\nSome items may already have been written — check the History tab.`);
    } finally {
      clearTimeout(slowTimer);
      setUploadSlow(false);
      setIsUploading(false);
      event.target.value = null; // reset input so the same file can be picked again
    }
  };

  // Rethrows so the card can show the failure next to the button it came from.
  const updateReviewInDB = async (procedureKey, updateData, label) => {
    // reviewsDB mirrors the reviews collection live via onSnapshot, so pass
    // it as the audit `before` — skipping auditedSet's pre-read keeps this
    // hot path (checkbox toggles, comment saves) at one write round-trip and
    // lets Firestore's latency compensation flip the UI instantly.
    await auditedSet('reviews', procedureKey, updateData, {
      label: label || procedureKey,
      before: reviewsDB[procedureKey] ?? null,
    });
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
    if (entityLinksStatus !== 'ready') throw new Error(LINKS_NOT_READY_MSG);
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
        specialNeeds: [...STANDARD_SPECIAL_NEEDS_BULLETS]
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
  }, [entityLinks, entityLinksStatus, dbProcedures]);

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
  // Called by every card on mount / change / unmount (see ProcedureCard).
  const reportCardState = useCallback((key, st) => {
    setCardStates((prev) => {
      const cur = prev[key];
      const keep = st && (st.editorOpen || st.editorDirty || st.commentDirty);
      if (!keep) {
        if (!cur) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      }
      if (cur && cur.name === st.name && cur.editorOpen === st.editorOpen && cur.editorDirty === st.editorDirty && cur.commentDirty === st.commentDirty) return prev;
      return { ...prev, [key]: st };
    });
  }, []);

  // Leaving the Scheduling / Clinical Review tab unmounts every card on it.
  // Returns true when there is nothing unsaved or the person agrees to drop it.
  const confirmDiscardUnsaved = useCallback(() => {
    const dirty = Object.values(cardStatesRef.current).filter((c) => c.editorDirty || c.commentDirty);
    if (dirty.length === 0) return true;
    const lines = dirty.map((c) => `  • ${c.name}: ${[c.editorDirty && 'card edits', c.commentDirty && 'comment'].filter(Boolean).join(' and ')}`);
    return window.confirm(`You have unsaved changes:\n${lines.join('\n')}\n\nLeave and throw them away?`);
  }, []);

  const goToPage = (page) => {
    if (page !== activePage && !confirmDiscardUnsaved()) return;
    if (page === 'HISTORY') setHistoryFor('');
    if ((page === 'SCH' || page === 'CR') && page !== activePage) setActiveTab('pending');
    setActivePage(page);
  };

  // Jump to the History tab showing only this exam's records (the per-card
  // 🕓 History shortcut).
  const viewHistoryFor = useCallback((baseName) => {
    if (!confirmDiscardUnsaved()) return;
    setHistoryFor(baseName);
    setActivePage('HISTORY');
  }, [confirmDiscardUnsaved]);

  // Warn before closing / reloading the page while anything is unsaved.
  const anyUnsaved = Object.values(cardStates).some((c) => c.editorDirty || c.commentDirty);
  useEffect(() => {
    if (!anyUnsaved) return;
    const onBeforeUnload = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [anyUnsaved]);

  // Entities whose YES / NO / OOS differ between each exam's Scheduling and
  // Clinical Review cards (baseName → [{ entity, sch, cr }]). Exams where
  // either card is out of scope are skipped.
  const mismatchesByBase = useMemo(() => {
    const pairs = {};
    for (const p of dbProcedures) {
      const m = /^(.*)_(SCH|CR)$/.exec(p?.Procedure || '');
      if (!m) continue;
      (pairs[m[1]] ||= {})[m[2]] = p;
    }
    const out = {};
    for (const [base, pair] of Object.entries(pairs)) {
      if (!pair.SCH || !pair.CR) continue;
      try {
        const sch = cachedParse(parseCard, pair.SCH.Scheduling_x0020_Instructions || '');
        const cr = cachedParse(parseCRCard, pair.CR.Clinical_x0020_Review_x0020_Notes || pair.CR.Scheduling_x0020_Instructions || '');
        if (sch.outOfScope || cr.outOfScope) continue;
        const list = matrixMismatches(sch.entityMatrix, cr.entityMatrix);
        if (list.length) out[base] = list;
      } catch (e) {
        console.warn(`Couldn't compare ${base} cards:`, e);
      }
    }
    return out;
  }, [dbProcedures]);

  const { groupedData, pageGroups, availableModalities, pageTotal } = useMemo(() => {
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
    const term = searchTerm.toLowerCase().replace(/\s+/g, ' ').trim();
    // Every group with a card on this page, before filters (cards with an
    // open editor or unsaved text are kept on screen from this list).
    const pageGroups = [];

    const filtered = Object.values(groups).filter(group => {
      // Only show procedures that have content for the active page
      const item = activePage === 'SCH' ? group.schItem : group.crItem;
      if (!item) return false;
      pageTotal++;
      pageGroups.push(group);

      const inBaseName = group.baseName.toLowerCase().includes(term);
      const fieldHTML = activePage === 'SCH'
        ? item.Scheduling_x0020_Instructions
        : item.Clinical_x0020_Review_x0020_Notes;
      // Visible text only: no markup, no hidden OOS data island, entities decoded.
      const inContent = !term || visibleText(fieldHTML).includes(term);
      const matchesSearch = inBaseName || inContent;

      const matchesModality = selectedModality === 'All' || group.ModalityId?.toString() === selectedModality;
      const id = toDocId(item.Procedure);
      const matchesPublish = matchesPublishFilter(publishFilter, cardHashes[id], publishState[id]);
      const matchesMismatch = !onlyMismatch || !!mismatchesByBase[group.baseName];

      return matchesSearch && matchesModality && matchesPublish && matchesMismatch;
    });

    return {
      groupedData: filtered,
      pageGroups,
      availableModalities: Array.from(mods).sort(),
      pageTotal
    };
  }, [searchTerm, selectedModality, activePage, dbProcedures, publishFilter, onlyMismatch, cardHashes, publishState, mismatchesByBase]);

  const filtersActive = !!searchTerm || selectedModality !== 'All' || publishFilter !== 'all' || onlyMismatch;
  const clearFilters = () => { setSearchTerm(''); setSelectedModality('All'); setPublishFilter('all'); setOnlyMismatch(false); };
  const mismatchTotal = Object.keys(mismatchesByBase).length;

  // A card with an open editor or unsaved comment stays on screen whatever
  // the filters and the To review / Reviewed tab say (ticking Review done or
  // typing a filter would otherwise unmount it and lose the work).
  const displayedData = useMemo(() => {
    const matching = new Set(groupedData);
    return pageGroups.filter(group => {
      const dbKey = `${group.baseName}_${activePage}`.replace(/\//g, '-');
      if (cardStates[dbKey]) return true;
      if (!matching.has(group)) return false;
      const isFinished = !!(reviewsDB[dbKey]?.isFinished);
      return activeTab === 'finished' ? isFinished : !isFinished;
    });
  }, [groupedData, pageGroups, reviewsDB, activeTab, activePage, cardStates]);
  // The first 100, plus any kept card further down the list.
  const shownData = useMemo(() => displayedData.filter((group, i) =>
    i < 100 || !!cardStates[`${group.baseName}_${activePage}`.replace(/\//g, '-')]), [displayedData, cardStates, activePage]);

  const exportCommentsToCSV = () => {
    let csvContent = "Procedure,Page,Finished,Comment\n";

    groupedData.forEach(group => {
      const dbKey = `${group.baseName}_${activePage}`.replace(/\//g, '-');
      const reviewData = reviewsDB[dbKey] || {};
      const comment = reviewData.comment || '';
      const isFinished = reviewData.isFinished || false;
      const pageLabel = activePage === 'SCH' ? 'Scheduling' : 'Clinical Review';

      csvContent += `${[group.baseName, pageLabel, isFinished ? 'Yes' : 'No', comment].map(csvCell).join(',')}\n`;
    });

    if (groupedData.length === 0) {
      setNotice({ kind: 'error', text: 'No procedures to export with the current filters.' });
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
      setNotice({ kind: 'error', text: 'No cards are loaded yet, so there is nothing to export. Wait for the list to load and try again.' });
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
      setNotice({ kind: 'info', text: changedOnly ? `No bot rows changed since the bot list was last checked.${unchangedNote}` : 'Nothing to export for the bot.' });
      return;
    }
    const fileName = `Bot_Rows_${changedOnly ? 'changes_' : ''}${stats.exportDate}.json`;
    downloadJson(payload, fileName);
    const skipped = stats.skipped.length ? `\n\nSkipped ${stats.skipped.length}:\n${stats.skipped.slice(0, 8).join('\n')}${stats.skipped.length > 8 ? '\n…' : ''}` : '';
    const listed = (label, items) => (items?.length ? `\n\n${label} ${items.length}:\n${items.slice(0, 8).join('\n')}${items.length > 8 ? '\n…' : ''}` : '');
    const extra = listed('Kept as separate rows (different cards that share a mapped name):', stats.separated) + listed('Combined (same name twice):', stats.merges);
    const head = changedOnly
      ? `Bot export (changes only) downloaded: ${fileName}, ${payload.length} row${payload.length === 1 ? '' : 's'}.${unchangedNote}`
      : `Bot export downloaded: ${fileName}, ${stats.exams} exams, ${stats.outOfScope} out-of-scope rows (${stats.needsReview} marked Needs review).`;
    setNotice({
      kind: 'info',
      text: `${head}\n\nNext: upload the file to the flow "Load THR Scheduling Knowledge (upload JSON)", then tell the portal owner it's uploaded so the portal can record it.${extra}${skipped}\n\nFor the admin: record what landed with scripts/verifyBotPublished.mjs.`,
    });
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

  // Card exports wait until the list has loaded and every card's publish
  // state is known; otherwise they would report "nothing to publish".
  const hashesPending = useMemo(
    () => dbProcedures.some((p) => /_(SCH|CR)$/.test(p?.Procedure || '') && !cardHashes[toDocId(p.Procedure)]),
    [dbProcedures, cardHashes],
  );
  const listNotReady = isLoading || isOffline;
  const cardExportsBlocked = listNotReady || hashesPending;
  const notReadyTitle = listNotReady ? 'Still loading cards…' : 'Still checking which cards changed…';

  const exportPageOrWarn = () => {
    if (activePage !== 'SCH' && activePage !== 'CR') {
      setNotice({ kind: 'error', text: 'Open the Scheduling or Clinical Review tab first — the export is for the cards on that tab.' });
      return null;
    }
    if (cardExportsBlocked || dbProcedures.length === 0) {
      setNotice({ kind: 'error', text: 'The cards are still loading. Wait a few seconds and try again.' });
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
    // Stored HTML is sent as approved; flag cards whose entity links are out
    // of date (listed after the summary, not through formatManifest, which
    // would suggest regenerating every card).
    let staleLinks = [];
    if (Object.keys(entityLinks).length > 0) {
      staleLinks = rows
        .filter((r) => {
          const c = compareRebuild(dbProcedures.find((p) => p.Procedure === r.Procedure), entityLinks);
          return c.linksChanged && !c.textChanged;
        })
        .map((r) => r.Procedure);
    }
    const staleNote = staleLinks.length
      ? `\n\nEntity links are out of date on ${staleLinks.length} exported card${staleLinks.length === 1 ? '' : 's'}: ${staleLinks.slice(0, 8).join(', ')}${staleLinks.length > 8 ? '…' : ''}. If the links matter, open and save each card to refresh them, then approve it again.`
      : '';
    const stillChecking = manifest.missingHash.length
      ? `Still checking ${manifest.missingHash.length} card${manifest.missingHash.length === 1 ? '' : 's'} — wait a few seconds and click Export changes again.\n\n`
      : '';
    const oosNote = '\n\nThe Out of Scope list is not part of this file; it is exported from the Out of Scope tab.';
    const stamp = new Date().toISOString().slice(0, 10);
    const fileName = `Update_${page}_changes_${stamp}.json`;
    if (rows.length === 0) {
      setNotice({ kind: 'info', text: `${stillChecking}Nothing to export on ${pageName(page)}: no card is both approved and changed.\n\n${formatManifest(manifest)}${oosNote}` });
      return;
    }
    const names = rows.map((r) => r.Procedure);
    const ok = window.confirm(
      `Download ${rows.length} ${pageName(page)} card${rows.length === 1 ? '' : 's'} for SharePoint?\n\n` +
      `${names.slice(0, 20).map((n) => `  • ${n}`).join('\n')}${names.length > 20 ? `\n  …and ${names.length - 20} more` : ''}`
    );
    if (!ok) return;
    downloadPrettyJson(rows, fileName);
    setNotice({
      kind: 'info',
      text: `${stillChecking}${formatManifest(manifest, fileName)}${staleNote}\n\n` +
        'Next: upload this file to the Power Automate flow that updates the Scheduling Reference list. ' +
        'The cards keep showing "Ready to export" until the published copy is checked, so tell the portal owner once it is uploaded.' +
        `${oosNote}\n\nFor the admin: run scripts/verifyPublished.mjs on a fresh list export to record what was published.`,
    });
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
      setNotice({ kind: 'error', text: `There are no ${pageName(page)} cards to export.` });
      return;
    }
    if (!window.confirm(`Emergency export: ALL ${cards.length} ${pageName(page)} cards?\n\nThe flow will rewrite every one of them in SharePoint, approved or not. Use "Export changes" for normal publishing.`)) return;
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
    const fileName = `Update_${page}_${stamp}.json`;
    downloadPrettyJson(items, fileName);
    if (rebuilt > 0) console.info(`Full export: ${rebuilt} card(s) rebuilt to refresh entity links.`);
    setNotice({
      kind: 'info',
      text: `Full export downloaded: ${fileName}\n${items.length} ${pageName(page)} card${items.length === 1 ? '' : 's'}: ` +
        `${rebuilt} rebuilt to refresh entity links, ${items.length - rebuilt} sent as stored.\n\n` +
        'Next: upload this file to the Power Automate flow that updates the Scheduling Reference list, then tell the portal owner it is uploaded.' +
        '\n\nFor the admin: run scripts/verifyPublished.mjs on a fresh list export to record what was published.',
    });
  };

  // Counts for the publish summary line under the To review / Reviewed tabs.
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

  const onCardPage = activePage === 'SCH' || activePage === 'CR';
  const pageLabel = pageName(activePage);
  const reviewedCount = groupedData.filter(g => reviewsDB[`${g.baseName}_${activePage}`.replace(/\//g, '-')]?.isFinished).length;
  const toReviewCount = groupedData.length - reviewedCount;
  const exportChangesTitle = cardExportsBlocked
    ? notReadyTitle
    : publishSummary.ready === 0
      ? `No ${pageLabel} card is both approved and changed yet`
      : `Download the ${publishSummary.ready} ${pageLabel} card(s) that are approved and changed since the last publish, for the Power Automate flow`;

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
        <div className="header-actions">
          {onCardPage && (
            <div className="header-group" role="group" aria-label={`Publish ${pageLabel} cards`}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={exportChangesJSON}
                disabled={cardExportsBlocked || publishSummary.ready === 0}
                title={exportChangesTitle}
              >
                <span aria-hidden="true">↓ </span>Export {pageLabel} changes ({cardExportsBlocked ? '…' : publishSummary.ready})
              </button>
              <button type="button" className="btn btn-quiet" onClick={exportCommentsToCSV} title="Download reviewer comments and Review done status for this tab as a spreadsheet (CSV)">
                Comments CSV
              </button>
            </div>
          )}
          {/* Always in view (not inside "More exports"): the file the bot's list is loaded from. */}
          <div className="header-group" role="group" aria-label="Export for the bot">
            <button
              type="button"
              className="btn btn-quiet"
              onClick={() => exportForBot(false)}
              disabled={listNotReady}
              title={listNotReady ? notReadyTitle : 'Download every card + the Out of Scope list as rows for the THR Scheduling Knowledge list (what the THR Connect bot reads)'}
            >
              <span aria-hidden="true">↓ </span>Export for bot
            </button>
          </div>
          <details className="more-menu">
            <summary className="btn btn-quiet">More exports</summary>
            {/* Close the menu once an export is picked. */}
            <div className="more-menu-list" onClick={(e) => { if (e.target.closest('button')) e.currentTarget.closest('details').open = false; }}>
              {onCardPage && (
                <button type="button" className="btn btn-quiet" onClick={exportPowerAutomateJSON} disabled={cardExportsBlocked} title={cardExportsBlocked ? notReadyTitle : 'Emergency only: download EVERY card on this tab; the flow rewrites all of them'}>
                  Export ALL {pageLabel} cards (emergency)
                </button>
              )}
              <button type="button" className="btn btn-quiet" onClick={() => exportForBot(true)} disabled={listNotReady} title={listNotReady ? notReadyTitle : 'Only the bot rows that changed since the bot list was last checked (same row shape)'}>
                Export for bot (changes only)
              </button>
            </div>
          </details>
          <div className="header-group" role="group" aria-label="Add cards">
            <button
              type="button"
              className="btn"
              onClick={() => setShowNewModal(true)}
              title="Create a brand-new procedure"
              style={{ background: 'rgba(34,197,94,0.18)', border: '1px solid rgba(34,197,94,0.4)', color: '#86efac', fontWeight: 600 }}
            >
              + New Procedure
            </button>
            <button
              type="button"
              className="btn btn-quiet"
              onClick={() => fileInputRef.current?.click()}
              disabled={isUploading}
              title="Overwrite cards in the live portal from a JSON file"
            >
              {isUploading ? 'Uploading…' : '+ Upload JSON Batch'}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json"
              onChange={handleFileUpload}
              className="visually-hidden"
              tabIndex={-1}
              aria-hidden="true"
              disabled={isUploading}
            />
          </div>
        </div>
      </div>

      <p className="live-data-note" role="note">
        <strong>These tools change the live guidance.</strong> Saving a card, ticking Review done, or changing an
        out-of-scope entry updates what every supervisor sees right away. Check before saving; History can bring back an earlier version.
      </p>

      {browserOffline && (
        <div className="error-banner" role="alert">
          You&rsquo;re offline. Changes you save will wait until the connection is back — don&rsquo;t close this page.
        </div>
      )}
      {isUploading && uploadSlow && (
        <div className="notice-banner" role="status">
          Still uploading — keep this page open.
        </div>
      )}
      {notice && (
        <div className={notice.kind === 'error' ? 'error-banner notice-text' : 'notice-banner notice-text'} role={notice.kind === 'error' ? 'alert' : 'status'}>
          <div>{notice.text}</div>
          <button type="button" className="btn btn-quiet" onClick={() => setNotice(null)}>Dismiss</button>
        </div>
      )}

      {connectionError && (
        <div className="error-banner" role="alert">
          ⚠ {connectionError}
        </div>
      )}
      {entityLinksStatus === 'error' && (
        <div className="error-banner" role="alert">
          ⚠ {LINKS_ERROR_MSG}
        </div>
      )}
      {publishStateError && (
        <div className="error-banner" role="alert">
          ⚠ {PUBLISH_ERROR_MSG}
        </div>
      )}

      <div className="tabs tabs-main" role="tablist" aria-label="Edit / Review sections" style={{ marginBottom: '1.5rem' }}>
        <TabButton
          active={activePage === 'SCH'}
          onClick={() => goToPage('SCH')}
        >
          Scheduling
        </TabButton>
        <TabButton
          active={activePage === 'CR'}
          onClick={() => goToPage('CR')}
        >
          Clinical Review
        </TabButton>
        <TabButton
          active={activePage === 'ENTITY_LINKS'}
          onClick={() => goToPage('ENTITY_LINKS')}
        >
          Entity Links
        </TabButton>
        <TabButton
          active={activePage === 'OOS'}
          onClick={() => goToPage('OOS')}
        >
          Out of Scope
        </TabButton>
        <TabButton
          active={activePage === 'HISTORY'}
          onClick={() => goToPage('HISTORY')}
        >
          History
        </TabButton>
      </div>

      {activePage === 'ENTITY_LINKS' && (
        <EntityLinksPage entityLinks={entityLinks} linksLoaded={entityLinksStatus === 'ready'} />
      )}
      {activePage === 'OOS' && (
        <OutOfScopePage oosProcedures={oosProcedures} />
      )}
      {activePage === 'HISTORY' && (
        <HistoryPage procedureBase={historyFor} onShowAll={() => setHistoryFor('')} />
      )}
      {onCardPage && (<>

      <div style={{ display: 'flex', gap: '1rem', marginBottom: '1rem', flexWrap: 'wrap' }}>
        <div style={{ position: 'relative', flex: 1, minWidth: '220px' }}>
          <input
            type="text"
            className="search-bar"
            placeholder="Filter procedures or instructions..."
            aria-label="Filter procedures or instructions"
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
          aria-label="Modality"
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

      <div className="filter-row">
        <label>
          <span>Publish state</span>
          <select
            className="search-bar"
            value={publishFilter}
            onChange={(e) => setPublishFilter(e.target.value)}
            disabled={hashesPending}
            title={hashesPending ? 'Still checking which cards changed…' : undefined}
          >
            {PUBLISH_FILTERS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
          </select>
        </label>
        <label className="filter-check">
          <input type="checkbox" checked={onlyMismatch} onChange={(e) => setOnlyMismatch(e.target.checked)} />
          Only exams where Scheduling and Clinical Review disagree (SCH ≠ CR: {mismatchTotal})
        </label>
      </div>

      <div className="tabs" role="tablist" aria-label="Review status" style={{ marginBottom: '1.5rem' }}>
        <TabButton active={activeTab === 'pending'} onClick={() => setActiveTab('pending')}>
          To review ({toReviewCount})
        </TabButton>
        <TabButton active={activeTab === 'finished'} onClick={() => setActiveTab('finished')}>
          Reviewed ({reviewedCount})
        </TabButton>
      </div>

      <div style={{ marginTop: '-0.75rem', marginBottom: '1rem', color: 'var(--text-muted)', fontSize: '0.875rem' }}>
        Publish ({pageLabel}): {publishSummary.changed} changed since publish · {publishSummary.ready} ready to export (approved, not yet verified as published)
        {publishSummary.approvalVoid > 0 && ` · ${publishSummary.approvalVoid} edited after approval`}
        {hashesPending && ' · still checking…'}
      </div>

      <div className="procedure-list">
        {shownData.map((group) => {
          const dbKey = `${group.baseName}_${activePage}`.replace(/\//g, '-');
          const sibKey = `${group.baseName}_${otherPage(activePage)}`.replace(/\//g, '-');
          return (
            <ProcedureCard
              key={`${group.baseName}-${activePage}`}
              group={group}
              page={activePage}
              reviewData={reviewsDB[dbKey]}
              onUpdateReview={updateReviewInDB}
              onSaveProcedureContent={saveProcedureContent}
              onDeleteProcedure={deleteProcedure}
              onViewHistory={viewHistoryFor}
              entityLinks={entityLinks}
              entityLinksReady={entityLinksStatus === 'ready'}
              onCardState={reportCardState}
              tipSheetsBank={tipSheetsBank}
              contentHash={cardHashes[dbKey]}
              publishState={publishState[dbKey]}
              siblingHash={cardHashes[sibKey]}
              siblingPublishState={publishState[sibKey]}
              mismatches={mismatchesByBase[group.baseName]}
              onApprove={approveForPublish}
            />
          );
        })}
        {displayedData.length > 100 && (
          <div style={{ textAlign: 'center', margin: '2rem 0', color: 'var(--text-muted)' }}>
            Showing 100 of {displayedData.length} results. Use the search box or filters to find more.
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
                : `No ${pageLabel} procedures in the database yet.`}
              {' '}Use <strong>+ Upload JSON Batch</strong> or <strong>+ New Procedure</strong> above to add {dbProcedures.length === 0 ? 'procedures' : 'one'}.
            </div>
          ) : filtersActive && groupedData.length > 0 ? (
            // The filter matched, the matches are just all on the other tab —
            // don't tell the user to clear a filter that is working.
            <div className="list-status">
              {groupedData.length === 1
                ? 'The 1 matching procedure is'
                : `All ${groupedData.length} matching procedures are`} on the {activeTab === 'pending' ? 'Reviewed' : 'To review'} tab.
              <button
                type="button"
                className="btn"
                onClick={() => setActiveTab(activeTab === 'pending' ? 'finished' : 'pending')}
                style={{ marginLeft: '0.75rem', background: 'rgba(255,255,255,0.08)', color: 'var(--text-main)' }}
              >
                Go there
              </button>
            </div>
          ) : filtersActive ? (
            <div className="list-status">
              No procedures match your filters.
              <button
                type="button"
                className="btn"
                onClick={clearFilters}
                style={{ marginLeft: '0.75rem', background: 'rgba(255,255,255,0.08)', color: 'var(--text-main)' }}
              >
                Clear filters
              </button>
            </div>
          ) : (
            <div className="list-status">
              {activeTab === 'pending'
                ? 'Nothing left to review — every procedure on this tab is marked Review done.'
                : 'No reviewed procedures yet. Tick Review done on a card and it moves here.'}
            </div>
          )
        )}
      </div>
      </>)}
    </div>
  );
}
