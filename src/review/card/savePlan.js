// savePlan.js — works out everything one card save will write, before anything
// is written, and the question to ask about it. Pure: reads its arguments only.
import { facilityAnswersNotOnCard, isParserDefaultMatrix, markFacilitiesNotSet } from '../../cardLayout';
import { buildCardHTML, buildCRCardHTML } from '../../cardBuilder';
import { readCard } from '../../cardRead';
import { describeEditorChanges } from '../../editor/changes';
import { applyPerforms, changedPerforms } from '../../performsSync';
import { cardPublishStatus } from '../../publish/changes';
import { cardKind, otherPage, saveConfirmText } from '../../reviewHelpers';
import { shownOosReason } from '../shared';

export const buildCard = (page, data, links) => (page === 'SCH' ? buildCardHTML(data, links) : buildCRCardHTML(data, links));

// The matching card as the answer copy reads it. `noList`: it has no facility
// list, so the parser's "offered everywhere" was filled in.
export const readSibling = (page, sibling) => {
  const sibPage = otherPage(page);
  const html = sibPage === 'SCH'
    ? (sibling.Scheduling_x0020_Instructions || '')
    : (sibling.Clinical_x0020_Review_x0020_Notes || sibling.Scheduling_x0020_Instructions || '');
  const parsed = readCard(sibPage, html);
  return { parsed, noList: facilityAnswersNotOnCard(html, parsed) };
};

const count = (rows, performs) => rows.filter((r) => r.performs === performs).length;

// What to say about facility answers this save would store although no stored
// card gave them, or null. That is a card without a facility table, or one that
// stops being out of scope and still has the parser's filled-in list (marking a
// card without a table out of scope keeps that list in the card's hidden block).
const filledInAnswers = ({ contentHTML, page, value, start, assumed, entityLinks }) => {
  if (value.outOfScope) return null; // no facility answers are shown or used
  const wasOutOfScope = !!start?.outOfScope;
  if (!assumed && !(wasOutOfScope && isParserDefaultMatrix(value.entityMatrix))) return null;
  // Counted on the card as it will be stored: the builder lists every facility
  // that has a link, and only those, whatever rows the editor holds.
  const rows = readCard(page, buildCard(page, value, entityLinks)).entityMatrix || [];
  return {
    wasOutOfScope, replacesText: !wasOutOfScope && !!contentHTML,
    offered: count(rows, 'YES'), notOffered: count(rows, 'NO'), outOfScope: count(rows, 'OOS'),
  };
};

/**
 * assumed: nothing on the card being saved gave its facility answers when the editor opened.
 * notCopied: facilities whose changed answer stays on this card, because the
 * matching card has no facility table to change. Copying would have to store
 * "Offered" there for every other facility, which nobody said.
 * @returns {{
 *   syncPlan: null | { sibParsed, matrix, updated: string[], wordsDropped: { entity, words }[] },
 *   notCopied: string[], oosSiblingParsed: object | null (marked when nobody set its answers), oosFirstTime: boolean,
 *   thisApproved: boolean, siblingApproved: boolean, question: object | null,
 * }}
 */
export const planSave = ({
  page, examName, value, start, assumed = false, savedMatrix, baseHtml, contentHTML, sibling, entityLinks,
  contentHash, publishState, siblingHash, siblingPublishState,
}) => {
  // One shared answer per facility: facilities whose YES / NO / OOS changed in
  // this edit get the same answer on the matching card (SCH <-> CR). Notes stay
  // with their own card; untouched facilities are left alone.
  const answers = value.outOfScope ? new Map() : changedPerforms(savedMatrix, value.entityMatrix || []);
  let syncPlan = null;
  let notCopied = [];
  if (answers.size && sibling) {
    const { parsed: sibParsed, noList } = readSibling(page, sibling);
    const { matrix, updated, wordsDropped } = applyPerforms(sibParsed.entityMatrix || [], answers);
    if (noList) notCopied = [...answers.values()].map((a) => a.entity);
    else if (updated.length) syncPlan = { sibParsed, matrix, updated, wordsDropped };
  }

  // Out of scope is copied to the matching card (never auto-unchecked). One that
  // is already out of scope with the same reason is left alone (no rewrite, so
  // its approval stands); a different reason is replaced only after the
  // question says so.
  let oosSiblingParsed = null;
  let oosReasonReplaced = null;
  // Cards whose old-layout text goes when they are stored as out of scope.
  const oldTextLost = value.outOfScope && !start?.outOfScope && assumed && contentHTML ? [cardKind(page)] : [];
  if (value.outOfScope && sibling) {
    const sibPage = otherPage(page);
    const html = (sibPage === 'SCH'
      ? sibling.Scheduling_x0020_Instructions
      : sibling.Clinical_x0020_Review_x0020_Notes) || '';
    const parsed = readCard(sibPage, html);
    const notSet = facilityAnswersNotOnCard(html, parsed);
    const sameReason = shownOosReason(parsed.outOfScopeReason) === shownOosReason(value.outOfScopeReason);
    if (!parsed.outOfScope || !sameReason) {
      oosSiblingParsed = markFacilitiesNotSet({ ...parsed, outOfScope: true }, notSet);
      if (notSet && html && !parsed.outOfScope) oldTextLost.push(cardKind(sibPage));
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
    siblingWordsDropped: syncPlan ? syncPlan.wordsDropped : [],
    siblingApproval: siblingApproved ? siblingPublishState : null,
    oosOverwritesSibling: !!oosSiblingParsed,
    oosReasonReplaced,
    oosMarksDone: oosFirstTime,
    oldTextLost,
    storedChanged: contentHTML !== baseHtml,
    filledIn: filledInAnswers({ contentHTML, page, value, start, assumed, entityLinks }),
    notCopied,
    changes: describeEditorChanges(start, value, page),
  });
  return { syncPlan, notCopied, oosSiblingParsed, oosFirstTime, thisApproved, siblingApproved, question };
};
