// DownloadStep.jsx — step 3: the upload file first, then the files kept beside it.
import { plural } from './words';

const FileButton = ({ file, id, done, onDownload, primary, children }) => (
  <div className="bew-file-row">
    <button type="button" className={`ui-btn ${primary && !done[id] ? 'ui-btn--primary bew-big' : ''}`} onClick={() => onDownload(id)}>
      {done[id] ? `Download again: ${file[0]}` : `Download ${file[0]}`}
    </button>
    <p className="bew-muted">{children}</p>
  </div>
);

export default function DownloadStep({ merged, files, done, failed, onDownload }) {
  const { counts } = merged;
  return (
    <div className="bew-download">
      <p><strong>{plural(counts.send, 'row')}</strong> to update in the bot’s list.</p>
      {counts.send === 0 && <p className="ui-banner">The cards add nothing to the list right now, so the upload file is empty. There is nothing to upload.</p>}
      <FileButton file={files.upload} id="upload" done={done} onDownload={onDownload} primary>
        The file to upload to the flow.
      </FileButton>
      <FileButton file={files.undo} id="undo" done={done} onDownload={onDownload}>
        Keep this. Uploading it to the same flow puts those rows back as they were.
      </FileButton>
      {merged.held.length > 0 && (
        <FileButton file={files.held} id="held" done={done} onDownload={onDownload}>
          {plural(merged.held.length, 'thing')} held back (opens in Excel). Send it to the site owner.
        </FileButton>
      )}
      {counts.newRows > 0 && (
        <FileButton file={files.newRows} id="newRows" done={done} onDownload={onDownload}>
          {plural(counts.newRows, 'exam')} the list does not have. Send it to the site owner; do not upload it yourself.
        </FileButton>
      )}
      <div role="status">
        {done.upload && (
          <p className="ui-banner ui-banner--ok">
            <span><strong>Downloaded {files.upload[0]}</strong><br />Look for it where your browser saves files. The bot’s list has not changed yet: the file still has to be uploaded.</span>
          </p>
        )}
      </div>
      {failed && <p role="alert" className="ui-banner ui-banner--problem">The file could not be downloaded. Try again, or reload the page.</p>}
    </div>
  );
}
