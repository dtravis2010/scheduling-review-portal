import './detail.css';

const LABELS = {
  yes: { icon: '✓', text: 'Offered' },
  limited: { icon: '!', text: 'Limited' },
  // The entity schedules it: the action is to transfer the call.
  transfer: { icon: '↪', text: 'Transfer', compactText: 'Transfer call' },
  no: { icon: '✕', text: 'Not offered' },
  unknown: { icon: '?', text: 'Not listed' },
};

export const AvailabilityBadge = ({ availability, compact = false }) => {
  const known = LABELS[availability] ? availability : 'unknown';
  const { icon, text, compactText } = LABELS[known];
  return (
    <span className={`avail avail--${known}${compact ? ' avail--compact' : ''}`}>
      <span aria-hidden="true">{icon}</span> {compact && compactText ? compactText : text}
    </span>
  );
};

// A note that the card itself cuts off ("…Stealth, Bra...").
const isCutOff = (note) => /(?:\.\.\.|…)\s*$/.test(note || '');

// "See full note" when the card links the full text; otherwise say plainly
// that the card cuts the note off.
export const NoteMore = ({ note, url }) => {
  if (url) {
    return (
      <>
        {' '}
        <a className="note-link" href={url} target="_blank" rel="noopener noreferrer">
          See full note<span className="visually-hidden"> (opens in a new tab)</span>
          <span aria-hidden="true"> ↗</span>
        </a>
      </>
    );
  }
  return isCutOff(note) ? <span className="muted"> (cut off in the card)</span> : null;
};

// The "Where it's offered" summary: a headline, then the exceptions (limited,
// transfer, not offered, and offered with a note), grouped by note. `summary`
// comes from summarizeAvailability in ExamDetail.jsx.
export const AvailabilitySummary = ({ summary }) => {
  const { total, offered, transfer = 0, notSet = false, headline, groups } = summary;
  let tone = 'limited';
  if (notSet) tone = 'limited';
  else if (offered === total) tone = 'yes';
  else if (offered === 0) tone = transfer > 0 ? 'transfer' : 'no';
  return (
    <div className={`avail-summary avail-summary--${tone}`}>
      <p className="avail-summary-headline">{headline}</p>
      {groups.length > 0 && (
        <ul className="avail-summary-list">
          {groups.map((g, i) => (
            <li key={i}>
              <AvailabilityBadge availability={g.availability} compact />{' '}
              <span>
                <strong>{g.label}</strong>
                {g.note ? `: ${g.note}` : g.crNote ? ':' : '.'}
                {g.note && <NoteMore note={g.note} url={g.noteUrl} />}
                {g.crNote && (
                  <span className="cr-note cr-note--row">
                    <strong>Clinical review:</strong> {g.crNote}
                  </span>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
