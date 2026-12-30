// src/review/NewProcedureModal.jsx — the "New exam card" dialog of the Edit exams page.
import React, { useState } from 'react';
import { toDocId } from '../docIds';
import { plainError } from '../reviewHelpers';
import { MODALITY_MAP } from './shared';

// Creates the starting scheduling and / or clinical review card of a brand-new exam.
// A real dialog: labelled, Escape closes, Tab stays inside, focus goes back to
// the button that opened it, and it scrolls in short windows / at 200% zoom.
const NewProcedureModal = ({ isOpen, onClose, onCreate, existingProcedures }) => {
  const [name, setName] = useState('');
  const [modalityId, setModalityId] = useState(1);
  const [makeSCH, setMakeSCH] = useState(true);
  const [makeCR, setMakeCR] = useState(true);
  // { field: 'name' | 'cards' | 'save', text }: shown next to what needs fixing.
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const dialogRef = React.useRef(null);
  const nameRef = React.useRef(null);
  const uid = React.useId();
  const ids = { title: `${uid}-title`, name: `${uid}-name`, hint: `${uid}-hint`, nameError: `${uid}-name-error`, type: `${uid}-type`, cardsHint: `${uid}-cards-hint`, cardsError: `${uid}-cards-error` };

  React.useEffect(() => {
    if (isOpen) {
      setName('');
      setModalityId(1);
      setMakeSCH(true);
      setMakeCR(true);
      setError(null);
      setBusy(false);
    }
  }, [isOpen]);

  // Return focus to whatever opened the dialog when it closes.
  React.useEffect(() => {
    if (!isOpen) return;
    const opener = document.activeElement;
    return () => { if (opener && typeof opener.focus === 'function') opener.focus(); };
  }, [isOpen]);

  // Escape closes the modal (unless a create is in flight)
  React.useEffect(() => {
    if (!isOpen) return;
    const onKey = (e) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, busy, onClose]);

  if (!isOpen) return null;

  // Keep Tab / Shift+Tab inside the dialog.
  const trapTab = (e) => {
    if (e.key !== 'Tab' || !dialogRef.current) return;
    const focusable = [...dialogRef.current.querySelectorAll('input, select, button, textarea, [tabindex]:not([tabindex="-1"])')]
      .filter((el) => !el.disabled);
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };

  const refuseName = (text) => {
    setError({ field: 'name', text });
    nameRef.current?.focus();
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    const trimmed = name.trim().toUpperCase();
    if (!trimmed) {
      refuseName('Type the exam name.');
      return;
    }
    if (!makeSCH && !makeCR) {
      setError({ field: 'cards', text: 'Choose at least one card to create.' });
      return;
    }
    // Uniqueness check on the sanitized doc id, not the raw name — slashes
    // become dashes in Firestore ids, so "CT ABD-PLV" and "CT ABD/PLV" are the
    // SAME document and creating one would merge-overwrite the other.
    const existing = (suffix) =>
      existingProcedures.find(p => toDocId(p.Procedure) === toDocId(`${trimmed}${suffix}`));
    const existsSCH = existing('_SCH');
    const existsCR = existing('_CR');
    if (makeSCH && existsSCH) {
      refuseName(`${existsSCH.Procedure.replace(/_SCH$/, '')} already has a scheduling card. Open that card to change it.`);
      return;
    }
    if (makeCR && existsCR) {
      refuseName(`${existsCR.Procedure.replace(/_CR$/, '')} already has a clinical review card. Open that card to change it.`);
      return;
    }

    setBusy(true);
    try {
      await onCreate({ baseName: trimmed, modalityId, makeSCH, makeCR });
      onClose();
    } catch (err) {
      setError({ field: 'save', text: `Couldn\u2019t create the exam card. ${plainError(err)}` });
    } finally {
      setBusy(false);
    }
  };

  const nameError = error?.field === 'name' ? error.text : '';
  const cardsError = error?.field === 'cards' ? error.text : '';

  return (
    <div className="ui-dialog-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div
        ref={dialogRef}
        className="ui-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={ids.title}
        onKeyDown={trapTab}
      >
        <h2 id={ids.title} className="ui-dialog-title">New exam card</h2>
        <form className="ep-new-card" onSubmit={handleSubmit} noValidate>
          <div className="ui-field">
            <label htmlFor={ids.name} className="ui-label">Exam name</label>
            <input
              id={ids.name}
              ref={nameRef}
              className="ui-input"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (nameError) setError(null);
              }}
              aria-describedby={nameError ? `${ids.hint} ${ids.nameError}` : ids.hint}
              aria-invalid={nameError ? true : undefined}
              autoComplete="off"
              autoFocus
            />
            <span id={ids.hint} className="ui-hint">For example CT HEAD. It is saved in capital letters.</span>
            {nameError && <span id={ids.nameError} role="alert" className="ui-error-text">{nameError}</span>}
          </div>

          <div className="ui-field">
            <label htmlFor={ids.type} className="ui-label">Exam type</label>
            <select id={ids.type} className="ui-select" value={modalityId} onChange={(e) => setModalityId(Number(e.target.value))}>
              {Object.entries(MODALITY_MAP).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </div>

          <fieldset aria-describedby={cardsError ? `${ids.cardsHint} ${ids.cardsError}` : ids.cardsHint}>
            <legend className="ui-label">Cards to create</legend>
            <label className="ep-check">
              <input type="checkbox" checked={makeSCH} onChange={(e) => { setMakeSCH(e.target.checked); setError(null); }} />
              Scheduling card
            </label>
            <label className="ep-check">
              <input type="checkbox" checked={makeCR} onChange={(e) => { setMakeCR(e.target.checked); setError(null); }} />
              Clinical review card
            </label>
            <p id={ids.cardsHint} className="ui-hint">New cards start with every facility set to Offered. Open the card afterwards to correct that and add instructions.</p>
            {cardsError && <p id={ids.cardsError} role="alert" className="ui-error-text">{cardsError}</p>}
          </fieldset>

          {error?.field === 'save' && <div role="alert" className="ui-banner ui-banner--problem"><p>{error.text}</p></div>}

          <div className="ui-dialog-actions">
            <button type="button" className="ui-btn" onClick={onClose} disabled={busy}>Cancel</button>
            <button type="submit" className="ui-btn ui-btn--primary" disabled={busy}>
              {busy ? 'Creating…' : 'Create exam card'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default NewProcedureModal;
