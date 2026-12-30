// Add one exam, or paste several, to the Out of scope list.
import { useId, useMemo, useState } from 'react';
import { auditedSet, auditedDelete } from '../audit';
import { toast } from '../ui/feedback';
import { EXAM_TYPES, cleanName, examTypeLabel, findOnList, listEntries, nameKey, nameProblem, readPastedList, similarOnList } from './oosRules';
import { plainError } from './plainError';

const count = (n) => `${n} ${n === 1 ? 'exam' : 'exams'}`;

const save = (key, name, modalityId) =>
  auditedSet('oosProcedures', key, { name, modalityId: Number(modalityId) || 1 }, { label: name });

const undoAdd = async (added) => {
  const left = [];
  for (const { key, name } of added) {
    try {
      await auditedDelete('oosProcedures', key, { label: name });
    } catch (e) {
      console.error('Undo add failed:', e);
      left.push(name);
    }
  }
  if (left.length) toast(`Could not take these off the list: ${left.join(', ')}. Remove them below.`, { tone: 'problem' });
  else toast(added.length === 1 ? `${added[0].name} is off the list again.` : `${count(added.length)} taken off the list again.`, { tone: 'ok' });
};

const TypeSelect = ({ id, value, onChange }) => (
  <div className="ui-field pages-type-field">
    <label className="ui-label" htmlFor={id}>Exam type</label>
    <select id={id} className="ui-select" value={value} onChange={(e) => onChange(Number(e.target.value))}>
      {EXAM_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
    </select>
  </div>
);

const AddOne = ({ oosProcedures, entries, onShow }) => {
  const id = useId();
  const [text, setText] = useState('');
  const [type, setType] = useState(1);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  const name = cleanName(text);
  const existing = name ? findOnList(oosProcedures, name) : null;
  const similar = existing ? [] : similarOnList(entries, name);

  const submit = async (e) => {
    e.preventDefault();
    if (adding) return;
    const problem = nameProblem(name) || (existing ? `${existing.name} is already on the list.` : '');
    setError(problem);
    if (problem) return;
    setAdding(true);
    try {
      const key = nameKey(name);
      await save(key, name, type);
      setText('');
      toast(`Added ${name} to the out of scope list.`, { tone: 'ok', action: { label: 'Undo', onClick: () => undoAdd([{ key, name }]) } });
    } catch (err) {
      console.error('Add to out of scope list failed:', err);
      setError(`${name} was not added. ${plainError(err)}`);
    }
    setAdding(false);
  };

  return (
    <form className="pages-form-row" onSubmit={submit} noValidate>
      <div className="ui-field pages-grow">
        <label className="ui-label" htmlFor={`${id}-name`}>Exam name</label>
        <input
          id={`${id}-name`}
          type="text"
          className="ui-input"
          autoComplete="off"
          value={text}
          onChange={(e) => { setText(e.target.value.toUpperCase()); setError(''); }}
          aria-invalid={error ? true : undefined}
          aria-describedby={`${id}-${error ? 'err' : 'hint'}`}
        />
        {error
          ? <span id={`${id}-err`} role="alert" className="ui-error-text">{error}</span>
          : <span id={`${id}-hint`} className="ui-hint">Use the name callers and orders use, for example PET CT.</span>}
        <div role="status" className="pages-live">
          {existing && !error && (
            <span className="pages-note">
              Already on the list: <strong>{existing.name}</strong>, {examTypeLabel(existing.modalityId)}.{' '}
              <button type="button" className="ui-btn ui-btn--quiet ui-btn--small" onClick={() => onShow(existing.name)}>Show it</button>
            </span>
          )}
          {similar.length > 0 && !error && (
            <span className="ui-hint">Similar names on the list: {similar.map((s) => s.name).join(', ')}</span>
          )}
        </div>
      </div>
      <TypeSelect id={`${id}-type`} value={type} onChange={setType} />
      <button type="submit" className="ui-btn ui-btn--primary pages-align-field" disabled={adding || !name}>
        {adding ? 'Adding…' : 'Add exam'}
      </button>
    </form>
  );
};

const AddMany = ({ oosProcedures }) => {
  const id = useId();
  const [text, setText] = useState('');
  const [type, setType] = useState(1);
  const [progress, setProgress] = useState(null); // { done, total } while adding
  const [failed, setFailed] = useState([]);
  const { add, skip } = useMemo(() => readPastedList(text, oosProcedures), [text, oosProcedures]);

  const submit = async (e) => {
    e.preventDefault();
    if (progress || add.length === 0) return;
    const added = [];
    const problems = [];
    setFailed([]);
    for (const [i, item] of add.entries()) {
      setProgress({ done: i, total: add.length });
      try {
        await save(item.key, item.name, type);
        added.push(item);
      } catch (err) {
        console.error('Add to out of scope list failed:', err);
        problems.push({ name: item.name, reason: plainError(err) });
      }
    }
    setProgress(null);
    setFailed(problems);
    // Names that failed stay in the box so they can be tried again.
    setText(problems.map((p) => p.name).join('\n'));
    if (added.length) {
      toast(`Added ${count(added.length)} to the out of scope list.`, { tone: 'ok', action: { label: 'Undo', onClick: () => undoAdd(added) } });
    }
  };

  return (
    <form className="pages-stack" onSubmit={submit}>
      <div className="ui-field">
        <label className="ui-label" htmlFor={`${id}-list`}>Exam names, one on each line</label>
        <textarea
          id={`${id}-list`}
          className="ui-textarea"
          rows={6}
          value={text}
          disabled={!!progress}
          onChange={(e) => { setText(e.target.value); setFailed([]); }}
          aria-describedby={`${id}-hint`}
        />
        <span id={`${id}-hint`} className="ui-hint">Copy a column from a spreadsheet or type them in. Nothing is added until you press the button.</span>
      </div>
      <TypeSelect id={`${id}-type`} value={type} onChange={setType} />
      <p role="status" className="pages-live">
        {progress
          ? `Adding ${progress.done + 1} of ${progress.total}…`
          : (add.length + skip.length > 0 && `${count(add.length)} will be added, ${skip.length} skipped.`)}
      </p>
      {failed.length > 0 && (
        <div role="alert" className="ui-banner ui-banner--problem">
          <div>Not added: {failed.map((f) => f.name).join(', ')}. {failed[0].reason}</div>
        </div>
      )}
      {(add.length > 0 || skip.length > 0) && !progress && (
        <div className="pages-preview">
          {add.length > 0 && (
            <div>
              <h4 className="pages-h4">Will be added as {examTypeLabel(type)}</h4>
              <ul>{add.map((a) => <li key={a.key}>{a.name}</li>)}</ul>
            </div>
          )}
          {skip.length > 0 && (
            <div>
              <h4 className="pages-h4">Will be skipped</h4>
              <ul>{skip.map((s, i) => <li key={i}>{s.name} <span className="ui-hint">{s.reason}</span></li>)}</ul>
            </div>
          )}
        </div>
      )}
      <div>
        <button type="submit" className="ui-btn ui-btn--primary" disabled={!!progress || add.length === 0}>
          {progress ? 'Adding…' : add.length ? `Add ${count(add.length)}` : 'Add exams'}
        </button>
      </div>
    </form>
  );
};

export default function OosAdd({ oosProcedures, onShow }) {
  const headingId = useId();
  const [many, setMany] = useState(false);
  const entries = useMemo(() => listEntries(oosProcedures), [oosProcedures]);
  return (
    <section className="ui-panel" aria-labelledby={headingId}>
      <div className="pages-section-head">
        <h3 id={headingId} className="pages-h3">{many ? 'Add several exams' : 'Add an exam'}</h3>
        <button type="button" className="ui-btn ui-btn--quiet" onClick={() => setMany((v) => !v)}>
          {many ? 'Add just one' : 'Paste a list'}
        </button>
      </div>
      {many
        ? <AddMany oosProcedures={oosProcedures} />
        : <AddOne oosProcedures={oosProcedures} entries={entries} onShow={onShow} />}
    </section>
  );
}
