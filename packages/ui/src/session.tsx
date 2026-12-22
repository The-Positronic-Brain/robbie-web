import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';
import type { RobbieClient, MeResponse } from '@robbie-brain/sdk';
import { PERSONAL_NAME } from './organizations.ts';
import { sdkVoiceTransport, type VoiceTransport } from './voice';
import { asHeard } from './note-deletion.ts';

/**
 * Session state, shared by every interface built on this package.
 *
 * Where credentials live is *not* decided here. The web app keeps a token in sessionStorage
 * and talks to a same-origin proxy; the desktop app keeps the token in its Rust process and
 * never hands it to the WebView at all (spec §17.4). Those are genuinely different security
 * postures, so the storage and transport decision is a `SessionAdapter` supplied by the host
 * app, and only the state machine around it is shared.
 *
 * People sign in with a local account (core ADR 0026); pasting a token is left as a developer
 * option. A session that expires or is revoked keeps the screens mounted but hidden, so that
 * what was being typed survives when the same person signs back in, and is thrown away when
 * somebody else does (see `SessionGate`).
 */

export interface SignInInput {
  token: string;
  organizationId: string;
  /** Desktop only: the Brain Server to talk to. Web is always same-origin. */
  serverUrl?: string;
}

export interface PasswordInput {
  username: string;
  password: string;
  serverUrl?: string;
}

export interface SetupInput {
  code: string;
  password: string;
  serverUrl?: string;
}

export interface ChangeNotification {
  eventType?: string;
}

/**
 * Thrown by an adapter when part of signing out failed in a way that would undo it, such as a
 * saved sign-in that could not be deleted. The message is shown to the person as it is.
 */
export class SignOutIncomplete extends Error {}

export interface SessionAdapter {
  /*
   * `onExpired` is for the client being built: call it when the server answers that client with
   * 401. The provider ignores it once that client has been replaced.
   */

  /** A client built from persisted credentials, or null when there are none. */
  restore(onExpired: () => void): Promise<RobbieClient | null>;
  /** Developer option: a token minted outside the app. */
  signIn(input: SignInInput, onExpired: () => void): Promise<RobbieClient>;
  login(input: PasswordInput, onExpired: () => void): Promise<RobbieClient>;
  setup(input: SetupInput, onExpired: () => void): Promise<RobbieClient>;
  /** Forget the credential at once, then end the server session. Rejects if that failed. */
  signOut(client: RobbieClient | null): Promise<void>;
  /** Forget a credential the server no longer accepts. */
  forget(): Promise<void>;
  /**
   * The change stream (§17.2). Optional, and best-effort where present: `GET /v1/changes`
   * with a cursor is authoritative, so a dropped frame costs a refresh, not correctness.
   */
  subscribe?(
    client: RobbieClient,
    spaceIds: readonly string[],
    onChange: (change: ChangeNotification) => void,
  ): () => void;
  /**
   * How recordings travel (§18). Optional, and for the same reason `restore` is an adapter
   * method: the web app holds a token and can send bytes itself, while the desktop's token
   * lives in its Rust process and never enters the WebView, so the bytes go through the
   * bridge instead. Omitted, the SDK transport is used.
   */
  voice?: VoiceTransport;
  /** The server this client really talks to, where that is not the page's own origin. */
  serverUrl?(client: RobbieClient): string | null;
}

interface SessionValue {
  client: RobbieClient | null;
  me: MeResponse | null;
  /** Spaces the signed-in user can reach in the selected organization. */
  spaceIds: string[];
  status: 'signed-out' | 'loading' | 'ready' | 'error';
  /** The session ended under the person; `me` is still the one it belonged to. */
  expired: boolean;
  /** Something to tell the person on the sign-in screen. */
  notice: string | null;
  error: string | null;
  /* The three ways in reject on failure, so the screen keeps what was typed. */
  signIn: (input: SignInInput) => Promise<void>;
  login: (input: PasswordInput) => Promise<void>;
  setup: (input: SetupInput) => Promise<void>;
  signOut: () => void;
  /** Read `/v1/me` again, after spaces or memberships changed. */
  refreshMe: () => Promise<void>;
  /** Subscribe to changes in the current scope. Returns a no-op when unsupported. */
  subscribe: (onChange: (change: ChangeNotification) => void) => () => void;
  voice: VoiceTransport;
  /** Tell every listener on this device of a change made here, without waiting for the server. */
  announce: (change: ChangeNotification) => void;
  /** A short confirmation that stays up across screens. */
  say: (message: string) => void;
  /** The address of the server this session talks to, or '' while there is none. */
  serverUrl: string;
}

const SessionContext = createContext<SessionValue | null>(null);

const ENDED = 'Your session ended. Sign in again.';
/** A person's own space is called Personal on every screen, whatever the server named it. */
const presented = (me: MeResponse): MeResponse => ({
  ...me,
  spaces: me.spaces.map((space) =>
    space.kind === 'personal' ? { ...space, name: PERSONAL_NAME } : space,
  ),
});

const isUnauthorized = (cause: unknown) => (cause as { status?: number } | null)?.status === 401;

export function SessionProvider({
  adapter,
  children,
}: {
  adapter: SessionAdapter;
  children: ReactNode;
}) {
  const [client, setClient] = useState<RobbieClient | null>(null);
  const [me, setMe] = useState<MeResponse | null>(null);
  const [status, setStatus] = useState<SessionValue['status']>('loading');
  const [error, setError] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  /** Identifies the installed client, so a late 401 from an earlier one changes nothing. */
  const current = useRef<object | null>(null);
  /** Whether anybody's screens are up, readable from a callback. */
  const shown = useRef(false);

  const expire = useCallback(
    (ticket: object) => {
      if (current.current !== ticket) return;
      current.current = null;
      setNotice(ENDED);
      void adapter.forget().catch((cause: unknown) => {
        if (cause instanceof SignOutIncomplete) setNotice(cause.message);
      });
      if (shown.current) {
        setExpired(true);
      } else {
        setClient(null);
        setStatus('signed-out');
      }
    },
    [adapter],
  );

  const show = useCallback((response: MeResponse) => {
    shown.current = true;
    setMe(presented(response));
    setStatus('ready');
    setError(null);
  }, []);

  // Restore once on mount. Until it settles the app shows the loading state rather than the
  // sign-in screen, so a stored session never flashes a login form on the way to the desk.
  useEffect(() => {
    let cancelled = false;
    const ticket = {};
    adapter
      .restore(() => expire(ticket))
      .then(async (restored) => {
        if (cancelled) return;
        if (!restored) return setStatus('signed-out');
        current.current = ticket;
        setClient(restored);
        try {
          const response = await restored.me();
          if (!cancelled && current.current === ticket) show(response);
        } catch (cause) {
          // A 401 has already been dealt with by `expire`.
          if (cancelled || current.current !== ticket) return;
          if (isUnauthorized(cause)) return expire(ticket);
          setError(cause instanceof Error ? cause.message : 'Could not reach the Brain Server.');
          setStatus('error');
        }
      })
      .catch(() => {
        if (!cancelled) setStatus('signed-out');
      });
    return () => {
      cancelled = true;
    };
  }, [adapter, expire, show]);

  /** Install a new client only once it has said who it is, so the two never disagree. */
  const open = useCallback(
    async (make: (onExpired: () => void) => Promise<RobbieClient>) => {
      const ticket = {};
      const next = await make(() => expire(ticket));
      let response: MeResponse;
      try {
        response = await next.me();
      } catch (cause) {
        if (isUnauthorized(cause)) await adapter.forget().catch(() => undefined);
        throw cause;
      }
      current.current = ticket;
      setClient(next);
      setExpired(false);
      setNotice(null);
      show(response);
    },
    [adapter, expire, show],
  );

  const signIn = useCallback(
    (input: SignInInput) => open((onExpired) => adapter.signIn(input, onExpired)),
    [adapter, open],
  );
  const login = useCallback(
    (input: PasswordInput) => open((onExpired) => adapter.login(input, onExpired)),
    [adapter, open],
  );
  const setup = useCallback(
    (input: SetupInput) => open((onExpired) => adapter.setup(input, onExpired)),
    [adapter, open],
  );

  const signOut = useCallback(() => {
    const leaving = client;
    current.current = null;
    shown.current = false;
    setClient(null);
    setMe(null);
    setError(null);
    setExpired(false);
    setNotice(null);
    setStatus('signed-out');
    void adapter.signOut(leaving).catch((cause: unknown) => {
      setNotice(
        cause instanceof SignOutIncomplete
          ? cause.message
          : 'Signed out on this device. The server could not be reached, so the session may ' +
              'stay open there until it expires.',
      );
    });
  }, [adapter, client]);

  const refreshMe = useCallback(async () => {
    if (!client) return;
    const ticket = current.current;
    const response = await client.me();
    if (current.current === ticket) setMe(presented(response));
  }, [client]);

  const spaceIds = useMemo(() => me?.spaces.map((space) => space.id) ?? [], [me]);
  const spaceKey = spaceIds.join(',');

  const listeners = useRef(new Set<(change: ChangeNotification) => void>());
  const announce = useCallback((change: ChangeNotification) => {
    for (const hear of [...listeners.current]) hear(change);
  }, []);
  const [said, say] = useState('');
  useEffect(() => {
    if (!said) return;
    const timer = setTimeout(() => say(''), 6000);
    return () => clearTimeout(timer);
  }, [said]);
  useEffect(() => say(''), [client, expired]);

  const subscribe = useCallback(
    (onChange: (change: ChangeNotification) => void) => {
      const hear = (change: ChangeNotification) => asHeard(change).forEach(onChange);
      listeners.current.add(hear);
      const stop =
        !client || expired || !adapter.subscribe || spaceIds.length === 0
          ? undefined
          : adapter.subscribe(client, spaceIds, hear);
      return () => {
        listeners.current.delete(hear);
        stop?.();
      };
    },
    [client, adapter, spaceKey, expired],
  );

  const voice = adapter.voice ?? sdkVoiceTransport;

  const serverUrl = client
    ? adapter.serverUrl
      ? (adapter.serverUrl(client) ?? '')
      : window.location.origin
    : '';

  const value: SessionValue = useMemo(
    () => ({
      client,
      me,
      spaceIds,
      status,
      expired,
      notice,
      error,
      signIn,
      login,
      setup,
      signOut,
      refreshMe,
      subscribe,
      announce,
      say,
      voice,
      serverUrl,
    }),
    [
      client,
      me,
      spaceKey,
      status,
      expired,
      notice,
      error,
      signIn,
      login,
      setup,
      signOut,
      refreshMe,
      subscribe,
      voice,
      serverUrl,
    ],
  );

  return (
    <SessionContext.Provider value={value}>
      {children}
      {/* Always present, so that what is put into it is announced. */}
      <p className="said" role="status">
        {said}
      </p>
    </SessionContext.Provider>
  );
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSession must be used inside SessionProvider');
  return value;
}

/** Narrowed accessor for views that only render once a session exists. */
export function useClient(): { client: RobbieClient; spaceIds: string[] } {
  const { client, spaceIds } = useSession();
  if (!client) throw new Error('No active session');
  return { client, spaceIds };
}

/** The transport recordings travel over — the host app's, or the SDK's by default. */
export function useVoiceTransport(): VoiceTransport {
  return useSession().voice;
}
