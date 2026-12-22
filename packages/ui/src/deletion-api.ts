/**
 * The two calls of note deletion.
 *
 * TODO(SDK 0.1.8): remove the fallback request and `rememberTransport` (with its callers in the
 * web and desktop session adapters) and call `client.noteDeletion` and `client.deleteNote`.
 */
import { RobbieError, type RobbieClient } from '@robbie-brain/sdk';

export interface NoteDeletion {
  can_delete: boolean;
  claims_deleted: number;
  claims_flagged: number;
  missions: number;
}

export type NoteDeleted = Pick<NoteDeletion, 'claims_deleted' | 'claims_flagged'>;

// The SDK keeps its transport to itself: the desktop's carries the credential.
const transports = new WeakMap<RobbieClient, typeof fetch>();

export function rememberTransport(client: RobbieClient, send: typeof fetch): RobbieClient {
  transports.set(client, send);
  return client;
}

export async function request<T>(
  client: RobbieClient,
  method: 'GET' | 'DELETE' | 'PATCH' | 'POST',
  path: string,
  json?: unknown,
): Promise<T> {
  const send = transports.get(client) ?? fetch.bind(globalThis);
  const response = await send(new URL(path, client.baseUrl).toString(), {
    method,
    headers: {
      ...(client.token ? { authorization: `Bearer ${client.token}` } : {}),
      'x-robbie-organization': client.organizationId,
      ...(json === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(json === undefined ? {} : { body: JSON.stringify(json) }),
  });
  const text = await response.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    // A proxy's error page: the status says enough.
  }
  if (!response.ok || body === null) {
    throw new RobbieError(
      (body as ConstructorParameters<typeof RobbieError>[0] | null) ?? {
        type: 'about:blank',
        title: 'Request failed',
        status: response.status,
      },
    );
  }
  return body as T;
}

const evidence = (id: string) => `/v1/evidence/${encodeURIComponent(id)}`;

export const noteDeletion = (client: RobbieClient, id: string) =>
  request<NoteDeletion>(client, 'GET', `${evidence(id)}/deletion`);

export const deleteNote = (client: RobbieClient, id: string) =>
  request<NoteDeleted>(client, 'DELETE', evidence(id));
