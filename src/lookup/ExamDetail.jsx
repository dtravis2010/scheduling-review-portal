import { useEffect, useRef, useState } from 'react';
import { availabilityAt, protocolsFor } from './search';
import { AvailabilityBadge, AvailabilitySummary } from './Availability';
import './detail.css';

const STATUS_TEXT = {
  yes: 'Offered',
  limited: 'Limited',
  transfer: 'Entity schedules it (transfer the call)',
  no: 'Not offered',
  unknown: 'Not listed',
};
const GROUP_ORDER = ['limited', 'transfer', 'no', 'unknown'];
const GROUP_LABEL = { limited: 'Limited at', transfer: 'Entity schedules at', no: 'Not offered at', unknown: 'Not listed for' };

// Shown on out-of-scope exams (the entities schedule them themselves).
const OUT_OF_SCOPE_TEXT = 'We don’t schedule this exam. Transfer to the entity schedulers.';

// Card section labels (written by the bot export) shown as small sub-headings
// in the guidance lists instead of as bullets.
const SECTION_LABEL = /^(?:Visit types|Shared entity notes|Epic orderables|Pertinent tip sheets):$/i;

// Show the full facility table open only when it is short.
const OPEN_TABLE_MAX = 6;

// Where an exam is offered, exceptions first. Facilities that share the same
// answer and note are grouped, so 18 "entity schedules" rows read as one line.
//   { total, offered, headline, groups: [{ availability, label, names, note }] }
// Shown where the Clinical Review card's Performs answer differs from the
// Scheduling card's (which is what the page and the bot use).
const CR_TEXT = { yes: 'Offered', no: 'Not offered', transfer: 'Transfer' };
const CrDiffers = ({ availability }) => (
  <span className="cr-differs">
    {' '}Clinical Review card says {CR_TEXT[availability]}. Check before booking.
  </span>
);

const summarizeAvailability = (exam, facilities) => {
  const rows = facilities.map((f) => ({ name: f.name, ...availabilityAt(exam, f.id) }));
  const total = rows.length;
  const yes = rows.filter((r) => r.availability === 'yes');
  const offered = rows.filter((r) => r.availability === 'yes' || r.availability === 'limited').length;
  const transfer = rows.filter((r) => r.availability === 'transfer').length;

  const byKey = new Map();
  for (const r of rows) {
    if (r.availability === 'yes') continue;
    const status = GROUP_LABEL[r.availability] ? r.availability : 'unknown';
    const note = (r.note || '').trim();
    const key = `${status}|${note}`;
    if (!byKey.has(key)) byKey.set(key, { availability: status, note, names: [] });
    byKey.get(key).names.push(r.name);
  }
  const groups = [...byKey.values()].sort(
    (a, b) => GROUP_ORDER.indexOf(a.availability) - GROUP_ORDER.indexOf(b.availability),
  );

  // Offered at half the facilities or fewer: name the places it IS offered.
  const few = offered > 0 && offered * 2 <= total;
  for (const g of groups) {
    if (g.names.length === total) g.label = 'All facilities';
    // Those places are named in the headline, so a plain "not offered" group
    // needs no list of codes.
    else if (few && g.availability === 'no' && !g.note) g.label = `Not offered at the other ${g.names.length}`;
    else g.label = `${GROUP_LABEL[g.availability]} ${g.names.join(', ')}`;
  }

  let headline;
  if (total === 0) headline = 'No facilities listed.';
  else if (yes.length === total) headline = `Offered at all ${total} facilities.`;
  else if (offered === total) headline = `Offered at all ${total} facilities, with limits at some.`;
  else if (offered === 0 && transfer === total) {
    headline = 'We don’t schedule this exam. Transfer the call to the entity schedulers.';
  } else if (offered === 0 && transfer > 0) {
    headline = `We don’t schedule this exam. Transfer the call where the entity schedules it (${transfer} of ${total} facilities).`;
  } else if (offered === 0) headline = `Not offered at any of the ${total} facilities.`;
  else if (few) {
    headline = yes.length
      ? `Offered at only ${offered} of ${total} facilities: ${yes.map((r) => r.name).join(', ')}.`
      : `Offered at only ${offered} of ${total} facilities.`;
  } else headline = `Offered at ${offered} of ${total} facilities.`;

  return { total, offered, transfer, headline, groups };
};

// Guidance lines split at the card's section labels:
//   [{ heading: 'Visit types' | null, items: [...] }]
const sectionsOf = (items) => {
  const sections = [{ heading: null, items: [] }];
  for (const item of items) {
    if (SECTION_LABEL.test(item)) sections.push({ heading: item.slice(0, -1), items: [] });
    else sections[sections.length - 1].items.push(item);
  }
  return sections.filter((s) => s.heading || s.items.length);
};

const formatDate = (iso) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

const bullets = (items) =>
  items.length ? items.map((i) => (SECTION_LABEL.test(i) ? i : `- ${i}`)) : ['- No guidance recorded.'];

// Plain text for "Copy guidance": what a supervisor would paste into a message.
const guidanceText = ({ exam, parent, protocols, summary, facilityName, selectedAvailability }) => {
  const out = [exam.name];
  if (exam.outOfScope) out.push(OUT_OF_SCOPE_TEXT);
  if (exam.needsReview) out.push('NOTE: This guidance is marked as needing review. Double-check before booking.');
  if (parent) out.push(`Special protocol, ordered as ${parent.name}. It has its own rules; check availability before booking.`);
  if (protocols.length) out.push(`Has a special protocol with different rules: ${protocols.map((p) => p.name).join(', ')}.`);
  if (selectedAvailability) {
    const note = selectedAvailability.note ? `. ${selectedAvailability.note}` : '';
    out.push(`At ${facilityName}: ${STATUS_TEXT[selectedAvailability.availability] || STATUS_TEXT.unknown}${note}`);
  }
  out.push('', 'Scheduling', ...bullets(exam.scheduling));
  out.push('', 'Clinical review', ...bullets(exam.clinicalReview));
  out.push('', 'Where it’s offered', summary.headline);
  for (const g of summary.groups) out.push(g.note ? `- ${g.label}: ${g.note}` : `- ${g.label}.`);
  if (exam.lastReviewed) out.push('', `Guidance last reviewed ${formatDate(exam.lastReviewed)}.`);
  return out.join('\n');
};

// Clipboard API first; the old execCommand route for browsers or pages where
// it isn't available. Resolves true when the text was copied.
const copyText = async (text) => {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the fallback
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = typeof document.execCommand === 'function' && document.execCommand('copy');
    area.remove();
    return Boolean(ok);
  } catch {
    return false;
  }
};

const COPY_MESSAGE = {
  copied: 'Copied',
  failed: 'Couldn’t copy. Select the text and copy it yourself.',
};

const GuidanceList = ({ title, items }) => (
  <section className="guidance-block">
    <h3>{title}</h3>
    {items.length ? (
      sectionsOf(items).map((s, i) => (
        <div key={`${s.heading}|${i}`} className="guidance-section">
          {s.heading && <h4 className="guidance-subhead">{s.heading}</h4>}
          {s.items.length > 0 && (
            <ul>
              {s.items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          )}
        </div>
      ))
    ) : (
      <p className="muted">No guidance recorded.</p>
    )}
  </section>
);

const ExamDetail = ({ exam, exams, facilities, facilityId, onOpenExam, footer = null }) => {
  const parent = exam.kind === 'protocol' ? exams.find((e) => e.id === exam.parentId) : null;
  const protocols = protocolsFor(exams, exam.id);
  const selectedAvailability = facilityId ? availabilityAt(exam, facilityId) : null;
  const facilityName = facilities.find((f) => f.id === facilityId)?.name;
  const summary = summarizeAvailability(exam, facilities);

  // Copy status belongs to one exam; opening another exam clears it.
  const [copy, setCopy] = useState({ examId: null, status: null });
  const copyStatus = copy.examId === exam.id ? copy.status : null;
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  const onCopy = async () => {
    const ok = await copyText(guidanceText({ exam, parent, protocols, summary, facilityName, selectedAvailability }));
    setCopy({ examId: exam.id, status: ok ? 'copied' : 'failed' });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopy({ examId: null, status: null }), ok ? 3000 : 8000);
  };

  // Printing shows the full facility table even when it is collapsed.
  const articleRef = useRef(null);
  useEffect(() => {
    const opened = [];
    const before = () => {
      for (const d of articleRef.current?.querySelectorAll('details:not([open])') || []) {
        d.open = true;
        opened.push(d);
      }
    };
    const after = () => {
      while (opened.length) opened.pop().open = false;
    };
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
    };
  }, []);

  return (
    <article className="exam-detail" aria-labelledby={`exam-${exam.id}`} ref={articleRef}>
      <div className="detail-head">
        <div className="detail-title-row">
          <h2 id={`exam-${exam.id}`}>{exam.name}</h2>
          <div className="copy-guidance">
            <button type="button" className="copy-button" onClick={onCopy}>
              Copy guidance
            </button>
            <span className={`copy-status copy-status--${copyStatus || 'idle'}`} role="status" aria-live="polite">
              {copyStatus ? COPY_MESSAGE[copyStatus] : ''}
            </span>
          </div>
        </div>
        <div className="result-meta">
          <span className="pill">{exam.category}</span>
          {parent && <span className="pill pill--protocol">Special protocol</span>}
          {exam.needsReview && <span className="pill pill--review">Needs review</span>}
        </div>
      </div>

      {selectedAvailability && (
        <p className={`facility-answer facility-answer--${selectedAvailability.availability}`}>
          <AvailabilityBadge availability={selectedAvailability.availability} /> at {facilityName}
          {selectedAvailability.note && <span>. {selectedAvailability.note}</span>}
          {selectedAvailability.crAvailability && <CrDiffers availability={selectedAvailability.crAvailability} />}
        </p>
      )}

      {exam.outOfScope && (
        <div className="callout callout--transfer" role="note">
          <p>
            <strong>{OUT_OF_SCOPE_TEXT}</strong>
          </p>
        </div>
      )}

      {parent && (
        <div className="callout callout--protocol">
          <p>
            <strong>This is a special protocol, not a routine exam.</strong> It is ordered as{' '}
            {[parent, ...(exam.alsoUnder || []).map((id) => exams.find((e) => e.id === id)).filter(Boolean)].map((p, i, all) => (
              <span key={p.id}>
                {i > 0 && (i === all.length - 1 ? ' or ' : ', ')}
                <button type="button" className="link-button" onClick={() => onOpenExam(p.id)}>
                  {p.name}
                </button>
              </span>
            ))}
            , but it has its own rules and is offered at fewer facilities. Check availability below
            before booking.
          </p>
        </div>
      )}

      {protocols.length > 0 && (
        <div className="callout">
          <p>
            <strong>Has a special protocol with different rules:</strong>{' '}
            {protocols.map((p, i) => (
              <span key={p.id}>
                {i > 0 && ', '}
                <button type="button" className="link-button" onClick={() => onOpenExam(p.id)}>
                  {p.name}
                </button>
              </span>
            ))}
            . If the order mentions it, use that page instead.
          </p>
        </div>
      )}

      {exam.needsReview && (
        <div className="callout callout--review" role="note">
          <p>
            <strong>This guidance is marked as needing review.</strong> Double-check it before booking.
          </p>
        </div>
      )}

      <div className="guidance-grid">
        <GuidanceList title="Scheduling" items={exam.scheduling} />
        <GuidanceList title="Clinical review" items={exam.clinicalReview} />
      </div>

      <section className="guidance-block" aria-labelledby={`where-${exam.id}`}>
        <h3 id={`where-${exam.id}`}>Where it’s offered</h3>
        <AvailabilitySummary summary={summary} />
        {(() => {
          const differ = facilities.filter((f) => availabilityAt(exam, f.id).crAvailability);
          return differ.length > 0 ? (
            <p className="cr-differs-summary">
              <strong>The Scheduling and Clinical Review cards disagree</strong> on whether{' '}
              {differ.length === 1 ? 'this facility does' : `these ${differ.length} facilities do`} this exam:{' '}
              {differ.map((f) => f.name).join(', ')}. This page shows the Scheduling card&rsquo;s answer. Check before booking.
            </p>
          ) : null;
        })()}
        <details
          key={exam.id}
          className="facility-details"
          open={facilities.length <= OPEN_TABLE_MAX}
        >
          <summary>Every facility ({facilities.length})</summary>
          <table className="facility-table">
            <caption className="visually-hidden">Facility availability for {exam.name}</caption>
            <thead>
              <tr>
                <th scope="col">Facility</th>
                <th scope="col">Availability</th>
                <th scope="col">Note</th>
              </tr>
            </thead>
            <tbody>
              {facilities.map((f) => {
                const a = availabilityAt(exam, f.id);
                return (
                  <tr key={f.id} className={f.id === facilityId ? 'is-selected' : undefined}>
                    <th scope="row">{f.name}</th>
                    <td>
                      <AvailabilityBadge availability={a.availability} />
                    </td>
                    <td>
                      {a.note}
                      {a.crAvailability && <CrDiffers availability={a.crAvailability} />}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </details>
      </section>

      <details className="matching-details">
        <summary>How this exam is found and ordered</summary>
        <div className="matching-grid">
          <div>
            <h4>Search wording</h4>
            <p className="muted">Words supervisors type that find this {parent ? 'protocol' : 'exam'}.</p>
            <ul className="chip-list">
              {exam.aliases.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          </div>
          <div>
            <h4>Order names</h4>
            <p className="muted">
              {parent
                ? `How it appears on the order. These are shared with ${parent.name}, so searching them shows ${parent.name}, not this protocol.`
                : 'How it appears on the order. Searching these also finds this exam.'}
            </p>
            <ul className="chip-list chip-list--mono">
              {exam.orderables.map((o) => (
                <li key={o}>{o}</li>
              ))}
            </ul>
          </div>
        </div>
      </details>

      <p className="muted reviewed">
        {exam.lastReviewed
          ? `Guidance last reviewed ${formatDate(exam.lastReviewed)}.`
          : 'No review date recorded for this guidance.'}
      </p>
      {footer}
    </article>
  );
};

export default ExamDetail;
