import type { RobbieClient } from '@robbie-brain/sdk';

/**
 * Which sign-in each client was built for.
 *
 * Rust holds one credential at a time, so a request has to say which one it expects. Without
 * that, work begun by one person (a recording still uploading) would be finished with the
 * next person's credential.
 */
const sessions = new WeakMap<RobbieClient, number>();

export function bindSession(client: RobbieClient, session: number): RobbieClient {
  sessions.set(client, session);
  return client;
}

export function sessionOf(client: RobbieClient): number {
  const session = sessions.get(client);
  if (session === undefined) throw new Error('This client is not signed in.');
  return session;
}
