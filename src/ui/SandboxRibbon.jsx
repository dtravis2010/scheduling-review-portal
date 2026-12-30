// SandboxRibbon.jsx: says this is the practice copy (npm run dev:sandbox).
// Home.jsx loads it only when VITE_SANDBOX is '1', which a real build refuses.
import { useEffect } from 'react';
import { CACHE_KEY } from '../lookup/examCache';
import './shell.css';

const RESET = 'sandbox-reset';

// "Start over" loads the page with ?sandbox-reset, which the stand-in database
// acts on as it loads. Take it out of the address after that, or every later
// reload would throw the practice changes away again.
const tidyAddress = async () => {
  const url = new URL(window.location.href);
  if (!url.searchParams.has(RESET)) return;
  await import('firebase/firestore');
  url.searchParams.delete(RESET);
  url.hash = window.location.hash;
  window.history.replaceState(window.history.state, '', url);
};

export default function SandboxRibbon() {
  useEffect(() => { tidyAddress(); }, []);
  return (
    <div className="sandbox-ribbon" role="note">
      Practice copy. Changes here stay on this computer and never reach the real guidance.{' '}
      <a
        href={`?${RESET}`}
        // Find an exam keeps its own saved list; without this it would still
        // show the changes being thrown away.
        onClick={() => window.localStorage.removeItem(CACHE_KEY)}
      >
        Start over
      </a>
    </div>
  );
}
