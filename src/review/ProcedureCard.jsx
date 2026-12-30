// src/review/ProcedureCard.jsx — one exam card on the Edit / Review page:
// the stored card, its editor, review comment, approval and delete.
import React, { useState, useEffect, useMemo } from 'react';
import { parseCard, parseCRCard } from '../cardParser';
import { buildCardHTML, buildCRCardHTML } from '../cardBuilder';
import EditorPanel from '../EditorPanel';
import { applyPerforms, changedPerforms } from '../performsSync';
import { cardPublishStatus } from '../publish/changes';
import PublishBadges from '../publish/PublishBadges';
import { compareRebuild } from '../publish/roundTrip';
import {
  approvalWho, deleteConfirmText, mismatchSummary,
  otherPage, pageName, plainError, sameEditorState, saveConfirmText,
} from '../reviewHelpers';
import { LINKS_NOT_READY_MSG, MODALITY_MAP, shownOosReason } from './shared';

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

export default ProcedureCard;
