import { facilityLabel } from '../lookup/liveExams';

const LinkField = ({ id, code, label, value, problem, disabled, onChange }) => (
  <div className="ui-field pages-grow">
    <label className="ui-label" htmlFor={id}><span className="ui-visually-hidden">{facilityLabel(code)} </span>{label}</label>
    <div className="facility-link">
      <input
        id={id}
        type="url"
        inputMode="url"
        className="ui-input"
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={problem ? true : undefined}
        aria-describedby={problem ? `${id}-err` : undefined}
      />
      {value.trim() && !problem && (
        <a className="ui-btn ui-btn--quiet" href={value.trim()} target="_blank" rel="noopener noreferrer" aria-label={`Open the ${facilityLabel(code)} ${label.toLowerCase()} in a new tab`}>Open</a>
      )}
    </div>
    {problem && <span id={`${id}-err`} role="alert" className="ui-error-text">{problem}</span>}
    {!problem && !value.trim() && <span className="ui-hint">No link</span>}
  </div>
);

export default function FacilityRow({ code, idBase, links, problems, dirty, saving, saved, error, locked, canRemove, onChange, onSave, onReset, onRemove }) {
  const name = facilityLabel(code);
  return (
    <li className={`pages-row facility-row${dirty ? ' facility-row--unsaved' : ''}`}>
      <div className="facility-head">
        <h4 className="pages-row-name">{name}</h4>
        <span role="status">
          {saved && !dirty && <span className="ui-chip ui-chip--ok"><span aria-hidden="true">✓</span> Saved</span>}
          {dirty && <span className="ui-chip ui-chip--attention">Unsaved</span>}
        </span>
      </div>
      <div className="facility-fields">
        <LinkField id={`${idBase}-sch`} code={code} label="Scheduling page" value={links.sch} problem={problems?.sch} disabled={locked} onChange={(v) => onChange('sch', v)} />
        <LinkField id={`${idBase}-cr`} code={code} label="Clinical review page" value={links.cr} problem={problems?.cr} disabled={locked} onChange={(v) => onChange('cr', v)} />
      </div>
      <div className="facility-actions">
        <button type="button" className={`ui-btn${dirty ? ' ui-btn--primary' : ''}`} aria-label={`Save ${name}`} disabled={!dirty || saving || !!problems || locked} onClick={onSave}>
          {saving ? 'Saving…' : 'Save'}
        </button>
        {dirty && !saving && <button type="button" className="ui-btn" aria-label={`Undo changes to ${name}`} onClick={onReset}>Undo changes</button>}
        {canRemove && <button type="button" className="ui-btn ui-btn--danger" aria-label={`Remove ${name}`} disabled={saving || locked} onClick={onRemove}>Remove</button>}
      </div>
      {error && <p role="alert" className="ui-error-text pages-row-wide">{error}</p>}
    </li>
  );
}
