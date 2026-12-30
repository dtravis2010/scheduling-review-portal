// CheckStep.jsx — step 1: what will be sent, what to look at first, how much to send.
import { useMemo } from 'react';
import { CHANGED, EVERYTHING } from './exportFile';
import { Disclosure, ExamList } from './parts';
import RowsTable from './RowsTable';
import { plural } from './words';

const TONE_WORD = { problem: 'Left out', attention: 'Check', info: 'Good to know' };

const Summary = ({ lines, onOpenCard }) => (
  <ul className="bew-summary">
    {lines.map((line) => (
      <li key={line.id} className="bew-stat">
        <p className="bew-stat-head"><strong className="bew-count">{line.count}</strong> {line.label}</p>
        <p className="bew-muted">{line.meaning}</p>
        {line.count > 0 && (
          <Disclosure
            label={<>Show names<span className="ui-visually-hidden">: {line.label}</span></>}
            openLabel={<>Hide names<span className="ui-visually-hidden">: {line.label}</span></>}
          >
            <div className="bew-scroll" tabIndex={0} role="group" aria-label={`${line.label}: names`}>
              <ExamList items={line.items} onOpenCard={onOpenCard} label={line.label} />
            </div>
          </Disclosure>
        )}
      </li>
    ))}
  </ul>
);

const Findings = ({ findings, onOpenCard }) => (
  findings.length === 0 ? (
    <p className="ui-banner ui-banner--ok">Nothing to flag. Every card was read, and every exam is offered somewhere.</p>
  ) : (
    <ul className="bew-findings">
      {findings.map((f) => (
        <li key={f.id} className="bew-finding">
          <h5 className="bew-finding-title">
            <span className={`ui-chip ui-chip--${f.tone}`}>{TONE_WORD[f.tone]}</span> {f.title}
          </h5>
          <p className="bew-muted">{f.meaning}</p>
          {f.items.length > 0 && <ExamList items={f.items} onOpenCard={onOpenCard} label={f.title} short />}
        </li>
      ))}
    </ul>
  )
);

const changedText = (changed, recordExists) => {
  if (changed.status === 'checking') {
    return { count: '', hint: changed.total ? `Comparing rows: ${changed.done} of ${changed.total}.` : 'Comparing rows.' };
  }
  if (changed.status === 'error') return { count: '', hint: 'The site could not work out which rows changed. You can still send everything.' };
  const count = ` (${plural(changed.payload.length, 'row')})`;
  if (!recordExists) {
    return { count, hint: 'The site has no record of the bot’s list yet, so every row counts as changed. Right now this is the same as Everything.' };
  }
  if (!changed.payload.length) return { count, hint: 'Nothing has changed, so there is nothing to send.' };
  return { count, hint: `Rows that differ from the site’s record of the bot’s list. ${plural(changed.unchanged, 'unchanged row')} left out.` };
};

const Choice = ({ choice, onChoose, total, changed, recordExists }) => {
  const { count, hint } = changedText(changed, recordExists);
  const canSendChanged = changed.status === 'ready' && changed.payload.length > 0;
  return (
    <fieldset className="bew-choice">
      <legend className="bew-subtitle">Choose what to send</legend>
      <div className="bew-option">
        <input type="radio" id="bew-everything" name="bew-choice" checked={choice === EVERYTHING} onChange={() => onChoose(EVERYTHING)} aria-describedby="bew-everything-hint" />
        <label htmlFor="bew-everything">Everything ({plural(total, 'row')})</label>
        <p id="bew-everything-hint" className="bew-muted">Every exam and out of scope entry on the site, as it is now.</p>
      </div>
      <div className="bew-option">
        <input type="radio" id="bew-changed" name="bew-choice" checked={choice === CHANGED} disabled={!canSendChanged} onChange={() => onChoose(CHANGED)} aria-describedby="bew-changed-hint" />
        <label htmlFor="bew-changed">Only what changed since the bot’s list was last checked{count}</label>
        <p id="bew-changed-hint" className="bew-muted" aria-live="polite">{hint}</p>
      </div>
    </fieldset>
  );
};

export default function CheckStep({ data, choice, onChoose, payload, onOpenCard }) {
  const { built, cards, summary, findings, changed, recordExists } = data;
  const rowsInFile = useMemo(() => {
    const keys = new Set(payload.map((p) => p.k));
    return built.rows.filter((r) => keys.has(r.RowKey));
  }, [built, payload]);
  return (
    <>
      <section>
        <h4 className="bew-subtitle">What the site has now</h4>
        <Summary lines={summary} onOpenCard={onOpenCard} />
      </section>
      <section>
        <h4 className="bew-subtitle">Things to look at before you send{findings.length > 0 && ` (${findings.length})`}</h4>
        <Findings findings={findings} onOpenCard={onOpenCard} />
      </section>
      <Choice choice={choice} onChoose={onChoose} total={built.payload.length} changed={changed} recordExists={recordExists} />
      <section>
        <h4 className="ui-visually-hidden">Rows in the file</h4>
        <Disclosure label={`See every row (${rowsInFile.length})`} openLabel="Hide the rows" className="bew-every-row">
          <RowsTable rows={rowsInFile} cards={cards} onOpenCard={onOpenCard} />
        </Disclosure>
      </section>
    </>
  );
}
