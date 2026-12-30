// savePlan.js — works out everything one card save will write, before anything
// is written, and the question to ask about it. Pure: reads its arguments only.
import { parseCard, parseCRCard } from '../../cardParser';
import { describeEditorChanges } from '../../editor/changes';
import { applyPerforms, changedPerforms } from '../../performsSync';
import { cardPublishStatus } from '../../publish/changes';
import { otherPage, saveConfirmText } from '../../reviewHelpers';
import { shownOosReason } from '../shared';

/**
 * @returns {{
 *   syncPlan: null | { sibParsed, matrix, updated: string[] },
 *   oosSiblingParsed: object | null, oosFirstTime: boolean,
 *   thisApproved: boolean, siblingApproved: boolean, question: object | null,
 * }}
 */
export const planSave = ({
  page, examName, value, start, savedMatrix, baseHtml, contentHTML, sibling,
  contentHash, publishState, siblingHash, siblingPublishState,
}) => {
  const sibIsSch = otherPage(page) === 'SCH';

  // One shared answer per facility: facilities whose YES / NO / OOS changed in
  // this edit get the same answer on the matching card (SCH <-> CR). Notes stay
  // with their own card; untouched facilities are left alone.
  const answers = value.outOfScope ? new Map() : changedPerforms(savedMatrix, value.entityMatrix || []);
  let syncPlan = null;
  if (answers.size && sibling) {
    const sibHTML = sibIsSch
      ? (sibling.Scheduling_x0020_Instructions || '')
      : (sibling.Clinical_x0020_Review_x0020_Notes || sibling.Scheduling_x0020_Instructions || '');
    const sibParsed = sibIsSch ? parseCard(sibHTML) : parseCRCard(sibHTML);
    const { matrix, updated } = applyPerforms(sibParsed.entityMatrix || [], answers);
    if (updated.length) syncPlan = { sibParsed, matrix, updated };
  }

  // Out of scope is copied to the matching card (never auto-unchecked). One that
  // is already out of scope with the same reason is left alone (no rewrite, so
  // its approval stands); a different reason is replaced only after the
  // question says so.
  let oosSiblingParsed = null;
  let oosReasonReplaced = null;
  if (value.outOfScope && sibling) {
    const siblingHTML = sibIsSch
      ? (sibling.Scheduling_x0020_Instructions || '')
      : (sibling.Clinical_x0020_Review_x0020_Notes || '');
    const parsed = sibIsSch ? parseCard(siblingHTML) : parseCRCard(siblingHTML);
    const sameReason = shownOosReason(parsed.outOfScopeReason) === shownOosReason(value.outOfScopeReason);
    if (!parsed.outOfScope || !sameReason) {
      oosSiblingParsed = parsed;
      if (parsed.outOfScope) oosReasonReplaced = (parsed.outOfScopeReason || '').trim();
    }
  }
  // Review done is set automatically only when the card first becomes out of
  // scope, so a later save doesn't undo someone unticking it.
  const oosFirstTime = !!value.outOfScope && !start?.outOfScope;

  const thisApproved = cardPublishStatus(contentHash, publishState).approved;
  const siblingApproved = cardPublishStatus(siblingHash, siblingPublishState).approved;
  const question = saveConfirmText({
    examName,
    page,
    thisApproval: thisApproved ? publishState : null,
    siblingUpdated: syncPlan ? syncPlan.updated : [],
    siblingApproval: siblingApproved ? siblingPublishState : null,
    oosOverwritesSibling: !!oosSiblingParsed,
    oosReasonReplaced,
    oosMarksDone: oosFirstTime,
    storedChanged: contentHTML !== baseHtml,
    changes: describeEditorChanges(start, value, page),
  });
  return { syncPlan, oosSiblingParsed, oosFirstTime, thisApproved, siblingApproved, question };
};
