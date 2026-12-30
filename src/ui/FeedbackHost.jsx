// src/ui/FeedbackHost.jsx — draws the question dialog and the toasts raised
// through src/ui/feedback.js. Mount it once, near the top of the page.
import { useEffect, useRef, useSyncExternalStore } from 'react';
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

  // Focus moves into the dialog, and back to where it was when the dialog closes.
  useEffect(() => {
    const before = document.activeElement;
    (tone === 'danger' ? cancelRef.current : confirmRef.current)?.focus();
    return () => {
      if (before && typeof before.focus === 'function' && document.contains(before)) before.focus();
    };
  }, [tone]);

  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      resolveDialog(false);
      return;
    }
    if (e.key !== 'Tab') return;
    const items = [...(boxRef.current?.querySelectorAll(FOCUSABLE) || [])];
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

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
        onKeyDown={onKeyDown}
      >
        <h2 id={titleId} className="ui-dialog-title">{title || 'Are you sure?'}</h2>
        {(body || details?.length > 0) && (
          <div id={bodyId} className="ui-dialog-body">
            {body && <p>{body}</p>}
            {details?.length > 0 && (
              <ul style={{ paddingLeft: '1.25rem' }}>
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
  useEffect(() => {
    if (!item.duration) return undefined;
    const timer = setTimeout(() => dismissToast(item.id), item.duration);
    return () => clearTimeout(timer);
  }, [item.id, item.duration]);

  return (
    <div className={`ui-toast ui-toast--${item.tone}`} role={item.tone === 'problem' ? 'alert' : 'status'}>
      <div className="ui-toast-text">{item.text}</div>
      {item.action && (
        <button
          type="button"
          className="ui-btn ui-btn--small"
          onClick={() => { dismissToast(item.id); item.action.onClick?.(); }}
        >
          {item.action.label}
        </button>
      )}
      <button type="button" className="ui-btn ui-btn--quiet ui-btn--small" aria-label="Dismiss message" onClick={() => dismissToast(item.id)}>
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
      <div className="ui-toast-region" aria-label="Messages">
        {toasts.map((t) => <Toast key={t.id} item={t} />)}
      </div>
      {dialog && <Dialog key={dialog.id} dialog={dialog} />}
    </>
  );
}
