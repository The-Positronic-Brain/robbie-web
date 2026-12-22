import { useEffect, useState, type FormEvent } from 'react';
import { useLocation } from 'react-router-dom';
import { UserRound } from 'lucide-react';
import { useClient, useSession } from '../session';
import { changePassword } from '../accounts';
import { MIN_PASSWORD, passwordProblem, throttledMessage } from '../access';
import { Panel } from '../components/Bits';
import { Glyph } from '../components/Glyph';
import { DevicesPanel } from './Attention';

/** A person's own password and devices. */
export function Account() {
  const { me } = useSession();
  const { hash } = useLocation();

  useEffect(() => {
    if (hash === '#devices') document.getElementById('devices')?.scrollIntoView();
  }, [hash]);

  return (
    <>
      <div className="page-head">
        <div className="page-head__title">
          <Glyph shape="circle" tone="accent" icon={UserRound} size={44} />
          <div>
            <h1>My account</h1>
            <p className="muted measure">
              Signed in as {me?.user.display_name}
              {me?.user.username ? ` (${me.user.username})` : ''}.
            </p>
          </div>
        </div>
      </div>

      {me?.user.username ? (
        <Password username={me.user.username} />
      ) : (
        <Panel title="Password">
          <p className="muted">
            This session does not belong to a local account, so there is no password to change here.
          </p>
        </Panel>
      )}

      <div id="devices">
        <DevicesPanel />
      </div>
    </>
  );
}

function Password({ username }: { username: string }) {
  const { client } = useClient();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setDone(false);
    const problem = passwordProblem(next, confirmation);
    if (problem) return setFailure(problem);
    setBusy(true);
    setFailure(null);
    changePassword(client, current, next)
      .then(() => {
        setCurrent('');
        setNext('');
        setConfirmation('');
        setDone(true);
      })
      .catch((cause: { status?: number; problem?: { retry_after_seconds?: number } }) => {
        setFailure(
          cause.status === 403
            ? 'The current password is not correct.'
            : cause.status === 429
              ? throttledMessage(cause.problem?.retry_after_seconds)
              : 'The password could not be changed. Try again.',
        );
      })
      .finally(() => setBusy(false));
  };

  return (
    <Panel title="Change my password">
      <form className="stack narrow" onSubmit={submit} noValidate>
        {/* For a password manager, which needs to know whose password this is. */}
        <input type="text" autoComplete="username" value={username} readOnly hidden />
        <label className="field">
          <span className="field__label">Current password</span>
          <input
            className="input"
            type="password"
            autoComplete="current-password"
            value={current}
            onChange={(event) => setCurrent(event.target.value)}
          />
        </label>
        <label className="field">
          <span className="field__label">New password</span>
          <input
            className="input"
            type="password"
            autoComplete="new-password"
            aria-describedby="change-rule"
            value={next}
            onChange={(event) => setNext(event.target.value)}
          />
        </label>
        <p id="change-rule" className="muted field__hint">
          At least {MIN_PASSWORD} characters.
        </p>
        <label className="field">
          <span className="field__label">Repeat the new password</span>
          <input
            className="input"
            type="password"
            autoComplete="new-password"
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
          />
        </label>
        {failure ? (
          <p className="error" role="alert">
            {failure}
          </p>
        ) : null}
        <p role="status">
          {done ? 'Password changed. Your other sessions have been signed out.' : ''}
        </p>
        <div className="row">
          <button className="btn btn--primary" disabled={busy || !current || !next}>
            {busy ? 'Saving…' : 'Change password'}
          </button>
        </div>
        <p className="muted">
          Changing your password does not unpair your devices. Revoke a lost one below.
        </p>
      </form>
    </Panel>
  );
}
