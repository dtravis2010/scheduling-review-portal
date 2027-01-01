// ListStep.jsx — step 1: a fresh copy of the bot's list, so the file only adds to it.
import { useId, useState } from 'react';
import { parseListFile } from './listFile';
import { LIST_NAME } from './uploadSteps';
import { plural } from './words';

const readListFile = (file) => new Promise((resolve) => {
  const reader = new FileReader();
  reader.onload = () => resolve(parseListFile(String(reader.result || ''), file.name));
  reader.onerror = () => resolve({ items: [], missing: [], error: 'The file could not be opened.' });
  reader.readAsText(file);
});

export default function ListStep({ list, onList }) {
  const inputId = useId();
  const [reading, setReading] = useState(false);
  const onPick = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setReading(true);
    const parsed = await readListFile(file);
    setReading(false);
    onList({ ...parsed, fileName: file.name });
  };
  const ok = list && !list.error && !list.missing.length;
  return (
    <>
      <p>
        The bot’s list has names and wording that the cards don’t. So that nothing in it is lost, the site
        compares the cards with a copy of the list you take just now, and only sends what adds to it.
      </p>
      <ol className="bew-steps-text">
        <li>In SharePoint, open the list “{LIST_NAME}”.</li>
        <li>Choose <strong>Export</strong>, then <strong>Export to CSV</strong>. Use a copy taken now, not an older one.</li>
        <li>Choose that file here.</li>
      </ol>
      <label className="ui-field" htmlFor={inputId}>
        <span className="bew-subtitle">Copy of the bot’s list (CSV)</span>
        <input id={inputId} type="file" accept=".csv,.json,text/csv,application/json" onChange={onPick} />
      </label>
      <div role="status" aria-live="polite">
        {reading && <p>Reading the file…</p>}
        {!reading && ok && (
          <p className="ui-banner ui-banner--ok">
            <span><strong>Read {list.fileName}</strong>: {plural(list.items.length, 'row')}, {plural(list.items.filter((i) => i.RecordType === 'Exam').length, 'exam')}.</span>
          </p>
        )}
      </div>
      {!reading && list?.error && <p role="alert" className="ui-banner ui-banner--problem">{list.error} Choose the file exported from “{LIST_NAME}”.</p>}
      {!reading && list && !list.error && list.missing.length > 0 && (
        <div role="alert" className="ui-banner ui-banner--problem">
          <div>
            <p><strong>The file is missing columns the check needs:</strong> {list.missing.join(', ')}.</p>
            <p>SharePoint exports the columns the current view shows. Ask the site owner for a view with every column, then export again.</p>
          </div>
        </div>
      )}
    </>
  );
}
