// useWideScreen.js — true when there is room for the preview beside the editor.
import { useSyncExternalStore } from 'react';

const QUERY = '(min-width: 1200px)';
const media = () => (typeof window.matchMedia === 'function' ? window.matchMedia(QUERY) : null);

const subscribe = (fn) => {
  const mq = media();
  mq?.addEventListener('change', fn);
  return () => mq?.removeEventListener('change', fn);
};

export const useWideScreen = () => useSyncExternalStore(subscribe, () => media()?.matches ?? false);
