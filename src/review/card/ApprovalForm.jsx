// ApprovalForm.jsx — names the person approving a card to be sent to SharePoint.
// The approval is tied to the card's current content, so a later edit ends it.
import { useId, useState } from 'react';
import { APPROVER_SUGGESTIONS } from '../../publish/changes';
import { plainError } from '../../reviewHelpers';

const ApprovalForm = ({ page, hash, onApprove, onClose }) => {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const id = useId();
  const who = name.trim();

  const submit = async (e) => {
    e.preventDefault();
    if (!who || busy) return;
    setBusy(true);
    setError('');
    try {
      await onApprove(who, hash);
      onClose(who);
    } catch (err) {
      setError(`The approval was not saved. ${plainError(err)}`);
      setBusy(false);
    }
  };

  return (
    <form
      className="xc-approve"
      aria-label="Approve to send to SharePoint"
      onSubmit={submit}
      onKeyDown={(e) => { if (e.key === 'Escape' && !busy) onClose(); }}
    >
      <div className="ui-field">
        <label className="ui-label" htmlFor={id}>Approver&rsquo;s name</label>
        <input
          id={id}
          className="ui-input"
          list={`${id}-names`}
          value={name}
          onChange={(e) => setName(e.target.value)}
          aria-describedby={`${id}-hint`}
          autoFocus
        />
        <datalist id={`${id}-names`}>
          {(APPROVER_SUGGESTIONS[page] || []).map((n) => <option key={n} value={n} />)}
        </datalist>
        <p id={`${id}-hint`} className="ui-hint">You are approving the card as shown below. Editing it later ends the approval.</p>
      </div>
      <div className="xc-row">
        <button type="submit" className="ui-btn ui-btn--primary" disabled={busy || !who || !hash}>{busy ? 'Saving…' : 'Approve'}</button>
        <button type="button" className="ui-btn" disabled={busy} onClick={() => onClose()}>Cancel</button>
      </div>
      {error && <p role="alert" className="ui-error-text">{error}</p>}
    </form>
  );
};

export default ApprovalForm;
