import { useState, type FormEvent, type ReactNode } from 'react';
import { useSession } from '../session';
import {
  MIN_PASSWORD,
  isExposedServer,
  normalizeServerUrl,
  passwordProblem,
  signInFailure,
} from '../access';

/**
 * Signing in with a local account (core ADR 0026): a username and password, or a setup code to
 * choose the password with. The token paste stays for developers, folded away and named.
 */
export function SignIn({
  server,
  footnote,
}: {
  /** Set by a client that has to be told where the server is. The web app is served by it. */
  server?: { initial: string; remember: (url: string) => void };
  footnote?: ReactNode;
}) {
  const { login, setup, signIn, notice, expired } = useSession();
  const [mode, setMode] = useState<'password' | 'setup'>('password');
  const [serverUrl, setServerUrl] = useState(server?.initial ?? '');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [token, setToken] = useState('');
  const [organizationId, setOrganizationId] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const address = server ? normalizeServerUrl(serverUrl) : window.location.origin;
  const where = server ? { serverUrl: address } : {};

  const attempt = (kind: 'password' | 'setup' | 'token', run: () => Promise<void>) => {
    if (server && !address) return setFailure('Enter the address of your server.');
    setBusy(true);
    setFailure(null);
    run()
      .then(() => server?.remember(address))
      .catch((cause: unknown) => {
        setFailure(signInFailure(cause, kind));
        setBusy(false);
      });
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (mode === 'password') {
      return attempt('password', () => login({ ...where, username: username.trim(), password }));
    }
    const problem = passwordProblem(newPassword, confirmation);
    if (problem) return setFailure(problem);
    attempt('setup', () => setup({ ...where, code: code.trim(), password: newPassword }));
  };

  const swap = (next: 'password' | 'setup') => {
    setMode(next);
    setFailure(null);
  };

  return (
    <main className="signin">
      <div className="signin__card">
        {/* Two lockups, one per scheme: an <img> cannot be recoloured from CSS. */}
        <picture>
          <source srcSet="/horizontal_logo_inverse.svg" media="(prefers-color-scheme: dark)" />
          <img className="signin__logo" src="/horizontal_logo.svg" alt="The Positronic Brain" />
        </picture>

        <h1>{mode === 'password' ? 'Sign in' : 'Set your password'}</h1>
        {notice ? (
          <p className="signin__notice" role="status">
            {notice}
            {expired ? ' What you were typing is kept if the same person signs in.' : ''}
          </p>
        ) : null}
        {mode === 'setup' ? (
          <p className="muted signin__lede">
            Type the setup code you were given and choose your own password. Nobody else learns it.
          </p>
        ) : null}

        <form className="stack" onSubmit={submit} noValidate={mode === 'setup'}>
          {server ? (
            <label className="field">
              <span className="field__label">Server address</span>
              <input
                className="input"
                value={serverUrl}
                onChange={(event) => setServerUrl(event.target.value)}
                placeholder="http://192.168.1.20:8080"
                autoComplete="url"
                autoCapitalize="none"
                spellCheck={false}
                required
              />
            </label>
          ) : (
            <p className="signin__server muted">
              Server: <span className="mono">{window.location.host}</span>
            </p>
          )}
          {isExposedServer(address) ? (
            <p className="signin__warning">
              This connection is not encrypted. Others on the same network could read your password.
            </p>
          ) : null}

          {mode === 'password' ? (
            <>
              <label className="field">
                <span className="field__label">Username</span>
                <input
                  className="input"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                />
              </label>
              <label className="field">
                <span className="field__label">Password</span>
                <input
                  className="input"
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="current-password"
                  required
                />
              </label>
            </>
          ) : (
            <>
              <label className="field">
                <span className="field__label">Setup code</span>
                <input
                  className="input mono"
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                  autoComplete="one-time-code"
                  autoCapitalize="characters"
                  spellCheck={false}
                  required
                />
              </label>
              <label className="field">
                <span className="field__label">New password</span>
                <input
                  className="input"
                  type="password"
                  value={newPassword}
                  onChange={(event) => setNewPassword(event.target.value)}
                  autoComplete="new-password"
                  aria-describedby="password-rule"
                  required
                />
              </label>
              <p id="password-rule" className="muted field__hint">
                At least {MIN_PASSWORD} characters. Nothing else is required.
              </p>
              <label className="field">
                <span className="field__label">Repeat the new password</span>
                <input
                  className="input"
                  type="password"
                  value={confirmation}
                  onChange={(event) => setConfirmation(event.target.value)}
                  autoComplete="new-password"
                  required
                />
              </label>
            </>
          )}

          {failure ? (
            <p className="error" role="alert">
              {failure}
            </p>
          ) : null}

          <button className="btn btn--primary" type="submit" disabled={busy}>
            {busy ? 'Checking…' : mode === 'password' ? 'Sign in' : 'Set password and sign in'}
          </button>
          <button
            className="btn"
            type="button"
            onClick={() => swap(mode === 'password' ? 'setup' : 'password')}
          >
            {mode === 'password' ? 'I have a setup code' : 'Sign in with a password instead'}
          </button>
        </form>

        <details className="signin__developer">
          <summary>Developer option: paste a token</summary>
          <form
            className="stack"
            onSubmit={(event) => {
              event.preventDefault();
              if (!token.trim() || !organizationId.trim() || busy) return;
              attempt('token', () => signIn({ ...where, token, organizationId }));
            }}
          >
            <p className="muted">
              For development installations only. Run{' '}
              <code className="mono">pnpm dev:token alice</code> in a checkout of the core
              repository.
            </p>
            <label className="field">
              <span className="field__label">Access token</span>
              <textarea
                className="textarea mono"
                value={token}
                onChange={(event) => setToken(event.target.value)}
                autoComplete="off"
                spellCheck={false}
              />
            </label>
            <label className="field">
              <span className="field__label">Installation ID</span>
              <input
                className="input mono"
                value={organizationId}
                onChange={(event) => setOrganizationId(event.target.value)}
                autoComplete="off"
                spellCheck={false}
              />
            </label>
            <button className="btn" type="submit" disabled={busy || !token.trim()}>
              Use this token
            </button>
          </form>
        </details>

        {footnote ? <p className="muted signin__foot">{footnote}</p> : null}
      </div>
    </main>
  );
}
