// src/ui/FeedbackHost.jsx — draws the question dialog and the toasts raised
// through src/ui/feedback.js. Mount it once, near the top of the page.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { dismissToast, getSnapshot, registerHost, resolveDialog, subscribe } from './feedback';
import './tokens.css';

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const Dialog = ({ dialog }) => {
  const { title, body, details, confirmLabel = 'Continue', cancelLabel = 'Cancel', tone = 'default' } = dialog.options;
  const boxRef = useRef(null);
  const confirmRef = useRef(null);
  const cancelRef = useRef(null);
  const titleId = `ui-dialog-title-${dialog.id}`;
  const bodyId = `ui-dialog-body-${dialog.id}`;

  // Focus moves into the dialog, and back to where it was when the dialog
  // closes. The page behind doesn't scroll meanwhile.
  useEffect(() => {
    const before = document.activeElement;
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';
    (tone === 'danger' ? cancelRef.current : confirmRef.current)?.focus();
    return () => {
      document.body.style.overflow = overflow;
      if (before && typeof before.focus === 'function' && document.contains(before)) before.focus();
    };
  }, [tone]);

  // Listens on the window, not the box: a click on the dialog's own text takes
  // focus off its buttons, and Esc and Tab must still work after that.
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation(); // an editor behind the dialog must not close too
        resolveDialog(false);
        return;
      }
      if (e.key !== 'Tab') return;
      const items = [...(boxRef.current?.querySelectorAll(FOCUSABLE) || [])];
      if (!items.length) return;
      const at = items.indexOf(document.activeElement);
      if (at === -1 || (e.shiftKey ? at === 0 : at === items.length - 1)) {
        e.preventDefault();
        items[e.shiftKey ? items.length - 1 : 0].focus();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);

  return (
    <div
      className="ui-dialog-backdrop"
      onMouseDown={(e) => { if (e.target === e.currentTarget) resolveDialog(false); }}
    >
      <div
        ref={boxRef}
        className="ui-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={body || details?.length ? bodyId : undefined}
      >
        <h2 id={titleId} className="ui-dialog-title">{title || 'Are you sure?'}</h2>
        {(body || details?.length > 0) && (
          <div id={bodyId} className="ui-dialog-body">
            {body && <p>{body}</p>}
            {details?.length > 0 && (
              <ul>
                {details.map((d, i) => <li key={i}>{d}</li>)}
              </ul>
            )}
          </div>
        )}
        <div className="ui-dialog-actions">
          <button ref={cancelRef} type="button" className="ui-btn" onClick={() => resolveDialog(false)}>
            {cancelLabel}
          </button>
          <button
            ref={confirmRef}
            type="button"
            className={`ui-btn ${tone === 'danger' ? 'ui-btn--danger' : 'ui-btn--primary'}`}
            onClick={() => resolveDialog(true)}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};

const Toast = ({ item }) => {
  // The countdown stops while someone is reading (pointer over it) or using it
  // (focus inside), and starts again when they leave.
  const [held, setHeld] = useState(false);
  const cameFrom = useRef(null);
  useEffect(() => {
    if (!item.duration || held) return undefined;
    const timer = setTimeout(() => dismissToast(item.id), item.duration);
    return () => clearTimeout(timer);
  }, [item.id, item.duration, held]);

  // Pressing a button here removes it, so put focus back where it came from.
  const close = () => {
    const back = cameFrom.current;
    dismissToast(item.id);
    if (back && document.contains(back)) back.focus();
  };

  return (
    <div
      className={`ui-toast ui-toast--${item.tone}`}
      // A problem interrupts; the rest are read by the polite region around them.
      role={item.tone === 'problem' ? 'alert' : undefined}
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocus={(e) => {
        setHeld(true);
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) cameFrom.current = e.relatedTarget;
      }}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setHeld(false); }}
    >
      <div className="ui-toast-text">{item.text}</div>
      {item.action && (
        <button
          type="button"
          className="ui-btn ui-btn--small"
          onClick={() => { close(); item.action.onClick?.(); }}
        >
          {item.action.label}
        </button>
      )}
      <button type="button" className="ui-btn ui-btn--quiet ui-btn--small" aria-label="Dismiss message" onClick={close}>
        <span aria-hidden="true">✕</span>
      </button>
    </div>
  );
};

export default function FeedbackHost() {
  useEffect(() => registerHost(), []);
  const { dialog, toasts } = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return (
    <>
      {/* The status group is always on the page: a screen reader reads only what
          is added to a live region it already knows about. */}
      <div className="ui-toast-region">
        <div className="ui-toast-group">
          {toasts.filter((t) => t.tone === 'problem').map((t) => <Toast key={t.id} item={t} />)}
        </div>
        <div className="ui-toast-group" role="status" aria-atomic="false">
          {toasts.filter((t) => t.tone !== 'problem').map((t) => <Toast key={t.id} item={t} />)}
        </div>
      </div>
      {dialog && <Dialog key={dialog.id} dialog={dialog} />}
    </>
  );
}
