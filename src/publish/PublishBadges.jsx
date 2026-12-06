// PublishBadges.jsx — per-card publish state in the Edit / Review tools.
import { useState } from 'react';
import { APPROVER_SUGGESTIONS, cardPublishStatus } from './changes';

const pill = (bg, border, color) => ({
  padding: '0.2rem 0.65rem', background: bg, border: `1px solid ${border}`, color,
  fontSize: '0.75rem', fontWeight: 700, borderRadius: '999px', whiteSpace: 'nowrap',
});

// Publish state of one card: "Changed since publish" / "Ready to export" /
// "Published" badges and the "Approve for publish" action. Approval is tied to
// the card's content hash, so any later edit voids it without anyone clearing it.
// readOnly (while the card is being edited) shows the badges without the action.
export default function PublishBadges({ page, hash, state, onApprove, readOnly = false }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  if (!hash) return null;
  const st = cardPublishStatus(hash, state);
  const listId = `approvers-${page}-${hash.slice(0, 12)}`;
  const confirm = async () => {
    const who = name.trim();
    if (!who) return;
    setBusy(true);
    try {
      await onApprove(who, hash);
      setOpen(false);
      setName('');
    } catch (e) {
      alert('Approval failed: ' + (e.message || 'unknown error'));
    } finally {
      setBusy(false);
    }
  };
  const approvedTitle = `Approved ${state?.approvedAt ? new Date(state.approvedAt).toLocaleString() : ''}`.trim();
  return (
    <>
      {st.changed && !st.ready && (
        <span style={pill('rgba(251,146,60,0.15)', 'rgba(251,146,60,0.45)', '#fdba74')} title={st.neverPublished ? 'No published copy recorded for this card yet' : 'This card differs from what was last published to SharePoint'}>
          {st.neverPublished ? 'Not yet published' : 'Changed since publish'}
        </span>
      )}
      {st.ready && (
        <span style={pill('rgba(52,211,153,0.15)', 'rgba(52,211,153,0.45)', '#6ee7b7')} title={`${approvedTitle}. Goes into Export changes.`}>
          Ready to export — approved{state?.approvedBy ? ` by ${state.approvedBy}` : ''}
        </span>
      )}
      {!st.changed && !st.neverPublished && (
        <span style={pill('rgba(148,163,184,0.12)', 'rgba(148,163,184,0.4)', '#cbd5e1')} title="Matches the copy recorded as published in SharePoint">
          Published ✓
        </span>
      )}
      {st.approvalVoid && (
        <span style={pill('rgba(248,113,113,0.12)', 'rgba(248,113,113,0.4)', '#fca5a5')} title={`Approved by ${state?.approvedBy || '?'}, but the card was edited afterwards`}>
          Approval void — edited after approval
        </span>
      )}
      {!readOnly && st.changed && !st.approved && !open && (
        <button type="button" className="btn" onClick={() => setOpen(true)} style={{ ...pill('rgba(52,211,153,0.1)', 'rgba(52,211,153,0.4)', '#6ee7b7'), cursor: 'pointer' }}>
          Approve for publish
        </button>
      )}
      {!readOnly && open && (
        <span style={{ display: 'inline-flex', gap: '0.35rem', alignItems: 'center' }}>
          <input
            list={listId}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !busy) confirm(); if (e.key === 'Escape') setOpen(false); }}
            placeholder="Approver's name"
            aria-label="Approver's name"
            autoFocus
            style={{ background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(255,255,255,0.15)', borderRadius: '0.375rem', padding: '0.2rem 0.5rem', color: 'var(--text-primary, #f1f5f9)', fontSize: '0.8rem', width: '12rem' }}
          />
          <datalist id={listId}>
            {(APPROVER_SUGGESTIONS[page] || []).map((n) => <option key={n} value={n} />)}
          </datalist>
          <button type="button" className="btn" disabled={busy || !name.trim()} onClick={confirm} style={{ ...pill('rgba(52,211,153,0.2)', 'rgba(52,211,153,0.5)', '#6ee7b7'), cursor: 'pointer' }}>
            {busy ? 'Saving…' : 'Approve'}
          </button>
          <button type="button" className="btn" onClick={() => setOpen(false)} style={{ ...pill('rgba(255,255,255,0.06)', 'rgba(255,255,255,0.15)', 'var(--text-muted)'), cursor: 'pointer' }}>
            Cancel
          </button>
        </span>
      )}
    </>
  );
}
