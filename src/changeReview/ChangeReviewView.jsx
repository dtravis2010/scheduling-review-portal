// ChangeReviewView.jsx — one-item-at-a-time review of suggested card fixes.
// Pure view: data and saving come in as props (ChangeReview.jsx wires Firestore),
// so it can be tested without a database.
import { useEffect, useMemo, useState } from 'react';
import {
  CHOICE_LABEL, PRIORITY_LABEL, approveRemaining, decisionRecord, nextUnanswered,
  progress, validateAnswer, visibleItems,
} from './reviewLogic';

const NAME_KEY = 'changeReviewName';

const ProgressBar = ({ done, total }) => (
  <div className="cr-bar" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
    <span style={{ width: `${total ? Math.round((100 * done) / total) : 0}%` }} />
  </div>
);

const Block = ({ title, text, tone }) => (
  <section className={`cr-block${tone ? ` cr-block--${tone}` : ''}`}>
    <h3>{title}</h3>
    <p>{text || <em>Nothing on record.</em>}</p>
  </section>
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
  const p = progress(items, decisions);
  const remaining = p.total - p.answered;

  useEffect(() => {
    setMode(current?.choice === 'change' ? 'change' : null);
    setNote(current?.note || '');
    setError('');
    setConfirmAll(false);
  }, [item.id, current?.choice, current?.note]);

  const answer = async (choice) => {
    const msg = validateAnswer({ choice, note: choice === 'change' ? note : '', by: name });
    if (msg) { setError(msg); return; }
    setSaving(true);
    try {
      const rec = decisionRecord({ item, group, choice, note: choice === 'change' ? note : '', by: name, at: new Date().toISOString() });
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
          <Block title="Old SharePoint row says" text={item.old} />
          <Block title="New card says" text={item.now} />
        </div>
        <Block title="Suggested fix" text={item.fix} tone="fix" />

        {mode === 'change' && (
          <div className="cr-change">
            <label htmlFor="cr-note">What should it say instead?</label>
            <textarea id="cr-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        )}
        {error && <p className="cr-error" role="alert">{error}</p>}

        <div className="cr-actions">
          <button type="button" className="cr-btn cr-btn--approve" disabled={saving} onClick={() => answer('approve')}>Approve</button>
          {mode === 'change'
            ? <button type="button" className="cr-btn cr-btn--change" disabled={saving} onClick={() => answer('change')}>Save change</button>
            : <button type="button" className="cr-btn cr-btn--change" disabled={saving} onClick={() => setMode('change')}>Change…</button>}
          <button type="button" className="cr-btn cr-btn--skip" disabled={saving} onClick={() => answer('skip')}>Skip</button>
        </div>
        <p className="cr-muted cr-help">Approve = use the suggested fix. Change = tell us what it should say. Skip = leave the card as it is.</p>

        <div className="cr-nav">
          <button type="button" className="cr-btn" disabled={index === 0} onClick={() => setIndex(index - 1)}>← Previous</button>
          <button type="button" className="cr-btn" disabled={index >= items.length - 1} onClick={() => setIndex(index + 1)}>Next →</button>
        </div>
      </article>

      {remaining > 0 && (
        <div className="cr-bulk">
          {confirmAll ? (
            <>
              <p>Approve the suggested fix for all {remaining} unanswered item{remaining === 1 ? '' : 's'} in “{group.name}”? Items you already answered stay as they are.</p>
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
          {text.intro} Go one item at a time: Approve, Change or Skip. Your answers save as you go,
          so you can stop and come back.
        </p>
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
