/**
 * Notes and the missions they belong to (core ADR 0027), with no React in them.
 */
import type { MissionSuggestionList, NoteMissions } from '@robbie-brain/sdk';
import { readableStatement } from './voices.ts';

export type SuggestionReason = NoteMissions['suggested'][number]['reason'];
export type SuggestedItem = MissionSuggestionList['items'][number];

/** A server from before these routes answers 404 to the list itself. */
export const isMissingRoute = (error: unknown): boolean =>
  (error as { status?: number } | null)?.status === 404;

const quoted = (terms: readonly string[]) => terms.map((term) => `“${term}”`).join(', ');

/** Why the server suggests it, as a sentence a person can check against the note. */
export function reasonWords(reason: SuggestionReason): string {
  const claim = reason.claim ? ` The claim: “${readableStatement(reason.claim.statement)}”` : '';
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

/** The most spaces one request for suggestions may name. */
export const SUGGESTION_SPACES = 10;

/**
 * The notes waiting for a decision across any number of spaces: asked for in batches the server
 * accepts, each followed by its own cursor. A page may be empty and still have a next one, so
 * only a null cursor ends a batch; a cursor seen twice ends it too, rather than never.
 *
 * `bound` stops early, for a count that must not read everything: after `enough` notes, or
 * `requests` requests. `more` says something was left unread.
 */
export async function readSuggestions(
  spaceIds: readonly string[],
  read: (spaceIds: string[], cursor: string | undefined) => Promise<MissionSuggestionList>,
  bound: { enough?: number; requests?: number } = {},
  wanted: () => boolean = () => true,
  onPage: (items: SuggestedItem[]) => void = () => {},
): Promise<{ items: SuggestedItem[]; more: boolean }> {
  const found = new Map<string, SuggestedItem>();
  const newestFirst = () =>
    [...found.values()].sort((a, b) => b.created_at.localeCompare(a.created_at));
  const waiting: { ids: string[]; cursor?: string; seen: Set<string> }[] = [];
  for (let at = 0; at < spaceIds.length; at += SUGGESTION_SPACES) {
    waiting.push({ ids: spaceIds.slice(at, at + SUGGESTION_SPACES), seen: new Set() });
  }

  // In turns, so a bound does not leave the later spaces unasked while the first is long.
  let requests = 0;
  while (waiting.length > 0) {
    if (found.size >= (bound.enough ?? Infinity)) break;
    if (requests >= (bound.requests ?? Infinity)) break;
    const batch = waiting.shift()!;
    const page = await read(batch.ids, batch.cursor);
    requests += 1;
    if (!wanted()) break;
    for (const item of page.items) found.set(item.evidence_id, item);
    if (page.items.length > 0) onPage(newestFirst());
    const next = page.next_cursor;
    if (next !== null && !batch.seen.has(next)) {
      batch.seen.add(next);
      waiting.push({ ...batch, cursor: next });
    }
  }
  return { items: newestFirst(), more: waiting.length > 0 };
}

/** A null preview before the text has been scanned means it is not ready to be shown. */
export function previewWords(preview: string | null, ingestState: string): string {
  if (preview) return preview;
  return ['received', 'stored', 'parsed'].includes(ingestState) ? 'Still being processed' : '';
}

interface Listed {
  id: string;
  captured_at: string;
}

/**
 * The rows to show after reading the newest page again, newest first as the server orders them.
 * What was loaded further down stays. A loaded row that the page should hold and does not was
 * removed; further down, that is not known until it is read again. Null when the page is all
 * there is to keep: it is the whole list, or so much is new that rows would be missing between.
 */
export function olderThanPage<T extends Listed>(
  loaded: readonly T[],
  page: readonly Listed[],
  moreAfterPage: boolean,
): T[] | null {
  const last = page.at(-1);
  if (!moreAfterPage || !last) return null;
  const fresh = new Set(page.map((n) => n.id));
  if (!loaded.some((n) => fresh.has(n.id))) return null;
  const end = Date.parse(last.captured_at);
  return loaded.filter((n) => {
    const at = Date.parse(n.captured_at);
    return !fresh.has(n.id) && (at < end || (at === end && n.id < last.id));
  });
}
