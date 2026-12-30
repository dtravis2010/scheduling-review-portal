import { useEffect, useRef, useState } from 'react';
import { availabilityAt, protocolsFor } from './search';
import { AvailabilityBadge, AvailabilitySummary, NoteMore } from './Availability';
import './detail.css';

const STATUS_TEXT = {
  yes: 'Offered',
  limited: 'Limited',
  transfer: 'The facility schedules it (transfer the call)',
  no: 'Not offered',
  unknown: 'Not listed',
};
// Exceptions first; Offered facilities only get a group when they have a note.
const GROUP_ORDER = ['limited', 'transfer', 'no', 'unknown', 'yes'];
const GROUP_LABEL = {
  yes: 'Offered at',
  limited: 'Limited at',
  transfer: 'The facility schedules it at',
  no: 'Not offered at',
  unknown: 'Not listed for',
};

// Shown on out-of-scope exams (the facilities schedule them themselves).
const OUT_OF_SCOPE_TEXT = 'We don’t schedule this exam. Transfer to the entity schedulers.';

// An exam that is both an exam card and on the out-of-scope list.
const SCOPE_CONFLICT_TEXT = {
  card: 'This exam is also on the out-of-scope list. Check with a supervisor.',
  outOfScope: 'This exam also has an exam card with scheduling instructions. Check with a supervisor.',
};
const scopeConflictText = (exam) => (exam.outOfScope ? SCOPE_CONFLICT_TEXT.outOfScope : SCOPE_CONFLICT_TEXT.card);

// The Clinical Review card's overview paragraphs (live exams).
const aboutOf = (exam) => (Array.isArray(exam.about) ? exam.about : [exam.about]).filter((t) => typeof t === 'string' && t);

// A card whose visit-type table has a CPT code in the code column.
const SHIFTED_COLUMNS_TEXT = 'Visit type columns look shifted on this card; check with a supervisor.';

// A card with no facility table: an older layout, or one nobody has filled in.
const NOT_SET_TEXT = 'This exam’s card does not list its facilities in a form this page can read. Check with a supervisor before booking.';
const NOT_SET_HEADLINE = 'Where it’s offered has not been set on this card.';

// A card with no scheduling instructions at all.
const NO_SCHEDULING_TEXT = 'No scheduling instructions on this card yet.';

// A line of card text that ends with ":" is a sub-heading for the lines after
// it ("Visit types:", "Eligibility:"). These card section labels (written by
// the bot export) also get the small capitals style.
const isHeading = (item) => typeof item === 'string' && /:\s*$/.test(item) && item.trim().length > 1;
const headingText = (item) => item.trim().replace(/\s*:\s*$/, '');
const SECTION_LABEL = /^(?:Visit types|Shared entity notes|Epic orderables|Pertinent tip sheets)$/i;
const ORDERABLES_HEADING = /^Epic orderables$/i;
const TIP_SHEETS_HEADING = /^Pertinent tip sheets$/i;

// Show the full facility table open only when it is short.
const OPEN_TABLE_MAX = 6;

const OFFERED = new Set(['yes', 'limited']);
const CR_TEXT = { yes: 'Offered', no: 'Not offered', transfer: 'Transfer (the facility schedules it)' };

// Where the Clinical Review card's Performs answer differs from the Scheduling
// card's (which is what the page and the bot use), and the difference matters
// to the person booking: Scheduling says yes but Clinical Review says no or
// transfer, or Scheduling says no but Clinical Review says yes.
const crConflict = (a) => {
  const cr = a?.crAvailability;
  if (!cr || !CR_TEXT[cr]) return null;
  if (OFFERED.has(a.availability) && (cr === 'no' || cr === 'transfer')) return { cr, tone: 'warn' };
  if (a.availability === 'no' && cr === 'yes') return { cr, tone: 'info' };
  return null;
};

const crConflictText = (a, facilityName) => {
  const c = crConflict(a);
  if (!c) return '';
  const at = facilityName ? ` at ${facilityName}` : '';
  return c.cr === 'yes'
    ? `Clinical Review card says Offered${at}. Check with clinical review before sending the patient elsewhere.`
    : `Clinical Review card says ${CR_TEXT[c.cr]}${at}. Check with clinical review before booking.`;
};

const CrConflict = ({ availability, facilityName }) => {
  const c = crConflict(availability);
  if (!c) return null;
  return <span className={`cr-differs cr-differs--${c.tone}`}>{crConflictText(availability, facilityName)}</span>;
};

// Where an exam is offered, exceptions first. Facilities that share the same
// answer and notes are grouped, so 18 "facility schedules it" rows read as one line.
// Offered facilities are listed only when they carry a note.
//   { total, offered, headline, groups: [{ availability, label, names, note, crNote, noteUrl }] }
const summarizeAvailability = (exam, facilities) => {
  const rows = facilities.map((f) => ({ name: f.name, ...availabilityAt(exam, f.id) }));
  const total = rows.length;
  const yes = rows.filter((r) => r.availability === 'yes');
  const offered = rows.filter((r) => OFFERED.has(r.availability)).length;
  const transfer = rows.filter((r) => r.availability === 'transfer').length;

  const byKey = new Map();
  let noted = 0;
  for (const r of rows) {
    const note = String(r.note || '').trim();
    const crNote = String(r.crNote || '').trim();
    const noteUrl = String(r.noteUrl || '').trim();
    if (r.availability === 'yes') {
      if (!note && !crNote) continue;
      noted += 1;
    }
    const status = GROUP_LABEL[r.availability] ? r.availability : 'unknown';
    const key = JSON.stringify([status, note, crNote, noteUrl]);
    if (!byKey.has(key)) byKey.set(key, { availability: status, note, crNote, noteUrl, names: [] });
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
    else if (few && g.availability === 'no' && !g.note && !g.crNote) g.label = `Not offered at the other ${g.names.length}`;
    else g.label = `${GROUP_LABEL[g.availability]} ${g.names.join(', ')}`;
  }

  const notes = noted === 1 ? ' (1 has a note)' : noted > 1 ? ` (${noted} have notes)` : '';
  let headline;
  if (exam.facilitiesNotSet) return { total, offered: 0, transfer: 0, notSet: true, headline: NOT_SET_HEADLINE, groups: [] };
  if (total === 0) headline = 'No facilities listed.';
  else if (yes.length === total) headline = `Offered at all ${total} facilities${notes}.`;
  else if (offered === total) headline = `Offered at all ${total} facilities, with limits at some.`;
  else if (offered === 0 && transfer === total) {
    headline = 'We don’t schedule this exam. Transfer the call to the entity schedulers.';
  } else if (offered === 0 && transfer > 0) {
    headline = `We don’t schedule this exam. Transfer the call where the facility schedules it (${transfer} of ${total} facilities).`;
  } else if (offered === 0) headline = `Not offered at any of the ${total} facilities.`;
  else if (few) {
    headline = yes.length
      ? `Offered at only ${offered} of ${total} facilities: ${yes.map((r) => r.name).join(', ')}.`
      : `Offered at only ${offered} of ${total} facilities.`;
  } else headline = `Offered at ${offered} of ${total} facilities.`;

  return { total, offered, transfer, headline, groups };
};

// The facilities that do an exam, for "where can I send the patient":
// "Allen (THA), Denton (THDN) (limited)".
const offeredElsewhere = (exam, facilities, facilityId) =>
  facilities
    .filter((f) => f.id !== facilityId)
    .map((f) => ({ f, a: availabilityAt(exam, f.id).availability }))
    .filter(({ a }) => OFFERED.has(a))
    .map(({ f, a }) => (a === 'limited' ? `${f.name} (limited)` : f.name));

// Guidance lines split at sub-headings (lines ending in ":"):
//   [{ heading: 'Visit types' | null, label: bool, items: [...] }]
const sectionsOf = (items = []) => {
  const sections = [{ heading: null, items: [] }];
  for (const item of items) {
    if (isHeading(item)) {
      const heading = headingText(item);
      sections.push({ heading, label: SECTION_LABEL.test(heading), items: [] });
    } else sections[sections.length - 1].items.push(item);
  }
  return sections.filter((s) => s.heading || s.items.length);
};

// Clinical review lines, without the Epic orderables (order data, shown with
// the other order names) and, when the exam has linked tip sheets, without the
// plain-text tip sheet list they replace.
const splitClinical = (exam) => {
  const tipSheets = (Array.isArray(exam.tipSheets) ? exam.tipSheets : []).filter((t) => t && t.title);
  const review = [];
  const orderables = [];
  for (const s of sectionsOf(exam.clinicalReview || [])) {
    if (s.heading && ORDERABLES_HEADING.test(s.heading)) orderables.push(...s.items);
    else if (s.heading && tipSheets.length && TIP_SHEETS_HEADING.test(s.heading)) continue;
    else review.push(s);
  }
  // Live exams carry the CR card's Epic orderables as their own field.
  for (const o of Array.isArray(exam.epicOrderables) ? exam.epicOrderables : []) {
    const extra = [o.contrast, o.epicId && `Epic ID ${o.epicId}`].filter(Boolean).join(', ');
    const text = [o.name, extra && `(${extra})`].filter(Boolean).join(' ');
    if (text && !orderables.includes(text)) orderables.push(text);
  }
  return { review, orderables, tipSheets };
};

const formatDate = (iso) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

const sectionLines = (sections) => {
  const out = [];
  for (const s of sections) {
    if (s.heading) out.push(`${s.heading}:`);
    for (const i of s.items) out.push(`- ${i}`);
  }
  return out;
};

const bullets = (items, empty = 'No guidance recorded.') => (items?.length ? sectionLines(sectionsOf(items)) : [`- ${empty}`]);

// Plain text for "Copy guidance": what a supervisor would paste into a message.
const guidanceText = ({ exam, facilities, facilityId, parent, protocols, summary, facilityName, selectedAvailability }) => {
  const out = [exam.name];
  if (exam.outOfScope) out.push(OUT_OF_SCOPE_TEXT);
  if (exam.scopeConflict) out.push(`NOTE: ${scopeConflictText(exam)}`);
  if (exam.columnsShifted) out.push(`NOTE: ${SHIFTED_COLUMNS_TEXT}`);
  if (exam.facilitiesNotSet) out.push(`NOTE: ${NOT_SET_TEXT}`);
  if (exam.needsReview) out.push('NOTE: This guidance is marked as needing review. Double-check before booking.');
  if (parent) out.push(`Special protocol, ordered as ${parent.name}. It has its own rules; check availability before booking.`);
  if (protocols.length) out.push(`Has a special protocol with different rules: ${protocols.map((p) => p.name).join(', ')}.`);
  if (selectedAvailability) {
    const a = selectedAvailability;
    const note = a.note ? `. ${a.note}` : '';
    const full = a.noteUrl ? ` (full note: ${a.noteUrl})` : '';
    out.push(`At ${facilityName}: ${STATUS_TEXT[a.availability] || STATUS_TEXT.unknown}${note}${full}`);
    if (!OFFERED.has(a.availability) && a.availability !== 'transfer') {
      const elsewhere = offeredElsewhere(exam, facilities, facilityId);
      out.push(elsewhere.length ? `Offered at: ${elsewhere.join(', ')}.` : 'Not offered at any other facility.');
    }
    if (a.crNote) out.push(`Clinical review note for ${facilityName}: ${a.crNote}`);
    const conflict = crConflictText(a, facilityName);
    if (conflict) out.push(conflict);
  }
  const { review, orderables, tipSheets } = splitClinical(exam);
  const about = aboutOf(exam);
  if (about.length) out.push('', 'About this exam', ...about);
  out.push('', 'Scheduling', ...bullets(exam.scheduling, NO_SCHEDULING_TEXT));
  out.push('', 'Clinical review', ...(review.length ? sectionLines(review) : ['- No clinical review notes on this card.']));
  if (tipSheets.length) {
    out.push('Tip sheets:', ...tipSheets.map((t) => (t.url ? `- ${t.title}: ${t.url}` : `- ${t.title}`)));
  }
  if (orderables.length) out.push('Epic orderables:', ...orderables.map((o) => `- ${o}`));
  out.push('', 'Where it’s offered', summary.headline);
  for (const g of summary.groups) {
    const notes = [g.note, g.crNote && `Clinical review: ${g.crNote}`].filter(Boolean).join(' ');
    out.push(notes ? `- ${g.label}: ${notes}` : `- ${g.label}.`);
  }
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

const Sections = ({ sections }) =>
  sections.map((s, i) => (
    <div key={i} className="guidance-section">
      {s.heading && <h4 className={`guidance-subhead${s.label ? ' guidance-subhead--label' : ''}`}>{s.heading}</h4>}
      {s.items.length > 0 && (
        <ul>
          {s.items.map((item, j) => (
            <li key={j}>{item}</li>
          ))}
        </ul>
      )}
    </div>
  ));

const GuidanceList = ({ title, items, empty = 'No guidance recorded.' }) => (
  <section className="guidance-block">
    <h3>{title}</h3>
    {items?.length ? <Sections sections={sectionsOf(items)} /> : <p className="muted">{empty}</p>}
  </section>
);

const ClinicalReview = ({ review, tipSheets }) => (
  <section className="guidance-block">
    <h3>Clinical review</h3>
    {review.length ? (
      <Sections sections={review} />
    ) : (
      <p className="muted">
        No clinical review notes on this card.{tipSheets.length ? ' See the tip sheets below.' : ''}
      </p>
    )}
    {tipSheets.length > 0 && (
      <div className="guidance-section tip-sheets">
        <h4 className="guidance-subhead guidance-subhead--label">Tip sheets</h4>
        <ul>
          {tipSheets.map((t, i) => (
            <li key={i}>
              {t.url ? (
                <a href={t.url} target="_blank" rel="noopener noreferrer">
                  {t.title}
                  <span className="visually-hidden"> (opens in a new tab)</span>
                  <span aria-hidden="true"> ↗</span>
                </a>
              ) : (
                t.title
              )}
            </li>
          ))}
        </ul>
      </div>
    )}
  </section>
);

// The answer for the chosen facility, with where else to send the patient,
// the Clinical Review card's note for that facility, and a warning when the
// two cards disagree in a way that changes the booking.
const FacilityAnswer = ({ exam, facilities, facilityId, facilityName, availability: a }) => {
  // Out-of-scope exams repeat the transfer instruction as their only
  // Scheduling line; it is shown there, so not twice.
  const repeatsScheduling = exam.outOfScope && a.note && a.note === (exam.scheduling || []).join(' ');
  const note = repeatsScheduling ? '' : a.note;
  const notHere = !OFFERED.has(a.availability) && a.availability !== 'transfer';
  const elsewhere = notHere ? offeredElsewhere(exam, facilities, facilityId) : [];
  return (
    <div className={`facility-answer facility-answer--${a.availability}`}>
      <p>
        <AvailabilityBadge availability={a.availability} /> at {facilityName}
        {note && <span>. {note}</span>}
        {note && <NoteMore note={note} url={a.noteUrl} />}
      </p>
      {notHere && (
        <p className="facility-answer-alt">
          {elsewhere.length ? (
            <>
              <strong>Offered at:</strong> {elsewhere.join(', ')}.
            </>
          ) : (
            'Not offered at any other facility.'
          )}
        </p>
      )}
      {a.crNote && (
        <p className="cr-note">
          <strong>Clinical review:</strong> {a.crNote}
        </p>
      )}
      {crConflict(a) && (
        <p className="cr-conflict">
          <CrConflict availability={a} facilityName={facilityName} />
        </p>
      )}
    </div>
  );
};

// What the "Order names" list means. A protocol's order names are never
// searched; say they are shared with the routine exam only when they are.
const orderNamesNote = (exam, parent) => {
  if (!parent) return 'How it appears on the order. Searching these also finds this exam.';
  const own = exam.orderables || [];
  const shared = own.filter((o) => (parent.orderables || []).includes(o)).length;
  if (own.length && shared === own.length) {
    return `How it appears on the order. These are shared with ${parent.name}, so searching them shows ${parent.name}, not this protocol.`;
  }
  if (shared) {
    return `How it appears on the order. Some are shared with ${parent.name}; searching order names doesn’t find this protocol, so search its own name.`;
  }
  return 'How it appears on the order. Searching order names doesn’t find a special protocol; search its own name.';
};

const ExamDetail = ({ exam, exams, facilities, facilityId, onOpenExam, actions = null, footer = null }) => {
  const parent = exam.kind === 'protocol' ? exams.find((e) => e.id === exam.parentId) : null;
  const protocols = protocolsFor(exams, exam.id);
  const selectedAvailability = facilityId ? availabilityAt(exam, facilityId) : null;
  const facilityName = facilities.find((f) => f.id === facilityId)?.name;
  const summary = summarizeAvailability(exam, facilities);
  const { review, orderables, tipSheets } = splitClinical(exam);

  // Copy status belongs to one exam; opening another exam clears it.
  const [copy, setCopy] = useState({ examId: null, status: null });
  const copyStatus = copy.examId === exam.id ? copy.status : null;
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  const onCopy = async () => {
    const ok = await copyText(
      guidanceText({ exam, facilities, facilityId, parent, protocols, summary, facilityName, selectedAvailability }),
    );
    setCopy({ examId: exam.id, status: ok ? 'copied' : 'failed' });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopy({ examId: null, status: null }), ok ? 3000 : 8000);
  };

  // "Where it's offered ↓" jumps to the facility list (far down on a phone).
  // A button, not a #link: the address hash is the page's route.
  const whereRef = useRef(null);
  const toWhere = () => {
    const h = whereRef.current;
    if (!h) return;
    h.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
    h.focus({ preventScroll: true });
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

  const printedOn = new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

  return (
    <article className="exam-detail" aria-labelledby={`exam-${exam.id}`} ref={articleRef}>
      <div className="detail-head">
        <div className="detail-title-row">
          <div className="detail-title">
            <h2 id={`exam-${exam.id}`}>{exam.name}</h2>
            <span className="result-meta">
              <span className="pill">{exam.category}</span>
              {parent && <span className="pill pill--protocol">Special protocol</span>}
              {exam.needsReview && <span className="pill pill--review">Needs review</span>}
            </span>
          </div>
          <div className="copy-guidance">
            <button type="button" className="copy-button" onClick={onCopy}>
              Copy guidance
            </button>
            <span className={`copy-status copy-status--${copyStatus || 'idle'}`} role="status" aria-live="polite">
              {copyStatus ? COPY_MESSAGE[copyStatus] : ''}
            </span>
          </div>
        </div>
        {actions}
      </div>

      {selectedAvailability && (
        <FacilityAnswer
          exam={exam}
          facilities={facilities}
          facilityId={facilityId}
          facilityName={facilityName}
          availability={selectedAvailability}
        />
      )}

      {exam.outOfScope && !selectedAvailability && (
        <div className="callout callout--transfer" role="note">
          <p>
            <strong>{OUT_OF_SCOPE_TEXT}</strong>
          </p>
        </div>
      )}

      {!exam.outOfScope && (
        <p className="avail-top">
          <span>{summary.headline}</span>{' '}
          <button type="button" className="link-button avail-top-link" onClick={toWhere}>
            Where it’s offered<span aria-hidden="true"> ↓</span>
          </button>
        </p>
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

      {exam.scopeConflict && (
        <div className="callout callout--review" role="note">
          <p>
            <strong>{scopeConflictText(exam)}</strong>
          </p>
        </div>
      )}

      {exam.columnsShifted && (
        <div className="callout callout--review" role="note">
          <p>
            <strong>{SHIFTED_COLUMNS_TEXT}</strong>
          </p>
        </div>
      )}

      {exam.facilitiesNotSet && (
        <div className="callout callout--review" role="note">
          <p>
            <strong>{NOT_SET_TEXT}</strong>
          </p>
        </div>
      )}

      {aboutOf(exam).length > 0 && (
        <section className="guidance-block about-exam">
          <h3>About this exam</h3>
          {aboutOf(exam).map((t, i) => (
            <p key={i}>{t}</p>
          ))}
        </section>
      )}

      <div className="guidance-grid">
        <GuidanceList title="Scheduling" items={exam.scheduling} empty={NO_SCHEDULING_TEXT} />
        <ClinicalReview review={review} tipSheets={tipSheets} />
      </div>

      <section className="guidance-block" aria-labelledby={`where-${exam.id}`}>
        <h3 id={`where-${exam.id}`} ref={whereRef} tabIndex={-1}>
          Where it’s offered
        </h3>
        <AvailabilitySummary summary={summary} />
        <details key={exam.id} className="facility-details" open={facilities.length <= OPEN_TABLE_MAX}>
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
                const isChosen = f.id === facilityId;
                return (
                  <tr key={f.id} className={isChosen ? 'is-selected' : undefined} aria-current={isChosen ? 'true' : undefined}>
                    <th scope="row">
                      {f.name}
                      {isChosen && <span className="selected-tag"> (your facility)</span>}
                    </th>
                    <td>
                      <AvailabilityBadge availability={a.availability} />
                    </td>
                    <td>
                      {a.note}
                      {a.note && <NoteMore note={a.note} url={a.noteUrl} />}
                      {a.crNote && (
                        <span className="cr-note cr-note--row">
                          <strong>Clinical review:</strong> {a.crNote}
                        </span>
                      )}
                      <CrConflict availability={a} />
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
              {(exam.aliases || []).map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          </div>
          <div>
            <h4>Order names</h4>
            <p className="muted">{orderNamesNote(exam, parent)}</p>
            <ul className="chip-list chip-list--mono">
              {(exam.orderables || []).map((o) => (
                <li key={o}>{o}</li>
              ))}
            </ul>
          </div>
          {orderables.length > 0 && (
            <div>
              <h4>Epic orderables</h4>
              <p className="muted">From the Clinical Review card.</p>
              <ul className="chip-list chip-list--mono">
                {orderables.map((o, i) => (
                  <li key={i}>{o}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </details>

      {exam.lastReviewed && (
        <p className="muted reviewed">Guidance last reviewed {formatDate(exam.lastReviewed)}.</p>
      )}
      <p className="print-only print-stamp">
        Printed {printedOn} from Find an exam. Guidance changes; check the portal before booking.
      </p>
      {footer}
    </article>
  );
};

export default ExamDetail;
