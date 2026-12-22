/**
 * Notes and the missions they belong to (core ADR 0027), with no React in them.
 */
import type { MissionSuggestionList, NoteMissions } from '@robbie-brain/sdk';

export type SuggestionReason = NoteMissions['suggested'][number]['reason'];
export type SuggestedItem = MissionSuggestionList['items'][number];

/** A server from before these routes answers 404 to the list itself. */
export const isMissingRoute = (error: unknown): boolean =>
  (error as { status?: number } | null)?.status === 404;

const quoted = (terms: readonly string[]) => terms.map((term) => `“${term}”`).join(', ');

/** Why the server suggests it, as a sentence a person can check against the note. */
export function reasonWords(reason: SuggestionReason): string {
  const claim = reason.claim ? ` The claim: “${reason.claim.statement}”` : '';
  switch (reason.kind) {
    case 'entity':
      return `It names ${reason.entity?.name ?? quoted(reason.terms)}, which the mission is about.${claim}`;
    case 'name':
      return `It says ${quoted(reason.terms)}, which is the mission’s name or close to it.`;
    case 'topic':
      return `It talks about ${quoted(reason.terms)}, as an accepted claim about ${reason.entity?.name ?? 'the mission'} does.${claim}`;
    case 'wording':
      return `It shares the words ${quoted(reason.terms)} with the mission.`;
    default:
      return reason.terms.length > 0 ? `Because of ${quoted(reason.terms)}.` : '';
  }
}

/**
 * Every page of the notes waiting for a decision. A page may be empty and still have a next
 * one, so only a null cursor ends it; a cursor seen twice ends it too, rather than never.
 */
export async function eachSuggestionPage(
  read: (cursor: string | undefined) => Promise<MissionSuggestionList>,
  onPage: (items: SuggestedItem[]) => void,
  wanted: () => boolean = () => true,
): Promise<void> {
  const seen = new Set<string>();
  let cursor: string | undefined;
  for (;;) {
    const page = await read(cursor);
    if (!wanted()) return;
    onPage(page.items);
    if (page.next_cursor === null || seen.has(page.next_cursor)) return;
    cursor = page.next_cursor;
    seen.add(cursor);
  }
}

/** A null preview before the text has been scanned means it is not ready to be shown. */
export function previewWords(preview: string | null, ingestState: string): string {
  if (preview) return preview;
  return ['received', 'stored', 'parsed'].includes(ingestState) ? 'Still being processed' : '';
}
