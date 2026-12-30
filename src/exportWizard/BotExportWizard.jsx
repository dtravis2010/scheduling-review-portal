// src/exportWizard/BotExportWizard.jsx — the guided "Export for bot" panel.
//
// Props (fixed; the Edit / Review page passes exactly these):
//   open              boolean: show the panel
//   onClose           () => void
//   dbProcedures      array of card documents (Firestore `procedures`)
//   oosProcedures     map of out-of-scope documents (Firestore `oosProcedures`)
//   botPublishState   map of { publishedHash } by bot row key (Firestore `botPublishState`)
//   ready             boolean: false while the cards are still loading
//
// Nothing is built while the panel is closed; each opening starts at step 1.
import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { downloadJson } from '../botExport';
import CheckStep from './CheckStep';
import DownloadStep from './DownloadStep';
import { CHANGED, EVERYTHING, exportFileName } from './exportFile';
import UploadStep from './UploadStep';
import { useBotRows } from './useBotRows';
import WizardDialog from './WizardDialog';
import { plural } from './words';
import '../ui/tokens.css';
import './wizard.css';

const STEPS = [
  { short: 'Check', title: 'Check what will be sent' },
  { short: 'Download', title: 'Download the file' },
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
  const [choice, setChoice] = useState(EVERYTHING);
  const [download, setDownload] = useState({ choice: '', failed: false });
  const boxRef = useRef(null);
  const bodyRef = useRef(null);
  const headingRef = useRef(null);

  const isReady = data.status === 'ready';
  const payload = !isReady ? [] : choice === CHANGED ? data.changed.payload : data.built.payload;
  const fileName = isReady ? exportFileName(choice, data.built.stats.exportDate) : '';
  const downloaded = download.choice === choice;

  const goTo = (next) => {
    flushSync(() => setStep(next));
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
    headingRef.current?.focus();
  };
  // The button that was pressed goes away, so the keyboard stays with the panel.
  const startOver = () => {
    setStep(0);
    setChoice(EVERYTHING);
    setDownload({ choice: '', failed: false });
    data.rebuild();
    boxRef.current?.focus();
  };
  const onDownload = () => {
    try {
      downloadJson(payload, fileName);
      setDownload({ choice, failed: false });
    } catch (err) {
      console.error('Export for bot: download failed:', err);
      setDownload({ choice: '', failed: true });
    }
  };

  return (
    <WizardDialog title="Export for bot" onClose={onClose} boxRef={boxRef}>
      <nav aria-label="Steps">
        <ol className="bew-steps">
          {STEPS.map((s, i) => (
            <li key={s.short}>
              <button type="button" className="bew-step" aria-current={i === step ? 'step' : undefined} disabled={!isReady} onClick={() => goTo(i)}>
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
            <h3 ref={headingRef} tabIndex={-1} className="bew-step-title">Step {step + 1} of 3: {STEPS[step].title}</h3>
            {step === 0 && <CheckStep data={data} choice={choice} onChoose={setChoice} payload={payload} onOpenCard={onClose} />}
            {step === 1 && <DownloadStep rowCount={payload.length} fileName={fileName} choice={choice} done={downloaded} failed={download.failed} onDownload={onDownload} />}
            {step === 2 && <UploadStep rowCount={payload.length} fileName={fileName} downloaded={downloaded} onBackToDownload={() => goTo(1)} />}
          </>
        )}
      </div>
      {isReady && (
        <footer className="bew-footer">
          <span className="bew-muted">This file: {plural(payload.length, 'row')}</span>
          {step > 0 && <button type="button" className="ui-btn" onClick={() => goTo(step - 1)}>Back</button>}
          {step === 0 && <button type="button" className="ui-btn ui-btn--primary" onClick={() => goTo(1)}>Next: download the file</button>}
          {step === 1 && <button type="button" className={`ui-btn ${downloaded ? 'ui-btn--primary' : ''}`} onClick={() => goTo(2)}>Next: upload it</button>}
          {step === 2 && <button type="button" className="ui-btn ui-btn--primary" onClick={onClose}>Done</button>}
        </footer>
      )}
    </WizardDialog>
  );
};

export default function BotExportWizard({ open, ...rest }) {
  return open ? <Panel {...rest} /> : null;
}
