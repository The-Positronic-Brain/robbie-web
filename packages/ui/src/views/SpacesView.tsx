/**
 * Organizations: what is Personal, what is shared, and who is in each (core ADR 0026). The code
 * calls an organization a shared space; the address stays /spaces.
 */
import { useCallback, useEffect, useId, useState, type FormEvent } from 'react';
import type { Person, SpaceMember } from '@robbie-brain/contracts';
import { Building2, Lock } from 'lucide-react';
import { useClient, useSession } from '../session';
import {
  createSpace,
  invitablePeople,
  inviteByUsername,
  leaveSpace,
  removeMember,
  setMemberRole,
  spaceMembers,
} from '../accounts';
import { inviteFailure, organizationRole, type Space, type SpaceRole } from '../access';
import { orderSpaces, PERSONAL_NAME } from '../organizations.ts';
import { ErrorNote, Loading, Panel } from '../components/Bits';
import { Confirm } from '../components/Confirm';
import { Glyph } from '../components/Glyph';
import { OrganizationDot } from '../components/Spaces';

/** The server's editor and contributor may do the same here: read and write. */
const ACCESS: Record<SpaceRole, string> = {
  owner: 'Owner',
  editor: 'Can write',
  contributor: 'Can write',
  reader: 'Can read',
};

const OWN_ACCESS: Record<SpaceRole, string> = {
  owner: 'You are an owner',
  editor: 'You can write',
  contributor: 'You can write',
  reader: 'You can read',
};

export function Spaces() {
  const { client } = useClient();
  const { me, refreshMe } = useSession();
  const canCreate = organizationRole(me, client) !== 'guest';

  // Somebody else may have added or removed this person since they signed in.
  useEffect(() => {
    void refreshMe().catch(() => undefined);
  }, [refreshMe]);

  const spaces = orderSpaces(me?.spaces ?? []);
  const personal = spaces.some((space) => space.kind === 'personal');
  const shared = spaces.filter((space) => space.kind !== 'personal');

  return (
    <>
      <div className="page-head">
        <div className="page-head__title">
          <Glyph shape="circle" tone="accent" icon={Building2} size={44} />
          <div>
            <h1>Organizations</h1>
            <p className="muted measure">
              Share notes with your household, a company or a club. Everybody in an organization can
              read what is in it; {PERSONAL_NAME} is yours alone.
            </p>
          </div>
        </div>
      </div>

      <div className="stack">
        {personal ? (
          <section className="panel space" aria-label={PERSONAL_NAME}>
            <p className="space__head">
              <Lock size={18} aria-hidden="true" />
              <span className="space__name">{PERSONAL_NAME}</span>
              <span className="chip chip--quiet">Only you</span>
            </p>
          </section>
        ) : null}

        {shared.map((space) => (
          <Organization key={space.id} space={space} />
        ))}

        {shared.length === 0 ? (
          <p className="muted">
            {canCreate
              ? 'You are not in any organization yet. Create one below, or ask somebody to invite you by your username.'
              : 'You are not in any organization yet. Ask somebody to invite you by your username.'}
            {me?.user.username ? (
              <>
                {' '}
                Yours is <strong>{me.user.username}</strong>.
              </>
            ) : null}
          </p>
        ) : null}

        {canCreate ? <NewOrganization /> : null}
      </div>
    </>
  );
}

function NewOrganization() {
  const { client } = useClient();
  const { refreshMe } = useSession();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const hint = useId();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    setError(null);
    createSpace(client, name.trim())
      .then(async () => {
        setName('');
        await refreshMe();
      })
      .catch(setError)
      .finally(() => setBusy(false));
  };

  return (
    <Panel title="New organization">
      <form className="addperson" onSubmit={submit}>
        <label className="field">
          <span className="field__label">Name</span>
          <input
            className="input"
            value={name}
            maxLength={200}
            aria-describedby={hint}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <button className="btn btn--primary" disabled={busy || !name.trim()}>
          {busy ? 'Creating…' : 'Create organization'}
        </button>
        <p className="muted addperson__hint" id={hint}>
          Your household, a company, a club. You become its owner and choose who else is in it.
        </p>
      </form>
      <ErrorNote error={error} />
    </Panel>
  );
}

function Organization({ space }: { space: Space }) {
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
        <OrganizationDot spaceId={space.id} />
        <h2 className="space__name" id={`space-${space.id}`}>
          {space.name}
        </h2>
        <span className="chip chip--quiet">{OWN_ACCESS[space.role]}</span>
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
                    <span className="chip chip--quiet">{ACCESS[member.role]}</span>
                  ) : null}
                </div>
                {owner && !self ? (
                  <div className="person__actions">
                    <label>
                      <span className="visually-hidden">Access of {member.display_name}</span>
                      <select
                        className="select destination__select"
                        value={member.role === 'contributor' ? 'editor' : member.role}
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
                        <option value="reader">{ACCESS.reader}</option>
                        <option value="editor">{ACCESS.editor}</option>
                        <option value="owner">{ACCESS.owner}</option>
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
      {owner ? null : <p className="muted">Only an owner can invite people.</p>}

      <ErrorNote error={error} />

      {leaving ? (
        <Confirm
          title={`Leave ${space.name}?`}
          action="Leave organization"
          danger
          busy={busy}
          onCancel={() => setLeaving(false)}
          onConfirm={() => run(leaveSpace(client, space.id))}
        >
          You stop seeing everything in it, including what you wrote. Only an owner can invite you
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
  const [username, setUsername] = useState('');
  const [role, setRole] = useState<SpaceRole>('editor');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [added, setAdded] = useState('');
  const suggestions = useId();

  useEffect(() => {
    let current = true;
    invitablePeople(client)
      .then((response) => {
        if (current) setPeople(response.items);
      })
      // Suggestions only: typing the username works without them.
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [client]);

  const wanted = username.trim().toLowerCase();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!wanted || busy) return;
    setAdded('');
    if (members.some((member) => member.username === wanted)) {
      setFailure(`${wanted} is already in ${space.name}.`);
      return;
    }
    setBusy(true);
    setFailure(null);
    inviteByUsername(client, space.id, wanted, role)
      .then(() => {
        setUsername('');
        setAdded(`${wanted} is now in ${space.name}.`);
        onAdded();
      })
      .catch((cause: unknown) => setFailure(inviteFailure(cause)))
      .finally(() => setBusy(false));
  };

  return (
    <form className="invite" aria-label={`Invite somebody to ${space.name}`} onSubmit={submit}>
      <p className="invite__warning">
        People you invite will see everything already in {space.name}, not only what comes after.
      </p>
      <label className="field">
        <span className="field__label">Their username</span>
        <input
          className="input"
          value={username}
          list={suggestions}
          autoCapitalize="none"
          autoCorrect="off"
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => setUsername(event.target.value)}
        />
        <datalist id={suggestions}>
          {people
            .filter((person) => person.username && !members.some((m) => m.id === person.id))
            .map((person) => (
              <option key={person.id} value={person.username!}>
                {person.display_name}
              </option>
            ))}
        </datalist>
      </label>
      <label className="field">
        <span className="field__label">They</span>
        <select
          className="select"
          value={role}
          onChange={(event) => setRole(event.target.value as SpaceRole)}
        >
          <option value="reader">can read</option>
          <option value="editor">can write</option>
        </select>
      </label>
      <button className="btn" disabled={busy || !wanted}>
        {busy ? 'Inviting…' : 'Invite'}
      </button>
      {failure ? (
        <p className="error invite__said" role="alert">
          {failure}
        </p>
      ) : null}
      <p className="muted invite__said" role="status">
        {added}
      </p>
    </form>
  );
}
