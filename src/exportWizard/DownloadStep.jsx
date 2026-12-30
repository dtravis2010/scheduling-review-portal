// DownloadStep.jsx — step 2: one button that says exactly what it downloads.
import { CHANGED } from './exportFile';
import { plural } from './words';

export default function DownloadStep({ rowCount, fileName, choice, done, failed, onDownload }) {
  return (
    <div className="bew-download">
      <p>
        {choice === CHANGED ? 'Only what changed: ' : 'Everything: '}
        <strong>{plural(rowCount, 'row')}</strong> in one file.
      </p>
      <p className="bew-file">File name: <strong>{fileName}</strong></p>
      <button type="button" className={`ui-btn bew-big ${done ? '' : 'ui-btn--primary'}`} onClick={onDownload}>
        {done ? 'Download again' : `Download ${plural(rowCount, 'row')}`}
      </button>
      <div role="status">
        {done && (
          <p className="ui-banner ui-banner--ok">
            <span><strong>Downloaded {fileName}</strong><br />Look for it where your browser saves files. The bot’s list has not changed yet: the file still has to be uploaded.</span>
          </p>
        )}
      </div>
      {failed && <p role="alert" className="ui-banner ui-banner--problem">The file could not be downloaded. Try again, or reload the page.</p>}
    </div>
  );
}
