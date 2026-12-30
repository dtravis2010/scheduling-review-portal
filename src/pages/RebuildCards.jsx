// "Rebuild every card": check first, ask, show progress, then say what happened.
import { useEffect, useId, useRef, useState } from 'react';
import { confirmDialog, toast } from '../ui/feedback';
import { previewRebuild, runRebuild } from './rebuildRun';
import { plainError } from './plainError';

const cards = (n) => `${n} ${n === 1 ? 'card' : 'cards'}`;

// "CT HEAD_SCH" -> "CT HEAD, scheduling"
const cardName = (name) => name.replace(/_SCH$/, ', scheduling').replace(/_CR$/, ', clinical review');
const oldLayoutNote = (names) => {
  const some = names.slice(0, 5).map(cardName).join('; ');
  return `${cards(names.length)} in an old layout may lose some wording: ${some}${names.length > 5 ? `; and ${names.length - 5} more` : ''}. Check ${names.length === 1 ? 'it' : 'them'} in History afterwards.`;
};

const Summary = ({ result }) => {
  const { changed, same, outOfScope, olderForm, empty, failed, stopped, done, total } = result;
  return (
    <div className={`ui-banner ${failed.length ? 'ui-banner--problem' : 'ui-banner--ok'}`}>
      <div>
        <p><strong>{stopped ? `Stopped after ${done} of ${total} cards.` : failed.length ? 'Finished, with problems.' : 'Finished.'}</strong></p>
        <ul className="pages-bullets">
          <li>{cards(changed)} changed</li>
          {same > 0 && <li>{cards(same)} already up to date</li>}
          {outOfScope > 0 && <li>{cards(outOfScope)} marked out of scope, left alone</li>}
          {olderForm > 0 && <li>{cards(olderForm)} left alone because the text is saved in an older form</li>}
          {empty > 0 && <li>{cards(empty)} with no text, left alone</li>}
          {failed.length > 0 && <li>{cards(failed.length)} not rebuilt</li>}
        </ul>
        {failed.length > 0 && (
          <>
            <p>{stopped ? 'Several saves failed one after another, so the rest were not tried. ' : ''}Cards that were not rebuilt keep the text they had. You can run the rebuild again.</p>
            <details>
              <summary>Show the cards that were not rebuilt</summary>
              <ul className="pages-bullets">{failed.map((f, i) => <li key={i}>{cardName(f.name)}: {f.reason}</li>)}</ul>
            </details>
          </>
        )}
        {changed > 0 && <p>Changed cards need approving again before they can be sent to SharePoint. Each change is in History.</p>}
      </div>
    </div>
  );
};

export default function RebuildCards({ entityLinks, linksLoaded, unsavedCount, onRunningChange }) {
  const id = useId();
  const [phase, setPhase] = useState('idle'); // idle | checking | running
  const [progress, setProgress] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  // The list can change while the question is open; the rebuild uses the newest.
  const latest = useRef({ entityLinks, linksLoaded });
  useEffect(() => { latest.current = { entityLinks, linksLoaded }; }, [entityLinks, linksLoaded]);

  const start = async () => {
    if (!linksLoaded || phase !== 'idle') return;
    setResult(null);
    setError('');
    setPhase('checking');
    try {
      const preview = await previewRebuild(entityLinks);
      if (preview.changed === 0) {
        setResult(preview);
        setPhase('idle');
        return;
      }
      const ok = await confirmDialog({
        title: `Rebuild ${cards(preview.changed)}?`,
        body: 'This rewrites the scheduling and clinical review cards with the saved facility list and links. It can take a minute or more.',
        details: [
          `${cards(preview.changed)} will change. The other ${preview.total - preview.changed} stay as they are.`,
          'Each changed card loses its approval and must be approved again before it can be sent to SharePoint.',
          'A facility missing from a card is added as Offered. A facility no longer on this list is taken off, with its notes.',
          ...(preview.oldLayout.length ? [oldLayoutNote(preview.oldLayout)] : []),
          ...(unsavedCount ? [`Links you have not saved (${unsavedCount} ${unsavedCount === 1 ? 'facility' : 'facilities'}) are not used.`] : []),
        ],
        confirmLabel: `Rebuild ${cards(preview.changed)}`,
        tone: 'danger',
      });
      if (!ok) { setPhase('idle'); return; }
      if (!latest.current.linksLoaded) {
        setError('The facility list stopped loading, so nothing was rebuilt. Reload the page and try again.');
        setPhase('idle');
        return;
      }
      setPhase('running');
      onRunningChange?.(true);
      const final = await runRebuild(latest.current.entityLinks, setProgress);
      setResult(final);
      toast(
        final.failed.length ? `Rebuild finished with problems: ${cards(final.changed)} changed, ${final.failed.length} not rebuilt.` : `Rebuild finished: ${cards(final.changed)} changed.`,
        { tone: final.failed.length ? 'problem' : 'ok' },
      );
    } catch (e) {
      console.error('Rebuild failed:', e);
      setError(`The rebuild did not finish. ${plainError(e)}`);
    }
    onRunningChange?.(false);
    setProgress(null);
    setPhase('idle');
  };

  const percent = progress?.total ? Math.floor((progress.done / progress.total) * 10) * 10 : 0;

  return (
    <section className="ui-panel pages-stack" aria-labelledby={`${id}-head`}>
      <h3 id={`${id}-head`} className="pages-h3">Update all exam cards</h3>
      <p>An exam card picks up changes from this page when that exam is next saved. After you add or remove a facility or change a link, rebuild every card to update them all at once.</p>
      <div>
        <button type="button" className="ui-btn ui-btn--danger" onClick={start} disabled={phase !== 'idle' || !linksLoaded} aria-describedby={linksLoaded ? undefined : `${id}-blocked`}>
          Rebuild every card
        </button>
      </div>
      {!linksLoaded && (
        <p id={`${id}-blocked`} role="status" className="pages-note">
          Rebuild every card is off until the facility list has loaded. Without the list, the cards would lose their facility links. If this stays, reload the page.
        </p>
      )}
      {phase === 'checking' && <p role="status">Checking which cards need to change. Nothing is saved yet.</p>}
      {phase === 'running' && (
        <div className="pages-progress">
          <label htmlFor={`${id}-bar`}>{progress ? `${progress.done} of ${progress.total} cards checked, ${progress.changed} changed` : 'Starting…'}</label>
          <progress id={`${id}-bar`} max={progress?.total || 1} value={progress?.done || 0} />
          <span className="ui-hint">Keep this page open until it finishes.</span>
          <span role="status" className="ui-visually-hidden">{`Rebuilding cards, ${percent}% done`}</span>
        </div>
      )}
      {error && <div role="alert" className="ui-banner ui-banner--problem"><div>{error} Cards already changed are in History.</div></div>}
      <div role="status">{result && <Summary result={result} />}</div>
    </section>
  );
}
