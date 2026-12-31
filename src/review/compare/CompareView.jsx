// CompareView.jsx — an exam's scheduling and clinical review cards side by
// side (#review/compare/<exam>). Where they disagree about a facility, one
// button makes both cards say the same. Each card can also be edited here, with
// the same editor (and the same questions before saving) as on its own tab.
// App draws a fresh one per exam (key), so nothing carries between exams.
import { useEffect, useRef, useState } from 'react';
import { facilityLabel } from '../../lookup/liveExams';
import { cardPublishStatus } from '../../publish/changes';
import { answerWords, cardKind, pageName, plainError } from '../../reviewHelpers';
import { confirmDialog, toast } from '../../ui/feedback';
import { cardKey } from '../page/cardIndex';
import { ProcedureCard } from '../ProcedureCard';
import { LINKS_NOT_READY_MSG } from '../shared';
import {
  compareExam, key, PAGES, planKey, planSettle, settleQuestion, storedHtml,
} from './settle';
import './compare.css';

const otherOf = (page) => (page === 'SCH' ? 'CR' : 'SCH');

// One card's answer for a facility, with its note under it.
const Answer = ({ answer, wording, note }) => (
  <>
    <span className="cmp-answer">{answerWords(answer)}</span>
    {wording && <span className="cmp-wording">Card says: “{wording}”</span>}
    {note && <span className="cmp-note">Note: {note}</span>}
  </>
);

// One facility the cards disagree about, with a button for each answer.
const Row = ({ m, onSettle, disabled }) => {
  const worded = !!(m.schWording || m.crWording);
  return (
  <tr>
    <th scope="row">{facilityLabel(m.entity)}</th>
    <td data-label="Scheduling card"><Answer answer={m.sch} wording={m.schWording} note={m.schNote} /></td>
    <td data-label="Clinical review card"><Answer answer={m.cr} wording={m.crWording} note={m.crNote} /></td>
    <td data-label="Make both say">
      <div className="cmp-choices">
        {PAGES.map((page) => {
          const answer = page === 'SCH' ? m.sch : m.cr;
          return (
            <button
              key={page}
              type="button"
              className="ui-btn"
              disabled={disabled || worded || answer === '—'}
              onClick={() => onSettle([{ entity: m.entity, answer }])}
              aria-label={`${facilityLabel(m.entity)}: make both cards say ${answerWords(answer)}`}
            >
              {answerWords(answer)}
            </button>
          );
        })}
      </div>
      {worded && <span className="cmp-wording">An answer here has extra words. Change this facility in the card’s editor so they aren’t lost.</span>}
    </td>
  </tr>
  );
};

// Why the cards can't be compared, in one or two sentences.
const NotComparable = ({ sides }) => {
  const oos = PAGES.filter((p) => sides[p].outOfScope);
  if (oos.length === 2) return <p className="ui-banner" role="status">Both cards are marked out of scope, so neither gives facility answers.</p>;
  if (oos.length === 1 && sides[otherOf(oos[0])].item) {
    return (
      <p className="ui-banner ui-banner--attention" role="status">
        The {cardKind(oos[0])} is marked out of scope, but the {cardKind(otherOf(oos[0]))} is not. Decide which is right and change that card in its editor.
      </p>
    );
  }
  return (
    <div className="ui-banner cmp-cant" role="status">
      <p>Facility answers can’t be compared for this exam:</p>
      <ul>{PAGES.filter((p) => sides[p].problem).map((p) => <li key={p}>{sides[p].problem}</li>)}</ul>
    </div>
  );
};

export default function CompareView({
  examName, group, stillDisagree = [], examOrder = [], data, cardProps, cardStates, onBack, onCompare, getStored, isEditing, isOpen = () => true,
}) {
  const [phase, setPhase] = useState('idle'); // 'idle' | 'asking' | 'saving' | 'slow'
  const [problem, setProblem] = useState('');
  const headingRef = useRef(null);
  const summaryRef = useRef(null);
  const [focusSummary, setFocusSummary] = useState(0);
  useEffect(() => { headingRef.current?.focus(); }, []);
  // After a settle, keep the keyboard where the person was: the panel (or the
  // bar that replaces it), not the page body.
  useEffect(() => { if (focusSummary) summaryRef.current?.focus(); }, [focusSummary]);

  // Saves read the cards as they are when the question is answered, not as drawn.
  const latest = useRef({ group, data });
  useEffect(() => { latest.current = { group, data }; });
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const back = (
    <nav className="cmp-back" aria-label="Back to the lists">
      <button type="button" className="ui-btn ui-btn--quiet" onClick={() => onBack('SCH')}>&larr; Scheduling cards</button>
      <button type="button" className="ui-btn ui-btn--quiet" onClick={() => onBack('CR')}>&larr; Clinical review cards</button>
    </nav>
  );

  if (!group) {
    return (
      <div className="cmp">
        {back}
        <h2 ref={headingRef} tabIndex={-1} className="cmp-title">Compare the two cards</h2>
        <p>There is no exam called {examName}. It may have been renamed or deleted.</p>
      </div>
    );
  }

  const { sides, comparable, mismatches } = compareExam(group);
  const keys = { SCH: cardKey(group.baseName, 'SCH'), CR: cardKey(group.baseName, 'CR') };
  const openEditor = PAGES.find((p) => cardStates[keys[p]]?.editorOpen);
  const linksReady = data.entityLinksStatus === 'ready';
  const busy = phase !== 'idle';
  const disabled = busy || !!openEditor || !linksReady;
  const approvalsOf = (d) => Object.fromEntries(PAGES.map((p) => [p, { hash: d.cardHashes[keys[p]], state: d.publishState[keys[p]] }]));
  // The next exam that still disagrees, in list order after this one.
  const disagreeing = new Set(stillDisagree.filter((n) => n !== group.baseName));
  const at = examOrder.indexOf(group.baseName);
  const ordered = at < 0 ? examOrder : [...examOrder.slice(at + 1), ...examOrder.slice(0, at)];
  const nextExam = ordered.find((n) => disagreeing.has(n));

  // Writes back what a settle replaced. Runs from a message that can outlive
  // this page, so it reads the cards as stored now (getStored), and refuses
  // when one has changed since, is gone, or has its editor open.
  const undo = async (exam, writes) => {
    if (!isOpen()) {
      toast(`Couldn't undo for ${exam}: Edit exams has been closed, so the cards can't be checked first. Open Edit exams and use History for this exam.`, { tone: 'problem' });
      return;
    }
    const current = writes.map((w) => ({ w, item: getStored(w.procedure) }));
    const gone = current.find(({ item }) => !item);
    if (gone) {
      toast(`Couldn't undo for ${exam}: the ${cardKind(gone.w.page)} has been deleted since.`, { tone: 'problem' });
      return;
    }
    const changed = current.find(({ w, item }) => storedHtml(w.page, item) !== w.html);
    if (changed) {
      toast(`Couldn't undo for ${exam}: the ${cardKind(changed.w.page)} has changed since. Use History for this exam to bring back an earlier version.`, { tone: 'problem' });
      return;
    }
    const editing = writes.find((w) => isEditing(cardKey(exam, w.page)));
    if (editing) {
      toast(`Couldn't undo for ${exam}: the ${cardKind(editing.page)} is open in an editor. Close it first, or use History.`, { tone: 'problem' });
      return;
    }
    try {
      for (const w of writes) await cardProps.onSaveProcedureContent(w.procedure, w.field, w.before);
      toast(`Undone for ${exam}. The card is back as it was.`, { tone: 'ok' });
    } catch (e) {
      toast(`Couldn't undo for ${exam}. ${plainError(e)} History for this exam can bring back the earlier version.`, { tone: 'problem' });
    }
  };

  // Ask, then plan again from the cards as they are now. If someone saved one
  // meanwhile (or deleted it), ask again with what would now be written.
  // Returns the agreed plan, or null.
  const agree = async (choices) => {
    let agreed = null;
    for (;;) {
      const { group: g, data: d } = latest.current;
      if (!g) {
        setProblem('This exam was deleted meanwhile. Nothing was saved.');
        return null;
      }
      const plan = planSettle({ group: g, choices, entityLinks: d.entityLinks });
      if (plan.blocked.length) {
        setProblem(plan.blocked.map((b) => b.reason).join('\n'));
        return null;
      }
      if (!plan.writes.length) {
        toast('Both cards already say that.', { tone: 'ok' });
        return null;
      }
      // An approval given or removed while the question is open counts as a change too.
      const approvals = approvalsOf(d);
      const now = JSON.stringify([planKey(plan), plan.writes.map((w) => cardPublishStatus(approvals[w.page].hash, approvals[w.page].state).approved)]);
      if (now === agreed) return plan;
      const { sides: s } = compareExam(g);
      const notes = Object.fromEntries(PAGES.map((p) => [p, new Map((s[p].parsed?.entityMatrix || []).map((r) => [key(r.entity), (r.notes || '').trim()]))]));
      const question = settleQuestion({
        examName: g.baseName, choices, writes: plan.writes, approvals, notes, changedMeanwhile: agreed !== null,
      });
      if (!(await confirmDialog(question)) || !mounted.current) return null;
      agreed = now;
    }
  };

  const settle = async (choices) => {
    if (disabled) return;
    setProblem('');
    setPhase('asking');
    const plan = await agree(choices);
    if (!mounted.current) return;
    if (!plan) {
      setPhase('idle');
      return;
    }
    setPhase('saving');
    const slow = setTimeout(() => { if (mounted.current) setPhase('slow'); }, 8000);
    const done = [];
    try {
      for (const w of plan.writes) {
        await cardProps.onSaveProcedureContent(w.procedure, w.field, w.html);
        done.push(w);
      }
      const exam = latest.current.group?.baseName || group.baseName;
      const what = choices.length === 1
        ? `${exam}: both cards now say ${answerWords(choices[0].answer)} for ${facilityLabel(choices[0].entity)}.`
        : `${exam}: both cards now give the same answer for ${choices.length} facilities.`;
      toast(what, { tone: 'ok', duration: 15000, action: { label: 'Undo', onClick: () => undo(exam, done) } });
    } catch (e) {
      console.error(e);
      const saved = done.length ? ` The ${cardKind(done[0].page)} was saved; the other card wasn't, so try again.` : ' Nothing was changed.';
      if (mounted.current) setProblem(`Couldn't save.${saved} ${plainError(e)}`);
    } finally {
      clearTimeout(slow);
      if (mounted.current) {
        setPhase('idle');
        setFocusSummary((n) => n + 1);
      }
    }
  };

  const all = (page) => mismatches.map((m) => ({ entity: m.entity, answer: page === 'SCH' ? m.sch : m.cr }))
    .filter((c) => c.answer !== '—');

  const next = nextExam && (
    <p className="cmp-next">
      {disagreeing.size === 1 ? '1 other exam still disagrees.' : `${disagreeing.size} other exams still disagree.`}{' '}
      <button type="button" className="ui-btn ui-btn--quiet" onClick={() => onCompare(nextExam)}>Next: {nextExam}</button>
    </p>
  );

  let summary;
  if (!comparable) {
    summary = <NotComparable sides={sides} />;
  } else if (mismatches.length === 0) {
    summary = (
      <div className="ui-banner ui-banner--ok cmp-agree" role="status">
        <p>The two cards give the same answer for every facility they both list. Notes and other text are not compared.</p>
        {next}
      </div>
    );
  } else {
    summary = (
      <section className="cmp-disagree ui-banner ui-banner--attention" aria-labelledby="cmp-disagree-title">
        <h3 id="cmp-disagree-title">Where they disagree ({mismatches.length})</h3>
        <p>Pick the right answer for each facility. Only that answer changes; each card keeps its own note, so check the notes too.</p>
        {openEditor && <p className="cmp-hint"><strong>Close the open editor first</strong>, so its changes and these don’t overwrite each other.</p>}
        {!linksReady && <p className="cmp-hint">{LINKS_NOT_READY_MSG}</p>}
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
              {mismatches.map((m) => <Row key={m.entity} m={m} onSettle={settle} disabled={disabled} />)}
            </tbody>
          </table>
        </div>
        {mismatches.length > 1 && (
          <div className="cmp-all">
            {PAGES.map((page) => (
              <button key={page} type="button" className="ui-btn" disabled={disabled} onClick={() => settle(all(page))}>
                Use every {pageName(page).toLowerCase()} answer
              </button>
            ))}
          </div>
        )}
        {phase === 'saving' && <p role="status">Saving…</p>}
        {phase === 'slow' && <p role="status">Still saving. Your connection may be slow or down; keep this page open.</p>}
      </section>
    );
  }

  const highlight = mismatches.map((m) => key(m.entity)).join(',');

  return (
    <div className="cmp">
      {back}
      <h2 ref={headingRef} tabIndex={-1} className="cmp-title">Compare the two cards: {group.baseName}</h2>
      {problem && <div role="alert" className="ui-banner ui-banner--problem cmp-problem">{problem}</div>}
      <div ref={summaryRef} tabIndex={-1} className="cmp-summary">{summary}</div>
      {mismatches.length > 0 && next}

      <p className="cmp-swipe ui-hint">Swipe sideways on a card to see all of it.</p>
      <div className="cmp-cols">
        {PAGES.map((page) => {
          const item = sides[page].item;
          const other = otherOf(page);
          let editBlocked = '';
          if (openEditor === other) editBlocked = `Close the ${cardKind(other)}’s editor first.`;
          else if (phase === 'saving' || phase === 'slow') editBlocked = 'Wait for the save to finish.';
          return (
            <section key={page} className="cmp-col" aria-label={`${pageName(page)} card`}>
              <p className="cmp-col-title" aria-hidden="true">{pageName(page)} card</p>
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
                  highlight={highlight}
                  editBlocked={editBlocked}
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
