/** What moving a mission says on screen, with no React in it. */
import type { MoveEffect } from './move-api.ts';

export interface Place {
  name: string;
  kind: string;
}

const stay = (n: number, one: string, many: string, source: string) =>
  n === 0
    ? []
    : [
        n === 1
          ? `1 ${one} stays in ${source} and leaves the mission.`
          : `${n} ${many} stay in ${source} and leave the mission.`,
      ];

export function moveLines(effect: MoveEffect, source: Place, target: Place): string[] {
  const shared = source.kind !== 'personal';
  return [
    target.kind === 'personal'
      ? 'Only you will see it.'
      : `Everybody in ${target.name} will see it, with its questions, decisions and history.`,
    ...(shared ? [`People in ${source.name} will no longer see it.`] : []),
    ...stay(effect.notes_unlinked, 'note', 'notes', source.name),
    ...stay(effect.claims_unlinked, 'claim', 'claims', source.name),
    ...(effect.notes_unlinked > 0
      ? ['Links to those notes are not restored if you move it back.']
      : []),
  ];
}

export function moveFailure(error: unknown): string {
  const status = (error as { status?: number } | null)?.status;
  if (status === undefined) return 'The mission was not moved: the server could not be reached.';
  if (status === 404) return 'The mission or that organization is no longer available to you.';
  return `The mission was not moved: ${(error as Error).message}`;
}
