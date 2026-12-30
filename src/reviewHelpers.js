// reviewHelpers.js — small pure helpers for the Edit / Review tools (App.jsx):
// plain-language messages, change checks and list filters. No Firestore here,
// so they are unit-tested in reviewHelpers.spec.js.

import { cardPublishStatus } from './publish/changes.js';

const PAGE_NAME = { SCH: 'Scheduling', CR: 'Clinical Review' };
export const pageName = (page) => PAGE_NAME[page] || page;
export const otherPage = (page) => (page === 'SCH' ? 'CR' : 'SCH');

/** True when two editor states hold the same content (nothing to save). */
export const sameEditorState = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** A short date for messages, e.g. 12/1/2026. '' when missing or invalid. */
export const shortDate = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-US');
};

/** "Elizabeth Flores on 12/1/2026" (or as much of it as is known). */
export const approvalWho = (state) => {
  const who = state?.approvedBy || 'someone';
  const when = shortDate(state?.approvedAt);
  return when ? `${who} on ${when}` : who;
};

/**
 * Plain-language text for a failed save / delete / upload. Firestore errors
 * carry a `code`; the raw message is kept as a short "details" tail so the
 * portal owner can still see it.
 */
export const plainError = (e) => {
  const code = e?.code || '';
  const raw = e?.message || '';
  if (code === 'permission-denied' || /insufficient permissions/i.test(raw)) {
    return "You don't have permission to change this. Tell the portal owner.";
  }
  if (code === 'unavailable' || code === 'deadline-exceeded' || /offline|network/i.test(raw)) {
    return 'No connection to the database. Check your connection and try again.';
  }
  return `Something went wrong. Try again; if it keeps happening, tell the portal owner.${raw ? ` (Details: ${raw})` : ''}`;
};

const entityKey = (entity) => String(entity || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const answer = (p) => String(p || '').trim().toUpperCase();

/**
 * Entities whose YES / NO / OOS answer differs between an exam's Scheduling
 * and Clinical Review cards. An entity listed on only one card is not a
 * disagreement. Returns [{ entity, sch, cr }].
 */
export const matrixMismatches = (schMatrix = [], crMatrix = []) => {
  const cr = new Map((crMatrix || []).map((r) => [entityKey(r.entity), r]));
  const out = [];
  for (const r of schMatrix || []) {
    const k = entityKey(r.entity);
    const other = cr.get(k);
    if (!k || !other) continue;
    if (answer(r.performs) !== answer(other.performs)) {
      out.push({ entity: r.entity, sch: answer(r.performs) || '—', cr: answer(other.performs) || '—' });
    }
  }
  return out;
};

/** One line per mismatch, for a tooltip: "THSW: Scheduling YES, Clinical Review NO". */
export const mismatchSummary = (mismatches) =>
  mismatches.map((m) => `${m.entity}: Scheduling ${m.sch}, Clinical Review ${m.cr}`).join('\n');

// SharePoint-status list filter (applied before the To review / Reviewed split).
export const PUBLISH_FILTERS = [
  { value: 'all', label: 'Any SharePoint status' },
  { value: 'changed', label: 'Changed since last sent to SharePoint' },
  { value: 'ready', label: 'Approved to send' },
  { value: 'needsApproval', label: 'Waiting for approval' },
  { value: 'approvalVoid', label: 'Edited after approval' },
  { value: 'published', label: 'No changes since last sent' },
];

/** Does a card with this hash / publish state pass the publish filter? */
export const matchesPublishFilter = (filter, hash, state) => {
  if (!filter || filter === 'all') return true;
  if (!hash) return false; // still calculating
  const st = cardPublishStatus(hash, state);
  switch (filter) {
    case 'changed': return st.changed;
    case 'needsApproval': return st.changed && !st.approved;
    case 'approvalVoid': return st.approvalVoid;
    case 'ready': return st.ready;
    case 'published': return !st.changed;
    default: return true;
  }
};

/**
 * What a card save will do beyond this card, as plain sentences for a confirm.
 * Returns null when nothing needs confirming.
 * @param {object} a
 * @param {string} a.cardName               e.g. "CT HEAD_SCH"
 * @param {object|null} a.thisApproval      publish state when this card is approved, else null
 * @param {string} a.siblingName            e.g. "CT HEAD_CR"
 * @param {'SCH'|'CR'} a.siblingPage
 * @param {string[]} a.siblingUpdated       entities whose YES / NO / OOS will change on the sibling
 * @param {object|null} a.siblingApproval   sibling publish state when approved, else null
 * @param {boolean} a.oosOverwritesSibling  Out of scope will be copied onto the sibling
 * @param {boolean} a.oosMarksDone          Out of scope will mark both cards' review done
 * @param {boolean} a.storedChanged         someone else saved this card since the editor opened
 */
export const saveConfirmText = ({
  cardName, thisApproval = null, siblingName = '', siblingPage = 'CR', siblingUpdated = [],
  siblingApproval = null, oosOverwritesSibling = false, oosMarksDone = false, storedChanged = false,
}) => {
  const lines = [];
  if (storedChanged) {
    lines.push(`Someone else saved ${cardName} while you were editing. Saving will replace their change.`);
  }
  if (thisApproval) {
    lines.push(`${cardName} was approved for publish by ${approvalWho(thisApproval)}. Saving any change voids that approval; it must be approved again before Export changes.`);
  }
  const sib = `the ${pageName(siblingPage)} card (${siblingName})`;
  const touchesSibling = siblingUpdated.length > 0 || oosOverwritesSibling;
  if (siblingUpdated.length > 0) {
    lines.push(`This also changes YES / NO / OOS for ${siblingUpdated.join(', ')} on ${sib}.`);
  }
  if (oosOverwritesSibling) {
    lines.push(`Out of scope is also set on ${sib}.`);
  }
  if (touchesSibling && siblingApproval) {
    lines.push(`${siblingName} was approved by ${approvalWho(siblingApproval)}; that approval will be voided.`);
  }
  if (oosMarksDone) {
    lines.push('Both cards will be marked "Review done".');
  }
  if (lines.length === 0) return null;
  return `${lines.join('\n\n')}\n\nSave anyway?`;
};

/** Confirm text for deleting one card from the portal. */
export const deleteConfirmText = (cardName) =>
  `Delete ${cardName} from the portal?\n\n` +
  'Its row in the SharePoint list is NOT removed (ask the list owner for that). ' +
  'You can bring the card back from the History tab.';
