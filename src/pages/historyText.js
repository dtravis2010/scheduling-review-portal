// historyText.js — turns a saved change record (audit.js) into words a
// supervisor can read. Record: { coll, docId, label, action, before, after, ts }.

import { stripOOSPreserved } from '../cardBuilder';
import { MODALITY_NAME, OOS_MODALITY_NAME } from '../modalities';
import { facilityLabel } from '../lookup/liveExams';

export const AREAS = [
  { coll: 'procedures', label: 'Exam cards' },
  { coll: 'reviews', label: 'Review' },
  { coll: 'publishState', label: 'Approvals' },
  { coll: 'oosProcedures', label: 'Out of scope' },
  { coll: 'entityLinks', label: 'Facilities' },
];
const AREA_LABEL = Object.fromEntries(AREAS.map((a) => [a.coll, a.label]));
const CARD_COLLS = ['procedures', 'reviews', 'publishState'];

export const ACTIONS = {
  create: { label: 'Added', chip: 'ui-chip--ok' },
  update: { label: 'Changed', chip: 'ui-chip--info' },
  delete: { label: 'Removed', chip: 'ui-chip--problem' },
  restore: { label: 'Put back', chip: 'ui-chip--attention' },
  bulk: { label: 'Many cards', chip: '' },
};

const FIELD_LABELS = {
  Scheduling_x0020_Instructions: 'Scheduling instructions',
  Clinical_x0020_Review_x0020_Notes: 'Clinical review notes',
  comment: 'Comment',
  isFinished: 'Review status',
  sch: 'Scheduling page link',
  cr: 'Clinical review page link',
  modalityId: 'Exam type',
  ModalityId: 'Exam type',
  name: 'Name',
  Procedure: 'Exam name',
  approvedBy: 'Approved by',
  approvedAt: 'Approved on',
};
// Bookkeeping values that mean nothing to a reader.
const HIDDEN_FIELDS = new Set(['approvedHash', 'publishedHash', 'procedure', 'Entity0Id']);
const CONTENT_FIELDS = new Set(['Scheduling_x0020_Instructions', 'Clinical_x0020_Review_x0020_Notes']);
export const fieldLabel = (k) => FIELD_LABELS[k] || k;

// ---- what the record is about ------------------------------------------------

const plainLabel = (r) => String(r.label || r.docId || '').replace(/ \(approve for publish\)$/, '');

// "CT HEAD_SCH" -> "the scheduling card for CT HEAD". Other text is unchanged.
const cardPhrase = (v) => String(v ?? '')
  .replace(/^(.+)_SCH$/, 'the scheduling card for $1')
  .replace(/^(.+)_CR$/, 'the clinical review card for $1');

const sentenceCard = (v) => cardPhrase(v).replace(/^the (?=(scheduling|clinical review) card for )/, 'The ');

// { name, card }: "CT HEAD" + "Scheduling card", or "Allen (THA)" + "".
export const subjectOf = (r) => {
  const label = plainLabel(r);
  if (r.action === 'bulk') return { name: bulkTitle(r), card: '' };
  if (r.coll === 'entityLinks') return { name: facilityLabel(label), card: '' };
  if (CARD_COLLS.includes(r.coll)) {
    if (label.endsWith('_SCH')) return { name: label.slice(0, -4), card: 'Scheduling card' };
    if (label.endsWith('_CR')) return { name: label.slice(0, -3), card: 'Clinical review card' };
  }
  return { name: label, card: '' };
};

const bulkTitle = (r) => {
  if (r.label === 'Regenerate all cards') return 'Rebuilt every card';
  if (/^Batch JSON upload/.test(r.label || '')) return 'Uploaded a file of cards';
  return cardPhrase(r.label) || 'Changed many cards';
};
const BULK_LABELS = {
  updated: 'Cards changed', skipped: 'Cards left as they were', total: 'Cards checked',
  proceduresUploaded: 'Cards uploaded', reviewsCleared: 'Reviews cleared', clearedComments: 'Comments cleared',
};
export const bulkLines = (r) => Object.entries(r.after || {}).map(([k, v]) => ({
  label: BULK_LABELS[k] || k.replace(/([A-Z])/g, ' $1').toLowerCase().replace(/^./, (c) => c.toUpperCase()).trim(),
  // Comments cleared by an upload are listed by card so none is lost.
  text: Array.isArray(v) ? v.map((x) => (x && typeof x === 'object' ? Object.entries(x).map(([key, y]) => (key === 'procedure' ? bulkText(y) : scalarText(y))).join(': ') : bulkText(x))).join('\n') || 'None' : bulkText(v),
}));
function bulkText(v) { return sentenceCard(scalarText(v)); }

// The labels and record ids one exam's changes are filed under: its two cards
// (text and review) and their approvals. Exact, so "CT HEAD" does not also
// list "CT HEAD BRAIN LAB".
export const examMatcher = (base) => {
  const labels = new Set();
  const ids = new Set();
  for (const page of ['SCH', 'CR']) {
    const name = `${base}_${page}`;
    labels.add(name);
    labels.add(`${name} (approve for publish)`);
    ids.add(name.replace(/\//g, '-'));
  }
  return (r) => labels.has(r.label || '') || (CARD_COLLS.includes(r.coll) && ids.has(r.docId || ''));
};

export const matchesSearch = (r, term) => {
  if (!term) return true;
  const { name, card } = subjectOf(r);
  return [r.label, r.docId, `${name} ${card}`].some((s) => String(s || '').toLowerCase().includes(term));
};

// ---- values as text ----------------------------------------------------------

// Saved card HTML -> readable text: block tags become line breaks, list items
// get bullets, tags are dropped and character codes decoded. Always shown as
// text, never as live HTML.
const htmlToText = (html) => {
  // The hidden data an out-of-scope card carries is never visible on the card.
  const stripped = stripOOSPreserved(html)
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\s*li[^>]*>/gi, '\n• ')
    .replace(/<\/\s*(p|div|h[1-6]|tr|li|ul|ol|table|thead|tbody|section|header)\s*>/gi, '\n')
    .replace(/<\/\s*(td|th)\s*>/gi, '   ')
    .replace(/<[^>]+>/g, '');
  const ta = document.createElement('textarea'); // its content is text, never run
  ta.innerHTML = stripped;
  return ta.value
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
};

function scalarText(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

export const valueText = (key, value, coll) => {
  if (value === null || value === undefined || value === '') return '';
  if (key === 'isFinished') return value ? 'Review done' : 'Not done';
  if (key === 'modalityId' || key === 'ModalityId') {
    // The label the person picked: the Out of scope list names type 1 differently.
    return (coll === 'oosProcedures' ? OOS_MODALITY_NAME : MODALITY_NAME)[value] || `Type ${value}`;
  }
  if (key === 'approvedAt') {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? String(value) : formatDateTime(d);
  }
  if (key === 'Procedure' || key === 'procedure') return sentenceCard(value);
  if (typeof value === 'string') return CONTENT_FIELDS.has(key) ? htmlToText(value) : value;
  if (Array.isArray(value)) {
    return value.map((item) => (item && typeof item === 'object'
      ? Object.entries(item).map(([k, v]) => `${k}: ${scalarText(v)}`).join(', ')
      : scalarText(item))).join('\n');
  }
  if (typeof value === 'object') return Object.entries(value).map(([k, v]) => `${fieldLabel(k)}: ${scalarText(v)}`).join('\n');
  return scalarText(value);
};

// ---- what changed ------------------------------------------------------------

const sameValue = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// Fields whose value really changed. One save often writes several fields at
// once, so the ones that stayed the same are left out; added and removed
// records show every field. `hidden` says something changed that isn't shown.
export const changedFields = (r) => {
  let keys = [...new Set([...Object.keys(r.before || {}), ...Object.keys(r.after || {})])];
  if (r.action !== 'create' && r.action !== 'delete' && r.before && r.after) {
    keys = keys.filter((k) => !sameValue(r.before[k], r.after[k]));
  }
  const fields = keys.filter((k) => !HIDDEN_FIELDS.has(k));
  return { fields, hidden: keys.length > fields.length };
};

const listOf = (words) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);
const lower = (s) => s.charAt(0).toLowerCase() + s.slice(1);
const sentence = (s) => s.charAt(0).toUpperCase() + s.slice(1);

const ADDED = { procedures: 'Card added', reviews: 'Review started', oosProcedures: 'Added to the out of scope list', entityLinks: 'Facility added', publishState: 'Approved to send to SharePoint' };
const REMOVED = { procedures: 'Card removed', reviews: 'Review and comment removed', oosProcedures: 'Removed from the out of scope list', entityLinks: 'Facility removed', publishState: 'Approval removed' };

// One plain line for a whole change.
export const summarize = (r) => {
  if (r.action === 'bulk') {
    const a = r.after || {};
    if (a.updated !== undefined) return `${a.updated} changed, ${a.skipped ?? 0} left as they were`;
    if (a.proceduresUploaded !== undefined) return `${a.proceduresUploaded} ${a.proceduresUploaded === 1 ? 'card' : 'cards'} uploaded`;
    return 'Changed many cards at once';
  }
  const { fields } = changedFields(r);
  if (r.action === 'delete') return REMOVED[r.coll] || 'Removed';
  if (r.action === 'restore') return fields.length ? `Earlier version put back: ${listOf(fields.map((k) => lower(fieldLabel(k))))}` : 'Earlier version put back';
  if (r.coll === 'publishState') return 'Approved to send to SharePoint';
  if (r.coll === 'reviews') {
    const parts = [];
    if (fields.includes('isFinished') && (r.after?.isFinished || r.before)) parts.push(r.after?.isFinished ? 'marked review done' : 'marked not done');
    if (fields.includes('comment') && (r.after?.comment || r.before?.comment)) {
      parts.push(!r.after?.comment ? 'comment cleared' : r.before?.comment ? 'comment changed' : 'comment added');
    }
    if (parts.length) return sentence(listOf(parts));
  }
  if (r.action === 'create') return ADDED[r.coll] || 'Added';
  if (fields.length === 0) return 'Saved with no change to the wording';
  if (fields.length === 1 && /^modalityId$/i.test(fields[0])) {
    return `Exam type changed from ${valueText(fields[0], r.before?.[fields[0]], r.coll) || 'blank'} to ${valueText(fields[0], r.after?.[fields[0]], r.coll) || 'blank'}`;
  }
  return `${sentence(listOf(fields.map((k) => lower(fieldLabel(k)))))} changed`;
};
export const areaLabel = (coll) => AREA_LABEL[coll] || 'Other';

// ---- dates -------------------------------------------------------------------

// A record saved a moment ago has no server time yet: treat it as now.
export const dateOf = (r) => (r.ts && typeof r.ts.toDate === 'function' ? r.ts.toDate() : null);
const formatDateTime = (d) => d.toLocaleString(undefined, { month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
export const timeText = (r) => {
  const d = dateOf(r);
  return d ? d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : 'Just now';
};
export const whenText = (r) => {
  const d = dateOf(r);
  return d ? formatDateTime(d) : 'just now';
};

const dayHeading = (d, now) => {
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const daysAgo = Math.round((day(now) - day(d)) / 86400000);
  if (daysAgo <= 0) return 'Today';
  if (daysAgo === 1) return 'Yesterday';
  return d.toLocaleDateString(undefined, {
    weekday: 'long', month: 'long', day: 'numeric',
    ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  });
};

// [{ heading, records }], keeping the order given (newest first).
export const groupByDay = (records, now = new Date()) => {
  const groups = [];
  for (const r of records) {
    const heading = dayHeading(dateOf(r) || now, now);
    const last = groups[groups.length - 1];
    if (last?.heading === heading) last.records.push(r);
    else groups.push({ heading, records: [r] });
  }
  return groups;
};

// ---- putting things back -----------------------------------------------------

// False for a save that left every value as it was: there is nothing to put back.
export const didChange = (r) => {
  if (!r.before || !r.after) return true;
  const { fields, hidden } = changedFields(r);
  return fields.length > 0 || hidden;
};
const hasBefore = (r) => !!r.before && Object.keys(r.before).length > 0;
export const canUndelete = (r) => r.action === 'delete' && hasBefore(r);
export const canRestore = (r) => canUndelete(r) || ((r.action === 'update' || r.action === 'restore') && hasBefore(r) && didChange(r));

const short = (s) => (s.length > 80 || s.includes('\n') ? '' : s);

// The question asked before putting something back. `records` (newest first) is
// used to say whether later changes would be replaced too.
export const restoreQuestion = (r, records) => {
  const { name, card } = subjectOf(r);
  const what = card ? `${name}, ${lower(card)}` : name;
  if (canUndelete(r)) {
    const back = { procedures: 'The card comes back with the text it had when it was removed.', oosProcedures: 'It goes back on the out of scope list.', entityLinks: 'The facility and its links go back on the facility list.', reviews: 'The review status and comment come back.' };
    return {
      title: `Bring back ${what}?`,
      details: [
        back[r.coll] || 'It comes back as it was when it was removed.',
        'If it has been added again since, the older version replaces it.',
      ],
      confirmLabel: `Bring back ${name}`,
      tone: 'danger',
    };
  }
  const { fields } = changedFields(r);
  const index = records.findIndex((x) => x.id === r.id);
  const touched = new Set(Object.keys(r.before));
  const later = records.slice(0, Math.max(index, 0)).filter((x) =>
    x.coll === r.coll && x.docId === r.docId && x.action !== 'bulk' &&
    [...Object.keys(x.before || {}), ...Object.keys(x.after || {})].some((k) => touched.has(k))).length;
  return {
    title: `Put back the earlier version of ${what}?`,
    details: [
      ...fields.map((k) => {
        const text = valueText(k, r.before[k], r.coll);
        if (!text) return `${fieldLabel(k)} goes back to blank.`;
        return short(text) && !CONTENT_FIELDS.has(k)
          ? `${fieldLabel(k)} goes back to: ${text}`
          : `${fieldLabel(k)} go${CONTENT_FIELDS.has(k) ? '' : 'es'} back to the wording before the change on ${whenText(r)}.`;
      }),
      later
        ? `This replaces what is there now, including ${later} later ${later === 1 ? 'change' : 'changes'}.`
        : 'This replaces what is there now.',
      ...(r.coll === 'procedures' && card
        ? [`Only the ${lower(card)} changes. It may need approving again before it is sent to SharePoint.`]
        : []),
    ],
    confirmLabel: 'Put back the earlier version',
    tone: 'danger',
  };
};
