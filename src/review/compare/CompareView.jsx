// CompareView.jsx — an exam's scheduling and clinical review cards side by
// side (#review/compare/<exam>). Where they disagree about a facility, one
// button makes both cards say the same. Each card can also be edited here, with
// the same editor (and the same questions before saving) as on its own tab.
import { useEffect, useRef, useState } from 'react';
import { facilityLabel } from '../../lookup/liveExams';
import { answerWords, cardKind, pageName, plainError } from '../../reviewHelpers';
import { confirmDialog, toast } from '../../ui/feedback';
import { cardKey } from '../page/cardIndex';
import { ProcedureCard } from '../ProcedureCard';
import { LINKS_NOT_READY_MSG } from '../shared';
import { cantSettle, planSettle, settleQuestion } from './settle';
import './compare.css';

const PAGES = ['SCH', 'CR'];

// One facility the cards disagree about, with a button for each answer.
const Row = ({ m, onSettle, disabled, blockedBy }) => (
  <tr>
    <th scope="row">{facilityLabel(m.entity)}</th>
    <td>{answerWords(m.sch)}</td>
    <td>{answerWords(m.cr)}</td>
    <td>
      <div className="cmp-choices">
        {PAGES.map((page) => {
          const answer = page === 'SCH' ? m.sch : m.cr;
          // Using this card's answer changes the other card.
          const other = page === 'SCH' ? 'CR' : 'SCH';
          return (
            <button
              key={page}
              type="button"
              className="ui-btn"
              disabled={disabled || !!blockedBy[other] || answer === '—'}
              onClick={() => onSettle([{ entity: m.entity, answer }])}
              aria-label={`${facilityLabel(m.entity)}: make both cards say ${answerWords(answer)}`}
            >
              Both say {answerWords(answer)}
            </button>
          );
        })}
      </div>
    </td>
  </tr>
);

export default function CompareView({
  examName, group, mismatches = [], data, cardProps, cardStates, onBack,
}) {
  const [saving, setSaving] = useState(false);
  const headingRef = useRef(null);
  useEffect(() => { headingRef.current?.focus({ preventScroll: false }); }, [examName]);

  const back = (
    <p className="cmp-back" role="navigation" aria-label="Back to the lists">
      <button type="button" className="ui-btn ui-btn--quiet" onClick={() => onBack('SCH')}>&larr; Scheduling cards</button>
      <button type="button" className="ui-btn ui-btn--quiet" onClick={() => onBack('CR')}>&larr; Clinical review cards</button>
    </p>
  );

  if (!group) {
    return (
      <div className="cmp">
        {back}
        <h2 ref={headingRef} tabIndex={-1}>Compare the two cards</h2>
        <p>There is no exam called {examName}. It may have been renamed or deleted.</p>
      </div>
    );
  }

  const keys = { SCH: cardKey(group.baseName, 'SCH'), CR: cardKey(group.baseName, 'CR') };
  const editorOpen = PAGES.some((p) => cardStates[keys[p]]?.editorOpen);
  const linksReady = data.entityLinksStatus === 'ready';
  const blockedBy = Object.fromEntries(PAGES.map((p) => [p, cantSettle(p, p === 'SCH' ? group.schItem : group.crItem)]));
  const disabled = saving || editorOpen || !linksReady;
  const approvals = Object.fromEntries(PAGES.map((p) => [p, { hash: data.cardHashes[keys[p]], state: data.publishState[keys[p]] }]));

  const settle = async (choices) => {
    if (disabled) return;
    const { writes, blocked } = planSettle({ group, choices, entityLinks: data.entityLinks });
    if (blocked.length) {
      toast(blocked.map((b) => b.reason).join('\n'), { tone: 'attention' });
      return;
    }
    if (!writes.length) return;
    if (!(await confirmDialog(settleQuestion({ examName: group.baseName, choices, writes, approvals })))) return;
    setSaving(true);
    const done = [];
    try {
      for (const w of writes) {
        await cardProps.onSaveProcedureContent(w.procedure, w.field, w.html);
        done.push(w);
      }
      const what = choices.length === 1
        ? `Both cards now say ${answerWords(choices[0].answer)} for ${facilityLabel(choices[0].entity)}.`
        : `Both cards now give the same answer for ${choices.length} facilities.`;
      toast(`${what} History can bring back the earlier version.`, { tone: 'ok' });
    } catch (e) {
      console.error(e);
      const saved = done.length ? ` The ${cardKind(done[0].page)} was saved; the other card wasn't, so try again.` : '';
      toast(`Couldn't save.${saved} ${plainError(e)}`, { tone: 'problem' });
    } finally {
      setSaving(false);
    }
  };

  const all = (page) => mismatches.map((m) => ({ entity: m.entity, answer: page === 'SCH' ? m.sch : m.cr }))
    .filter((c) => c.answer !== '—');

  return (
    <div className="cmp">
      {back}
      <h2 ref={headingRef} tabIndex={-1} className="cmp-title">Compare the two cards: {group.baseName}</h2>

      {mismatches.length > 0 ? (
        <section className="cmp-disagree ui-banner ui-banner--attention" aria-labelledby="cmp-disagree-title">
          <h3 id="cmp-disagree-title">Where they disagree ({mismatches.length})</h3>
          <p>Pick the right answer for each facility. Only the facility answer changes; each card keeps its own notes.</p>
          {editorOpen && <p className="cmp-hint"><strong>Close the open editor first</strong>, so its changes and these don’t overwrite each other.</p>}
          {!linksReady && <p className="cmp-hint">{LINKS_NOT_READY_MSG}</p>}
          {PAGES.filter((p) => blockedBy[p]).map((p) => <p key={p} className="cmp-hint">{blockedBy[p]}</p>)}
          <div className="cmp-table-wrap">
            <table className="cmp-table" aria-labelledby="cmp-disagree-title">
              <thead>
                <tr>
                  <th scope="col">Facility</th>
                  <th scope="col">Scheduling card</th>
                  <th scope="col">Clinical review card</th>
                  <th scope="col">Make both say</th>
                </tr>
              </thead>
              <tbody>
                {mismatches.map((m) => <Row key={m.entity} m={m} onSettle={settle} disabled={disabled} blockedBy={blockedBy} />)}
              </tbody>
            </table>
          </div>
          {mismatches.length > 1 && (
            <div className="cmp-all">
              {PAGES.map((page) => {
                const other = page === 'SCH' ? 'CR' : 'SCH';
                return (
                  <button key={page} type="button" className="ui-btn" disabled={disabled || !!blockedBy[other]} onClick={() => settle(all(page))}>
                    Use every {pageName(page).toLowerCase()} answer
                  </button>
                );
              })}
            </div>
          )}
          {saving && <p role="status">Saving…</p>}
        </section>
      ) : (
        <p className="ui-banner ui-banner--ok" role="status">
          The two cards give the same answer for every facility they both list.
        </p>
      )}

      <div className="cmp-cols">
        {PAGES.map((page) => {
          const item = page === 'SCH' ? group.schItem : group.crItem;
          const other = page === 'SCH' ? 'CR' : 'SCH';
          return (
            <section key={page} className="cmp-col" aria-label={`${pageName(page)} card`}>
              <h3 className="cmp-col-title">{pageName(page)} card</h3>
              {item ? (
                <ProcedureCard
                  group={group}
                  page={page}
                  reviewData={data.reviewsDB[keys[page]]}
                  entityLinks={data.entityLinks}
                  entityLinksReady={linksReady}
                  tipSheetsBank={data.tipSheetsBank}
                  contentHash={data.cardHashes[keys[page]]}
                  publishState={data.publishState[keys[page]]}
                  siblingHash={data.cardHashes[keys[other]]}
                  siblingPublishState={data.publishState[keys[other]]}
                  expanded
                  compact
                  {...cardProps}
                />
              ) : (
                <p className="xc-empty">This exam has no {cardKind(page)}.</p>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
