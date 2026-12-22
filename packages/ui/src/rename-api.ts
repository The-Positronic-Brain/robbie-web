/**
 * Naming a note.
 *
 * TODO(SDK 0.1.8): call `client.renameNote` instead, and drop this file's request.
 */
import type { RobbieClient } from '@robbie-brain/sdk';
import { request } from './deletion-api.ts';

export interface Renamed {
  title: string | null;
  title_is_auto: boolean;
}

export const MAX_NAME = 500;

/** As the server takes it: no control characters, trimmed, and null for the automatic name. */
export const givenName = (typed: string): string | null =>
  typed.replace(/\p{Cc}+/gu, ' ').trim() || null;

export const renameNote = (client: RobbieClient, id: string, typed: string) =>
  request<Renamed>(client, 'PATCH', `/v1/evidence/${encodeURIComponent(id)}`, {
    title: givenName(typed),
  });

const NOBODY = '00000000-0000-7000-8000-000000000000';
const routes = new WeakMap<RobbieClient, Promise<boolean>>();

/**
 * Whether the server can rename at all, asked once by naming a note that does not exist. A
 * server without the route says that the route is missing; one with it, that the note is.
 */
export function canRename(client: RobbieClient): Promise<boolean> {
  let known = routes.get(client);
  if (!known) {
    known = renameNote(client, NOBODY, '').then(
      () => true,
      (cause: unknown) => {
        const problem = (cause as { problem?: { statusCode?: number; message?: string } }).problem;
        return !(problem?.statusCode === 404 && problem.message?.startsWith('Route '));
      },
    );
    routes.set(client, known);
  }
  return known;
}
