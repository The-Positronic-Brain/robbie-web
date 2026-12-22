import { RobbieClient } from '@robbie-brain/sdk';
import {
  endSession,
  rememberTransport,
  signInWithPassword,
  signInWithSetupCode,
  type ChangeNotification,
  type SessionAdapter,
} from '@robbie-brain/ui';

/**
 * The browser's session adapter (spec §17.2, §7.5).
 *
 * The token lives in sessionStorage, not localStorage: it should not outlive the tab. The
 * base URL is always the page's own origin, because both the Vite dev server and the
 * production container proxy `/v1` to the Brain Server — the browser never makes a
 * cross-origin request, so no CORS policy has to be widened to accommodate it.
 */

const STORAGE_KEY = 'robbie.session.v1';

interface StoredSession {
  token: string;
  organizationId: string;
}

function read(): StoredSession | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as StoredSession) : null;
  } catch {
    // A private window or blocked storage must not break the app; it just means signing in
    // again on reload.
    return null;
  }
}

/** Tells the session when the server stops accepting this client's token. */
const watching =
  (onExpired: () => void): typeof fetch =>
  async (input, init) => {
    const response = await fetch(input, init);
    if (response.status === 401) onExpired();
    return response;
  };

const clientFor = (session: StoredSession, onExpired: () => void) => {
  const fetchImpl = watching(onExpired);
  return rememberTransport(
    new RobbieClient({
      baseUrl: window.location.origin,
      token: session.token,
      organizationId: session.organizationId,
      fetchImpl,
    }),
    fetchImpl,
  );
};

function keep(session: StoredSession, onExpired: () => void): RobbieClient {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Storage unavailable — the session still works for this page load.
  }
  return clientFor(session, onExpired);
}

function forget(): void {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    /* nothing to clear */
  }
}

const here = () => ({ baseUrl: window.location.origin });

export const webSessionAdapter: SessionAdapter = {
  restore(onExpired) {
    const stored = read();
    return Promise.resolve(stored ? clientFor(stored, onExpired) : null);
  },

  signIn(input, onExpired) {
    const session = { token: input.token.trim(), organizationId: input.organizationId.trim() };
    return Promise.resolve(keep(session, onExpired));
  },

  async login({ username, password }, onExpired) {
    const session = await signInWithPassword(here(), username, password);
    return keep(
      { token: session.access_token, organizationId: session.organization_id },
      onExpired,
    );
  },

  async setup({ code, password }, onExpired) {
    const session = await signInWithSetupCode(here(), code, password);
    return keep(
      { token: session.access_token, organizationId: session.organization_id },
      onExpired,
    );
  },

  async signOut(client) {
    forget();
    if (!client) return;
    try {
      await endSession(client);
    } catch (cause) {
      // An answer from the server (a developer token has no session to end, or this one had
      // already ended) is fine; only silence leaves it open.
      const status = (cause as { status?: number }).status;
      if (status === undefined || status >= 500) throw cause;
    }
  },

  forget() {
    forget();
    return Promise.resolve();
  },

  subscribe(client, spaceIds, onChange) {
    let socket: WebSocket | null = null;
    let cancelled = false;

    // The ticket is minted over the authenticated REST call, then spent on the socket. Two
    // round trips instead of one, which is the price of keeping the token out of the URL.
    void client
      .realtimeTicket(spaceIds)
      .then(({ ticket }) => {
        if (cancelled) return;
        socket = new WebSocket(client.realtimeUrl(ticket));
        socket.onmessage = (event) => {
          const message = JSON.parse(String(event.data)) as ChangeNotification & { type?: string };
          if (message.type === 'change') onChange(message);
        };
      })
      .catch(() => {
        // No realtime: counts are still correct on navigation.
      });

    return () => {
      cancelled = true;
      socket?.close();
    };
  },
};
