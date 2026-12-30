import { memo, useMemo, useState } from 'react';
import { restoreAudit } from '../audit';
import { confirmDialog, toast } from '../ui/feedback';
import FieldChange from './FieldChange';
import { ACTIONS, areaLabel, bulkLines, canRestore, canUndelete, changedFields, didChange, restoreQuestion, subjectOf, summarize, timeText } from './historyText';
import { plainError } from './plainError';

const Details = ({ record }) => {
  const { fields, hidden } = useMemo(() => changedFields(record), [record]);
  if (record.action === 'bulk') {
    return (
      <dl className="history-bulk">
        {bulkLines(record).map((l) => <div key={l.label}><dt>{l.label}</dt><dd>{l.text}</dd></div>)}
      </dl>
    );
  }
  if (!didChange(record)) return <p>What was saved is the same as before, so there is nothing to put back.</p>;
  if (fields.length === 0) return <p>{hidden ? 'Nothing people read on the card changed.' : 'No further detail was recorded.'}</p>;
  return fields.map((k) => <FieldChange key={k} field={k} record={record} />);
};

// getRecords: the loaded records, read only when the question is asked, so a
// new change does not redraw every entry.
const HistoryEntry = ({ record, open, onToggle, getRecords }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { name, card } = subjectOf(record);
  const line = useMemo(() => summarize(record), [record]);
  const action = ACTIONS[record.action] || ACTIONS.update;
  const panelId = `hist-${String(record.id).replace(/[^A-Za-z0-9_-]/g, '_')}`;

  const restore = async () => {
    if (!(await confirmDialog(restoreQuestion(record, getRecords())))) return;
    setBusy(true);
    setError('');
    try {
      await restoreAudit(record);
      toast(canUndelete(record) ? `${name} is back.` : `Put back the earlier version of ${name}.`, { tone: 'ok' });
    } catch (e) {
      console.error('Restore failed:', e);
      setError(`Nothing was put back. ${plainError(e)}`);
    }
    setBusy(false);
  };

  return (
    <li className="history-entry">
      <button type="button" className="history-row-head" aria-expanded={open} aria-controls={open ? panelId : undefined} onClick={() => onToggle(record.id)}>
        <span className="history-main">
          <span className="pages-row-name">{name}</span>
          <span className="history-line">{line}</span>
          <span className="ui-hint">{[timeText(record), card || areaLabel(record.coll)].join(' · ')}</span>
        </span>
        <span className={`ui-chip ${action.chip}`}>{action.label}</span>
        <span aria-hidden="true" className="history-arrow">{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <div id={panelId} className="history-detail">
          <Details record={record} />
          {canRestore(record) && (
            <button type="button" className="ui-btn" onClick={restore} disabled={busy}>
              {busy ? 'Putting it back…' : canUndelete(record) ? `Bring back ${name}` : 'Put back the earlier version'}
            </button>
          )}
          {error && <p role="alert" className="ui-error-text">{error}</p>}
        </div>
      )}
    </li>
  );
};

export default memo(HistoryEntry);
