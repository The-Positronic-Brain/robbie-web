import { listen } from '@tauri-apps/api/event';
import { RobbieClient, RobbieError } from '@robbie-brain/sdk';
import {
  rememberTransport,
  SignOutIncomplete,
  type ChangeNotification,
  type SessionAdapter,
} from '@robbie-brain/ui';
import { bridge, type SessionStatus, type SignInOutcome } from './bridge';
import { bindSession, sessionOf } from './client-session';
import { desktopVoiceTransport } from './desktop-voice';

/**
 * The desktop's session adapter.
 *
 * The token is never here. It is held by the Tauri process, which attaches it on the way out;
 * this file supplies `RobbieClient` with a `fetchImpl` that forwards method, path and body
 * across the IPC boundary and hands back the response. The SDK is otherwise untouched, so the
 * desktop and the web run the same client against the same contracts.
 *
 * The web app has no equivalent option — a browser tab must hold the credential it sends — so
 * this is the one place where the desktop is meaningfully safer than the browser, and it is
 * worth the indirection.
 */

/** `RobbieClient` builds absolute URLs; only the path and query survive the crossing. */
function pathOf(url: string): string {
  const parsed = new URL(url);
  return `${parsed.pathname}${parsed.search}`;
}

const bridgeFetch =
  (session: number, onExpired: () => void): typeof fetch =>
  async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const body = typeof init?.body === 'string' ? init.body : null;

    const response = await bridge
      .request(init?.method ?? 'GET', pathOf(url), body, session)
      .catch((cause: unknown) => {
        // An IPC refusal is a real failure, not an HTTP status. Shaping it as one keeps the
        // SDK's error path — Problem Details in, RobbieError out — working unchanged.
        throw new Error(typeof cause === 'string' ? cause : 'The bridge refused that request.');
      });

    if (response.status === 401) onExpired();
    // A Response with status 204 may not have a body, not even an empty one.
    return new Response(response.status === 204 ? null : response.body, {
      status: response.status,
      headers: { 'content-type': 'application/json' },
    });
  };

/** Which server each client's session is with. */
const servers = new WeakMap<RobbieClient, string>();

/** A client for the session Rust just reported, or null when it reports none. */
function clientFor(status: SessionStatus, onExpired: () => void): RobbieClient | null {
  const { connected, base_url: baseUrl, organization_id: organizationId, session } = status;
  if (!connected || !baseUrl || !organizationId) return null;
  const fetchImpl = bridgeFetch(session, onExpired);
  const client = bindSession(
    new RobbieClient({
      // Only the origin is used, to turn paths into absolute URLs. The request itself is made
      // by the Rust side against the server it holds credentials for.
      baseUrl,
      organizationId,
      fetchImpl,
    }),
    session,
  );
  rememberTransport(client, fetchImpl);
  servers.set(client, baseUrl);
  return client;
}

async function signOut(): Promise<void> {
  const outcome = await bridge.signOut();
  if (!outcome.stored_removed) {
    throw new SignOutIncomplete(
      'Sign-out is not complete: the saved sign-in on this computer could not be deleted. ' +
        (outcome.session_ended
          ? 'The server has ended the session.'
          : 'Restarting the app may sign you back in.') +
        ' Check that the app can write to its data folder, then sign in and sign out again.',
    );
  }
  if (outcome.server_unreachable) throw new Error('The server could not be told.');
}

/** Turns what Rust reports about a password or setup-code sign-in into a client or an error. */
function opened(outcome: SignInOutcome, onExpired: () => void): RobbieClient {
  const client = outcome.problem === null ? clientFor(outcome.session, onExpired) : null;
  if (!client) {
    let problem: { title?: string; retry_after_seconds?: number } = {};
    try {
      problem = JSON.parse(outcome.problem ?? '{}') as typeof problem;
    } catch {
      /* not Problem Details: the status says enough */
    }
    throw new RobbieError({
      type: 'about:blank',
      title: 'Sign-in failed',
      ...problem,
      status: outcome.status,
    });
  }
  return client;
}

function serverOf(input: { serverUrl?: string }): string {
  const serverUrl = (input.serverUrl ?? '').trim().replace(/\/+$/, '');
  if (!serverUrl) throw new Error('Enter the address of your Brain Server.');
  return serverUrl;
}

/** How many parts of the interface are listening for changes. */
let listening = 0;

export const desktopSessionAdapter: SessionAdapter = {
  // Recordings do not go through the SDK here: the credential is in Rust, so the bytes are too.
  voice: desktopVoiceTransport,

  serverUrl: (client) => servers.get(client) ?? null,

  async restore(onExpired) {
    return clientFor(await bridge.sessionStatus(), onExpired);
  },

  async signIn(input, onExpired) {
    // Rust verifies the credentials against GET /v1/me before storing them, so a failure here
    // is a real rejection rather than a token written to disk that will fail later.
    const status = await bridge.signIn(serverOf(input), input.token, input.organizationId);
    const client = clientFor(status, onExpired);
    if (!client) throw new Error('The Brain Server did not accept that token.');
    return client;
  },

  // Rust signs in itself and keeps the token: the WebView never sees it.
  async login(input, onExpired) {
    return opened(await bridge.login(serverOf(input), input.username, input.password), onExpired);
  },

  async setup(input, onExpired) {
    return opened(await bridge.setup(serverOf(input), input.code, input.password), onExpired);
  },

  signOut,

  // The server has already refused the token; only the local copy is left to remove. The one
  // failure worth telling is a copy that stays.
  async forget() {
    await signOut().catch((cause: unknown) => {
      if (cause instanceof SignOutIncomplete) throw cause;
    });
  },

  subscribe(client, spaceIds, onChange) {
    listening += 1;
    // The change stream authenticates through the query string (§17.2), which would mean
    // handing the token to the WebView. So Rust holds the socket and re-emits frames as Tauri
    // events; delivery stays best-effort either way. Rust keeps one stream per session and
    // scope, so asking again is free and brings back one that dropped.
    void bridge.realtimeStart([...spaceIds], sessionOf(client));
    const stopping = listen<ChangeNotification & { type?: string }>('brain://change', (event) => {
      if (event.payload.type === 'change') onChange(event.payload);
    });

    return () => {
      void stopping.then((unlisten) => unlisten());
      // One stream serves every listener; it stops with the last of them.
      listening -= 1;
      if (listening === 0) void bridge.realtimeStop();
    };
  },
};
