// CardEditor.jsx — the open editor of one card: notices, the form, the live
// preview beside it (behind a button on narrow screens) and the action bar.
import { useEffect, useRef, useState } from 'react';
import EditorPanel from '../../EditorPanel';
import { approvalWho, cardKind, otherPage } from '../../reviewHelpers';
import { LINKS_NOT_READY_MSG } from '../shared';
import EditorActionBar from './EditorActionBar';
import LivePreview from './LivePreview';
import StoredCard from './StoredCard';
import { useWideScreen } from './useWideScreen';

// narrow: no room beside the form for the preview, whatever the window width.
const CardEditor = ({ editor, page, hasSibling, approval, entityLinks, entityLinksReady, tipSheetsBank, narrow = false }) => {
  const wideScreen = useWideScreen();
  const wide = wideScreen && !narrow;
  const [previewOpen, setPreviewOpen] = useState(false);
  const headingRef = useRef(null);
  const errorRef = useRef(null);

  useEffect(() => { headingRef.current?.focus(); }, []);
  // The Save buttons can be a long way below the message.
  useEffect(() => { if (editor.error) errorRef.current?.scrollIntoView?.({ block: 'center' }); }, [editor.error]);

  const onKeyDown = (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 's') {
      e.preventDefault(); // the browser's own "save page"
      if (!e.repeat) editor.save();
    }
  };

  const onlyPreview = !wide && previewOpen;
  return (
    <div className="xc-editor" onKeyDown={onKeyDown}>
      <h3 ref={headingRef} tabIndex={-1} className="xc-subheading">Editing the {cardKind(page)}</h3>
      {editor.error && <div ref={errorRef} role="alert" className="ui-banner ui-banner--problem xc-lines">{editor.error}</div>}
      {!entityLinksReady && <div role="alert" className="ui-banner ui-banner--problem">{LINKS_NOT_READY_MSG}</div>}
      {approval && (
        <p className="ui-banner ui-banner--attention">
          Approved to send by {approvalWho(approval)}. Saving any change ends this approval, so the card must be approved again.
        </p>
      )}
      {hasSibling && (
        <p className="ui-hint">
          {editor.siblingNoList
            ? `The ${cardKind(otherPage(page))} has no facility table, so facility answers you change here are not copied to it. Set them on that card.`
            : `If you change whether a facility offers this exam, the ${cardKind(otherPage(page))} gets the same answer. You’ll be asked first. Notes stay on this card.`}
        </p>
      )}
      {editor.oldCardHtml && (
        <details className="xc-old">
          <summary>The card as it is stored now</summary>
          <p className="ui-hint">Its older layout can’t be read into the form. Check what it says about facilities before you save.</p>
          <StoredCard html={editor.oldCardHtml} />
        </details>
      )}
      <div className={`xc-editor-cols${wide ? ' xc-editor-cols--wide' : ''}`}>
        <div hidden={onlyPreview} className="xc-editor-form">
          <EditorPanel
            value={editor.value}
            onChange={editor.setValue}
            kind={page}
            tipSheetsBank={tipSheetsBank}
            entityLinks={entityLinksReady ? entityLinks : null}
            baseline={editor.start}
            facilitiesAssumed={editor.assumed}
          />
        </div>
        {(wide || previewOpen) && <LivePreview value={editor.value} page={page} entityLinks={entityLinks} />}
      </div>
      <EditorActionBar
        editor={editor}
        canSave={entityLinksReady}
        previewToggle={!wide && (
          <button type="button" className="ui-btn" aria-pressed={previewOpen} onClick={() => { setPreviewOpen(!previewOpen); headingRef.current?.scrollIntoView?.({ block: 'start' }); }}>
            Preview
          </button>
        )}
      />
    </div>
  );
};

export default CardEditor;
