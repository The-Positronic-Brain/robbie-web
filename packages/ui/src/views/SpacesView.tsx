/** A person's private space, the shared ones, and who is in them (core ADR 0026). */
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { Person, SpaceMember } from '@robbie-brain/contracts';
import { Lock, Users } from 'lucide-react';
import { useClient, useSession } from '../session';
import {
  addMember,
  createSpace,
  invitablePeople,
  leaveSpace,
  removeMember,
  setMemberRole,
  spaceMembers,
} from '../accounts';
import { organizationRole, type Space, type SpaceRole } from '../access';
import { Empty, ErrorNote, Loading, Panel } from '../components/Bits';
import { Confirm } from '../components/Confirm';
import { Glyph } from '../components/Glyph';

const ROLES: Record<SpaceRole, string> = {
  owner: 'Owner',
  editor: 'Editor',
  contributor: 'Contributor',
  reader: 'Reader (cannot save)',
};

export function Spaces() {
  const { client } = useClient();
  const { me, refreshMe } = useSession();
  const canCreate = organizationRole(me, client) !== 'guest';

  // Somebody else may have added or removed this person since they signed in.
  useEffect(() => {
    void refreshMe().catch(() => undefined);
  }, [refreshMe]);

  const personal = (me?.spaces ?? []).filter((space) => space.kind === 'personal');
  const shared = (me?.spaces ?? []).filter((space) => space.kind !== 'personal');

  return (
    <>
      <div className="page-head">
        <div className="page-head__title">
          <Glyph shape="circle" tone="accent" icon={Users} size={44} />
          <div>
            <h1>Spaces</h1>
            <p className="muted measure">
              Every note lives in one space. Your private space is yours alone; a shared one is read
              by everybody in it.
            </p>
          </div>
        </div>
      </div>

      <Panel title="Private">
        {personal.length === 0 ? (
          <p className="muted">This account has no private space.</p>
        ) : (
          personal.map((space) => (
            <p key={space.id} className="space__head">
              <Lock size={18} aria-hidden="true" />
              <span className="space__name">{space.name}</span>
              <span className="chip chip--quiet">Only you</span>
            </p>
          ))
        )}
      </Panel>

      <h2 className="spaces__shared">Shared</h2>
      {shared.length === 0 ? (
        <Empty title="Nothing shared yet">
          Make a space for a project or for home, then add the people who share it.
        </Empty>
      ) : (
        <div className="stack">
          {shared.map((space) => (
            <SharedSpace key={space.id} space={space} />
          ))}
        </div>
      )}

      {canCreate ? <NewSpace /> : null}
    </>
  );
}

function NewSpace() {
  const { client } = useClient();
  const { refreshMe } = useSession();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'project' | 'home'>('project');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    setError(null);
    createSpace(client, name.trim(), kind)
      .then(async () => {
        setName('');
        await refreshMe();
      })
      .catch(setError)
      .finally(() => setBusy(false));
  };

  return (
    <div className="spaces__new">
      <Panel title="New shared space">
        <form className="addperson" onSubmit={submit}>
          <label className="field">
            <span className="field__label">Name of the space</span>
            <input
              className="input"
              value={name}
              maxLength={200}
              placeholder="Porto"
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <label className="field">
            <span className="field__label">Kind</span>
            <select
              className="select"
              value={kind}
              onChange={(event) => setKind(event.target.value as 'project' | 'home')}
            >
              <option value="project">Project</option>
              <option value="home">Home</option>
            </select>
          </label>
          <button className="btn btn--primary" disabled={busy || !name.trim()}>
            {busy ? 'Creating…' : 'Create space'}
          </button>
          <p className="muted addperson__hint">
            You become its owner and choose who else is in it.
          </p>
        </form>
        <ErrorNote error={error} />
      </Panel>
    </div>
  );
}

function SharedSpace({ space }: { space: Space }) {
  const { client } = useClient();
  const { me, refreshMe } = useSession();
  const [members, setMembers] = useState<SpaceMember[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<SpaceMember | null>(null);
  const [leaving, setLeaving] = useState(false);
  const owner = space.role === 'owner';

  const load = useCallback(() => {
    spaceMembers(client, space.id)
      .then((response) => setMembers(response.items))
      .catch(setError);
  }, [client, space.id]);
  // Again when this person's own role changes.
  useEffect(load, [load, space.role]);

  const run = (action: Promise<unknown>) => {
    setBusy(true);
    setError(null);
    action
      .then(async () => {
        setRemoving(null);
        setLeaving(false);
        await refreshMe();
        load();
      })
      .catch((cause: unknown) => {
        setRemoving(null);
        setLeaving(false);
        setError(cause);
      })
      .finally(() => setBusy(false));
  };

  return (
    <section className="panel space" aria-labelledby={`space-${space.id}`}>
      <div className="space__head">
        <Users size={18} aria-hidden="true" />
        <h3 className="space__name" id={`space-${space.id}`}>
          {space.name}
        </h3>
        <span className="chip chip--quiet">{space.kind === 'home' ? 'Home' : 'Project'}</span>
        <span className="chip chip--quiet">You: {ROLES[space.role]}</span>
      </div>

      {members === null ? (
        error ? null : (
          <Loading rows={2} />
        )
      ) : (
        <ul className="people">
          {members.map((member) => {
            const self = member.id === me?.user.id;
            return (
              <li key={member.id} className="person" aria-label={member.display_name}>
                <div className="person__who">
                  <span className="person__name">{member.display_name}</span>
                  <span className="muted">{member.username}</span>
                  {self ? <span className="chip chip--quiet">You</span> : null}
                  {!owner || self ? (
                    <span className="chip chip--quiet">{ROLES[member.role]}</span>
                  ) : null}
                </div>
                {owner && !self ? (
                  <div className="person__actions">
                    <label>
                      <span className="visually-hidden">Role of {member.display_name}</span>
                      <select
                        className="select destination__select"
                        value={member.role}
                        disabled={busy}
                        onChange={(event) =>
                          run(
                            setMemberRole(
                              client,
                              space.id,
                              member.id,
                              event.target.value as SpaceRole,
                            ),
                          )
                        }
                      >
                        {Object.entries(ROLES).map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      type="button"
                      className="btn btn--danger"
                      onClick={() => setRemoving(member)}
                    >
                      Remove
                    </button>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {removing ? (
        <Confirm
          title={`Remove ${removing.display_name} from ${space.name}?`}
          action="Remove"
          danger
          busy={busy}
          onCancel={() => setRemoving(null)}
          onConfirm={() => run(removeMember(client, space.id, removing.id))}
        >
          They stop seeing it at once. What they wrote in it stays.
        </Confirm>
      ) : null}

      {owner && members ? <Invite space={space} members={members} onAdded={load} /> : null}

      <ErrorNote error={error} />

      {leaving ? (
        <Confirm
          title={`Leave ${space.name}?`}
          action="Leave space"
          danger
          busy={busy}
          onCancel={() => setLeaving(false)}
          onConfirm={() => run(leaveSpace(client, space.id))}
        >
          You stop seeing everything in it, including what you wrote. Only an owner can add you
          again.
        </Confirm>
      ) : (
        <div className="row">
          <button type="button" className="btn btn--danger" onClick={() => setLeaving(true)}>
            Leave {space.name}
          </button>
        </div>
      )}
    </section>
  );
}

function Invite({
  space,
  members,
  onAdded,
}: {
  space: Space;
  members: SpaceMember[];
  onAdded: () => void;
}) {
  const { client } = useClient();
  const [people, setPeople] = useState<Person[]>([]);
  const [userId, setUserId] = useState('');
  const [role, setRole] = useState<SpaceRole>('editor');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    let current = true;
    invitablePeople(client)
      .then((response) => {
        if (current) setPeople(response.items);
      })
      .catch((cause: unknown) => {
        if (current) setError(cause);
      });
    return () => {
      current = false;
    };
  }, [client]);

  const candidates = people.filter((person) => !members.some((m) => m.id === person.id));
  const chosen = candidates.some((person) => person.id === userId) ? userId : '';

  return (
    <form
      className="invite"
      aria-label={`Add somebody to ${space.name}`}
      onSubmit={(event) => {
        event.preventDefault();
        if (!chosen || busy) return;
        setBusy(true);
        setError(null);
        addMember(client, space.id, chosen, role)
          .then(() => {
            setUserId('');
            onAdded();
          })
          .catch(setError)
          .finally(() => setBusy(false));
      }}
    >
      <p className="invite__warning">
        People you add will see everything already in this space, not only what comes after.
      </p>
      <label className="field">
        <span className="field__label">Person</span>
        <select className="select" value={chosen} onChange={(e) => setUserId(e.target.value)}>
          <option value="">
            {candidates.length === 0 ? 'Everybody is already here' : 'Choose a person…'}
          </option>
          {candidates.map((person) => (
            <option key={person.id} value={person.id}>
              {person.display_name}
              {person.username ? ` (${person.username})` : ''}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span className="field__label">As</span>
        <select
          className="select"
          value={role}
          onChange={(event) => setRole(event.target.value as SpaceRole)}
        >
          {Object.entries(ROLES).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <button className="btn" disabled={busy || !chosen}>
        Add to space
      </button>
      <ErrorNote error={error} />
    </form>
  );
}
