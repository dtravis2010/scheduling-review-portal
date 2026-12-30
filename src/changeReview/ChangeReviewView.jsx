// ChangeReviewView.jsx — one-item-at-a-time review of suggested card fixes.
// Pure view: data and saving come in as props (ChangeReview.jsx wires Firestore),
// so it can be tested without a database.
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CHOICE_LABEL, PRIORITY_LABEL, approveRemaining, choiceHelp, decisionRecord, fixKind, isSameAnswer, isTipSheet,
  nextUnanswered, positionFor, previewFor, progress, replaceQuestion, replaceReason, sameSaved, saveErrorText,
  shownItem, unansweredItems, validateAnswer, visibleItems, withPrevious,
} from './reviewLogic';
import { facilityLabel } from '../lookup/liveExams';
import { DRAFT_MODES, draftFor, draftText, loadDrafts, storeDrafts, withDraft, withoutDraft } from './drafts';

const TEXT_MODES = ['change', 'comment'];
const NAME_KEY = 'changeReviewName';
const EMPTY = {};

const ProgressBar = ({ done, total, label }) => (
  <div className="cr-bar" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}
    aria-valuetext={`${done} of ${total} answered`}>
    <span style={{ width: `${total ? Math.round((100 * done) / total) : 0}%` }} />
  </div>
);

const Block = ({ title, hint, text, tone, empty = 'Nothing on record.' }) => (
  <section className={`cr-block${tone ? ` cr-block--${tone}` : ''}`}>
    <h3>{title}</h3>
    {hint && <p className="cr-hint">{hint}</p>}
    <p>{text || <em>{empty}</em>}</p>
  </section>
);

// Not a live region: it changes on every hover / focus, and re-reading it each time is noise for screen readers.
const Preview = ({ preview, choice }) => (
  <section className="cr-block cr-preview" aria-label="Preview of the card after your answer">
    <h3>Preview: the card after you pick {CHOICE_LABEL[choice]}</h3>
    <p className="cr-hint">{preview.message}</p>
    {preview.kind === 'replace' && (
      <div className="cr-diff">
        <span className="cr-tag cr-tag--del">Removed:</span>
        <del className="cr-del">{preview.before}</del>
        <span className="cr-tag cr-tag--ins">Added:</span>
        <ins className="cr-ins">{preview.after}</ins>
      </div>
    )}
    {preview.kind === 'add' && (
      <div className="cr-diff">
        <span className="cr-tag cr-tag--ins">Added:</span>
        <ins className="cr-ins">{preview.after}</ins>
      </div>
    )}
    {preview.kind === 'edit' && (
      <div className="cr-diff">
        <span className="cr-tag">Card says now:</span>
        <p className="cr-same">{preview.before || <em>(nothing on the card for this)</em>}</p>
        <span className="cr-tag cr-tag--edit">Edit we apply:</span>
        <blockquote className="cr-quote cr-quote--edit">{preview.after}</blockquote>
      </div>
    )}
    {preview.kind === 'review' && preview.after && (
      <blockquote className="cr-quote">Your comment: {preview.after}</blockquote>
    )}
    {preview.kind === 'same' && <p className="cr-same">{preview.before || <em>(nothing on the card for this)</em>}</p>}
  </section>
);

const HowItWorks = ({ page }) => (
  <details className="cr-how">
    <summary>How this works</summary>
    <ul>
      <li><strong>Old SharePoint page</strong> is what the old per-hospital row said. Those rows are being retired.</li>
      {page === 'CR' && <li><strong>Tip sheet</strong> items compare a clinical review tip sheet with the card.</li>}
      <li><strong>New card</strong> is what schedulers see today on the new card.</li>
      <li><strong>Suggested fix</strong> is what we would put on the card. If it is a question, we need your answer instead.</li>
      <li><strong>Suggested edit</strong> is an instruction (for example &ldquo;Set {facilityLabel('THC')} to Not offered&rdquo;), not the exact wording:
        if you approve, we make that edit on the card and show the result before anything goes to SharePoint.</li>
      <li><strong>Note from Dustin</strong> is a note for reviewers. It never goes on the card.</li>
      <li><strong>Approve</strong> uses the suggested fix (for a question, it means the card is already right).
        <strong> Change</strong> lets you type the exact words for the card. <strong>Comment</strong> is for instructions
        (for example "this belongs only on the scheduling card"): we work out the edit and show it before anything is written.
        <strong> Skip</strong> changes nothing.</li>
      <li>The preview shows the card before and after your answer: text marked <strong>Removed</strong> is taken off and text marked <strong>Added</strong> goes on.</li>
      <li>Clicking only saves your answer. Nothing on the live SharePoint list changes until the answers are turned into card edits, checked and sent.</li>
    </ul>
  </details>
);

/** "12 of 34 answered · 2 skipped": skipped items are not answered, so a group with skips is not done. */
const progressText = (p) => `${p.decided} of ${p.total} answered${p.skip ? ` · ${p.skip} skipped` : ''}`;

const GroupList = ({ groups, decisions, highOnly, onOpen, startRef }) => (
  <ul className="cr-groups">
    {groups.map((g) => {
      const items = visibleItems(g, highOnly);
      const p = progress(items, decisions);
      const done = p.total > 0 && p.decided === p.total;
      const label = p.answered === 0 ? 'Start' : p.answered === p.total ? 'Look back' : 'Continue';
      return (
        <li key={g.id} className="cr-group">
          <div className="cr-group-text">
            <h2>{g.name}</h2>
            <p>{g.description}</p>
            {g.reviewer && <p className="cr-muted cr-reviewer">For: {g.reviewer}</p>}
            <ProgressBar done={p.decided} total={p.total} label={`${g.name} progress`} />
            <p className="cr-muted">{progressText(p)}{done ? ' ✓' : ''}</p>
          </div>
          <button type="button" className="cr-btn cr-btn--primary" onClick={() => onOpen(g.id)} disabled={!p.total}
            aria-label={`${label} ${g.name}`} ref={(el) => { if (startRef && el) startRef.current[g.id] = el; }}>
            {label}
          </button>
        </li>
      );
    })}
  </ul>
);

/** Clicks on answer buttons this soon after the item changed are ignored (a double click or a held key). */
const GUARD_MS = 600;

const initialMode = (item, current, drafts) => {
  const draft = draftFor(drafts, item);
  const typed = DRAFT_MODES.find((m) => typeof draft?.[m] === 'string');
  if (typed) return typed;
  return TEXT_MODES.includes(current?.choice) ? current.choice : null;
};

const PENDING_TEXT = { saving: 'Saving…', slow: 'Not saved yet' };

const ItemView = ({
  group, items, index, onMove, onAnswered, decisions, answersReady, answersError, pending, name, onSubmit,
  onSaveMany, onBack, onNeedName, drafts, setDraft, clearDraft, movedAt,
}) => {
  const item = items[index];
  const shown = useMemo(() => shownItem(item), [item]);
  const current = decisions[item.id];
  // This view is keyed by item id, so all of this state belongs to one item and resets only when the item changes.
  const [mode, setMode] = useState(() => initialMode(item, current, drafts)); // 'change' / 'comment' while typing
  const [error, setError] = useState('');
  const [bulkSaving, setBulkSaving] = useState(false);
  const [confirmAll, setConfirmAll] = useState(false);
  const [confirm, setConfirm] = useState(null); // { choice, note, basedOn, question } before replacing a saved answer
  const [look, setLook] = useState(null); // which choice the preview shows
  const headingRef = useRef(null);
  const confirmRef = useRef(null);
  const noteRef = useRef(null);
  const doneRef = useRef(null);
  const focusNote = useRef(false); // true right after Change… / Comment… (not when a draft reopens the box)
  const [finished, setFinished] = useState(false); // this answer completed the group
  const p = progress(items, decisions);
  const kind = fixKind(item);
  const question = kind === 'question';
  const help = choiceHelp(item);
  const tip = isTipSheet(item);
  const typing = TEXT_MODES.includes(mode);
  const savedNote = (m) => (current?.choice === m ? current.note || '' : '');
  const noteFor = (m) => draftText(drafts, item, m) ?? savedNote(m);
  const note = typing ? noteFor(mode) : '';
  const unsaved = typing && draftText(drafts, item, mode) !== null && draftText(drafts, item, mode) !== savedNote(mode);
  const shownChoice = typing ? mode : look || current?.choice || 'approve';
  const preview = previewFor(item, shownChoice, typing ? note : current?.note);
  const remaining = unansweredItems(items, decisions).length;
  const pendingState = pending?.[item.id];

  // A new item: bring its heading into view and put focus on it (so Enter cannot answer it by accident).
  useEffect(() => {
    const h = headingRef.current;
    if (!h) return;
    h.focus({ preventScroll: true });
    h.scrollIntoView?.({ block: 'start' });
  }, []);

  useEffect(() => {
    if (confirm) confirmRef.current?.focus();
  }, [confirm]);

  // Change… / Comment…: put the cursor in the text box, so typing (or Enter) does not land on the next button.
  useEffect(() => {
    if (!focusNote.current || !TEXT_MODES.includes(mode)) return;
    focusNote.current = false;
    noteRef.current?.focus();
  }, [mode]);

  const groupDone = remaining === 0;
  useEffect(() => {
    if (finished && groupDone) doneRef.current?.focus();
  }, [finished, groupDone]);

  const startTyping = (m) => {
    focusNote.current = true;
    setLook(null);
    setMode(m);
    setConfirm(null);
  };

  const tooSoon = () => Date.now() - movedAt < GUARD_MS;

  const commit = (choice, typed, cur) => {
    const rec = withPrevious(
      decisionRecord({ item, group, choice, note: typed, by: name, at: new Date().toISOString() }),
      cur,
    );
    setConfirm(null);
    onSubmit(rec, item);
    if (onAnswered(item, rec, 'saved') === 'done') setFinished(true);
  };

  const answer = (choice) => {
    if (tooSoon() || !answersReady) return;
    const withNote = TEXT_MODES.includes(choice);
    const typed = withNote ? noteFor(choice) : '';
    const msg = validateAnswer({ choice, note: typed, by: name });
    if (msg) {
      setError(msg);
      if (!String(name || '').trim()) onNeedName();
      return;
    }
    setError('');
    const cur = decisions[item.id]; // the answers as they are at the moment of the click
    if (cur && choice === 'skip') { setConfirm(null); if (onAnswered(item, null, 'kept') === 'done') setFinished(true); return; }
    if (isSameAnswer(cur, { choice, note: typed, by: name })) {
      setConfirm(null);
      if (onAnswered(item, null, 'same') === 'done') setFinished(true);
      return;
    }
    const reason = replaceReason(cur, { choice, note: typed, by: name });
    if (reason) {
      setConfirm({ choice, note: typed, basedOn: cur, question: replaceQuestion(cur, choice, reason) });
      return;
    }
    commit(choice, typed, cur);
  };

  const replace = () => {
    if (!confirm || !answersReady) return;
    const cur = decisions[item.id];
    // The saved answer changed while the question was open: ask again about what is saved now.
    if (!sameSaved(cur, confirm.basedOn)) {
      const reason = replaceReason(cur, { choice: confirm.choice, note: confirm.note, by: name });
      if (reason) { setConfirm({ ...confirm, basedOn: cur, question: replaceQuestion(cur, confirm.choice, reason) }); return; }
    }
    commit(confirm.choice, confirm.note, cur);
  };

  const cancelTyping = () => {
    clearDraft(item.id, mode);
    setMode(null);
    setConfirm(null);
  };

  const approveAll = async () => {
    if (!answersReady || bulkSaving) return;
    if (!String(name || '').trim()) { setError('Type your name first (top of the page).'); onNeedName(); return; }
    const recs = approveRemaining({ group, items, decisions, by: name, at: new Date().toISOString() });
    if (!recs.length) { setConfirmAll(false); return; }
    setBulkSaving(true);
    setError('');
    try {
      await onSaveMany(recs);
      setConfirmAll(false);
    } catch (e) {
      const saved = Number.isInteger(e?.saved) ? e.saved : null;
      setError(saved === null
        ? `Could not save all the approvals: ${saveErrorText(e)}. Some may not be saved. Try again.`
        : `Saved ${saved} of ${recs.length} approvals; the other ${recs.length - saved} were not saved: ${saveErrorText(e)}. Try again to approve the rest.`);
    } finally {
      setBulkSaving(false);
    }
  };

  const disabled = !answersReady;

  return (
    <div className="cr-item-page">
      <div className="cr-item-top">
        <button type="button" className="cr-link" onClick={onBack}>← All groups</button>
        <span className="cr-muted">{group.name}: {progressText(p)}{group.reviewer ? ` · for ${group.reviewer}` : ''}</span>
      </div>
      <ProgressBar done={p.decided} total={p.total} label={`${group.name} progress`} />
      <p className="cr-muted cr-as">
        {String(name || '').trim()
          ? <>Answering as <strong>{String(name).trim()}</strong> (not you? <button type="button" className="cr-link" onClick={onNeedName}>Change name</button>)</>
          : <>No name yet. <button type="button" className="cr-link" onClick={onNeedName}>Type your name</button> before you answer.</>}
      </p>

      <article className="cr-item" aria-labelledby="cr-exam">
        <p className="cr-muted">
          Item {index + 1} of {items.length}
          <span className={`cr-pill cr-pill--${item.priority}`}>{PRIORITY_LABEL[item.priority] || item.priority} priority</span>
          {current && (
            <span className={`cr-pill ${pendingState ? 'cr-pill--saving' : 'cr-pill--done'}`}>
              Answered: {CHOICE_LABEL[current.choice] || current.choice}{current.by ? ` by ${current.by}` : ''}
              {pendingState ? ` · ${PENDING_TEXT[pendingState]}` : ''}
            </span>
          )}
        </p>
        <h2 id="cr-exam" ref={headingRef} tabIndex={-1}>{shown.exam}</h2>
        <p className="cr-issue">{shown.issue}</p>
        <div className="cr-compare">
          {tip
            ? <Block title="Tip sheet said" hint="The clinical review tip sheet." text={shown.old} />
            : <Block title="Old SharePoint page said" hint="The old per-hospital row (being retired)." text={shown.old} />}
          <Block title="New card says now" hint="What schedulers see today." text={shown.now} empty="Nothing about this on the new card yet." />
        </div>
        {question && (
          <Block title="Question for you" hint="We could not tell from the records. Answer with Change, or Approve if the new card is right."
            text={shown.fix} tone="question" empty="No suggested wording. See the note below." />
        )}
        {kind === 'edit' && (
          <Block title="Suggested edit (we apply it to the card)" hint="Instructions for the edit, not the exact card wording. If you approve, we make this edit and show the result before anything goes to SharePoint."
            text={shown.fix} tone="fix" />
        )}
        {!question && kind !== 'edit' && (
          <Block title="Suggested fix" hint="What we would put on the card if you approve." text={shown.fix} tone="fix" empty="Fix the problem described above." />
        )}
        {shown.note && <Block title="Note from Dustin" hint="For reviewers only. It does not go on the card." text={shown.note} tone="note" />}

        <Preview preview={preview} choice={shownChoice} />

        {answersError ? (
          <p className="cr-error" role="alert">{answersError}</p>
        ) : (
          <>
            {mode === 'change' && (
              <div className="cr-change">
                <label htmlFor="cr-note">{question ? 'Your answer' : 'What should it say instead?'}</label>
                <textarea id="cr-note" ref={noteRef} rows={3} value={note} onChange={(e) => setDraft(item, 'change', e.target.value)}
                  placeholder={question ? 'e.g. Use SON8541238 for this exam' : 'Type the words the card should show'} />
                {unsaved && <span className="cr-draft">Not saved: click {question ? 'Save answer' : 'Save change'} to save it.</span>}
              </div>
            )}
            {mode === 'comment' && (
              <div className="cr-change">
                <label htmlFor="cr-note">Your comment (instructions for us, not card text)</label>
                <textarea id="cr-note" ref={noteRef} rows={3} value={note} onChange={(e) => setDraft(item, 'comment', e.target.value)}
                  placeholder='e.g. This only belongs on the scheduling card, not clinical review' />
                {unsaved && <span className="cr-draft">Not saved: click Save comment to save it.</span>}
              </div>
            )}
            {error && <p className="cr-error" role="alert">{error}</p>}
            {disabled && <p className="cr-muted" role="status">Loading saved answers… The buttons work once they are loaded.</p>}

            {confirm && (
              <div className="cr-confirm" ref={confirmRef} tabIndex={-1} role="group" aria-label="Replace the saved answer?">
                <p>{confirm.question}</p>
                <button type="button" className="cr-btn cr-btn--change" onClick={replace}>Yes, replace it</button>
                <button type="button" className="cr-btn" onClick={() => setConfirm(null)}>No, keep it</button>
              </div>
            )}

            <div className="cr-actions">
              <div className="cr-choice" onMouseEnter={() => !typing && setLook('approve')} onMouseLeave={() => setLook(null)}>
                <button type="button" className="cr-btn cr-btn--approve" disabled={disabled} onFocus={() => !typing && setLook('approve')}
                  onBlur={() => setLook(null)}
                  onClick={() => answer('approve')}>{question ? 'Approve (card is right)' : 'Approve'}</button>
                <span className="cr-choice-help">{help.approve}</span>
              </div>
              <div className="cr-choice">
                {mode === 'change'
                  ? <button type="button" className="cr-btn cr-btn--change" disabled={disabled} onClick={() => answer('change')}>{question ? 'Save answer' : 'Save change'}</button>
                  : <button type="button" className="cr-btn cr-btn--change" disabled={disabled} onClick={() => startTyping('change')}>Change…</button>}
                <span className="cr-choice-help">{help.change}</span>
                {mode === 'change' && <button type="button" className="cr-link" onClick={cancelTyping}>Cancel</button>}
              </div>
              <div className="cr-choice">
                {mode === 'comment'
                  ? <button type="button" className="cr-btn cr-btn--comment" disabled={disabled} onClick={() => answer('comment')}>Save comment</button>
                  : <button type="button" className="cr-btn cr-btn--comment" disabled={disabled} onClick={() => startTyping('comment')}>Comment…</button>}
                <span className="cr-choice-help">{help.comment}</span>
                {mode === 'comment' && <button type="button" className="cr-link" onClick={cancelTyping}>Cancel</button>}
              </div>
              <div className="cr-choice" onMouseEnter={() => !typing && setLook('skip')} onMouseLeave={() => setLook(null)}>
                <button type="button" className="cr-btn cr-btn--skip" disabled={disabled} onFocus={() => !typing && setLook('skip')}
                  onBlur={() => setLook(null)}
                  onClick={() => answer('skip')}>Skip</button>
                <span className="cr-choice-help">{help.skip}</span>
              </div>
            </div>
            <p className="cr-muted cr-help">
              <span className="cr-hover-only">Point at a button to preview it. </span>
              Your answer saves when you click, and you can come back and change it.
            </p>
          </>
        )}

        {remaining === 0 && !answersError && (
          <div className="cr-done" ref={doneRef} tabIndex={-1} role="group" aria-label="Group finished">
            <p>
              All {p.total} item{p.total === 1 ? '' : 's'} in “{group.name}” {p.total === 1 ? 'has' : 'have'} an answer
              {p.skip ? ` (${p.skip} skipped: open them with Previous / Next when you are ready)` : ''}.
            </p>
            <button type="button" className="cr-btn cr-btn--primary" onClick={onBack}>Back to all groups</button>
          </div>
        )}

        <div className="cr-nav">
          <button type="button" className="cr-btn" disabled={index === 0} onClick={() => onMove(index - 1)}>← Previous</button>
          <button type="button" className="cr-btn" disabled={index >= items.length - 1} onClick={() => onMove(index + 1)}>Next →</button>
        </div>
      </article>

      {remaining > 0 && !answersError && (
        <div className="cr-bulk">
          {confirmAll ? (
            <>
              <p>Approve the suggested fix for all {remaining} unanswered item{remaining === 1 ? '' : 's'} in “{group.name}”? For items that are questions, Approve means the card is already right; for a suggested edit, we apply the edit. Items you already answered (including skipped ones) stay as they are.</p>
              <button type="button" className="cr-btn cr-btn--approve" disabled={disabled || bulkSaving} onClick={approveAll}>
                {bulkSaving ? 'Saving…' : `Yes, approve ${remaining}`}
              </button>
              <button type="button" className="cr-btn" onClick={() => setConfirmAll(false)}>Cancel</button>
            </>
          ) : (
            <button type="button" className="cr-btn" disabled={disabled} onClick={() => setConfirmAll(true)}>Approve all {remaining} remaining in this group…</button>
          )}
        </div>
      )}
    </div>
  );
};

const PAGE_TEXT = {
  SCH: {
    title: 'Scheduling card changes to review',
    intro: 'Differences between the old hospital rows and the new scheduling cards.',
    placeholder: 'e.g. Elizabeth Flores',
  },
  CR: {
    title: 'Clinical review card changes to review',
    intro: 'Differences between the old hospital rows, the tip sheets and the new clinical review cards.',
    placeholder: 'e.g. Priscilla Adjamine',
  },
};

const CHOICE_WORD = (choice) => CHOICE_LABEL[choice] || choice;

const ChangeReviewView = ({ page = 'SCH', groups, decisions, pending = {}, loading, loadError, onSave, onSaveMany }) => {
  const text = PAGE_TEXT[page] || PAGE_TEXT.SCH;
  const [name, setName] = useState(() => {
    try { return window.localStorage.getItem(NAME_KEY) || ''; } catch { return ''; }
  });
  const [highOnly, setHighOnly] = useState(false);
  const [groupId, setGroupId] = useState(null);
  const [pos, setPos] = useState({ id: null, index: 0, movedAt: 0 }); // the item shown, kept by id
  const [drafts, setDrafts] = useState(loadDrafts);
  const [failures, setFailures] = useState([]); // saves the server turned down: { itemId, groupId, exam, choice, reason }
  const [announce, setAnnounce] = useState('');
  const nameRef = useRef(null);
  const startRefs = useRef({});
  const backTo = useRef(null);

  useEffect(() => {
    try { window.localStorage.setItem(NAME_KEY, name); } catch { /* private mode */ }
  }, [name]);

  useEffect(() => { storeDrafts(drafts); }, [drafts]);

  // null = not loaded yet (or failed): nothing can be answered until the saved answers are known.
  const answersReady = decisions != null && !loadError;
  const known = decisions || EMPTY;
  const group = useMemo(() => (groups || []).find((g) => g.id === groupId) || null, [groups, groupId]);
  const items = useMemo(() => visibleItems(group, highOnly), [group, highOnly]);
  const all = useMemo(() => (groups || []).flatMap((g) => visibleItems(g, highOnly)), [groups, highOnly]);
  const total = progress(all, known);
  const index = positionFor(group, items, pos.id, pos.index);
  const anySlow = Object.values(pending || {}).includes('slow');

  const open = (id) => {
    const g = groups.find((x) => x.id === id);
    const list = visibleItems(g, highOnly);
    const first = decisions ? nextUnanswered(list, decisions, 0) : 0;
    const at = first >= 0 ? first : 0;
    setGroupId(id);
    setPos({ id: list[at]?.id ?? null, index: at, movedAt: 0 });
    setAnnounce('');
  };

  const moveTo = (i, message = '') => {
    setPos({ id: items[i]?.id ?? null, index: i, movedAt: Date.now() });
    setAnnounce(message);
  };

  const onAnswered = (item, rec, how) => {
    const after = rec ? { ...known, [item.id]: rec } : known;
    const next = nextUnanswered(items, after, index + 1);
    const word = CHOICE_WORD(rec?.choice || after[item.id]?.choice);
    const first = how === 'saved' ? `Saved ${word} for ${item.exam}.`
      : how === 'same' ? `${word} was already saved for ${item.exam}.`
        : `Skipped ${item.exam}; its saved answer stays as it is.`;
    if (next >= 0 && next !== index) { moveTo(next, `${first} Now showing ${items[next].exam}.`); return 'moved'; }
    setAnnounce(`${first} Every item in this group has an answer.`);
    return next < 0 ? 'done' : 'stayed';
  };

  const setDraft = (item, mode, value) => setDrafts((d) => withDraft(d, item, mode, value));
  const clearDraft = (itemId, mode) => setDrafts((d) => withoutDraft(d, itemId, mode));

  // Saves without waiting: the answer shows at once and the page moves on. A late failure is reported at the
  // top of the page (naming the exam) and any typed text comes back as a draft.
  const submit = (rec, item) => {
    clearDraft(rec.itemId);
    let promise;
    try { promise = Promise.resolve(onSave(rec)); } catch (e) { promise = Promise.reject(e); }
    promise.then(
      () => setFailures((f) => f.filter((x) => x.itemId !== rec.itemId)),
      (e) => {
        console.error('Change review: save failed', e);
        setFailures((f) => [...f.filter((x) => x.itemId !== rec.itemId),
          { itemId: rec.itemId, groupId: rec.groupId, exam: rec.exam, choice: rec.choice, reason: saveErrorText(e) }]);
        if (TEXT_MODES.includes(rec.choice) && rec.note) {
          setDrafts((d) => (draftText(d, item, rec.choice) === null ? withDraft(d, item, rec.choice, rec.note) : d));
        }
      },
    );
  };

  const showFailed = (f) => {
    const g = (groups || []).find((x) => x.id === f.groupId);
    if (!g) return;
    const list = visibleItems(g, highOnly);
    setGroupId(g.id);
    const at = list.findIndex((i) => i.id === f.itemId);
    setPos({ id: f.itemId, index: at >= 0 ? at : 0, movedAt: 0 });
  };

  const needName = () => {
    const el = nameRef.current;
    if (!el) return;
    el.scrollIntoView?.({ block: 'center' });
    el.focus();
  };

  const back = () => {
    const id = groupId;
    setGroupId(null);
    setAnnounce('');
    backTo.current = id; // focus that group's button once the list is back
  };

  useEffect(() => {
    if (groupId || !backTo.current) return;
    const el = startRefs.current[backTo.current];
    backTo.current = null;
    el?.focus();
  }, [groupId]);

  return (
    <main className="cr-page">
      <header className="cr-header">
        <h1>{text.title}</h1>
        <p className="cr-muted">
          {text.intro} Go one item at a time: Approve, Change, Comment or Skip. Your answers save as you go,
          so you can stop and come back.
        </p>
        <HowItWorks page={page} />
        <div className="cr-controls">
          <label className="cr-field">
            Your name
            <input ref={nameRef} value={name} onChange={(e) => setName(e.target.value)} placeholder={text.placeholder} />
          </label>
          <label className="cr-check">
            <input type="checkbox" checked={highOnly} onChange={(e) => setHighOnly(e.target.checked)} />
            Only High priority
          </label>
          <span className="cr-muted">{total.answered} of {total.total} answered overall</span>
        </div>
      </header>

      <p className="visually-hidden" aria-live="polite">{announce}</p>

      {(anySlow || failures.length > 0) && (
        <div className="cr-alerts">
          {anySlow && <p className="cr-offline" role="status">Not saved yet: you seem to be offline. Keep this page open.</p>}
          {failures.map((f) => (
            <div key={f.itemId} className="cr-failed" role="alert">
              <p>Your {CHOICE_WORD(f.choice)} for <strong>{f.exam}</strong> was not saved: {f.reason}. Open it and answer again.</p>
              <button type="button" className="cr-btn" onClick={() => showFailed(f)}>Show {f.exam}</button>
              <button type="button" className="cr-link" onClick={() => setFailures((all2) => all2.filter((x) => x !== f))}>Dismiss</button>
            </div>
          ))}
        </div>
      )}

      {loading && <p role="status">Loading…</p>}
      {loadError && <p className="cr-error" role="alert">Could not load answers. Reload the page.</p>}
      {!loading && !loadError && groups && !groups.length && <p>Nothing to review right now.</p>}

      {!loading && group && items.length > 0 ? (
        <ItemView
          key={`${group.id}-${items[index].id}`}
          group={group}
          items={items}
          index={index}
          onMove={(i) => moveTo(i)}
          onAnswered={onAnswered}
          decisions={known}
          answersReady={answersReady}
          answersError={loadError ? 'Could not load answers. Reload the page.' : ''}
          pending={pending}
          name={name}
          onSubmit={submit}
          onSaveMany={onSaveMany}
          onBack={back}
          onNeedName={needName}
          drafts={drafts}
          setDraft={setDraft}
          clearDraft={clearDraft}
          movedAt={pos.movedAt}
        />
      ) : (
        !loading && <GroupList groups={groups || []} decisions={known} highOnly={highOnly} onOpen={open} startRef={startRefs} />
      )}
    </main>
  );
};

export default ChangeReviewView;
