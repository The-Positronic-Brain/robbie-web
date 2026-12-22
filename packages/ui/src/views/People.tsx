/**
 * The accounts of the installation, for an owner or admin (core ADR 0026).
 *
 * Administration is not access: nothing on this screen says anything about anybody's spaces or
 * what is in them. A setup code is held in this component only, shown once and never fetched
 * again.
 */
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Navigate } from 'react-router-dom';
import type { ManagedPersonList, SetupCode } from '@robbie-brain/contracts';
import { Copy, ShieldCheck, Users } from 'lucide-react';
import { useClient, useSession } from '../session';
import { createPerson, issueSetupCode, managedPeople, updatePerson } from '../accounts';
import {
  assignableRoles,
  canAdminister,
  isAdministrator,
  organizationRole,
  type OrganizationRole,
} from '../access';
import { ErrorNote, Loading, Panel } from '../components/Bits';
import { Confirm } from '../components/Confirm';
import { Glyph } from '../components/Glyph';

type Managed = ManagedPersonList['items'][number];
type Issued = SetupCode & { name: string; username: string; reset: boolean };

const ROLE_LABEL: Record<OrganizationRole, string> = {
  owner: 'Owner',
  admin: 'Admin',
  member: 'Member',
  guest: 'Guest',
};

export function People() {
  const { client } = useClient();
  const { me } = useSession();
  const own = organizationRole(me, client);
  if (!me || !own || !isAdministrator(own)) return <Navigate to="/" replace />;
  return <Manage own={own} selfId={me.user.id} />;
}

function Manage({ own, selfId }: { own: OrganizationRole; selfId: string }) {
  const { client } = useClient();
  const { refreshMe } = useSession();
  const [people, setPeople] = useState<Managed[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [issued, setIssued] = useState<Issued | null>(null);
  const [stillCopied, setStillCopied] = useState(false);

  const load = useCallback(() => {
    managedPeople(client)
      .then((response) => {
        setPeople(response.items);
        setError(null);
      })
      .catch(setError);
  }, [client]);
  useEffect(load, [load]);

  return (
    <>
      <div className="page-head">
        <div className="page-head__title">
          <Glyph shape="circle" tone="entity" icon={Users} size={44} />
          <div>
            <h1>People</h1>
            <p className="measure promise">
              <ShieldCheck size={18} aria-hidden="true" />
              You manage accounts. You can&rsquo;t see anyone&rsquo;s private space.
            </p>
            <p className="muted measure">
              A setup code lets somebody choose a new password. Using one ends their sessions and
              unpairs their devices; until then their old password keeps working.
            </p>
          </div>
        </div>
      </div>

      {issued ? (
        <CodeCard
          issued={issued}
          onDone={(stillCopied) => {
            setIssued(null);
            setStillCopied(stillCopied === true);
          }}
        />
      ) : null}
      {stillCopied && !issued ? (
        <p className="measure" role="status">
          The code may still be on the clipboard. Copy something else to replace it.
        </p>
      ) : null}

      <AddPerson
        own={own}
        blocked={issued !== null}
        onCreated={(code) => {
          setIssued(code);
          load();
        }}
      />

      <ErrorNote error={error} />

      <Panel title="Accounts" count={people?.length}>
        {people === null ? (
          error ? (
            <button className="btn" onClick={load}>
              Try again
            </button>
          ) : (
            <Loading />
          )
        ) : (
          <ul className="people">
            {people.map((person) => (
              <PersonRow
                key={person.id}
                person={person}
                own={own}
                self={person.id === selfId}
                codeShowing={issued !== null}
                onIssued={setIssued}
                onChanged={() => {
                  load();
                  void refreshMe().catch(() => undefined);
                }}
              />
            ))}
          </ul>
        )}
      </Panel>
    </>
  );
}

function AddPerson({
  own,
  blocked,
  onCreated,
}: {
  own: OrganizationRole;
  blocked: boolean;
  onCreated: (issued: Issued) => void;
}) {
  const { client } = useClient();
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [role, setRole] = useState<OrganizationRole>('member');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const valid = /^[A-Za-z0-9][A-Za-z0-9._-]{1,31}$/.test(username.trim());

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim() || !valid || busy || blocked) return;
    setBusy(true);
    setError(null);
    createPerson(client, { display_name: name.trim(), username: username.trim(), role })
      .then((code) => {
        onCreated({
          ...code,
          name: name.trim(),
          username: username.trim().toLowerCase(),
          reset: false,
        });
        setName('');
        setUsername('');
        setRole('member');
      })
      .catch(setError)
      .finally(() => setBusy(false));
  };

  return (
    <Panel title="Add a person">
      <form className="addperson" onSubmit={submit}>
        <label className="field">
          <span className="field__label">Name</span>
          <input
            className="input"
            value={name}
            maxLength={100}
            placeholder="Ines"
            autoComplete="off"
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <label className="field">
          <span className="field__label">Username</span>
          <input
            className="input"
            value={username}
            maxLength={32}
            placeholder="ines"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            aria-describedby="username-rule"
            onChange={(event) => setUsername(event.target.value)}
          />
        </label>
        <label className="field">
          <span className="field__label">Role</span>
          <select
            className="select"
            value={role}
            onChange={(event) => setRole(event.target.value as OrganizationRole)}
          >
            {assignableRoles(own).map((option) => (
              <option key={option} value={option}>
                {ROLE_LABEL[option]}
              </option>
            ))}
          </select>
        </label>
        <button className="btn btn--primary" disabled={busy || blocked || !name.trim() || !valid}>
          {busy ? 'Adding…' : 'Add person'}
        </button>
        <p id="username-rule" className="muted addperson__hint">
          Username: 2 to 32 letters, digits, dots, dashes or underscores. Members and admins can
          create shared spaces; guests cannot.
        </p>
      </form>
      <ErrorNote error={error} />
    </Panel>
  );
}

/** `navigator.clipboard` is missing over plain HTTP on a home network. */
async function copy(text: string, source: HTMLElement | null): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    if (!source) return false;
    const range = document.createRange();
    range.selectNodeContents(source);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    return document.execCommand('copy');
  }
}

/**
 * Take the code off the clipboard, only if it is still what is there. False when the clipboard
 * cannot be read, or written: over plain HTTP, or where reading it is not allowed.
 */
async function forgetCopy(code: string): Promise<boolean> {
  try {
    if ((await navigator.clipboard.readText()) === code) {
      await navigator.clipboard.writeText('');
    }
    return true;
  } catch {
    return false;
  }
}

function CodeCard({ issued, onDone }: { issued: Issued; onDone: (stillCopied?: boolean) => void }) {
  const card = useRef<HTMLElement>(null);
  const code = useRef<HTMLParagraphElement>(null);
  const [copied, setCopied] = useState('');
  const onClipboard = useRef(false);

  useEffect(() => {
    setCopied('');
    onClipboard.current = false;
    card.current?.focus();
    card.current?.scrollIntoView({ block: 'nearest' });
  }, [issued]);

  return (
    <section className="setupcode" ref={card} tabIndex={-1} aria-labelledby="setupcode-title">
      <h2 id="setupcode-title">Setup code for {issued.name}</h2>
      <p className="setupcode__code mono" ref={code}>
        {issued.setup_code}
      </p>
      <p className="measure">
        Give it to {issued.name}. On the sign-in screen they choose <b>I have a setup code</b>, type
        it, and set their own password. Their username is <b>{issued.username}</b>.
      </p>
      <p className="measure muted">
        It works once, until {new Date(issued.expires_at).toLocaleString()}, and it is not shown
        again. If it is lost, make a new one.
        {issued.reset
          ? ' Their old password works until they use it. Using it ends their sessions and unpairs their devices.'
          : ''}
      </p>
      <div className="row row--wrap">
        <button
          type="button"
          className="btn btn--primary"
          onClick={() =>
            void copy(issued.setup_code, code.current).then((ok) => {
              onClipboard.current = ok;
              setCopied(
                ok
                  ? 'Copied. It stays on the clipboard until you press Done.'
                  : 'Could not copy. Select the code and copy it by hand.',
              );
            })
          }
        >
          <Copy size={16} aria-hidden="true" /> Copy code
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => {
            if (!onClipboard.current) return onDone();
            void forgetCopy(issued.setup_code).then((cleared) => onDone(!cleared));
          }}
        >
          Done, hide the code
        </button>
        <span role="status">{copied}</span>
      </div>
    </section>
  );
}

type Asking = { kind: 'code' } | { kind: 'access' } | { kind: 'role'; role: OrganizationRole };

function PersonRow({
  person,
  own,
  self,
  codeShowing,
  onIssued,
  onChanged,
}: {
  person: Managed;
  own: OrganizationRole;
  self: boolean;
  codeShowing: boolean;
  onIssued: (issued: Issued) => void;
  onChanged: () => void;
}) {
  const { client } = useClient();
  const [asking, setAsking] = useState<Asking | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const disabled = person.disabled_at !== null;
  const editable = !self && canAdminister(own, person.role);

  const run = (action: Promise<unknown>) => {
    setBusy(true);
    setError(null);
    action
      .then(() => {
        setAsking(null);
        onChanged();
      })
      .catch(setError)
      .finally(() => setBusy(false));
  };

  return (
    <li className="person" aria-label={person.display_name}>
      <div className="person__who">
        <span className="person__name">{person.display_name}</span>
        <span className="muted">{person.username ?? 'signs in elsewhere'}</span>
        <span className="chip chip--quiet">{ROLE_LABEL[person.role]}</span>
        {self ? <span className="chip chip--quiet">You</span> : null}
        {disabled ? <span className="chip chip--attention">Disabled</span> : null}
        {!disabled && !person.has_password ? (
          <span className="chip chip--quiet">No password yet</span>
        ) : null}
        {person.setup_code_expires_at ? (
          <span className="chip chip--quiet">Setup code waiting</span>
        ) : null}
      </div>

      {editable ? (
        <div className="person__actions">
          <label className="person__role">
            <span className="visually-hidden">Role of {person.display_name}</span>
            <select
              className="select destination__select"
              // A second question asked before the first is answered would be lost with it.
              disabled={busy}
              value={asking?.kind === 'role' ? asking.role : person.role}
              onChange={(event) =>
                setAsking({ kind: 'role', role: event.target.value as OrganizationRole })
              }
            >
              {assignableRoles(own).map((option) => (
                <option key={option} value={option}>
                  {ROLE_LABEL[option]}
                </option>
              ))}
            </select>
          </label>
          {person.username && !disabled ? (
            <button
              type="button"
              className="btn"
              disabled={codeShowing}
              onClick={() => setAsking({ kind: 'code' })}
            >
              New setup code
            </button>
          ) : null}
          <button
            type="button"
            className={`btn${disabled ? '' : ' btn--danger'}`}
            onClick={() => setAsking({ kind: 'access' })}
          >
            {disabled ? 'Enable' : 'Disable'}
          </button>
        </div>
      ) : null}

      {asking?.kind === 'code' ? (
        <Confirm
          title={`New setup code for ${person.display_name}?`}
          action="Make the code"
          busy={busy}
          onCancel={() => setAsking(null)}
          onConfirm={() =>
            run(
              issueSetupCode(client, person.id).then((code) =>
                onIssued({
                  ...code,
                  name: person.display_name,
                  username: person.username!,
                  reset: person.has_password,
                }),
              ),
            )
          }
        >
          When they use it, they are signed out everywhere and their devices are unpaired. Any
          earlier code stops working.
        </Confirm>
      ) : null}
      {asking?.kind === 'access' ? (
        <Confirm
          title={`${disabled ? 'Enable' : 'Disable'} ${person.display_name}?`}
          action={disabled ? 'Enable account' : 'Disable account'}
          danger={!disabled}
          busy={busy}
          onCancel={() => setAsking(null)}
          onConfirm={() => run(updatePerson(client, person.id, { disabled: !disabled }))}
        >
          {disabled
            ? 'They can sign in again with the password they had.'
            : 'Every browser and device of theirs stops at once. Their data stays, and nobody else gains access to it.'}
        </Confirm>
      ) : null}
      {asking?.kind === 'role' && asking.role !== person.role ? (
        <Confirm
          title={`Make ${person.display_name} ${ROLE_LABEL[asking.role].toLowerCase()}?`}
          action="Change role"
          busy={busy}
          onCancel={() => setAsking(null)}
          onConfirm={() => run(updatePerson(client, person.id, { role: asking.role }))}
        >
          Owners and admins manage accounts. No role gives access to anybody&rsquo;s spaces.
        </Confirm>
      ) : null}
      <ErrorNote error={error} />
    </li>
  );
}
