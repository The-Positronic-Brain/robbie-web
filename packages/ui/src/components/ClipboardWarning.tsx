import { useSyncExternalStore } from 'react';
import { codeWarning } from '../clipboard';

/** Stays on every screen, signed in or not, until somebody says they have read it. */
export function ClipboardWarning() {
  const shown = useSyncExternalStore(codeWarning.subscribe, codeWarning.get);
  if (!shown) return null;
  return (
    <div className="clipwarning" role="alert">
      <p>A setup code may still be on the clipboard. Copy something else to replace it.</p>
      <button type="button" className="btn btn--small" onClick={() => codeWarning.set(false)}>
        Got it
      </button>
    </div>
  );
}
