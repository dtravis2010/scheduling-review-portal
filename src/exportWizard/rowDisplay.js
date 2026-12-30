// rowDisplay.js — one bot row in words a supervisor recognises.
import { CODES } from '../botExport.js';
import { facilityLabel } from '../lookup/liveExams.js';
import { facilitiesAssumed, plainReviewNote, rowLink } from './findings.js';

const ANSWERS = { RESTRICTED: 'Offered, with a note', 'ENTITY SCHEDULES': 'Out of scope', 'NOT OFFERED': 'Not offered' };

// "THF: RESTRICTED - note" / "THD: ENTITY SCHEDULES - note -> transfer to …" /
// "THK: NOT OFFERED -> note" (written by botExport.js). A line that doesn't fit
// is shown as it is rather than dropped.
export const readException = (line) => {
  const m = /^([A-Z]+): (RESTRICTED|ENTITY SCHEDULES|NOT OFFERED)(.*)$/.exec(line);
  if (!m) return { key: line, facility: '', answer: '', note: line };
  const [, code, verb, rest] = m;
  const note = rest.trim().replace(/^->\s*/, '').replace(/^- /, '').replace(/\s+->\s+/, '; ');
  return { key: line, facility: facilityLabel(code), answer: ANSWERS[verb], note };
};

export const toDisplayRow = (row, cards) => {
  const outOfScope = row.RecordType !== 'Exam';
  const offered = (row.OfferedAt || []).map(facilityLabel);
  const exceptions = String(row.EntityExceptions || '').split('\n').filter(Boolean).map(readException);
  const otherNames = String(row.Aliases || '').split('|').filter((n) => n && n !== row.Title);
  const offeredEverywhere = offered.length === CODES.length;
  const assumed = facilitiesAssumed(row, cards);
  const offeredCount = `${offeredEverywhere ? `All ${CODES.length}` : `${offered.length} of ${CODES.length}`} facilities${assumed ? ' (no facility table on the card)' : ''}`;
  const kind = outOfScope ? 'Out of scope' : 'Exam';
  return {
    key: row.RowKey,
    name: row.Title,
    href: rowLink(row, cards),
    kind,
    outOfScope,
    type: row.Modality,
    offered,
    offeredEverywhere,
    offeredCount,
    facilitiesAssumed: assumed,
    exceptions,
    otherNames,
    answer: outOfScope ? row.Answer || '' : '',
    needsReview: row.Status === 'Needs review',
    reviewNote: plainReviewNote(row.ReviewNote),
    searchText: [row.Title, kind, row.Modality, outOfScope ? '' : offeredCount, ...offered, ...exceptions.map((e) => `${e.facility} ${e.note}`), ...otherNames]
      .join(' ').toLowerCase(),
  };
};

export const SHOW = { ALL: 'all', EXAMS: 'exams', OUT_OF_SCOPE: 'outOfScope', NEEDS_REVIEW: 'needsReview', NOT_SET: 'notSet' };

/** Every word typed must appear somewhere in the row. */
export const filterRows = (rows, { query = '', show = SHOW.ALL, type = '' }) => {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter((r) =>
    (show === SHOW.ALL
      || (show === SHOW.EXAMS && !r.outOfScope)
      || (show === SHOW.OUT_OF_SCOPE && r.outOfScope)
      || (show === SHOW.NEEDS_REVIEW && r.needsReview)
      || (show === SHOW.NOT_SET && r.facilitiesAssumed))
    && (!type || r.type === type)
    && words.every((w) => r.searchText.includes(w)));
};
