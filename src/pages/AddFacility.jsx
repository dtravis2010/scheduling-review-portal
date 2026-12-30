import { useId, useState } from 'react';
import { auditedSet } from '../audit';
import { toast } from '../ui/feedback';
import { facilityLabel } from '../lookup/liveExams';
import { codeProblem } from './facilityRules';
import { plainError } from './plainError';

export default function AddFacility({ existing, disabled }) {
  const id = useId();
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  const code = text.trim().toUpperCase();

  const submit = async (e) => {
    e.preventDefault();
    if (adding || disabled) return;
    const problem = codeProblem(code, existing);
    setError(problem);
    if (problem) return;
    setAdding(true);
    try {
      await auditedSet('entityLinks', code, { sch: '', cr: '' }, { label: code });
      setText('');
      toast(`Added ${facilityLabel(code)}. Add its two links below, then rebuild every card.`, { tone: 'ok' });
    } catch (err) {
      console.error('Add facility failed:', err);
      setError(`${code} was not added. ${plainError(err)}`);
    }
    setAdding(false);
  };

  return (
    <section className="ui-panel" aria-labelledby={`${id}-head`}>
      <h3 id={`${id}-head`} className="pages-h3">Add a facility</h3>
      <p>It will show on every exam as Offered the next time the cards are rebuilt, except exams marked out of scope.</p>
      <form className="pages-form-row" onSubmit={submit} noValidate>
        <div className="ui-field facility-code">
          <label className="ui-label" htmlFor={`${id}-code`}>Facility code</label>
          <input
            id={`${id}-code`}
            type="text"
            className="ui-input"
            autoComplete="off"
            value={text}
            disabled={disabled}
            onChange={(e) => { setText(e.target.value.toUpperCase()); setError(''); }}
            aria-invalid={error ? true : undefined}
            aria-describedby={`${id}-${error ? 'err' : 'hint'}`}
          />
          {error
            ? <span id={`${id}-err`} role="alert" className="ui-error-text">{error}</span>
            : <span id={`${id}-hint`} className="ui-hint">The short code used on the cards, such as THA for Allen. 2 to 10 letters and numbers.</span>}
        </div>
        <button type="submit" className="ui-btn ui-btn--primary pages-align-field" disabled={disabled || adding || !code}>
          {adding ? 'Adding…' : 'Add facility'}
        </button>
      </form>
    </section>
  );
}
