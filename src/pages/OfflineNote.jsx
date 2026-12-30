import { useSyncExternalStore } from 'react';

const subscribe = (fn) => {
  window.addEventListener('online', fn);
  window.addEventListener('offline', fn);
  return () => {
    window.removeEventListener('online', fn);
    window.removeEventListener('offline', fn);
  };
};
const isOnline = () => navigator.onLine !== false;

// Saves wait silently while there is no connection, so say so.
export default function OfflineNote() {
  const online = useSyncExternalStore(subscribe, isOnline, () => true);
  if (online) return null;
  return (
    <div className="ui-banner ui-banner--attention" role="status">
      You’re offline. Changes won’t save until your connection is back.
    </div>
  );
}
