// src/review/ProcedureCard.jsx — one exam card on the Edit / Review page: a
// compact row that opens to the stored card and its review comment, or to its
// editor. The pieces live in src/review/card/.
import React, { useEffect, useId, useRef, useState } from 'react';
import PublishBadges from '../publish/PublishBadges';
import { cardPublishStatus } from '../publish/changes';
import {
  cardKind, cardLabel, deleteConfirmText, mismatchLines, plainError,
} from '../reviewHelpers';
import { confirmDialog, toast } from '../ui/feedback';
import ApprovalForm from './card/ApprovalForm';
import CardEditor from './card/CardEditor';
import { cardSummary } from './card/cardSummary';
import CommentBox from './card/CommentBox';
import MoreMenu from './card/MoreMenu';
import StoredCard from './card/StoredCard';
import { useCardEditor } from './card/useCardEditor';
import { useReviewComment } from './card/useReviewComment';
import { MODALITY_MAP } from './shared';
import '../ui/tokens.css';
import './card/card.css';

const sentence = (text) => text.charAt(0).toUpperCase() + text.slice(1);

// entityLinksReady: the facility links have loaded (saves wait for them).
// onCardState(dbKey, state | null): tells App whether this card has an open
// editor or unsaved text, so App can keep it on screen and warn before a tab
// switch or page close would throw that work away.
// expanded: when it changes to true / false the card opens / closes.
// startInEdit: open the editor on first mount.
// onRemoveApproval(procedure): optional; adds "Remove approval" to the menu.
// onCompare(examName): optional; opens the exam's two cards side by side.
// compact: drawn in half the page width (Compare), so the editor's preview
// stays behind its button.
// highlight: facility codes (comma-separated) to mark in the stored card.
// editBlocked: when set, Edit is off and this says why (Compare: the other
// card's editor is open).
export const ProcedureCard = React.memo(({
  group, page, reviewData, onUpdateReview, onSaveProcedureContent, onDeleteProcedure, onViewHistory,
  entityLinks, entityLinksReady = true, onCardState, tipSheetsBank, contentHash, publishState,
  siblingHash, siblingPublishState, mismatches, onApprove, onRemoveApproval, expanded, startInEdit = false,
  onCompare, compact = false, highlight = '', editBlocked = '',
}) => {
  const [cardError, setCardError] = useState('');
  const [open, setOpen] = useState(expanded === true);
  const [approving, setApproving] = useState(false);
  const editButtonRef = useRef(null);
  const uid = useId();

  const examName = group.baseName;
  const item = page === 'SCH' ? group.schItem : group.crItem;
  const sibling = page === 'SCH' ? group.crItem : group.schItem;
  const cardName = `${examName}_${page}`;
  const dbKey = cardName.replace(/\//g, '-');
  const isFinished = !!reviewData?.isFinished;
  const thisStatus = cardPublishStatus(contentHash, publishState);
  const contentHTML = (page === 'SCH'
    ? item?.Scheduling_x0020_Instructions
    : item?.Clinical_x0020_Review_x0020_Notes) || '';

  // Audit labels keep the raw (slash-containing) name so the per-card History
  // filter matches both review and content records for the same exam.
  const comment = useReviewComment({
    // `?? ''` guards the text box against a null comment (e.g. a History
    // restore of a record captured before the field existed).
    saved: reviewData?.comment ?? '',
    onSave: (text) => onUpdateReview(dbKey, { comment: text }, cardName),
  });
  const editor = useCardEditor({
    group, page, item, sibling, contentHTML, contentHash, publishState, siblingHash, siblingPublishState,
    entityLinks, entityLinksReady, onSaveProcedureContent, onUpdateReview, startInEdit,
  });

  // An open editor or unsaved comment holds the card open until it is resolved.
  const locked = editor.isOpen || comment.unsaved;
  const isOpen = open || locked;
  const [lastExpanded, setLastExpanded] = useState(expanded);
  if (expanded !== lastExpanded) {
    setLastExpanded(expanded);
    if (expanded === true || (expanded === false && !locked)) setOpen(expanded);
  }

  // Report open editor / unsaved work to App (see onCardState above).
  const editorDirty = editor.isOpen && editor.changed;
  useEffect(() => {
    onCardState?.(dbKey, { name: cardName, editorOpen: editor.isOpen, editorDirty, commentDirty: comment.unsaved });
  }, [onCardState, dbKey, cardName, editor.isOpen, editorDirty, comment.unsaved]);
  useEffect(() => () => onCardState?.(dbKey, null), [onCardState, dbKey]);

  // Closing the editor removes the focused button; put focus back on Edit.
  const wasEditing = useRef(false);
  useEffect(() => {
    if (wasEditing.current && !editor.isOpen && document.activeElement === document.body) editButtonRef.current?.focus();
    wasEditing.current = editor.isOpen;
  }, [editor.isOpen]);

  const toggleOpen = () => {
    if (!locked) {
      setOpen(!open);
      setApproving(false);
      return;
    }
    toast(editor.isOpen
      ? 'Close the editor before closing this card.'
      : 'Save or discard your comment before closing this card.', { tone: 'attention' });
  };

  const startEditing = () => {
    setCardError('');
    setApproving(false);
    editor.open();
  };

  const setFinished = async (next) => {
    setCardError('');
    // A typed but unsaved comment is saved with it: ticking moves the card to
    // the other list, which would otherwise lose it.
    const update = comment.unsaved ? { comment: comment.text, isFinished: next } : { isFinished: next };
    try {
      await onUpdateReview(dbKey, update, cardName);
    } catch (e) {
      setCardError(`Couldn't change Review done. ${plainError(e)}`);
      return;
    }
    const undo = async () => {
      try {
        await onUpdateReview(dbKey, { isFinished: !next }, cardName);
      } catch (e) {
        toast(`Couldn't undo Review done for ${examName}. ${plainError(e)}`, { tone: 'problem' });
      }
    };
    toast(`Marked ${cardLabel(examName, page)} as ${next ? 'Review done' : 'To review'}.`, { tone: 'ok', action: { label: 'Undo', onClick: undo } });
  };

  const removeApproval = async () => {
    setCardError('');
    try {
      await onRemoveApproval(item.Procedure);
      toast(`Removed the approval from ${cardLabel(examName, page)}. It won't be sent to SharePoint until it is approved again.`, { tone: 'ok' });
    } catch (e) {
      setCardError(`Couldn't remove the approval. ${plainError(e)}`);
    }
  };

  // Deletes only this tab's card. The matching card stays; it can be deleted
  // from its own tab.
  const deleteCard = async () => {
    if (!(await confirmDialog(deleteConfirmText(examName, page, { keepsSibling: !!sibling })))) return;
    setCardError('');
    try {
      await onDeleteProcedure(examName, false, page);
      toast(`Deleted ${cardLabel(examName, page)}. You can bring it back from History.`, { tone: 'ok' });
    } catch (e) {
      console.error(e);
      setCardError(`Couldn't delete ${cardLabel(examName, page)}. ${plainError(e)}`);
    }
  };

  const menuItems = [
    onCompare && item && sibling && { label: 'Compare the two cards side by side', onSelect: () => onCompare(examName) },
    onViewHistory && { label: 'History for this exam', onSelect: () => onViewHistory(examName) },
    // Opens the card too, so the approver sees what they are approving.
    onApprove && item && thisStatus.changed && !thisStatus.approved
      && { label: 'Approve to send to SharePoint', onSelect: () => { setOpen(true); setApproving(true); } },
    onRemoveApproval && item && thisStatus.ready && { label: 'Remove approval', onSelect: removeApproval },
    { label: 'Delete this card', onSelect: deleteCard, danger: true },
  ].filter(Boolean);

  const bodyId = `${uid}-body`;
  const doneHintId = `${uid}-done`;
  const disagreements = mismatchLines(mismatches);
  const problem = cardError || editor.openError;

  return (
    <article className={`procedure-card xc${compact ? ' xc--compact' : ''}`} aria-label={sentence(cardLabel(examName, page))}>
      <div className="xc-head">
        <div className="xc-about">
          <h2 className="xc-title">
            <button type="button" className="xc-toggle" aria-expanded={isOpen} aria-controls={bodyId} aria-disabled={locked || undefined} onClick={toggleOpen}>
              <span aria-hidden="true" className="xc-chevron" />
              {examName}
            </button>
          </h2>
          <p className="xc-summary">{item ? cardSummary(contentHTML, page) : `This exam has no ${cardKind(page)}`}</p>
          <div className="xc-chips">
            <span className="ui-chip">{MODALITY_MAP[group.ModalityId] || 'Other exam type'}</span>
            <span className={`ui-chip ${isFinished ? 'ui-chip--ok' : 'ui-chip--info'}`}>{isFinished ? 'Review done' : 'To review'}</span>
            {comment.saved.trim() && <span className="ui-chip ui-chip--info">Has a comment</span>}
            {disagreements.length > 0 && (onCompare && !editor.isOpen
              ? (
                <button type="button" className="ui-chip ui-chip--problem xc-chip-btn" onClick={() => onCompare(examName)} aria-label={`Scheduling and Clinical review disagree. Compare the two cards for ${examName} side by side`}>
                  Scheduling and Clinical review disagree <span aria-hidden="true">&rsaquo;</span>
                </button>
              )
              : <span className="ui-chip ui-chip--problem">Scheduling and Clinical review disagree</span>)}
            {onApprove && <PublishBadges hash={contentHash} state={publishState} />}
          </div>
        </div>
        <div className="xc-actions">
          <label className="xc-done">
            <input type="checkbox" checked={isFinished} aria-describedby={doneHintId} onChange={() => setFinished(!isFinished)} />
            Review done
          </label>
          <span id={doneHintId} className="ui-visually-hidden">Your own checklist. It does not approve or send the card.</span>
          {!editor.isOpen && item && (
            <button
              ref={editButtonRef} type="button" className="ui-btn ui-btn--primary" aria-label={`Edit ${cardLabel(examName, page)}`}
              onClick={startEditing} disabled={!!editBlocked} aria-describedby={editBlocked ? `${uid}-edit-blocked` : undefined}
            >
              Edit
            </button>
          )}
          {!editor.isOpen && item && editBlocked && <span id={`${uid}-edit-blocked`} className="ui-hint xc-edit-blocked">{editBlocked}</span>}
          {!editor.isOpen && <MoreMenu label={`More actions for ${examName}`} items={menuItems} />}
        </div>
      </div>

      {problem && <div role="alert" className="ui-banner ui-banner--problem">{problem}</div>}

      <div id={bodyId} hidden={!isOpen}>
        {isOpen && disagreements.length > 0 && (
          <div className="ui-banner ui-banner--attention xc-disagree">
            <p>The scheduling and clinical review cards give different answers:</p>
            <ul>{disagreements.map((line) => <li key={line}>{line}</li>)}</ul>
            {onCompare && !editor.isOpen && (
              <button type="button" className="ui-btn xc-compare" onClick={() => onCompare(examName)}>Compare side by side and fix</button>
            )}
          </div>
        )}
        {approving && !editor.isOpen && (
          <ApprovalForm
            page={page}
            hash={contentHash}
            onApprove={(who, hash) => onApprove(item.Procedure, who, hash)}
            onClose={(who) => {
              setApproving(false);
              editButtonRef.current?.focus();
              if (who) toast(`Approved ${cardLabel(examName, page)} to send to SharePoint.`, { tone: 'ok' });
            }}
          />
        )}
        {editor.isOpen && (
          <CardEditor
            editor={editor}
            page={page}
            hasSibling={!!sibling}
            approval={thisStatus.approved ? publishState : null}
            entityLinks={entityLinks}
            entityLinksReady={entityLinksReady}
            tipSheetsBank={tipSheetsBank}
            narrow={compact}
          />
        )}
        {isOpen && !editor.isOpen && (
          <div className="xc-view">
            <StoredCard html={contentHTML} highlight={highlight} />
            <CommentBox comment={comment} examName={examName} page={page} />
          </div>
        )}
      </div>
    </article>
  );
});

export default ProcedureCard;
