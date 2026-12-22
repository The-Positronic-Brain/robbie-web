import { useEffect, useRef, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSession } from '../session';
import { ErrorNote } from './Bits';

/**
 * Who sees what, decided in one place for every client.
 *
 * The workspace is keyed by the person, so a change of person throws away every list, draft and
 * cached answer in it. When a session ends underneath somebody the workspace stays mounted but
 * hidden and inert behind the sign-in screen: the same person gets their drafts back, and nobody
 * else is shown anything.
 */
export function SessionGate({ signIn, children }: { signIn: ReactNode; children: ReactNode }) {
  const { status, me, expired, error, signOut } = useSession();
  const navigate = useNavigate();
  const last = useRef<string | null>(null);
  const signedOut = status === 'signed-out' && !expired;

  // The address of a page is part of what the last person was looking at.
  useEffect(() => {
    if (me) {
      if (last.current && last.current !== me.user.id) navigate('/', { replace: true });
      last.current = me.user.id;
    } else if (signedOut && last.current) {
      last.current = null;
      navigate('/', { replace: true });
    }
  }, [me, signedOut, navigate]);

  if (signedOut) return <>{signIn}</>;
  if (status === 'error') {
    return (
      <div className="signin">
        <div className="signin__card stack">
          <h1>Could not connect</h1>
          <ErrorNote error={new Error(error ?? 'Unknown error')} />
          <button className="btn" onClick={signOut}>
            Sign out and start again
          </button>
        </div>
      </div>
    );
  }
  return (
    <>
      <div className="session" key={me?.user.id ?? 'none'} hidden={expired} inert={expired}>
        {children}
      </div>
      {expired ? signIn : null}
    </>
  );
}
