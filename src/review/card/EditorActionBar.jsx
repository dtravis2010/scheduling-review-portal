// EditorActionBar.jsx — stays at the bottom of the window while a card's editor
// is on screen: what is unsaved, and Discard / Save / Save and close.
import { useEffect, useRef } from 'react';

const unsavedText = ({ changed, dirty, changes, rebuilds }) => {
  if (changed) {
    if (!changes.length) return 'Unsaved changes';
    return `${changes.length} unsaved ${changes.length === 1 ? 'change' : 'changes'}`;
  }
  // Nothing was typed, but saving would still change the stored card.
  if (!dirty) return '';
  return rebuilds
    ? 'You haven’t changed anything. Saving rebuilds this card in the current layout.'
    : 'Facility links on this card are out of date. Save to update them.';
};

const PHASE_TEXT = {
  saving: 'Saving…',
  slow: 'Still saving. Your connection may be down. Keep this page open and it will finish when you are back online.',
};

const EditorActionBar = ({ editor, canSave, previewToggle }) => {
  const { changed, dirty, saving, phase, error } = editor;
  const leaveRef = useRef(null);
  const wasSaving = useRef(false);

  // The Save button turns off once everything is saved, which would drop
  // keyboard focus; hand it to the button beside it.
  useEffect(() => {
    if (wasSaving.current && !saving) {
      const at = document.activeElement;
      if (!at || at === document.body || at.disabled) leaveRef.current?.focus({ preventScroll: true });
    }
    wasSaving.current = saving;
  }, [saving]);

  const settled = phase === 'saved' ? 'All changes saved' : 'No changes yet';
  const announced = PHASE_TEXT[phase]
    || (error ? 'Not everything was saved. See the message above the editor.' : dirty ? '' : settled);
  const unsaved = saving ? '' : unsavedText(editor);
  return (
    <div className="xc-bar" role="group" aria-label="Save or discard your changes">
      <div className="xc-bar-state">
        {unsaved && <span className={dirty ? 'xc-unsaved' : undefined}>{unsaved}</span>}
        <span role="status">{announced}</span>
      </div>
      <div className="xc-bar-actions">
        {previewToggle}
        <button ref={leaveRef} type="button" className="ui-btn" onClick={editor.discard} disabled={saving}>
          {changed ? 'Discard changes' : 'Close editor'}
        </button>
        <button type="button" className="ui-btn" onClick={editor.save} disabled={saving || !dirty || !canSave}>Save</button>
        <button type="button" className="ui-btn ui-btn--primary" onClick={editor.saveAndClose} disabled={saving || !dirty || !canSave}>
          Save and close
        </button>
      </div>
    </div>
  );
};

export default EditorActionBar;
