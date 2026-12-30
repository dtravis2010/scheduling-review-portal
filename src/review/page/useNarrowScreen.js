// src/review/page/useNarrowScreen.js — true on a phone-width screen.
import { useSyncExternalStore } from 'react';

const media = () => (typeof window.matchMedia === 'function' ? window.matchMedia('(max-width: 640px)') : null);
const subscribe = (fn) => {
  const mq = media();
  mq?.addEventListener('change', fn);
  return () => mq?.removeEventListener('change', fn);
};

export const useNarrowScreen = () => useSyncExternalStore(subscribe, () => media()?.matches ?? false);
