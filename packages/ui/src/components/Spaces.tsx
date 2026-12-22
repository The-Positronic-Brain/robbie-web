/**
 * Spaces on screen: where something will be saved, which ones a list shows, and the label that
 * says where a row lives. Two different things on purpose: filtering a list never changes where
 * the next note goes.
 */
import { useId, useMemo, useState } from 'react';
import { Lock, Users } from 'lucide-react';
import { useSession } from '../session';
import { resolveDestination, writableSpaces, type Space } from '../access';

export const SpaceIcon = ({ kind, size = 14 }: { kind: string; size?: number }) =>
  kind === 'personal' ? (
    <Lock size={size} aria-hidden="true" />
  ) : (
    <Users size={size} aria-hidden="true" />
  );

const optionLabel = (space: Space) =>
  `${space.name} (${space.kind === 'personal' ? 'only you' : 'shared'})`;

/** The destination of one form. `spaceId` is '' while the person still has to choose. */
export function useDestination() {
  const { me } = useSession();
  const [chosen, setSpaceId] = useState<string | null>(null);
  const spaces = writableSpaces(me?.spaces ?? []);
  const spaceId = resolveDestination(me?.spaces ?? [], chosen);
  const space = spaces.find((s) => s.id === spaceId) ?? null;
  return { spaces, spaceId, space, setSpaceId };
}

export function Destination({
  destination,
  label = 'Save to',
  disabled,
}: {
  destination: ReturnType<typeof useDestination>;
  label?: string;
  disabled?: boolean;
}) {
  const id = useId();
  const { spaces, spaceId, space, setSpaceId } = destination;
  if (spaces.length === 0) return null;

  if (spaces.length === 1 && space) {
    return (
      <p className="destination">
        <span className="destination__label">{label}</span>
        <span className="destination__only">
          <SpaceIcon kind={space.kind} /> {optionLabel(space)}
        </span>
      </p>
    );
  }

  return (
    <div className="destination">
      <label className="destination__label" htmlFor={id}>
        {label}
      </label>
      {space ? <SpaceIcon kind={space.kind} /> : null}
      <select
        id={id}
        className="select destination__select"
        value={spaceId}
        disabled={disabled}
        required
        onChange={(event) => setSpaceId(event.target.value)}
      >
        {spaceId ? null : <option value="">Choose a space…</option>}
        {spaces.map((option) => (
          <option key={option.id} value={option.id}>
            {optionLabel(option)}
          </option>
        ))}
      </select>
    </div>
  );
}

/** What a list shows. `ids` is what to ask the server for. */
export function useViewScope() {
  const { me, spaceIds } = useSession();
  const [chosen, setScope] = useState('');
  const scope = me?.spaces.some((space) => space.id === chosen) ? chosen : '';
  const ids = useMemo(() => (scope ? [scope] : spaceIds), [scope, spaceIds]);
  return { scope, setScope, ids };
}

export function SpaceFilter({ view }: { view: ReturnType<typeof useViewScope> }) {
  const { me } = useSession();
  const id = useId();
  const spaces = me?.spaces ?? [];
  if (spaces.length < 2) return null;
  return (
    <div className="spacefilter">
      <label htmlFor={id}>Showing</label>
      <select
        id={id}
        className="select destination__select"
        value={view.scope}
        onChange={(event) => view.setScope(event.target.value)}
      >
        <option value="">All spaces</option>
        {spaces.map((space) => (
          <option key={space.id} value={space.id}>
            {space.name}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Which space a row lives in. Nothing when there is only one to be in. */
export function SpaceTag({ spaceId }: { spaceId: string | null | undefined }) {
  const { me } = useSession();
  const spaces = me?.spaces ?? [];
  const space = spaces.find((s) => s.id === spaceId);
  if (!space || spaces.length < 2) return null;
  return (
    <span className="spacetag">
      <SpaceIcon kind={space.kind} size={12} />
      <span className="visually-hidden">Space: </span>
      {space.name}
    </span>
  );
}
