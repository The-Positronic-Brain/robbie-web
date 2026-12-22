/** What deleting a note says and means on screen, with no React in it. */
import type { NoteDeletion } from './deletion-api.ts';

export interface ChangeLike {
  eventType?: string;
}

const DELETION = /^(capture|evidence|note)\.(deleted|erased)$/;

const MOVE = /^mission\.(moved(_\w+)?|arrived)$/;
const RENAME = /^(capture|evidence|note)\.renamed$/;

/**
 * A deletion changes a note and the claims that rested on it, so listeners hear it as both,
 * whatever the server calls the event.
 */
export function asHeard<T extends ChangeLike>(change: T): ChangeLike[] {
  const type = change.eventType ?? '';
  if (MOVE.test(type)) return [{ eventType: 'mission.moved' }];
  if (RENAME.test(type)) return [{ eventType: 'capture.renamed' }];
  return DELETION.test(type)
    ? [{ eventType: 'capture.deleted' }, { eventType: 'claim.deleted' }]
    : [change];
}

const count = (n: number, one: string, many: string) => (n === 1 ? one : `${n} ${many}`);

/** The dialog's body: what is erased, then only the consequences that apply. */
export function deletionLines(
  effect: NoteDeletion,
  note: { audio: boolean; organization: string | null },
): string[] {
  const what = note.audio ? 'Its recording and text are' : 'Its text is';
  const who = note.organization ? `, for everybody in ${note.organization}` : '';
  const { claims_deleted: gone, claims_flagged: flagged, missions } = effect;
  return [
    `${what} erased for good${who}.`,
    ...(gone > 0
      ? [
          count(
            gone,
            '1 claim that came only from it is deleted too.',
            'claims that came only from it are deleted too.',
          ),
        ]
      : []),
    ...(flagged > 0
      ? [
          count(
            flagged,
            '1 claim with other sources stays, marked for you to check.',
            'claims with other sources stay, marked for you to check.',
          ),
        ]
      : []),
    ...(missions > 0
      ? [`It is removed from ${missions === 1 ? '1 mission' : `${missions} missions`}.`]
      : []),
  ];
}

export function failureWords(error: unknown): string {
  const status = (error as { status?: number } | null)?.status;
  if (status === 403) return 'This note is not yours to delete.';
  if (status !== undefined) {
    return `The note was not deleted: ${(error as Error).message}`;
  }
  return 'The note was not deleted: the server could not be reached.';
}

/**
 * Why a claim is in doubt, as the server wrote it. A bare code for a deleted source is put into
 * words.
 */
export function doubtWords(reason: string): string {
  return /^[a-z_.]*delet[a-z_.]*$/.test(reason) ? 'One of its sources was deleted.' : reason;
}
