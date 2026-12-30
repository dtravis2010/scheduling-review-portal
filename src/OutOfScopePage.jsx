// OutOfScopePage — the exams central scheduling does not schedule for any
// facility. Saved in `oosProcedures`, one record per exam: { name, modalityId }.
//
// "Export for bot" sends each exam as its own row; the download on this page
// folds them all into one card for the SharePoint reference site
// (src/pages/oosDownload.js).

import { useState } from 'react';
import { toast } from './ui/feedback';
import OfflineNote from './pages/OfflineNote';
import OosAdd from './pages/OosAdd';
import OosList from './pages/OosList';
import { downloadOosCard } from './pages/oosDownload';
import './ui/tokens.css';
import './pages/pages.css';

// status: 'loading' until the saved list has arrived, 'error' if it could not
// be read. Adding is off until then: an exam that is already on the list would
// look new.
export default function OutOfScopePage({ oosProcedures, status = 'ready' }) {
  const [find, setFind] = useState('');
  // The file just made, and the list it was made from: once the list changes
  // the message is no longer true of it.
  const [downloaded, setDownloaded] = useState(null);
  const listKey = JSON.stringify(oosProcedures || {});
  if (downloaded && downloaded.listKey !== listKey) setDownloaded(null);
  const total = Object.keys(oosProcedures || {}).length;
  const loading = status === 'loading' || (status === 'ready' && !oosProcedures);

  const download = () => {
    try {
      setDownloaded({ file: downloadOosCard(oosProcedures), listKey });
    } catch (e) {
      console.error('Out of scope download failed:', e);
      toast('The file could not be made. Reload the page and try again.', { tone: 'problem' });
    }
  };

  return (
    <div className="pages-page">
      <header className="pages-intro">
        <h2 className="pages-h2">Out of scope list</h2>
        <p>Exams that central scheduling does not schedule for any facility. Callers asking for one are transferred to the facility’s schedulers.</p>
      </header>
      <OfflineNote />
      {status === 'error' && (
        <div role="alert" className="ui-banner ui-banner--problem">
          <div>The list could not be loaded, so it can’t be changed right now. Check your connection and reload the page.</div>
        </div>
      )}
      {loading && <p role="status" className="ui-panel">Loading the list…</p>}
      {!loading && status !== 'error' && (
        <>
          <OosAdd oosProcedures={oosProcedures} onShow={setFind} />
          <OosList oosProcedures={oosProcedures} find={find} onFind={setFind} />
          <section className="ui-panel pages-stack" aria-labelledby="oos-download-head">
            <h3 id="oos-download-head" className="pages-h3">Update SharePoint</h3>
            <p>After you change this list, download the card and upload it to SharePoint so the out of scope page there matches.</p>
            <div>
              <button type="button" className="ui-btn" onClick={download} disabled={total === 0}>Download the out of scope card</button>
            </div>
            <p role="status" className="pages-live">{downloaded && `Downloaded ${downloaded.file}.`}</p>
          </section>
        </>
      )}
    </div>
  );
}
