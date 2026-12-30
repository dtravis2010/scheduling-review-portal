// src/ui/feedback.js — ask a yes/no question or show a short message, from
// anywhere, without wiring props through the page.
//
//   const ok = await confirmDialog({ title: 'Remove PET CT?', body: '…', confirmLabel: 'Remove', tone: 'danger' });
//   toast('Saved CT HEAD.', { tone: 'ok', action: { label: 'Undo', onClick: undo } });
//
// Both are drawn by <FeedbackHost /> (src/ui/FeedbackHost.jsx), which the site
// shell mounts once. When no host is on the page (a component rendered on its
// own in a test), confirmDialog falls back to the browser's window.confirm and
// toast does nothing, so a caller never has to check.

let hosts = 0;
let nextId = 1;
let state = { dialog: null, toasts: [] };
const listeners = new Set();

const emit = () => listeners.forEach((fn) => fn());
const set = (patch) => {
  state = { ...state, ...patch };
  emit();
};

// --- for FeedbackHost ---------------------------------------------------------
export const subscribe = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
export const getSnapshot = () => state;
export const registerHost = () => {
  hosts += 1;
  return () => {
    hosts -= 1;
    // The last host is going away: answer any open question "no" so nothing waits forever.
    if (hosts === 0 && state.dialog) resolveDialog(false);
  };
};
export const hasHost = () => hosts > 0;

export const resolveDialog = (answer) => {
  const open = state.dialog;
  if (!open) return;
  set({ dialog: null });
  open.resolve(answer);
};

// --- confirmDialog ------------------------------------------------------------
// options: {
//   title         short question, e.g. "Discard your changes to CT HEAD?"
//   body          optional plain text under the title (line breaks are kept)
//   details       optional array of short lines shown as a bulleted list
//   confirmLabel  the button that says yes (default "Continue"): name the action
//   cancelLabel   the button that says no (default "Cancel")
//   tone          'default' | 'danger' (danger: the safe button gets the focus)
// }
// Resolves true (confirmed) or false (cancelled, Esc, or clicked outside).
const plainText = ({ title, body, details }) =>
  [title, body, ...(Array.isArray(details) ? details.map((d) => `• ${d}`) : [])].filter(Boolean).join('\n\n');

export const confirmDialog = (options = {}) => {
  if (!hasHost()) {
    const ask = typeof window !== 'undefined' && typeof window.confirm === 'function' ? window.confirm : () => true;
    return Promise.resolve(!!ask(plainText(options)));
  }
  // One question at a time: a second one waits for the first.
  if (state.dialog) {
    return state.dialog.promise.then(() => confirmDialog(options));
  }
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  set({ dialog: { id: nextId++, options, resolve, promise } });
  return promise;
};

// --- toast --------------------------------------------------------------------
// toast(text, { tone: 'info' | 'ok' | 'attention' | 'problem', duration: ms, action: { label, onClick } })
// A 'problem' toast stays until dismissed; others close on their own (default 6 s,
// 10 s when there is an action so there is time to press it). Returns an id for dismissToast.
export const toast = (text, { tone = 'info', duration, action = null } = {}) => {
  if (!hasHost() || !text) return null;
  const id = nextId++;
  const ms = duration ?? (tone === 'problem' ? 0 : action ? 10000 : 6000);
  set({ toasts: [...state.toasts, { id, text: String(text), tone, action, duration: ms }].slice(-4) });
  return id;
};

export const dismissToast = (id) => {
  if (!state.toasts.some((t) => t.id === id)) return;
  set({ toasts: state.toasts.filter((t) => t.id !== id) });
};

// For tests.
export const resetFeedback = () => {
  if (state.dialog) state.dialog.resolve(false);
  state = { dialog: null, toasts: [] };
  emit();
};
