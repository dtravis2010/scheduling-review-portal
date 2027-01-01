// src/exportWizard/BotExportWizard.jsx — the guided "Export for bot" panel.
//
// Props (fixed; the Edit / Review page passes exactly these):
//   open              boolean: show the panel
//   onClose           () => void
//   dbProcedures      array of card documents (Firestore `procedures`)
//   oosProcedures     map of out-of-scope documents (Firestore `oosProcedures`)
//   botPublishState   unused here now; kept so the Edit / Review page needs no change
//   ready             boolean: false while the cards are still loading
//
// Nothing is built while the panel is closed; each opening starts at step 1.
// The files are worked out in the browser: the cards are compared with a copy
// of the bot's list the supervisor exports just now (mergeWithList), so the
// upload only adds to the list and never overwrites its names or wording.
import { useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { mergeWithList } from '../publish/botListMerge';
import CheckStep from './CheckStep';
import DownloadStep from './DownloadStep';
import { downloadText, exportFiles } from './exportFile';
import ListStep from './ListStep';
import UploadStep from './UploadStep';
import { useBotRows } from './useBotRows';
import WizardDialog from './WizardDialog';
import { plural } from './words';
import '../ui/tokens.css';
import './wizard.css';

const STEPS = [
  { short: 'List', title: 'Choose a copy of the bot’s list' },
  { short: 'Check', title: 'Check what will be sent' },
  { short: 'Download', title: 'Download the files' },
  { short: 'Upload', title: 'Upload it to the flow' },
];

const NotReady = ({ data, onRetry }) => {
  if (data.status === 'error') {
    return (
      <div role="alert" className="ui-banner ui-banner--problem bew-message">
        <div>
          <p><strong>The file could not be put together.</strong> Nothing was downloaded or changed.</p>
          <p>What went wrong: {data.message}</p>
          <button type="button" className="ui-btn" onClick={onRetry}>Try again</button>
        </div>
      </div>
    );
  }
  if (data.status === 'empty') {
    return (
      <div role="status" className="ui-banner bew-message">
        <div>
          <p><strong>There are no cards to send.</strong> The site has no exam cards right now, so there is no file to make.</p>
          <button type="button" className="ui-btn" onClick={onRetry}>Check again</button>
        </div>
      </div>
    );
  }
  return (
    <p role="status" className="bew-loading">
      <span className="bew-spinner" aria-hidden="true" />
      {data.status === 'waiting' ? 'Waiting for the cards to load…' : 'Reading every card. This can take a few seconds…'}
    </p>
  );
};

const Panel = ({ onClose, ...inputs }) => {
  const data = useBotRows(inputs);
  const [step, setStep] = useState(0);
  const [list, setList] = useState(null);
  const [download, setDownload] = useState({ done: {}, failed: false });
  const boxRef = useRef(null);
  const bodyRef = useRef(null);
  const headingRef = useRef(null);

  const isReady = data.status === 'ready';
  const listOk = !!list && !list.error && !list.missing.length;
  const exportDate = isReady ? data.built.stats.exportDate : '';
  const merged = useMemo(
    () => (isReady && listOk ? mergeWithList({ rows: data.built.rows, listItems: list.items, exportDate }) : null),
    [isReady, listOk, data.built, list, exportDate],
  );
  const files = useMemo(() => (merged ? exportFiles(merged, exportDate) : null), [merged, exportDate]);
  const downloaded = !!download.done.upload;
  const canOpen = (i) => isReady && (i === 0 || !!merged);

  const goTo = (next) => {
    flushSync(() => setStep(next));
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
    headingRef.current?.focus();
  };
  // The button that was pressed goes away, so the keyboard stays with the panel.
  const startOver = () => {
    setStep(0);
    setDownload({ done: {}, failed: false });
    data.rebuild();
    boxRef.current?.focus();
  };
  const onList = (next) => {
    setList(next);
    setDownload({ done: {}, failed: false });
  };
  const onDownload = (id) => {
    try {
      const [name, text, type] = files[id];
      downloadText(text, name, type);
      setDownload((d) => ({ done: { ...d.done, [id]: true }, failed: false }));
    } catch (err) {
      console.error('Export for bot: download failed:', err);
      setDownload((d) => ({ ...d, failed: true }));
    }
  };

  return (
    <WizardDialog title="Export for bot" onClose={onClose} boxRef={boxRef}>
      <nav aria-label="Steps">
        <ol className="bew-steps">
          {STEPS.map((s, i) => (
            <li key={s.short}>
              <button type="button" className="bew-step" aria-current={i === step ? 'step' : undefined} disabled={!canOpen(i)} onClick={() => goTo(i)}>
                <span className="bew-step-number">{i + 1}</span>
                <span className="bew-step-long">{s.title}</span>
                <span className="bew-step-short" aria-hidden="true">{s.short}</span>
              </button>
            </li>
          ))}
        </ol>
      </nav>
      <div className="bew-body" ref={bodyRef}>
        {!isReady ? <NotReady data={data} onRetry={startOver} /> : (
          <>
            {data.outdated && (
              <div role="status" className="ui-banner ui-banner--attention">
                <span>Something was saved on the site after this was checked. This file does not include it.</span>
                <button type="button" className="ui-btn" onClick={startOver}>Check again</button>
              </div>
            )}
            <h3 ref={headingRef} tabIndex={-1} className="bew-step-title">Step {step + 1} of {STEPS.length}: {STEPS[step].title}</h3>
            {step === 0 && <ListStep list={list} onList={onList} />}
            {step === 1 && merged && <CheckStep data={data} merged={merged} onOpenCard={onClose} />}
            {step === 2 && merged && <DownloadStep merged={merged} files={files} done={download.done} failed={download.failed} onDownload={onDownload} />}
            {step === 3 && merged && <UploadStep rowCount={merged.payload.length} fileName={files.upload[0]} downloaded={downloaded} onBackToDownload={() => goTo(2)} />}
          </>
        )}
      </div>
      {isReady && (
        <footer className="bew-footer">
          {merged && <span className="bew-muted">Upload file: {plural(merged.payload.length, 'row')}</span>}
          {step > 0 && <button type="button" className="ui-btn" onClick={() => goTo(step - 1)}>Back</button>}
          {step === 0 && <button type="button" className="ui-btn ui-btn--primary" disabled={!merged} onClick={() => goTo(1)}>Next: check what will be sent</button>}
          {step === 1 && <button type="button" className="ui-btn ui-btn--primary" onClick={() => goTo(2)}>Next: download the files</button>}
          {step === 2 && <button type="button" className={`ui-btn ${downloaded ? 'ui-btn--primary' : ''}`} onClick={() => goTo(3)}>Next: upload it</button>}
          {step === 3 && <button type="button" className="ui-btn ui-btn--primary" onClick={onClose}>Done</button>}
        </footer>
      )}
    </WizardDialog>
  );
};

export default function BotExportWizard({ open, ...rest }) {
  return open ? <Panel {...rest} /> : null;
}
