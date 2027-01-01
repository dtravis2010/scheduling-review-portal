// UploadStep.jsx — step 4: the hand-off to the flow, on screen until it's closed.
import { useState } from 'react';
import { stepsAsText, uploadSteps, willChange, willNotChange } from './uploadSteps';

export default function UploadStep({ rowCount, fileName, downloaded, onBackToDownload }) {
  const [copied, setCopied] = useState('');
  const text = stepsAsText({ fileName, rowCount });
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied('yes');
    } catch {
      setCopied('no');
    }
  };
  return (
    <>
      {!downloaded && (
        <div className="ui-banner ui-banner--attention">
          <span>You have not downloaded this file yet.</span>
          <button type="button" className="ui-btn" onClick={onBackToDownload}>Go to the download</button>
        </div>
      )}
      <ol className="bew-steps-text">
        {uploadSteps(fileName).map((s) => <li key={s}>{s}</li>)}
      </ol>
      <div className="bew-copy">
        <button type="button" className="ui-btn" onClick={copy}>Copy these steps</button>
        <span role="status">{copied === 'yes' && <span className="ui-chip ui-chip--ok">Copied</span>}</span>
      </div>
      {copied === 'no' && (
        <label className="ui-field">
          <span className="ui-error-text" role="alert">The steps could not be copied. Select the text below and copy it.</span>
          <textarea className="ui-textarea" readOnly rows={8} value={text} onFocus={(e) => e.target.select()} />
        </label>
      )}
      <div className="bew-changes">
        <section>
          <h4 className="bew-subtitle">What will change</h4>
          <ul>{willChange(rowCount).map((s) => <li key={s}>{s}</li>)}</ul>
        </section>
        <section>
          <h4 className="bew-subtitle">What will not change</h4>
          <ul>{willNotChange().map((s) => <li key={s}>{s}</li>)}</ul>
        </section>
      </div>
    </>
  );
}
