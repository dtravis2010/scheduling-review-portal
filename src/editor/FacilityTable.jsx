// src/editor/FacilityTable.jsx — "Where it's offered": one answer and one note
// per facility.
//
// `entityLinks` (the Facilities tab) is the list of facilities every saved card
// gets: the card builder adds any listed facility that is missing (as Offered)
// and drops any that is not listed. So, when that list is known:
//  - a listed facility can't be removed here (it would come back as Offered);
//    choose Not offered or Out of scope instead;
//  - a code that isn't listed can't be added (it would be dropped on save).
import { useId, useMemo, useState } from 'react';
import { facilityLabel } from '../lookup/liveExams';
import { extraWording, keptWording } from '../performsText';
import { AssumedFacilities, GrowingText } from './parts';
import { ANSWERS, answerWord, countAnswers, plural } from './words';

const FacilityName = ({ code }) => {
  const label = facilityLabel(code);
  return label === code ? <strong>{code}</strong> : <><strong>{label.slice(0, -(code.length + 3))}</strong> <span>({code})</span></>;
};

const AnswerChoice = ({ code, value, onChange }) => {
  const group = useId();
  const name = facilityLabel(code);
  return (
    <div className="ed-answers" role="radiogroup" aria-label={`Is this exam offered at ${name}?`}>
      {ANSWERS.map((a) => (
        <label key={a.key} className={`ed-answer ed-answer--${a.tone}`}>
          <input type="radio" name={group} checked={value === a.key} onChange={() => onChange(a.key)} aria-label={`${name}: ${a.word}`} />
          <span className="ed-answer-text">{a.word}</span>
        </label>
      ))}
    </div>
  );
};

const FacilityRow = ({ row, was, isNew, removable, unlisted, onAnswer, onNote, onRemove }) => {
  const name = facilityLabel(row.entity);
  const answerChanged = !!was && answerWord(was.performs) !== answerWord(row.performs);
  const noteChanged = !!was && (was.notes || '') !== (row.notes || '');
  const said = isNew ? 'added to this card'
    : [answerChanged && `was ${answerWord(was.performs)}`, noteChanged && 'note edited'].filter(Boolean).join(', ');
  // The card's own words for this answer ("NO - except weekends"): kept on
  // save while the answer stays the same, left off once it changes.
  const words = keptWording(row);
  const droppedWords = !words ? extraWording(row.performsText) : '';
  return (
    <li className={`ed-facility ${said ? 'ed-facility--changed' : ''}`} data-facility={row.entity}>
      <div className="ed-facility-name"><FacilityName code={row.entity} /></div>
      <AnswerChoice code={row.entity} value={row.performs} onChange={onAnswer} />
      <div className="ed-facility-note">
        <GrowingText aria-label={`Note for ${name}`} placeholder="Note" value={row.notes} onChange={(e) => onNote(e.target.value)} />
        {removable && (
          <button type="button" className="ui-btn ui-btn--danger" onClick={onRemove} aria-label={`Remove ${name} from this card`}>Remove</button>
        )}
      </div>
      {words && <div className="ed-facility-was">The card shows this answer as &ldquo;{words}&rdquo;. Those words stay when you save.</div>}
      {droppedWords && (
        <div className="ed-caution ed-facility-was">
          The card showed &ldquo;{droppedWords}&rdquo;. Those words go with the old answer, so they come off when you save. Add them to the note if they still apply.
        </div>
      )}
      {said && <div className="ed-facility-was"><span className="ui-chip ui-chip--info">Changed</span> {said}</div>}
      {unlisted && <div className="ed-caution ed-facility-was">{name} is not on the Facilities tab, so it is left off the card when you save.</div>}
    </li>
  );
};

const AddFacility = ({ rows, isListed, onAdd }) => {
  const id = useId();
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const submit = () => {
    const clean = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!clean) return;
    if (rows.some((r) => r.entity.toUpperCase() === clean)) {
      setError(`${facilityLabel(clean)} is already on this card.`);
    } else if (!isListed(clean)) {
      setError(`${clean} is not on the Facilities tab, so it would be dropped when you save. Add it on the Facilities tab first.`);
    } else {
      onAdd(clean);
      setCode('');
      setError('');
    }
  };
  return (
    <div className="ed-add-facility">
      <div className="ui-field">
        <label className="ui-label" htmlFor={id}>Facility code</label>
        <div className="ui-hint" id={`${id}-hint`}>Only needed when a facility is missing from the list above.</div>
        <div className="ed-actions">
          <input
            id={id}
            type="text"
            className="ui-input"
            value={code}
            onChange={(e) => { setCode(e.target.value); setError(''); }}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } }}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-err` : `${id}-hint`}
          />
          <button type="button" className="ui-btn" onClick={submit}>Add facility</button>
        </div>
        {error && <div id={`${id}-err`} role="alert" className="ui-error-text">{error}</div>}
      </div>
    </div>
  );
};

export const FacilityTable = ({ rows, baseline, entityLinks, assumed = false, edit, offerUndo }) => {
  const findId = useId();
  const [find, setFind] = useState('');
  const listed = entityLinks && Object.keys(entityLinks).length > 0 ? entityLinks : null;
  const isListed = (code) => !!listed && Object.prototype.hasOwnProperty.call(listed, code);
  const before = useMemo(() => (baseline ? new Map((baseline.entityMatrix || []).map((r) => [r.entity, r])) : null), [baseline]);

  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = words.length
    ? rows.filter((r) => { const hay = facilityLabel(r.entity).toLowerCase(); return words.every((w) => hay.includes(w)); })
    : rows;
  const missing = listed ? Object.keys(listed).filter((code) => !rows.some((r) => r.entity === code)).sort() : [];

  const change = (fn) => edit((v) => ({ ...v, entityMatrix: fn(v.entityMatrix || []) }));
  const patch = (code, fields) => change((list) => list.map((r) => (r.entity === code ? { ...r, ...fields } : r)));
  const addAll = (codes) => change((list) => [...list, ...codes.map((entity) => ({ entity, performs: 'YES', notes: '' }))]);

  const setMany = (key) => {
    const old = new Map(shown.filter((r) => r.performs !== key).map((r) => [r.entity, r.performs]));
    if (!old.size) return;
    change((list) => list.map((r) => (old.has(r.entity) ? { ...r, performs: key } : r)));
    // Undo leaves alone any facility answered again since.
    offerUndo(`Set ${plural(old.size, 'facility', 'facilities')} to ${answerWord(key)}.`, () => change((list) =>
      list.map((r) => (old.has(r.entity) && r.performs === key ? { ...r, performs: old.get(r.entity) } : r))));
  };
  const remove = (code) => {
    const at = rows.findIndex((r) => r.entity === code);
    const gone = rows[at];
    change((list) => list.filter((r) => r.entity !== code));
    offerUndo(`Removed ${facilityLabel(code)} from this card.`, () => change((list) =>
      (list.some((r) => r.entity === code) ? list : [...list.slice(0, at), gone, ...list.slice(at)])));
  };
  const target = words.length ? `the ${shown.length} shown` : 'all';

  return (
    <div className="ed-facilities">
      {assumed && <AssumedFacilities />}
      <p className="ed-count" role="status">
        {countAnswers(rows)}{words.length > 0 && <span> (showing {shown.length} of {rows.length})</span>}
      </p>
      <div className="ed-facility-bar">
        <div className="ui-field">
          <label className="ui-label" htmlFor={findId}>Find a facility</label>
          <input id={findId} type="search" className="ui-input" placeholder="Name or code" value={find} onChange={(e) => setFind(e.target.value)} />
        </div>
        <div className="ed-actions" role="group" aria-label="Change several facilities at once">
          {['YES', 'NO'].map((key) => (
            <button key={key} type="button" className="ui-btn" disabled={!shown.length || shown.every((r) => r.performs === key)} onClick={() => setMany(key)}>
              Set {target} to {answerWord(key)}
            </button>
          ))}
        </div>
      </div>

      {words.length > 0 && !shown.length && <p className="ed-empty">No facility on this card matches &ldquo;{find}&rdquo;.</p>}
      <ul className="ed-facility-list" style={{ '--ed-half': Math.ceil(shown.length / 2) }}>
        {shown.map((r) => (
          <FacilityRow
            key={r.entity}
            row={r}
            was={before?.get(r.entity)}
            isNew={!!before && !before.has(r.entity)}
            removable={!isListed(r.entity)}
            unlisted={!!listed && !isListed(r.entity)}
            onAnswer={(performs) => patch(r.entity, { performs })}
            onNote={(notes) => patch(r.entity, { notes })}
            onRemove={() => remove(r.entity)}
          />
        ))}
      </ul>
      <p className="ui-hint">To put a link in a note, type the words in square brackets and the address right after in round ones: [Prep sheet](https://…)</p>

      {missing.length > 0 && (
        <div className="ui-banner">
          <span>
            Not on this card yet: {missing.map(facilityLabel).join(', ')}. Saving adds {missing.length === 1 ? 'it' : 'them'} as Offered.
          </span>
          <button type="button" className="ui-btn" onClick={() => addAll(missing)}>Add now to choose</button>
        </div>
      )}
      <AddFacility rows={rows} isListed={(code) => !listed || isListed(code)} onAdd={(code) => addAll([code])} />
    </div>
  );
};
