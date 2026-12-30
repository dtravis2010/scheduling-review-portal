// src/review/NewProcedureModal.jsx — the "new card" dialog of the Edit / Review page.
import React, { useState } from 'react';
import { toDocId } from '../docIds';
import { plainError } from '../reviewHelpers';
import { MODALITY_MAP } from './shared';

// Modal: create a brand-new procedure (SCH and/or CR Firestore docs).
// A real dialog: labelled, Escape closes, Tab stays inside, focus goes back to
// the button that opened it, and it scrolls in short windows / at 200% zoom.
const NewProcedureModal = ({ isOpen, onClose, onCreate, existingProcedures }) => {
  const [name, setName] = useState('');
  const [modalityId, setModalityId] = useState(1);
  const [makeSCH, setMakeSCH] = useState(true);
  const [makeCR, setMakeCR] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const dialogRef = React.useRef(null);
  const uid = React.useId();
  const ids = { title: `${uid}-title`, name: `${uid}-name`, hint: `${uid}-hint`, modality: `${uid}-modality` };

  React.useEffect(() => {
    if (isOpen) {
      setName('');
      setModalityId(1);
      setMakeSCH(true);
      setMakeCR(true);
      setError('');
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

  const handleSubmit = async () => {
    setError('');
    const trimmed = name.trim().toUpperCase();
    if (!trimmed) {
      setError('Procedure name is required.');
      return;
    }
    if (!makeSCH && !makeCR) {
      setError('Pick at least one of Scheduling or Clinical Review.');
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
      setError(`A scheduling card named "${existsSCH.Procedure}" already exists.`);
      return;
    }
    if (makeCR && existsCR) {
      setError(`A clinical review card named "${existsCR.Procedure}" already exists.`);
      return;
    }

    setBusy(true);
    try {
      await onCreate({ baseName: trimmed, modalityId, makeSCH, makeCR });
      onClose();
    } catch (e) {
      setError(`Couldn't create the procedure. ${plainError(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const overlayStyle = {
    position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)',
    display: 'flex', alignItems: 'flex-start', justifyContent: 'center', zIndex: 100,
    overflowY: 'auto', padding: '1rem'
  };
  const modalStyle = {
    background: 'var(--card-bg, #0f172a)',
    border: '1px solid rgba(255,255,255,0.12)',
    borderRadius: '0.75rem', padding: '1.5rem',
    width: 'min(520px, 100%)', boxShadow: '0 20px 60px rgba(0,0,0,0.5)',
    maxHeight: 'calc(100dvh - 2rem)', overflowY: 'auto', margin: 'auto'
  };
  const labelStyle = { fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: '#60a5fa', fontWeight: 700, marginBottom: 6, display: 'block' };
  const inputStyle = {
    width: '100%', background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(148,163,184,0.6)',
    borderRadius: '0.375rem', padding: '0.5rem 0.75rem', color: 'var(--text-primary, #f1f5f9)',
    fontSize: '0.9rem', fontFamily: 'inherit'
  };

  return (
    <div style={overlayStyle} onClick={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div
        ref={dialogRef}
        style={modalStyle}
        role="dialog"
        aria-modal="true"
        aria-labelledby={ids.title}
        onKeyDown={trapTab}
      >
        <h2 id={ids.title} style={{ margin: 0, marginBottom: '1rem', fontSize: '1.25rem', color: 'var(--text-primary, #f1f5f9)' }}>New procedure</h2>

        <div style={{ marginBottom: '1rem' }}>
          <label htmlFor={ids.name} style={labelStyle}>Procedure Name</label>
          <input
            id={ids.name}
            style={inputStyle}
            placeholder="e.g. CT HEAD"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !busy) handleSubmit(); }}
            aria-describedby={ids.hint}
            autoFocus
          />
          <div id={ids.hint} style={{ fontSize: '0.8rem', color: 'var(--text-muted, #94a3b8)', marginTop: 4 }}>
            Use ALL CAPS. The portal adds _SCH and _CR to the name for you.
          </div>
        </div>

        <div style={{ marginBottom: '1rem' }}>
          <label htmlFor={ids.modality} style={labelStyle}>Modality</label>
          <select
            id={ids.modality}
            style={{ ...inputStyle, cursor: 'pointer' }}
            value={modalityId}
            onChange={(e) => setModalityId(Number(e.target.value))}
          >
            <option value={1}>CT / NM</option>
            <option value={2}>MRI</option>
            <option value={3}>GI & Fluoro</option>
            <option value={4}>Vascular Ultrasound</option>
            <option value={5}>General Ultrasound</option>
          </select>
        </div>

        <fieldset style={{ marginBottom: '1rem', border: 0, padding: 0 }}>
          <legend style={labelStyle}>Create</legend>
          <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: '0.9rem', color: 'var(--text-primary, #f1f5f9)' }}>
              <input type="checkbox" checked={makeSCH} onChange={(e) => setMakeSCH(e.target.checked)} />
              Scheduling card
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: '0.9rem', color: 'var(--text-primary, #f1f5f9)' }}>
              <input type="checkbox" checked={makeCR} onChange={(e) => setMakeCR(e.target.checked)} />
              Clinical Review card
            </label>
          </div>
        </fieldset>

        {error && (
          <div role="alert" style={{ background: 'rgba(248,113,113,0.15)', border: '1px solid rgba(248,113,113,0.4)', color: '#fca5a5', padding: '0.5rem 0.75rem', borderRadius: '0.375rem', marginBottom: '1rem', fontSize: '0.85rem' }}>
            {error}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button type="button" className="btn" onClick={onClose} disabled={busy} style={{ background: 'rgba(255,255,255,0.08)', color: 'var(--text-muted)' }}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" onClick={handleSubmit} disabled={busy}>
            {busy ? 'Creating…' : 'Create Procedure'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default NewProcedureModal;
