/** What a corrected note means for the claims made from it (ADR 0028), in words and rules. */
import { readableStatement } from './voices.ts';

/** Why an accept did not go through, when the answer means "look again". Null otherwise. */
export function acceptRefusal(status: number | undefined, stored: string): string | null {
  const statement = readableStatement(stored);
  if (status === 409) {
    return `“${statement}” was not accepted: its note was corrected since you saw it. Read it again, then decide.`;
  }
  if (status === 400 || status === 404) {
    return `“${statement}” is no longer waiting: a newer reading may have replaced it.`;
  }
  return null;
}

/** How many times one press asks again before leaving the rest for later. */
export const REREAD_ROUNDS = 20;

export interface Reread {
  notes: number;
  marked: number;
  doubted: number;
  more: boolean;
}

/** Asks for corrected notes to be read again while the server says there are more. */
export async function rereadAll(
  read: () => Promise<Reread>,
  wanted: () => boolean = () => true,
): Promise<Reread> {
  const total: Reread = { notes: 0, marked: 0, doubted: 0, more: true };
  for (let round = 0; round < REREAD_ROUNDS && total.more && wanted(); round += 1) {
    const answer = await read();
    total.notes += answer.notes;
    total.marked += answer.marked;
    total.doubted += answer.doubted;
    total.more = answer.more;
  }
  return total;
}

export function rereadWords({ notes, marked, doubted, more }: Reread): string {
  const parts = [
    notes === 0
      ? 'No notes needed to be queued.'
      : `${notes} ${notes === 1 ? 'note' : 'notes'} queued to be read again.`,
  ];
  if (marked > 0) {
    parts.push(`${marked} ${marked === 1 ? 'proposal' : 'proposals'} marked to check.`);
  }
  if (doubted > 0) {
    parts.push(`${doubted} accepted ${doubted === 1 ? 'claim' : 'claims'} put in doubt.`);
  }
  if (more) parts.push('More remain; run it again later.');
  return parts.join(' ');
}

/** Events that mean a corrected note has been read again; marking alone is not one. */
export const isRefreshed = (eventType: string | undefined): boolean =>
  ['claim.proposed', 'claim.superseded', 'claim.source_confirmed'].includes(eventType ?? '');
