/**
 * How organizations read on screen. What the server calls a space is shown to people as an
 * organization, and a person's own space as Personal. No React in here.
 */
export const PERSONAL_NAME = 'Personal';

interface SpaceLike {
  id: string;
  name: string;
  kind?: string | undefined;
  created_at?: string | undefined;
}

/** How many colours there are for organizations (see `graph/theme.ts`). */
export const ORGANIZATION_COLOURS = 6;

/** Personal first, then the organizations oldest first: the order that also picks colours. */
export function orderSpaces<T extends SpaceLike>(spaces: readonly T[]): T[] {
  const personal = spaces.filter((space) => space.kind === 'personal');
  const shared = spaces
    .filter((space) => space.kind !== 'personal')
    .sort(
      (a, b) => (a.created_at ?? '').localeCompare(b.created_at ?? '') || (a.id < b.id ? -1 : 1),
    );
  return [...personal, ...shared];
}

/** The palette index of an organization, or null for Personal, which is neutral. */
export function colourSlot(spaces: readonly SpaceLike[], id: string): number | null {
  const shared = orderSpaces(spaces).filter((space) => space.kind !== 'personal');
  const index = shared.findIndex((space) => space.id === id);
  return index < 0 ? null : index % ORGANIZATION_COLOURS;
}

export const colourVariable = (slot: number | null): string =>
  slot === null ? 'var(--org-personal)' : `var(--org-${slot})`;

export const ALL = 'all';

/** The organization the graph shows: the remembered one while it can be, otherwise Personal. */
export function graphScope(spaces: readonly SpaceLike[], remembered: string | null): string {
  if (remembered === ALL && spaces.length > 1) return ALL;
  if (remembered && spaces.some((space) => space.id === remembered)) return remembered;
  return orderSpaces(spaces)[0]?.id ?? ALL;
}

/** What a new mission's form says about who will see it: a draft is as visible as any other. */
export function draftWords(space: { kind?: string; name: string } | null): string {
  const who = !space
    ? ''
    : space.kind === 'personal'
      ? ' Only you can see it.'
      : ` Everybody in ${space.name} can see it, draft or not.`;
  return `It starts as a draft.${who}`;
}
