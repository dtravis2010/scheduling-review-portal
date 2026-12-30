// sandbox/app.js — stand-in for `firebase/app` in `npm run dev:sandbox`.
// Nothing connects anywhere; see sandbox/firestore.js.
export const initializeApp = () => ({ sandbox: true });
export const getApp = () => ({ sandbox: true });
export const getApps = () => [];
