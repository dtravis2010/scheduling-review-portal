// src/review/page/ExamList.jsx — the cards of one section: the first 50, then
// more on request, plus any card with an open editor or unsaved comment.
import { useMemo } from 'react';
import { ProcedureCard } from '../ProcedureCard';
import { otherPage } from '../../reviewHelpers';
import { cardKey } from './cardIndex';
import { useKeepFocus } from './useKeepFocus';

export const PAGE_SIZE = 50;

/**
 * facts: exams to list. order: every card key of the section. focusKey: the exam the address names (opened).
 * cardProps: what every card gets. data: useReviewData(). onCompare(examName): open its two cards side by side.
 */
export default function ExamList({
  facts, order, page, limit, onShowMore, cardStates, focusKey, focusRef, startInEdit, expanded, remountKey, mismatchesByBase, data, cardProps, onCompare,
}) {
  const shown = useMemo(() => facts.filter((f, i) => i < limit || cardStates[f.dbKey]), [facts, limit, cardStates]);
  useKeepFocus(order, useMemo(() => shown.map((f) => f.dbKey), [shown]));
  const remaining = facts.length - shown.length;
  return (
    <>
      <div className="ep-list">
        {shown.map(({ group, dbKey }) => {
          const focused = dbKey === focusKey;
          const siblingKey = cardKey(group.baseName, otherPage(page));
          return (
            <div key={`${dbKey}|${remountKey(group.baseName)}`} data-card={dbKey} ref={focused ? focusRef : undefined} tabIndex={focused ? -1 : undefined} className="ep-list-item">
              <ProcedureCard
                group={group}
                page={page}
                reviewData={data.reviewsDB[dbKey]}
                entityLinks={data.entityLinks}
                entityLinksReady={data.entityLinksStatus === 'ready'}
                tipSheetsBank={data.tipSheetsBank}
                contentHash={data.cardHashes[dbKey]}
                publishState={data.publishState[dbKey]}
                siblingHash={data.cardHashes[siblingKey]}
                siblingPublishState={data.publishState[siblingKey]}
                mismatches={mismatchesByBase[group.baseName]}
                expanded={focused ? true : expanded}
                startInEdit={focused && startInEdit}
                onCompare={onCompare}
                {...cardProps}
              />
            </div>
          );
        })}
      </div>
      {remaining > 0 && (
        <div className="ep-show-more">
          <p>{remaining} more {remaining === 1 ? 'exam' : 'exams'} in this list</p>
          <button type="button" className="ui-btn" onClick={onShowMore}>Show {Math.min(PAGE_SIZE, remaining)} more</button>
        </div>
      )}
    </>
  );
}
