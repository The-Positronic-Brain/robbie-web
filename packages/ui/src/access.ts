/**
 * The rules of local accounts and private spaces (core ADR 0026), with no React in them.
 *
 * The server enforces every one of these. They are repeated here so a screen never offers
 * something that would be refused, and never guesses where a note should go.
 */
import type { MeResponse, RobbieClient } from '@robbie-brain/sdk';

export type Space = MeResponse['spaces'][number];
export type OrganizationRole = MeResponse['organizations'][number]['role'];
export type SpaceRole = Space['role'];

/** A reader's space would refuse every save, so it is never a destination. */
export const writableSpaces = <T extends { role: string }>(spaces: readonly T[]): T[] =>
  spaces.filter((space) => space.role !== 'reader');

/**
 * Where a new thing goes when nobody has said. The private space, when there is one; the only
 * space, when there is only one; otherwise nowhere ('') and the person has to choose.
 */
export function defaultDestination(
  spaces: readonly { id: string; role: string; kind?: string }[],
): string {
  const writable = writableSpaces(spaces);
  const personal = writable.find((space) => space.kind === 'personal');
  if (personal) return personal.id;
  return writable.length === 1 ? writable[0]!.id : '';
}

/** The choice stands while it can still be written to; otherwise the default applies. */
export function resolveDestination(
  spaces: readonly { id: string; role: string; kind?: string }[],
  chosen: string | null,
): string {
  return chosen && writableSpaces(spaces).some((space) => space.id === chosen)
    ? chosen
    : defaultDestination(spaces);
}

export function organizationRole(
  me: MeResponse | null,
  client: Pick<RobbieClient, 'organizationId'> | null,
): OrganizationRole | null {
  const organizations = me?.organizations ?? [];
  const current = organizations.find((o) => o.id === client?.organizationId) ?? organizations[0];
  return current?.role ?? null;
}

export const isAdministrator = (role: OrganizationRole | null): boolean =>
  role === 'owner' || role === 'admin';

const RANK: Record<OrganizationRole, number> = { guest: 0, member: 1, admin: 2, owner: 3 };

/** Nobody gives a role above their own. */
export const assignableRoles = (own: OrganizationRole): OrganizationRole[] =>
  (['guest', 'member', 'admin', 'owner'] as const).filter((role) => RANK[role] <= RANK[own]);

/** Nor administers somebody whose role is above their own. */
export const canAdminister = (own: OrganizationRole, target: OrganizationRole): boolean =>
  isAdministrator(own) && RANK[target] <= RANK[own];

export const MIN_PASSWORD = 12;

/** What is wrong with a new password, or null. Counted in characters, as the server does. */
export function passwordProblem(password: string, confirmation: string): string | null {
  const length = [...password].length;
  if (length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters.`;
  if (length > 256) return 'Use 256 characters or fewer.';
  if (password !== confirmation) return 'The two passwords are not the same.';
  return null;
}

interface Failure {
  status?: number;
  problem?: { retry_after_seconds?: number };
}

export function throttledMessage(seconds: number | undefined, now = new Date()): string {
  if (!seconds || seconds <= 0) return 'Too many attempts. Try again later.';
  const at = new Date(now.getTime() + seconds * 1000).toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
  });
  const wait =
    seconds < 60
      ? 'less than a minute'
      : `about ${Math.ceil(seconds / 60)} minute${seconds <= 60 ? '' : 's'}`;
  return `Too many attempts. Try again at ${at}, in ${wait}.`;
}

/**
 * What a failed sign-in says. One sentence for a wrong password, an unknown name and a disabled
 * account: the screen must not say which it was.
 */
export function signInFailure(error: unknown, mode: 'password' | 'setup' | 'token'): string {
  const failure = (error ?? {}) as Failure;
  if (failure.status === 429) return throttledMessage(failure.problem?.retry_after_seconds);
  if (failure.status === 401 || failure.status === 403) {
    if (mode === 'setup') return 'That setup code is not valid. Ask for a new one.';
    if (mode === 'token') return 'The server did not accept that token.';
    return 'That username or password is not correct.';
  }
  if (failure.status === 400) return 'The server did not accept that. Check what you typed.';
  if (failure.status === 404) {
    return 'That server does not offer local accounts. It may need updating.';
  }
  return 'Could not reach the server. Check the address and that it is running.';
}

/** What a failed invitation says. */
export function inviteFailure(error: unknown): string {
  const failure = (error ?? {}) as Failure;
  if (failure.status === 404) {
    return 'No account with that username was found. Ask them exactly how it is written.';
  }
  if (failure.status === 429) return throttledMessage(failure.problem?.retry_after_seconds);
  if (failure.status === 403) return 'Only an owner can invite people.';
  if (failure.status === 409) return 'They are already in this organization.';
  if (failure.status === 400) {
    return 'The server did not accept that. It may need updating to invite by username.';
  }
  return 'The invitation could not be sent. Try again.';
}

/** `192.168.1.20:8080` is how people write an address; the scheme is implied. */
export function normalizeServerUrl(value: string): string {
  const trimmed = value.trim().replace(/\/+$/, '');
  return !trimmed || trimmed.includes('://') ? trimmed : `http://${trimmed}`;
}

/** True when a password sent there could be read on the way. */
export function isExposedServer(value: string): boolean {
  try {
    const url = new URL(normalizeServerUrl(value));
    return url.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  } catch {
    return false;
  }
}
