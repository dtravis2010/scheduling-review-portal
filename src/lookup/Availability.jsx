import './detail.css';

const LABELS = {
  yes: { icon: '✓', text: 'Offered' },
  limited: { icon: '!', text: 'Limited' },
  // The entity schedules it: the action is to transfer the call.
  transfer: { icon: '↪', text: 'Transfer' },
  no: { icon: '✕', text: 'Not offered' },
  unknown: { icon: '?', text: 'Not listed' },
};

export const AvailabilityBadge = ({ availability, compact = false }) => {
  const known = LABELS[availability] ? availability : 'unknown';
  const { icon, text } = LABELS[known];
  return (
    <span
      className={`avail avail--${known}${compact ? ' avail--compact' : ''}`}
      title={known === 'transfer' ? 'Entity schedules this exam. Transfer the call to the entity schedulers.' : undefined}
    >
      <span aria-hidden="true">{icon}</span> {text}
    </span>
  );
};

// The "Where it's offered" summary: a headline, then the exceptions (limited,
// transfer and not offered), grouped by note. `summary` comes from
// summarizeAvailability in ExamDetail.jsx.
export const AvailabilitySummary = ({ summary }) => {
  const { total, offered, transfer = 0, headline, groups } = summary;
  let tone = 'limited';
  if (offered === total) tone = 'yes';
  else if (offered === 0) tone = transfer > 0 ? 'transfer' : 'no';
  return (
    <div className={`avail-summary avail-summary--${tone}`}>
      <p className="avail-summary-headline">{headline}</p>
      {groups.length > 0 && (
        <ul className="avail-summary-list">
          {groups.map((g) => (
            <li key={`${g.availability}|${g.note}`}>
              <AvailabilityBadge availability={g.availability} compact />{' '}
              <span>
                <strong>{g.label}</strong>
                {g.note ? `: ${g.note}` : '.'}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
