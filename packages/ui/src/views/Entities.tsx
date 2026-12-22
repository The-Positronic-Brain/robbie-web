import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { RobbieError, entityNameOwner } from '@robbie-brain/sdk';
import type { EntityList, EntitySummary } from '@robbie-brain/sdk';
import { useNotesChanged } from '../hooks';
import { useClient, useSession } from '../session';
import { SpaceFilter, useViewScope } from '../components/Spaces';
import { Empty, ErrorNote, Loading } from '../components/Bits';
import { ENTITY_KIND } from '../entity-kinds';
import { newCommandId } from '../command-id';
import { Building2, FolderKanban, MapPin, Tag, User, Users, type LucideIcon } from 'lucide-react';

/** The map's icon for each kind of entity (DESIGN.md), on the entity's circle. */
const ENTITY_ICON: Record<string, LucideIcon> = {
  person: User,
  organization: Building2,
  project: FolderKanban,
  place: MapPin,
};
import { Glyph } from '../components/Glyph';

/**
 * The people, places, projects and organisations that claims name (core ADR 0025), and what a
 * person can do about them: rename one, give it another name, say that two are the same
 * thing, or say they are not after all.
 *
 * Every change here is a command, and every command is reversible: a merge only points one
 * entity at another and rewrites no claim, so separating them again puts everything back.
 * That is why merging asks for a confirmation that says so, and why separating does not.
 *
 * Three things the view is careful about, because each is a way for a person to be told the
 * wrong thing:
 *
 *   - One command id per action. A request that failed in the network may or may not have been
 *     applied; sending it again with the same id is what makes the server answer with the
 *     original result instead of doing it twice. A different input is a different action and
 *     gets a different id.
 *   - Late answers are dropped. After the person switches space, signs out or leaves, a
 *     response for the old scope must not paint over the new one.
 *   - Names are text. They come from model output and from other people, and are only ever
 *     rendered as text nodes.
 */

/** The most the server will list. Past this it says `truncated`. */
const LIMIT = 500;

const HEADING_ID = 'entities-heading';
const rowHeadingId = (entityId: string) => `entity-${entityId}`;

type Outcome<T> =
  { kind: 'ok'; value: T } | { kind: 'failed'; error: unknown } | { kind: 'ignored' };
type Run = <T>(key: string, call: (commandId: string) => Promise<T>) => Promise<Outcome<T>>;
type Changed = (message: string, focusId?: string) => void;
type Mode = 'rename' | 'name' | 'choose' | 'confirm';

/** Lower case without accents, so "ines" finds "Inês". */
const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function Entities() {
  const { client } = useClient();
  const { me } = useSession();
  const view = useViewScope();
  const spaceIds = view.ids;
  const spaceKey = spaceIds.join(',');
  const [params] = useSearchParams();
  const wanted = params.get('entity');

  const [list, setList] = useState<EntityList | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [filter, setFilter] = useState('');
  const [notice, setNotice] = useState('');
  const [pending, setPending] = useState(false);
  const [backfilling, setBackfilling] = useState(false);
  const [backfillError, setBackfillError] = useState<unknown>(null);
  const backfillBusy = useRef(false);

  // Bumped whenever the scope changes or the view goes away. Anything that started under an
  // older value is stale and must not touch state.
  const epoch = useRef(0);
  const inFlight = useRef(false);
  // The one action whose outcome is not known (the request may or may not have been applied).
  // Retrying that same action sends the same id; starting any other action drops it, because
  // an id outlives its meaning: "rename to B" asked again after "rename to C" is a new request.
  const uncertain = useRef<{ key: string; id: string } | null>(null);
  // Only the newest list response may be shown; an older one can arrive after it.
  const listSeq = useRef(0);
  const pendingFocus = useRef<string | null>(wanted ? rowHeadingId(wanted) : null);

  /** Read the list again. True only when this answer is the one now on screen. */
  const fetchList = useCallback(async (): Promise<boolean> => {
    const mine = epoch.current;
    const seq = (listSeq.current += 1);
    if (spaceIds.length === 0) {
      setList({ items: [], truncated: false });
      return true;
    }
    try {
      const next = await client.listEntities(spaceIds, LIMIT);
      if (epoch.current === mine && listSeq.current === seq) {
        setList(next);
        setError(null);
        return true;
      }
    } catch (cause) {
      if (epoch.current === mine && listSeq.current === seq) setError(cause);
    }
    return false;
  }, [client, spaceKey]);

  useEffect(() => {
    epoch.current += 1;
    setList(null);
    setError(null);
    setNotice('');
    void fetchList();
    return () => {
      epoch.current += 1;
    };
  }, [fetchList]);

  useNotesChanged(useCallback(() => void fetchList(), [fetchList]));

  // After a change that removes the control the person was on, put focus somewhere that still
  // exists instead of letting it fall to the top of the page.
  useEffect(() => {
    if (!list || !pendingFocus.current) return;
    const target =
      document.getElementById(pendingFocus.current) ?? document.getElementById(HEADING_ID);
    pendingFocus.current = null;
    target?.focus();
  }, [list]);

  const run: Run = useCallback(
    async (key, call) => {
      // A second press while one is running is the same intent, not a new one.
      if (inFlight.current) return { kind: 'ignored' };
      inFlight.current = true;
      setPending(true);
      const mine = epoch.current;
      const held = uncertain.current;
      const commandId = held && held.key === key ? held.id : newCommandId();
      uncertain.current = null;
      try {
        const value = await call(commandId);
        return epoch.current === mine ? { kind: 'ok', value } : { kind: 'ignored' };
      } catch (cause) {
        // An answer from the server is final for this attempt. Anything else (the network
        // dropped, the bridge refused, a 5xx) leaves it unknown whether it was applied, so the
        // retry carries the same id.
        if (!(cause instanceof RobbieError && cause.status < 500)) {
          uncertain.current = { key, id: commandId };
          // It may have been applied: show what the server has, and keep the retry available.
          if (epoch.current === mine) void fetchList();
        }
        return epoch.current === mine ? { kind: 'failed', error: cause } : { kind: 'ignored' };
      } finally {
        inFlight.current = false;
        setPending(false);
      }
    },
    [client, spaceKey, fetchList],
  );
  const holds = useCallback((key: string) => uncertain.current?.key === key, []);

  const changed: Changed = useCallback(
    (message, focusId) => {
      setNotice(message);
      pendingFocus.current = focusId ?? null;
      void fetchList();
    },
    [fetchList],
  );

  // The backfill needs write access to every space it names, and the server refuses the whole
  // call otherwise. A space whose role says reader is left out; a session that does not say
  // (an older server) sends them all and shows the refusal if there is one.
  const writableSpaceIds = useMemo(
    () =>
      spaceIds.filter((id) => {
        const role = me?.spaces.find((space) => space.id === id)?.role;
        return role !== 'reader';
      }),
    [me, spaceKey],
  );

  const findNames = async () => {
    // No command id: the call queues only claims not already waiting, so repeating it is safe.
    if (backfillBusy.current || writableSpaceIds.length === 0) return;
    backfillBusy.current = true;
    setBackfilling(true);
    setBackfillError(null);
    setNotice('');
    const mine = epoch.current;
    try {
      const queued = await client.backfillEntities(writableSpaceIds);
      if (epoch.current === mine) {
        setNotice(
          queued.claims === 0
            ? 'Nothing to queue. Every claim that can be checked either has names already or is already waiting for a worker.'
            : `${plural(queued.claims, 'claim', 'claims')} queued. The work runs in the background; names appear once a worker has finished, so refresh the list in a little while.`,
        );
      }
    } catch (cause) {
      if (epoch.current === mine) setBackfillError(cause);
    } finally {
      backfillBusy.current = false;
      setBackfilling(false);
    }
  };

  const refresh = async () => {
    setNotice('');
    if (await fetchList()) setNotice('List refreshed.');
  };

  const items = list?.items ?? [];
  const visible = useMemo(() => {
    const query = fold(filter.trim());
    if (!query) return items;
    return items.filter(
      (entity) =>
        fold(entity.name).includes(query) ||
        entity.other_names.some((other) => fold(other.name).includes(query)),
    );
  }, [items, filter]);
  const severalSpaces = (me?.spaces.length ?? 0) > 1;
  const spaceName = (id: string) =>
    me?.spaces.find((space) => space.id === id)?.name ?? 'Another space';
  const missing = wanted !== null && list !== null && !items.some((entity) => entity.id === wanted);

  return (
    <>
      <div className="page-head">
        <div className="page-head__title">
          <Glyph shape="circle" tone="entity" icon={Users} size={44} filled />
          <div>
            <h1>People, places and projects</h1>
            <p className="muted measure" style={{ marginTop: 'var(--s2)' }}>
              Names that your notes mention. Claims that mention the same name meet at one entity.
              When two names are really one thing, merge them; nothing is lost, and a merge can be
              undone.
            </p>
          </div>
        </div>
      </div>

      <ErrorNote error={error} />
      <p className="entities__notice" role="status">
        {notice}
      </p>

      {missing ? (
        <p className="muted">
          That entity is not in this list. It may have been merged into another one since the graph
          was drawn, or there is nothing here yet.
        </p>
      ) : null}

      <SpaceFilter view={view} />

      <section className="entities__backfill" aria-labelledby="entities-older">
        <h2 id="entities-older">Older claims</h2>
        <p className="muted measure">
          Looks for names in claims that have none yet, including names you added since as another
          name. It runs in the background and creates or changes no claim; when a worker has
          finished, the names show up here. Claims in which no name is found are looked at again
          each time.
        </p>
        <div className="row row--wrap">
          <button
            className="btn"
            disabled={backfilling || writableSpaceIds.length === 0}
            onClick={() => void findNames()}
          >
            {backfilling ? 'Queueing…' : 'Find names in older claims'}
          </button>
          <button className="btn" disabled={list === null && !error} onClick={() => void refresh()}>
            Refresh list
          </button>
        </div>
        {writableSpaceIds.length === 0 ? (
          <p className="muted">This session can only read, and finding names needs write access.</p>
        ) : writableSpaceIds.length < spaceIds.length ? (
          <p className="muted">Organizations you can only read are left out.</p>
        ) : null}
        <ErrorNote error={backfillError} />
      </section>

      {list === null ? (
        error ? null : (
          <Loading rows={5} />
        )
      ) : items.length === 0 ? (
        <Empty
          title="No names yet"
          glyph={<Glyph shape="circle" tone="entity" outline="dotted" icon={Users} size={52} />}
        >
          When a note you capture mentions a person, place or project, it appears here.
        </Empty>
      ) : (
        <section aria-labelledby={HEADING_ID} className="stack">
          <div className="spread entities__bar">
            <h2 id={HEADING_ID} tabIndex={-1}>
              Entities
              <span className="mono muted" style={{ marginLeft: 8, fontWeight: 400 }}>
                {items.length}
              </span>
            </h2>
            <label className="field entities__filter">
              <span className="field__label">Filter by name</span>
              <input
                className="input"
                type="search"
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
                placeholder="A name or another name"
                autoComplete="off"
              />
            </label>
          </div>

          {list.truncated ? (
            <p className="muted">
              Showing the {items.length} entities with the most claims; the rest are not listed
              here, and are not offered as places to merge into.
            </p>
          ) : null}
          <p className="muted" role="status">
            {filter.trim()
              ? `${visible.length} of ${plural(items.length, 'entity', 'entities')} match “${filter.trim()}”.`
              : ''}
          </p>

          {visible.length === 0 ? (
            <Empty title="Nothing matches">
              No name or other name contains “{filter.trim()}”. Clear the filter to see everything.
            </Empty>
          ) : (
            <ul className="entities stack stack--tight" role="list">
              {visible.map((entity) => (
                <EntityRow
                  key={entity.id}
                  entity={entity}
                  targets={items.filter(
                    (other) => other.space_id === entity.space_id && other.id !== entity.id,
                  )}
                  truncated={list.truncated}
                  spaceLabel={severalSpaces ? spaceName(entity.space_id) : null}
                  spaceName={spaceName(entity.space_id)}
                  highlighted={entity.id === wanted}
                  pending={pending}
                  run={run}
                  holds={holds}
                  reload={fetchList}
                  changed={changed}
                />
              ))}
            </ul>
          )}
        </section>
      )}

      <p className="muted" style={{ marginTop: 'var(--s5)' }}>
        <Link to="/graph">Back to the graph</Link>
      </p>
    </>
  );
}

function EntityRow({
  entity,
  targets,
  truncated,
  spaceLabel,
  spaceName,
  highlighted,
  pending,
  run,
  holds,
  reload,
  changed,
}: {
  entity: EntitySummary;
  targets: EntitySummary[];
  truncated: boolean;
  spaceLabel: string | null;
  spaceName: string;
  highlighted: boolean;
  pending: boolean;
  run: Run;
  holds: (key: string) => boolean;
  reload: () => Promise<boolean>;
  changed: Changed;
}) {
  const { client } = useClient();
  const [dialog, setDialog] = useState<Mode | null>(null);
  // The button that opened the dialog. The row's buttons are disabled while a change is in
  // flight, and a disabled button cannot take focus back, so it is returned after the render
  // that re-enables them rather than by the browser at the moment the dialog closes.
  const opener = useRef<HTMLElement | null>(null);
  const returnFocus = useRef(false);
  const [splitError, setSplitError] = useState<{ id: string; message: string } | null>(null);
  const headingId = rowHeadingId(entity.id);
  const open = (mode: Mode) => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    returnFocus.current = true;
    setDialog(mode);
  };
  useEffect(() => {
    if (dialog !== null || pending || !returnFocus.current) return;
    returnFocus.current = false;
    opener.current?.focus();
  }, [dialog, pending]);
  const kind = ENTITY_KIND[entity.kind] ?? entity.kind;

  const separate = async (other: { id: string; name: string }) => {
    setSplitError(null);
    const outcome = await run(`split|${entity.space_id}|${other.id}`, (commandId) =>
      client.splitEntity(other.id, entity.space_id, commandId),
    );
    if (outcome.kind === 'ok') {
      changed(
        `“${other.name}” is separate again and now appears as its own entity.`,
        rowHeadingId(entity.id),
      );
    } else if (outcome.kind === 'failed') {
      const message =
        outcome.error instanceof Error ? outcome.error.message : String(outcome.error);
      setSplitError({
        id: other.id,
        // The server refuses to strand a name: while the entity is shown under this name,
        // separating it would leave the entity displayed under a name that belongs elsewhere.
        message:
          outcome.error instanceof RobbieError &&
          outcome.error.status === 409 &&
          /rename/i.test(message)
            ? `“${other.name}” cannot be separated while “${entity.name}” is shown under that name. Rename “${entity.name}” first, then separate it.`
            : message,
      });
    }
  };

  return (
    <li className={`entity${highlighted ? ' entity--focus' : ''}`}>
      <div className="entity__head">
        <Glyph
          shape="circle"
          tone="entity"
          icon={ENTITY_ICON[entity.kind] ?? Tag}
          size={36}
          filled
        />
        <h3 id={headingId} tabIndex={-1}>
          {entity.name}
        </h3>
        <span className="chip chip--quiet">{kind}</span>
        <span className="chip chip--quiet">{plural(entity.claim_count, 'claim', 'claims')}</span>
        {spaceLabel ? <span className="chip chip--quiet">Kept in: {spaceLabel}</span> : null}
        {highlighted ? <span className="chip chip--active">Opened from the graph</span> : null}
      </div>

      {entity.other_names.length > 0 ? (
        <div>
          <p className="field__label">Also named</p>
          <ul className="entity__names" role="list">
            {entity.other_names.map((other) => (
              <li key={other.id}>
                <span>{other.name}</span>
                <button
                  className="btn btn--small"
                  disabled={pending}
                  aria-label={`Separate “${other.name}” from “${entity.name}”`}
                  onClick={() => void separate(other)}
                >
                  Separate
                </button>
                {splitError?.id === other.id ? (
                  <p className="error" role="alert">
                    {splitError.message}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="muted">No other names.</p>
      )}

      <div className="row row--wrap">
        <button
          className="btn btn--small"
          disabled={pending}
          aria-label={`Rename “${entity.name}”`}
          onClick={() => open('rename')}
        >
          Rename
        </button>
        <button
          className="btn btn--small"
          disabled={pending}
          aria-label={`Add another name to “${entity.name}”`}
          onClick={() => open('name')}
        >
          Add a name
        </button>
        <button
          className="btn btn--small"
          disabled={pending}
          aria-label={`Merge “${entity.name}” into another entity`}
          onClick={() => open('choose')}
        >
          Merge into…
        </button>
      </div>

      {dialog ? (
        <EntityDialog
          entity={entity}
          initial={dialog}
          targets={targets}
          truncated={truncated}
          spaceName={spaceName}
          pending={pending}
          run={run}
          holds={holds}
          reload={reload}
          changed={changed}
          onClose={() => setDialog(null)}
        />
      ) : null}
    </li>
  );
}

/**
 * One modal for everything that changes an entity. It is a native `<dialog>`, so the browser
 * traps focus inside it, Escape closes it and focus goes back to the button that opened it.
 */
function EntityDialog({
  entity,
  initial,
  targets,
  truncated,
  spaceName,
  pending,
  run,
  holds,
  reload,
  changed,
  onClose,
}: {
  entity: EntitySummary;
  initial: Mode;
  targets: EntitySummary[];
  truncated: boolean;
  spaceName: string;
  pending: boolean;
  run: Run;
  holds: (key: string) => boolean;
  reload: () => Promise<boolean>;
  changed: Changed;
  onClose: () => void;
}) {
  const { client } = useClient();
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState<Mode>(initial);
  const [back, setBack] = useState<Mode | null>(null);
  const [text, setText] = useState(initial === 'rename' ? entity.name : '');
  const [choice, setChoice] = useState('');
  const [target, setTarget] = useState<{ id: string; name: string } | null>(null);
  const [conflict, setConflict] = useState<{ id: string; name: string; wanted: string } | null>(
    null,
  );
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  // Whatever the dialog shows next, focus starts at its first useful control.
  useEffect(() => {
    dialogRef.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
  }, [mode]);

  const close = () => {
    // Closed before it is removed, so the browser can return focus to the opener.
    dialogRef.current?.close();
    onClose();
  };

  const sorted = useMemo(
    () => [...targets].sort((a, b) => a.name.localeCompare(b.name)),
    [targets],
  );

  const submitName = async (event: FormEvent) => {
    event.preventDefault();
    const name = text.trim();
    const key = `${mode}|${entity.space_id}|${entity.id}|${name}`;
    if (!name || (mode === 'rename' && name === entity.name && !holds(key))) return;
    setError(null);
    setConflict(null);
    const adding = mode === 'name';
    const outcome = await run(key, async (commandId) =>
      adding
        ? (await client.addEntityName(entity.id, entity.space_id, name, commandId)).created
        : (await client.renameEntity(entity.id, entity.space_id, name, commandId), true),
    );
    if (outcome.kind === 'ok') {
      const created = outcome.value;
      changed(
        adding
          ? created
            ? `“${name}” is now another name for “${entity.name}”.`
            : `“${name}” was already a name of “${entity.name}”; nothing changed.`
          : `Renamed to “${name}”.`,
      );
      close();
    } else if (outcome.kind === 'failed') {
      const owner = entityNameOwner(outcome.error);
      if (owner && owner.id !== entity.id) setConflict({ ...owner, wanted: name });
      else setError(outcome.error);
    }
  };

  const confirmMerge = async () => {
    if (!target) return;
    setError(null);
    const outcome = await run(`merge|${entity.space_id}|${entity.id}|${target.id}`, (commandId) =>
      client.mergeEntity(entity.id, entity.space_id, target.id, commandId),
    );
    if (outcome.kind === 'ok') {
      changed(`“${entity.name}” is now another name for “${target.name}”.`, HEADING_ID);
      close();
    } else if (outcome.kind === 'failed') {
      // Often "that entity changed since the list was read": say what the server said, and
      // show the person what it has now.
      setError(outcome.error);
      void reload();
    }
  };

  const reviewMerge = (into: { id: string; name: string }, from: Mode | null) => {
    setTarget(into);
    setBack(from);
    setError(null);
    setMode('confirm');
  };

  const title =
    mode === 'rename'
      ? `Rename “${entity.name}”`
      : mode === 'name'
        ? `Add another name to “${entity.name}”`
        : mode === 'choose'
          ? `Merge “${entity.name}” into another entity`
          : `Merge “${entity.name}” into “${target?.name ?? ''}”?`;

  return (
    <dialog
      ref={dialogRef}
      className="modal"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <div className="stack">
        <h2 id={titleId}>{title}</h2>

        {mode === 'rename' || mode === 'name' ? (
          <form className="stack" onSubmit={(event) => void submitName(event)}>
            <p className="muted">
              {mode === 'rename'
                ? 'This is the name the graph and this list show. Claims that used the old name stay with the entity.'
                : 'Claims that use this name will be read as this entity. The name can be separated again.'}
            </p>
            <label className="field">
              <span className="field__label">{mode === 'rename' ? 'New name' : 'Name'}</span>
              <input
                className="input"
                value={text}
                onChange={(event) => {
                  setText(event.target.value);
                  // An offer made for one name says nothing about another.
                  setConflict(null);
                }}
                autoComplete="off"
                data-autofocus
                required
              />
            </label>
            {conflict ? (
              <div className="entities__conflict" role="alert">
                <p>
                  <strong>
                    “{conflict.wanted}” already belongs to “{conflict.name}”.
                  </strong>{' '}
                  Two entities cannot share a name. If they are the same thing, you can merge “
                  {entity.name}” into “{conflict.name}” instead.
                </p>
                <div className="row row--wrap">
                  <button
                    type="button"
                    className="btn btn--small btn--primary"
                    disabled={pending}
                    onClick={() => reviewMerge(conflict, mode)}
                  >
                    Review merge into “{conflict.name}”
                  </button>
                </div>
              </div>
            ) : null}
            <ErrorNote error={error} />
            <div className="row row--wrap">
              <button
                className="btn btn--primary"
                disabled={
                  pending ||
                  !text.trim() ||
                  (mode === 'rename' &&
                    text.trim() === entity.name &&
                    !holds(`rename|${entity.space_id}|${entity.id}|${text.trim()}`))
                }
              >
                {pending ? 'Saving…' : mode === 'rename' ? 'Rename' : 'Add name'}
              </button>
              <button type="button" className="btn" onClick={close}>
                Cancel
              </button>
            </div>
          </form>
        ) : null}

        {mode === 'choose' ? (
          targets.length === 0 ? (
            <>
              <p className="muted">
                There is no other entity in {spaceName} to merge into. Entities are only merged
                within the same one.
              </p>
              <div className="row">
                <button type="button" className="btn" onClick={close} data-autofocus>
                  Close
                </button>
              </div>
            </>
          ) : (
            <form
              className="stack"
              onSubmit={(event) => {
                event.preventDefault();
                const picked = targets.find((candidate) => candidate.id === choice);
                if (picked) reviewMerge({ id: picked.id, name: picked.name }, 'choose');
              }}
            >
              <p className="muted">
                Only entities also in {spaceName} are offered. You will be asked to confirm before
                anything changes.
                {truncated ? ' The list is cut short, so some entities may be missing.' : ''}
              </p>
              <label className="field">
                <span className="field__label">Merge into</span>
                <select
                  className="select"
                  value={choice}
                  onChange={(event) => setChoice(event.target.value)}
                  data-autofocus
                  required
                >
                  <option value="" disabled>
                    Choose an entity…
                  </option>
                  {sorted.map((candidate) => (
                    <option key={candidate.id} value={candidate.id}>
                      {candidate.name} ({ENTITY_KIND[candidate.kind] ?? candidate.kind},{' '}
                      {plural(candidate.claim_count, 'claim', 'claims')})
                    </option>
                  ))}
                </select>
              </label>
              <div className="row row--wrap">
                <button className="btn btn--primary" disabled={!choice}>
                  Continue
                </button>
                <button type="button" className="btn" onClick={close}>
                  Cancel
                </button>
              </div>
            </form>
          )
        ) : null}

        {mode === 'confirm' && target ? (
          <div className="stack">
            <p>
              “{entity.name}” will become another name for “{target.name}”. The name{' '}
              <strong>“{target.name}” stays</strong>; claims that mention “{entity.name}” are read
              under it from now on.
            </p>
            <p className="muted">
              No claim is rewritten, so this can be undone: separate “{entity.name}” again from “
              {target.name}” in this list.
            </p>
            <ErrorNote error={error} />
            <div className="row row--wrap">
              <button
                className="btn btn--primary"
                disabled={pending}
                onClick={() => void confirmMerge()}
              >
                {pending ? 'Merging…' : `Merge into “${target.name}”`}
              </button>
              {back ? (
                <button
                  type="button"
                  className="btn"
                  disabled={pending}
                  onClick={() => {
                    setError(null);
                    setMode(back);
                  }}
                >
                  Back
                </button>
              ) : null}
              <button type="button" className="btn" onClick={close} data-autofocus>
                Cancel
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </dialog>
  );
}
