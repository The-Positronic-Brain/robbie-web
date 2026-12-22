/**
 * Organizations and Personal on screen: where something will be saved, which ones a list shows, and the label that
 * says where a row lives. Two different things on purpose: filtering a list never changes where
 * the next note goes.
 */
import { useId, useMemo, useState } from 'react';
import { Lock, Users } from 'lucide-react';
import { useSession } from '../session';
import { resolveDestination, writableSpaces, type Space } from '../access';
import { colourSlot, colourVariable, orderSpaces } from '../organizations.ts';

export const SpaceIcon = ({
  kind,
  size = 14,
  colour,
}: {
  kind: string;
  size?: number;
  colour?: string | undefined;
}) =>
  kind === 'personal' ? (
    <Lock size={size} aria-hidden="true" color={colour} />
  ) : (
    <Users size={size} aria-hidden="true" color={colour} />
  );

/** The mark of an organization's colour. Its name is always written next to it. */
export function OrganizationDot({ spaceId }: { spaceId: string }) {
  const { me } = useSession();
  return (
    <span
      className="orgdot"
      aria-hidden="true"
      style={{ background: colourVariable(colourSlot(me?.spaces ?? [], spaceId)) }}
    />
  );
}

const optionLabel = (space: Space) =>
  `${space.name} (${space.kind === 'personal' ? 'only you' : 'shared'})`;

/**
 * The destination of one form. `spaceId` is '' while the person still has to choose. `preferred`
 * is where it starts, when that can be written to, until the person picks in the form.
 */
export function useDestination(preferred = '') {
  const { me } = useSession();
  const [chosen, setSpaceId] = useState<string | null>(null);
  const spaces = orderSpaces(writableSpaces(me?.spaces ?? []));
  const spaceId = resolveDestination(me?.spaces ?? [], chosen ?? preferred);
  const space = spaces.find((s) => s.id === spaceId) ?? null;
  return { spaces, spaceId, space, setSpaceId };
}

export function Destination({
  destination,
  label = 'Save to',
  placeholder = 'Choose where to save…',
  disabled,
}: {
  destination: ReturnType<typeof useDestination>;
  label?: string;
  placeholder?: string;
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
        {spaceId ? null : <option value="">{placeholder}</option>}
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
  const spaces = orderSpaces(me?.spaces ?? []);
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
        <option value="">All</option>
        {spaces.map((space) => (
          <option key={space.id} value={space.id}>
            {space.name}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Which organization a row belongs to. Nothing when there is only one to be in. */
export function SpaceTag({ spaceId }: { spaceId: string | null | undefined }) {
  const { me } = useSession();
  const spaces = me?.spaces ?? [];
  const space = spaces.find((s) => s.id === spaceId);
  if (!space || spaces.length < 2) return null;
  return (
    <span className="spacetag">
      <SpaceIcon
        kind={space.kind}
        size={12}
        colour={colourVariable(colourSlot(spaces, space.id))}
      />
      <span className="visually-hidden">Kept in: </span>
      {space.name}
    </span>
  );
}
