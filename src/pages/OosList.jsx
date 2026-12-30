// The exams on the Out of scope list: find, change the exam type, remove.
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { auditedSet, auditedDelete } from '../audit';
import { toast } from '../ui/feedback';
import { EXAM_TYPES, groupByType, listEntries } from './oosRules';
import { plainError } from './plainError';

const putBack = async ({ key, name, record }) => {
  try {
    await auditedSet('oosProcedures', key, record, { label: name });
    toast(`${name} is back on the list.`, { tone: 'ok' });
  } catch (e) {
    console.error('Undo remove failed:', e);
    toast(`${name} was not put back. ${plainError(e)} You can also bring it back from History.`, { tone: 'problem' });
  }
};

const Row = ({ entry, state, selectId, onType, onRemove }) => (
  <li className="pages-row oos-row">
    <span className="pages-row-name">{entry.name}</span>
    <div className="oos-row-type">
      <select
        id={selectId}
        className="ui-select"
        aria-label={`Exam type for ${entry.name}`}
        aria-describedby={state?.error ? `${selectId}-err` : undefined}
        value={state?.saving ?? entry.modalityId}
        disabled={state?.saving !== undefined}
        onChange={(e) => onType(entry, Number(e.target.value), selectId)}
      >
        {EXAM_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
      </select>
      <span role="status" className="oos-row-state">
        {state?.saving !== undefined && <span className="ui-hint">Saving…</span>}
        {state?.saved && <span className="ui-chip ui-chip--ok"><span aria-hidden="true">✓</span> Saved</span>}
      </span>
    </div>
    <button type="button" className="ui-btn ui-btn--danger" aria-label={`Remove ${entry.name}`} disabled={!!state?.removing} onClick={() => onRemove(entry)}>
      {state?.removing ? 'Removing…' : 'Remove'}
    </button>
    {state?.error && <p id={`${selectId}-err`} role="alert" className="ui-error-text pages-row-wide">{state.error}</p>}
  </li>
);

export default function OosList({ oosProcedures, find, onFind }) {
  const id = useId();
  const headingRef = useRef(null);
  const timers = useRef(new Map());
  const [view, setView] = useState('name');
  const [states, setStates] = useState({}); // key -> { saving, saved, removing, error }
  const entries = useMemo(() => listEntries(oosProcedures), [oosProcedures]);
  const term = find.trim().toUpperCase();
  const shown = useMemo(() => (term ? entries.filter((e) => e.name.toUpperCase().includes(term)) : entries), [entries, term]);

  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach(clearTimeout);
  }, []);

  const setRow = (key, value) => setStates((prev) => ({ ...prev, [key]: value }));

  // Saves as soon as a type is picked.
  const changeType = async (entry, modalityId, selectId) => {
    const { key, name } = entry;
    clearTimeout(timers.current.get(key));
    setRow(key, { saving: modalityId });
    try {
      await auditedSet('oosProcedures', key, { modalityId: modalityId || 1 }, { label: name });
      setRow(key, { saved: true });
      timers.current.set(key, setTimeout(() => setRow(key, undefined), 4000));
    } catch (e) {
      console.error('Update out of scope exam type failed:', e);
      setRow(key, { error: `The exam type was not changed. ${plainError(e)}` });
    }
    // The menu is off while saving (and may move to another group), which drops
    // the keyboard focus; give it back.
    setTimeout(() => {
      if (document.activeElement === document.body) document.getElementById(selectId)?.focus();
    }, 0);
  };

  const remove = async (entry) => {
    setRow(entry.key, { removing: true });
    try {
      await auditedDelete('oosProcedures', entry.key, { label: entry.name });
      setRow(entry.key, undefined);
      headingRef.current?.focus();
      toast(`Removed ${entry.name} from the out of scope list.`, { tone: 'ok', action: { label: 'Undo', onClick: () => putBack(entry) } });
    } catch (e) {
      console.error('Remove from out of scope list failed:', e);
      setRow(entry.key, { error: `${entry.name} was not removed. ${plainError(e)}` });
    }
  };

  const rows = (list) => (
    <ul className="pages-rows">
      {list.map((entry) => (
        <Row key={entry.key} entry={entry} state={states[entry.key]} selectId={`${id}-type-${entry.key}`} onType={changeType} onRemove={remove} />
      ))}
    </ul>
  );

  return (
    <section className="ui-panel" aria-labelledby={`${id}-head`}>
      <h3 id={`${id}-head`} ref={headingRef} tabIndex={-1} className="pages-h3">Exams on the list</h3>
      {entries.length === 0 ? (
        <p className="pages-empty">No exams are on the list. Add one above.</p>
      ) : (
        <>
          <div className="pages-form-row pages-list-tools">
            <div className="ui-field pages-grow">
              <label className="ui-label" htmlFor={`${id}-find`}>Find in this list</label>
              <input id={`${id}-find`} type="search" className="ui-input" value={find} onChange={(e) => onFind(e.target.value)} />
            </div>
            <div className="ui-field pages-type-field">
              <label className="ui-label" htmlFor={`${id}-view`}>Show</label>
              <select id={`${id}-view`} className="ui-select" value={view} onChange={(e) => setView(e.target.value)}>
                <option value="name">A to Z</option>
                <option value="type">Grouped by exam type</option>
              </select>
            </div>
          </div>
          <p role="status" className="pages-count">
            {term ? `${shown.length} of ${entries.length} exams` : `${entries.length} ${entries.length === 1 ? 'exam' : 'exams'}`}
          </p>
          {shown.length === 0 && (
            <p className="pages-empty">
              Nothing on the list matches “{find.trim()}”.{' '}
              <button type="button" className="ui-btn ui-btn--small" onClick={() => onFind('')}>Clear the search</button>
            </p>
          )}
          {shown.length > 0 && (view === 'name' ? rows(shown) : groupByType(shown).map((g) => (
            <div key={g.id} className="pages-group">
              <h4 className="pages-h4">{g.label} <span className="ui-hint">({g.entries.length})</span></h4>
              {rows(g.entries)}
            </div>
          )))}
        </>
      )}
    </section>
  );
}
