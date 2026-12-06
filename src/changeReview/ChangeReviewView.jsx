// ChangeReviewView.jsx — one-item-at-a-time review of suggested card fixes.
// Pure view: data and saving come in as props (ChangeReview.jsx wires Firestore),
// so it can be tested without a database.
import { useEffect, useMemo, useState } from 'react';
import {
  CHOICE_LABEL, PRIORITY_LABEL, approveRemaining, choiceHelp, decisionRecord, isQuestion,
  nextUnanswered, previewFor, progress, validateAnswer, visibleItems,
} from './reviewLogic';

const TEXT_MODES = ['change', 'comment'];
const NAME_KEY = 'changeReviewName';

const ProgressBar = ({ done, total }) => (
  <div className="cr-bar" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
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

const Preview = ({ preview, choice }) => (
  <section className="cr-block cr-preview" aria-live="polite" aria-label="Preview of the card after your answer">
    <h3>Preview: the card after you pick {CHOICE_LABEL[choice]}</h3>
    <p className="cr-hint">{preview.message}</p>
    {preview.kind === 'replace' && (
      <p>
        <del className="cr-del" aria-label="Removed">{preview.before}</del>
        <ins className="cr-ins" aria-label="Added">{preview.after}</ins>
      </p>
    )}
    {preview.kind === 'add' && (
      <p><ins className="cr-ins" aria-label="Added">{preview.after}</ins></p>
    )}
    {preview.kind === 'review' && preview.after && (
      <blockquote className="cr-quote">Your comment: {preview.after}</blockquote>
    )}
    {preview.kind === 'same' && <p className="cr-same">{preview.before || <em>(nothing on the card for this)</em>}</p>}
  </section>
);

const HowItWorks = () => (
  <details className="cr-how">
    <summary>How this works</summary>
    <ul>
      <li><strong>Old SharePoint page</strong> is what the old per-hospital row said. Those rows are being retired.</li>
      <li><strong>New card</strong> is what schedulers see today on the new card.</li>
      <li><strong>Suggested fix</strong> is what we would put on the card. If it is a question, we need your answer instead.</li>
      <li><strong>Approve</strong> uses the suggested fix (for a question, it means the card is already right).
        <strong> Change</strong> lets you type the exact words for the card. <strong>Comment</strong> is for instructions
        (for example "this belongs only on the scheduling card"): we work out the edit and show it before anything is written.
        <strong> Skip</strong> changes nothing.</li>
      <li>The preview shows the card before and after your answer: <del className="cr-del">removed</del> <ins className="cr-ins">added</ins>.</li>
      <li>Clicking only saves your answer. Nothing on the live SharePoint list changes until the answers are turned into card edits, checked, and published.</li>
    </ul>
  </details>
);

const GroupList = ({ groups, decisions, highOnly, onOpen }) => (
  <ul className="cr-groups">
    {groups.map((g) => {
      const items = visibleItems(g, highOnly);
      const p = progress(items, decisions);
      const done = p.total > 0 && p.answered === p.total;
      return (
        <li key={g.id} className="cr-group">
          <div className="cr-group-text">
            <h2>{g.name}</h2>
            <p>{g.description}</p>
            <ProgressBar done={p.answered} total={p.total} />
            <p className="cr-muted">{p.answered} of {p.total} answered{done ? ' ✓' : ''}</p>
          </div>
          <button type="button" className="cr-btn cr-btn--primary" onClick={() => onOpen(g.id)} disabled={!p.total}>
            {p.answered === 0 ? 'Start' : done ? 'Look back' : 'Continue'}
          </button>
        </li>
      );
    })}
  </ul>
);

const ItemView = ({ group, items, index, setIndex, decisions, name, onSave, onSaveMany, onBack }) => {
  const item = items[index];
  const current = decisions[item.id];
  const [mode, setMode] = useState(null); // 'change' while typing a change
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmAll, setConfirmAll] = useState(false);
  const [look, setLook] = useState(null); // which choice the preview shows
  const p = progress(items, decisions);
  const question = isQuestion(item);
  const help = choiceHelp(item);
  const typing = TEXT_MODES.includes(mode);
  const shown = typing ? mode : look || current?.choice || 'approve';
  const preview = previewFor(item, shown, typing ? note : current?.note);
  const remaining = p.total - p.answered;

  useEffect(() => {
    setMode(TEXT_MODES.includes(current?.choice) ? current.choice : null);
    setNote(current?.note || '');
    setError('');
    setConfirmAll(false);
    setLook(null);
  }, [item.id, current?.choice, current?.note]);

  const answer = async (choice) => {
    const withNote = TEXT_MODES.includes(choice);
    const msg = validateAnswer({ choice, note: withNote ? note : '', by: name });
    if (msg) { setError(msg); return; }
    setSaving(true);
    try {
      const rec = decisionRecord({ item, group, choice, note: withNote ? note : '', by: name, at: new Date().toISOString() });
      await onSave(rec);
      const after = { ...decisions, [item.id]: rec };
      const next = nextUnanswered(items, after, index + 1);
      if (next >= 0) setIndex(next);
    } catch (e) {
      setError(`Could not save: ${e?.message || e}`);
    } finally {
      setSaving(false);
    }
  };

  const approveAll = async () => {
    if (!String(name || '').trim()) { setError('Type your name first (top of the page).'); return; }
    setSaving(true);
    try {
      await onSaveMany(approveRemaining({ group, items, decisions, by: name, at: new Date().toISOString() }));
      setConfirmAll(false);
    } catch (e) {
      setError(`Could not save: ${e?.message || e}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="cr-item-page">
      <div className="cr-item-top">
        <button type="button" className="cr-link" onClick={onBack}>← All groups</button>
        <span className="cr-muted">{group.name}: {p.answered} of {p.total} answered</span>
      </div>
      <ProgressBar done={p.answered} total={p.total} />

      <article className="cr-item" aria-labelledby="cr-exam">
        <p className="cr-muted">
          Item {index + 1} of {items.length}
          <span className={`cr-pill cr-pill--${item.priority}`}>{PRIORITY_LABEL[item.priority] || item.priority} priority</span>
          {current && <span className="cr-pill cr-pill--done">Answered: {CHOICE_LABEL[current.choice]}{current.by ? ` by ${current.by}` : ''}</span>}
        </p>
        <h2 id="cr-exam">{item.exam}</h2>
        <p className="cr-issue">{item.issue}</p>
        <div className="cr-compare">
          <Block title="Old SharePoint page said" hint="The old per-hospital row (being retired)." text={item.old} />
          <Block title="New card says now" hint="What schedulers see today." text={item.now} empty="Nothing about this on the new card yet." />
        </div>
        {question
          ? <Block title="Question for you" hint="We could not tell from the records. Answer with Change, or Approve if the new card is right." text={item.fix} tone="question" />
          : <Block title="Suggested fix" hint="What we would put on the card if you approve." text={item.fix} tone="fix" empty="Fix the problem described above." />}

        <Preview preview={preview} choice={shown} />

        {mode === 'change' && (
          <div className="cr-change">
            <label htmlFor="cr-note">{question ? 'Your answer' : 'What should it say instead?'}</label>
            <textarea id="cr-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)}
              placeholder={question ? 'e.g. Use SON8541238 for this exam' : 'Type the words the card should show'} />
          </div>
        )}
        {mode === 'comment' && (
          <div className="cr-change">
            <label htmlFor="cr-note">Your comment (instructions for us, not card text)</label>
            <textarea id="cr-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)}
              placeholder='e.g. This only belongs on the scheduling card, not clinical review' />
          </div>
        )}
        {error && <p className="cr-error" role="alert">{error}</p>}

        <div className="cr-actions">
          <div className="cr-choice" onMouseEnter={() => !typing && setLook('approve')} onMouseLeave={() => setLook(null)}>
            <button type="button" className="cr-btn cr-btn--approve" disabled={saving} onFocus={() => !typing && setLook('approve')}
              onClick={() => answer('approve')}>{question ? 'Approve (card is right)' : 'Approve'}</button>
            <span className="cr-choice-help">{help.approve}</span>
          </div>
          <div className="cr-choice">
            {mode === 'change'
              ? <button type="button" className="cr-btn cr-btn--change" disabled={saving} onClick={() => answer('change')}>{question ? 'Save answer' : 'Save change'}</button>
              : <button type="button" className="cr-btn cr-btn--change" disabled={saving} onClick={() => setMode('change')}>Change…</button>}
            <span className="cr-choice-help">{help.change}</span>
            {mode === 'change' && <button type="button" className="cr-link" onClick={() => setMode(null)}>Cancel</button>}
          </div>
          <div className="cr-choice">
            {mode === 'comment'
              ? <button type="button" className="cr-btn cr-btn--comment" disabled={saving} onClick={() => answer('comment')}>Save comment</button>
              : <button type="button" className="cr-btn cr-btn--comment" disabled={saving} onClick={() => setMode('comment')}>Comment…</button>}
            <span className="cr-choice-help">{help.comment}</span>
            {mode === 'comment' && <button type="button" className="cr-link" onClick={() => setMode(null)}>Cancel</button>}
          </div>
          <div className="cr-choice" onMouseEnter={() => !typing && setLook('skip')} onMouseLeave={() => setLook(null)}>
            <button type="button" className="cr-btn cr-btn--skip" disabled={saving} onFocus={() => !typing && setLook('skip')}
              onClick={() => answer('skip')}>Skip</button>
            <span className="cr-choice-help">{help.skip}</span>
          </div>
        </div>
        <p className="cr-muted cr-help">Point at a button to preview it. Your answer saves when you click, and you can come back and change it.</p>

        <div className="cr-nav">
          <button type="button" className="cr-btn" disabled={index === 0} onClick={() => setIndex(index - 1)}>← Previous</button>
          <button type="button" className="cr-btn" disabled={index >= items.length - 1} onClick={() => setIndex(index + 1)}>Next →</button>
        </div>
      </article>

      {remaining > 0 && (
        <div className="cr-bulk">
          {confirmAll ? (
            <>
              <p>Approve the suggested fix for all {remaining} unanswered item{remaining === 1 ? '' : 's'} in “{group.name}”? For items that are questions, Approve means the card is already right. Items you already answered stay as they are.</p>
              <button type="button" className="cr-btn cr-btn--approve" disabled={saving} onClick={approveAll}>Yes, approve {remaining}</button>
              <button type="button" className="cr-btn" onClick={() => setConfirmAll(false)}>Cancel</button>
            </>
          ) : (
            <button type="button" className="cr-btn" onClick={() => setConfirmAll(true)}>Approve all {remaining} remaining in this group…</button>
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

const ChangeReviewView = ({ page = 'SCH', groups, decisions, loading, loadError, onSave, onSaveMany }) => {
  const text = PAGE_TEXT[page] || PAGE_TEXT.SCH;
  const [name, setName] = useState(() => {
    try { return window.localStorage.getItem(NAME_KEY) || ''; } catch { return ''; }
  });
  const [highOnly, setHighOnly] = useState(false);
  const [groupId, setGroupId] = useState(null);
  const [index, setIndex] = useState(0);

  useEffect(() => {
    try { window.localStorage.setItem(NAME_KEY, name); } catch { /* private mode */ }
  }, [name]);

  const group = useMemo(() => (groups || []).find((g) => g.id === groupId) || null, [groups, groupId]);
  const items = useMemo(() => visibleItems(group, highOnly), [group, highOnly]);
  const all = useMemo(() => (groups || []).flatMap((g) => visibleItems(g, highOnly)), [groups, highOnly]);
  const total = progress(all, decisions || {});

  const open = (id) => {
    const g = groups.find((x) => x.id === id);
    const list = visibleItems(g, highOnly);
    const first = nextUnanswered(list, decisions || {}, 0);
    setGroupId(id);
    setIndex(first >= 0 ? first : 0);
  };

  return (
    <main className="cr-page">
      <header className="cr-header">
        <h1>{text.title}</h1>
        <p className="cr-muted">
          {text.intro} Go one item at a time: Approve, Change, Comment or Skip. Your answers save as you go,
          so you can stop and come back.
        </p>
        <HowItWorks />
        <div className="cr-controls">
          <label className="cr-field">
            Your name
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder={text.placeholder} />
          </label>
          <label className="cr-check">
            <input type="checkbox" checked={highOnly} onChange={(e) => setHighOnly(e.target.checked)} />
            Only High priority
          </label>
          <span className="cr-muted">{total.answered} of {total.total} answered overall</span>
        </div>
      </header>

      {loading && <p role="status">Loading…</p>}
      {loadError && <p className="cr-error" role="alert">Could not load the review: {loadError}</p>}
      {!loading && !loadError && !(groups || []).length && <p>Nothing to review right now.</p>}

      {!loading && group && items.length > 0 ? (
        <ItemView
          key={`${group.id}-${highOnly}`}
          group={group}
          items={items}
          index={Math.min(index, items.length - 1)}
          setIndex={setIndex}
          decisions={decisions || {}}
          name={name}
          onSave={onSave}
          onSaveMany={onSaveMany}
          onBack={() => setGroupId(null)}
        />
      ) : (
        !loading && <GroupList groups={groups || []} decisions={decisions || {}} highOnly={highOnly} onOpen={open} />
      )}
    </main>
  );
};

export default ChangeReviewView;
