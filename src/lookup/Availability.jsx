const LABELS = {
  yes: { icon: '✓', text: 'Offered' },
  limited: { icon: '!', text: 'Limited' },
  no: { icon: '✕', text: 'Not offered' },
  unknown: { icon: '?', text: 'Not listed' },
};

export const AvailabilityBadge = ({ availability, compact = false }) => {
  const { icon, text } = LABELS[availability] || LABELS.unknown;
  return (
    <span className={`avail avail--${availability}${compact ? ' avail--compact' : ''}`}>
      <span aria-hidden="true">{icon}</span> {text}
    </span>
  );
};

// The "Where it's offered" summary: a headline, then the exceptions (limited
// and not offered), grouped by note. `summary` comes from summarizeAvailability
// in ExamDetail.jsx.
export const AvailabilitySummary = ({ summary }) => {
  const { total, offered, headline, groups } = summary;
  const tone = offered === total ? 'yes' : offered === 0 ? 'no' : 'limited';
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
