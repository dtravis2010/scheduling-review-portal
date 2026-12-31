// reviewHelpers.js — small pure helpers for the Edit / Review tools (App.jsx):
// plain-language messages, change checks and list filters. No Firestore here,
// so they are unit-tested in reviewHelpers.spec.js.

import { facilityLabel } from './lookup/liveExams.js';
import { cardPublishStatus } from './publish/changes.js';

const PAGE_NAME = { SCH: 'Scheduling', CR: 'Clinical review' };
export const pageName = (page) => PAGE_NAME[page] || page;
export const otherPage = (page) => (page === 'SCH' ? 'CR' : 'SCH');

/** "scheduling card" / "clinical review card". */
export const cardKind = (page) => `${pageName(page).toLowerCase()} card`;

/** "the scheduling card for CT HEAD". */
export const cardLabel = (examName, page) => `the ${cardKind(page)} for ${examName}`;

const ANSWER_WORDS = { YES: 'Offered', NO: 'Not offered', OOS: 'Out of scope' };
/** A stored facility answer in the words people read. */
export const answerWords = (performs) => ANSWER_WORDS[performs] || 'No answer';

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
    return 'No connection. Check your internet connection and try again.';
  }
  return `Something went wrong. Try again; if it keeps happening, tell the portal owner.${raw ? ` (Details: ${raw})` : ''}`;
};

// Kept in its own file with no imports, so plain Node tests can use it.
export { matrixMismatches } from './matrixMismatches.js';

/** One plain sentence per facility the two cards disagree about. */
export const mismatchLines = (mismatches) =>
  (mismatches || []).map((m) => `${facilityLabel(m.entity)}: Scheduling says ${answerWords(m.sch)}, Clinical review says ${answerWords(m.cr)}`);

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

const MAX_CHANGE_LINES = 8;
const shorten = (text) => {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (!t) return 'blank';
  return t.length > 80 ? `${t.slice(0, 77)}…` : t;
};
const changeLines = (changes) => {
  const lines = changes.slice(0, MAX_CHANGE_LINES).map((c) => `Your change: ${c.label}, from ${shorten(c.before)} to ${shorten(c.after)}`);
  const more = changes.length - lines.length;
  if (more > 0) lines.push(`…and ${more} more ${more === 1 ? 'change' : 'changes'}`);
  return lines;
};

const filledInText = ({ offered, notOffered, outOfScope, wasOutOfScope, replacesText }) => {
  const why = wasOutOfScope
    ? 'This card was out of scope for every facility, and the editor started every facility as Offered.'
    : 'This card had no facility table, so the editor started every facility as Offered.';
  return `${why} Saving stores: Offered at ${offered}, Not offered at ${notOffered}, Out of scope at ${outOfScope}.${replacesText ? ' Anything the old layout says about facilities is replaced, so check it first.' : ''}`;
};

/**
 * The question to ask before a card save that does more than change this card:
 * { title, body, details, confirmLabel, cancelLabel, tone } for confirmDialog,
 * or null when the save has no side effects and needs no question.
 * @param {object} a
 * @param {string} a.examName               e.g. "CT HEAD"
 * @param {'SCH'|'CR'} a.page               the card being saved
 * @param {object|null} a.thisApproval      publish state when this card is approved, else null
 * @param {string[]} a.siblingUpdated       facility codes whose answer will change on the matching card
 * @param {object|null} a.siblingApproval   matching card's publish state when approved, else null
 * @param {boolean} a.oosOverwritesSibling  Out of scope will be copied onto the matching card
 * @param {string|null} a.oosReasonReplaced the reason on a matching card that is already out of scope
 *                                          for another reason ('' when blank); null when it isn't
 * @param {boolean} a.oosMarksDone          Out of scope will mark both cards Review done
 * @param {boolean} a.storedChanged         someone else saved this card since the editor opened
 * @param {object|null} a.filledIn          facility answers about to be stored that no stored card gave:
 *                                          { offered, notOffered, outOfScope, wasOutOfScope,
 *                                          replacesText (the card has old-layout text the editor can't read) }
 * @param {string[]} a.oldTextLost          card kinds whose old-layout text is replaced by the out of scope notice
 * @param {string[]} a.notCopied            changed facilities the matching card won't get (it has no facility table)
 * @param {Array} a.changes                 describeEditorChanges() result, listed after the consequences
 */
export const saveConfirmText = ({
  examName, page = 'SCH', thisApproval = null, siblingUpdated = [], siblingWordsDropped = [], siblingApproval = null,
  oosOverwritesSibling = false, oosReasonReplaced = null, oosMarksDone = false, storedChanged = false, filledIn = null, oldTextLost = [], notCopied = [], changes = [],
}) => {
  const details = [];
  const sib = cardKind(otherPage(page));
  const touchesSibling = siblingUpdated.length > 0 || oosOverwritesSibling;
  if (storedChanged) {
    details.push('Someone else saved this card while you were editing. Your version will replace theirs.');
  }
  if (thisApproval) {
    details.push(`This card was approved to send by ${approvalWho(thisApproval)}. That approval will no longer apply, so the card must be approved again before it can be sent to SharePoint.`);
  }
  if (siblingUpdated.length > 0) {
    details.push(`The same answer is copied to the ${sib} for ${siblingUpdated.map(facilityLabel).join(', ')}.`);
  }
  for (const { entity, words } of siblingWordsDropped) {
    details.push(`On the ${sib}, ${facilityLabel(entity)} says “${words}”. Those words go with the old answer, so they come off. Add them to that card's note if they still apply.`);
  }
  if (oosOverwritesSibling) {
    details.push(oosReasonReplaced === null
      ? `The ${sib} also becomes out of scope for every facility.`
      : `The ${sib} is already out of scope with a different reason${oosReasonReplaced ? ` ("${oosReasonReplaced}")` : ''}. It will get this card's reason instead.`);
  }
  if (touchesSibling && siblingApproval) {
    details.push(`The ${sib} was approved to send by ${approvalWho(siblingApproval)}. That approval will no longer apply.`);
  }
  if (oosMarksDone) {
    details.push('Both cards will be marked Review done.');
  }
  if (oldTextLost.length > 0) {
    details.push(`The ${oldTextLost.join(' and the ')} ${oldTextLost.length > 1 ? 'have' : 'has'} an older layout. That text is replaced, including anything it says about where the exam is offered. History keeps the earlier version.`);
  }
  if (details.length === 0 && !filledIn) return null;
  // Said when a question is asked anyway; not a reason to ask one.
  if (notCopied.length > 0) {
    details.push(`Not copied to the ${sib}, which has no facility table: ${notCopied.map(facilityLabel).join(', ')}.`);
  }
  if (filledIn) {
    return {
      title: 'Save these facility answers?',
      body: `${filledInText(filledIn)}${details.length > 0 ? '\n\nAbout this save:' : ''}`,
      details: [...details, ...changeLines(changes)],
      confirmLabel: 'Save these answers',
      cancelLabel: 'Go back and check',
      tone: storedChanged || oosOverwritesSibling || filledIn.replacesText ? 'danger' : 'default',
    };
  }
  return {
    title: `Save ${cardLabel(examName, page)}?`,
    body: 'Saving does more than change this card:',
    details: [...details, ...changeLines(changes)],
    confirmLabel: storedChanged ? 'Replace their version' : touchesSibling ? 'Save both cards' : 'Save card',
    cancelLabel: 'Keep editing',
    tone: storedChanged || oosOverwritesSibling || oldTextLost.length > 0 ? 'danger' : 'default',
  };
};

/** The question to ask before throwing away an open edit. */
export const discardConfirmText = (examName, page, changes = []) => ({
  title: `Discard your changes to ${cardLabel(examName, page)}?`,
  body: 'The card stays as it was last saved.',
  details: changeLines(changes),
  confirmLabel: 'Discard changes',
  cancelLabel: 'Keep editing',
  tone: 'danger',
});

/** The question to ask before deleting one card. `keepsSibling`: the exam's other card exists and stays. */
export const deleteConfirmText = (examName, page, { keepsSibling = false } = {}) => {
  const other = otherPage(page);
  return {
    title: `Delete ${cardLabel(examName, page)}?`,
    body: 'You can bring the card back from History.',
    details: [
      `Deleted: the ${cardKind(page)}, its review comment and its Review done mark.`,
      ...(keepsSibling ? [`Kept: the ${cardKind(other)}. Delete it from ${pageName(other)} cards if it should go too.`] : []),
      'Kept: the row in the SharePoint list. Ask the list owner if that should be removed.',
    ],
    confirmLabel: `Delete ${cardKind(page)}`,
    cancelLabel: 'Keep card',
    tone: 'danger',
  };
};
