import { SignIn } from '@robbie-brain/ui';

/**
 * Connecting this computer to a Brain Server.
 *
 * Unlike the web app, the desktop has to ask *which* server: it is not served by one, and
 * §21 expects a personal server that may be on this machine, on a home network, or on a VPS.
 * The address is remembered; the username and password are not.
 */
const SERVER_KEY = 'robbie.server';

function lastServer(): string {
  try {
    return localStorage.getItem(SERVER_KEY) ?? 'http://127.0.0.1:8080';
  } catch {
    return 'http://127.0.0.1:8080';
  }
}

function remember(url: string): void {
  try {
    localStorage.setItem(SERVER_KEY, url);
  } catch {
    /* typed again next time */
  }
}

export function Connect() {
  return (
    <SignIn
      server={{ initial: lastServer(), remember }}
      footnote={
        'Your session is kept in this app’s config directory with owner-only permissions, and ' +
        'never handed to the interface: requests are made by the app itself.'
      }
    />
  );
}
