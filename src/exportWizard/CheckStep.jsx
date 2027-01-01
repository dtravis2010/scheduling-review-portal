// CheckStep.jsx — step 2: what the site has, what will be sent to the list, and what is held back.
import { useMemo } from 'react';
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

const FIELD_WORD = {
  Aliases: 'names', MatchKey: 'names', SchedulingInstructions: 'scheduling text', ClinicalReviewNotes: 'clinical review text',
  OfferedAt: 'which facilities offer it', EntityExceptions: 'facility notes', Contrast: 'contrast', Title: 'exam name',
  RecordType: 'kind of row', Modality: 'modality', Status: 'status', 'new row': 'new exam with a name the list already uses',
};
const fieldWord = (f) => FIELD_WORD[f] || f;

const MergeSummary = ({ merged }) => {
  const { counts } = merged;
  const held = Object.entries(counts.heldByField).sort((a, b) => b[1] - a[1]);
  return (
    <section>
      <h4 className="bew-subtitle">Compared with the bot’s list</h4>
      <ul className="bew-summary">
        <li className="bew-stat">
          <p className="bew-stat-head"><strong className="bew-count">{counts.send}</strong> {counts.send === 1 ? 'row gets' : 'rows get'} an update</p>
          <p className="bew-muted">Only what the cards add: new names, and card text that keeps every line the list has. This is the file to upload.</p>
        </li>
        <li className="bew-stat">
          <p className="bew-stat-head"><strong className="bew-count">{counts.unchanged}</strong> {counts.unchanged === 1 ? 'row already matches' : 'rows already match'}</p>
          <p className="bew-muted">Nothing to send for these.</p>
        </li>
        <li className="bew-stat">
          <p className="bew-stat-head"><strong className="bew-count">{merged.held.length}</strong> {merged.held.length === 1 ? 'thing' : 'things'} held back, on {plural(counts.rowsWithHeldItems, 'row')}</p>
          <p className="bew-muted">The cards and the list disagree, so the list stays as it is. They go in a separate file for the site owner to decide.</p>
          {held.length > 0 && (
            <Disclosure label="Show what kind" openLabel="Hide">
              <ul>{held.map(([f, n]) => <li key={f}>{fieldWord(f)}: {n}</li>)}</ul>
            </Disclosure>
          )}
        </li>
        <li className="bew-stat">
          <p className="bew-stat-head"><strong className="bew-count">{counts.newRows}</strong> {counts.newRows === 1 ? 'exam' : 'exams'} the list does not have yet</p>
          <p className="bew-muted">Not in the upload file. They go in their own file for the site owner.</p>
        </li>
      </ul>
    </section>
  );
};

export default function CheckStep({ data, merged, onOpenCard }) {
  const { built, cards, summary, findings } = data;
  const rowsInFile = useMemo(() => {
    const keys = new Set(merged.payload.map((p) => p.k));
    return built.rows.filter((r) => keys.has(r.RowKey));
  }, [built, merged]);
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
      <MergeSummary merged={merged} />
      <section>
        <h4 className="ui-visually-hidden">Rows that get an update</h4>
        <Disclosure label={`See the rows that get an update (${rowsInFile.length})`} openLabel="Hide the rows" className="bew-every-row">
          <RowsTable rows={rowsInFile} cards={cards} onOpenCard={onOpenCard} />
        </Disclosure>
      </section>
    </>
  );
}
