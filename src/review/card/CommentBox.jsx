// CommentBox.jsx — the reviewers' note on a card. State: useReviewComment.js.
import { useId } from 'react';
import { cardLabel } from '../../reviewHelpers';
import { toast } from '../../ui/feedback';

const CommentBox = ({ comment, examName, page }) => {
  const id = useId();
  const { text, saved, status, error, conflict, unsaved } = comment;
  const saving = status === 'saving';

  const dropMine = () => {
    const mine = text;
    comment.takeSaved();
    toast('Your unsaved comment was discarded.', { action: { label: 'Undo', onClick: () => comment.change(mine) } });
  };

  return (
    <section className="xc-comment" aria-label="Review comment">
      <div className="ui-field">
        <label className="ui-label" htmlFor={id}>Review comment</label>
        <p id={`${id}-hint`} className="ui-hint">
          Everyone who uses these review pages can read it. It is not part of the card and is never sent to SharePoint or the bot.
        </p>
        <textarea
          id={id}
          className="ui-textarea"
          aria-label={`Review comment on ${cardLabel(examName, page)}`}
          aria-describedby={`${id}-hint`}
          value={text}
          onChange={(e) => comment.change(e.target.value)}
        />
      </div>
      {conflict && (
        <div className="ui-banner ui-banner--attention xc-conflict" role="status">
          <p>Someone else saved a different comment on this card while you were typing{saved ? `: “${saved}”` : ' (they cleared it)'}.</p>
          <div className="xc-row">
            <button type="button" className="ui-btn" onClick={dropMine}>Use their version</button>
            <button type="button" className="ui-btn" onClick={comment.keepMine}>Keep mine</button>
          </div>
        </div>
      )}
      {error && <div role="alert" className="ui-banner ui-banner--problem">{error}</div>}
      <div className="xc-row">
        <button type="button" className="ui-btn ui-btn--primary" onClick={comment.save} disabled={!unsaved || saving}>
          {saving ? 'Saving…' : 'Save comment'}
        </button>
        {unsaved && !saving && !conflict && (
          <button type="button" className="ui-btn ui-btn--quiet" onClick={dropMine}>Discard comment changes</button>
        )}
        {unsaved && !saving && <span className="ui-chip ui-chip--attention">Comment not saved yet</span>}
        <span role="status" className="xc-state">{status === 'saved' ? 'Comment saved' : ''}</span>
      </div>
    </section>
  );
};

export default CommentBox;
