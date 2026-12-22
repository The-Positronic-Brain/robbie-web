import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { useClient, useSession } from '../session';
import { Empty, ErrorNote, Loading, Panel } from '../components/Bits';
import { useHousehold } from '../components/Household';
import { LinkNotice, useLinkActions, type Pair } from '../components/Links';
import { SpaceTag } from '../components/Spaces';
import { writableSpaces } from '../access';
import { readSuggestions, reasonWords, type SuggestedItem } from '../notes';
import { useLatest } from '../hooks';

/**
 * How far one read goes: never every page unasked. Enough for Home to say "20+", and for the
 * page to be worth looking at before "Load more".
 */
const BOUND = { enough: 20, requests: 6 };

interface Read {
  /** The spaces it was read for; an answer for others is not shown. */
  key: string;
  items: SuggestedItem[];
  more: boolean;
  complete: boolean;
  /** How many reads' worth it holds. */
  depth: number;
}

/** The notes waiting for a yes or a no, in the spaces where this person may give one. */
export function useSuggestions(enabled: boolean) {
  const { client } = useClient();
  const { me, subscribe } = useSession();
  const key = writableSpaces(me?.spaces ?? [])
    .map((space) => space.id)
    .join(',');
  const latest = useLatest();
  const [read, setRead] = useState<Read>({
    key: '',
    items: [],
    more: false,
    complete: false,
    depth: 1,
  });
  const [depth, setDepth] = useState(1);
  const [error, setError] = useState<unknown>(null);
  /** Pairs decided here, so an answer already on its way cannot bring one back. */
  const gone = useRef(new Set<string>());

  const undecided = useCallback(
    (items: SuggestedItem[]) =>
      items.flatMap((item) => {
        const missions = item.missions.filter(
          (m) => !gone.current.has(`${m.mission_id} ${item.evidence_id}`),
        );
        return missions.length > 0 ? [{ ...item, missions }] : [];
      }),
    [],
  );

  const load = useCallback(() => {
    if (!enabled) return;
    const current = latest();
    if (!key) return setRead({ key, items: [], more: false, complete: true, depth });
    readSuggestions(
      key.split(','),
      (ids, cursor) => client.missionSuggestions(ids, cursor ? { cursor } : {}),
      { enough: BOUND.enough * depth, requests: BOUND.requests * depth },
      current,
      // Shown as they arrive the first time; later a list is replaced only once it is whole.
      (items) => {
        if (!current()) return;
        setRead((old) =>
          old.key === key && old.complete
            ? old
            : { key, items: undecided(items), more: false, complete: false, depth },
        );
      },
    )
      .then(({ items, more }) => {
        if (!current()) return;
        setRead({ key, items: undecided(items), more, complete: true, depth });
        setError(null);
      })
      .catch((cause: unknown) => {
        if (current()) setError(cause);
      });
  }, [client, key, enabled, latest, depth, undecided]);

  useEffect(load, [load]);
  useEffect(
    () =>
      subscribe((change) => {
        const type = change.eventType ?? '';
        if (type.startsWith('mission.') || type.startsWith('capture.')) load();
      }),
    [subscribe, load],
  );

  /** A pair that was decided leaves the list at once; a stale list is read again. */
  const decided = useCallback(
    (pair: Pair, stale: boolean) => {
      if (stale) {
        gone.current.clear();
        return load();
      }
      gone.current.add(`${pair.missionId} ${pair.evidenceId}`);
      setRead((old) => ({ ...old, items: undecided(old.items) }));
    },
    [load, undecided],
  );

  const mine = read.key === key;
  const loadMore = () => {
    setError(null);
    if (error) load();
    else setDepth(read.depth + 1);
  };
  return {
    loadMore,
    loadingMore: depth > read.depth && !error,
    items: mine ? read.items : [],
    more: mine && read.more,
    complete: mine && read.complete,
    error,
    decided,
  };
}

export function Suggestions() {
  const household = useHousehold();
  const { items, more, complete, error, decided, loadMore, loadingMore } = useSuggestions(
    household === true,
  );
  const actions = useLinkActions(decided);

  if (household === false) return <Navigate to="/" replace />;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Suggestions</h1>
          <p className="muted measure page-head__lede">
            Notes that may belong to a mission. Nothing is linked until you say so.
          </p>
        </div>
      </div>
      <LinkNotice actions={actions} />
      <ErrorNote error={error} />
      {items.length === 0 ? (
        complete ? (
          more ? (
            <Empty title="Nothing found yet">There are older notes to look through.</Empty>
          ) : (
            <Empty title="Nothing to decide">New suggestions show up on Home.</Empty>
          )
        ) : error ? null : (
          <Loading />
        )
      ) : (
        <div className="stack">
          {items.map((item) => {
            const title = item.title ?? 'Untitled note';
            return (
              <Panel key={item.evidence_id} title={title}>
                <p className="muted measure">{item.excerpt}</p>
                <p className="row row--wrap">
                  <Link to={`/notes/${item.evidence_id}`} aria-label={`Open ${title}`}>
                    Open the note
                  </Link>
                  <SpaceTag spaceId={item.space_id} />
                </p>
                <ul className="links">
                  {item.missions.map((m) => {
                    const pair = {
                      missionId: m.mission_id,
                      mission: m.title,
                      evidenceId: item.evidence_id,
                      version: m.decision_version,
                    };
                    return (
                      <li key={m.mission_id} className="links__row">
                        <span className="chip chip--quiet">Suggested</span>
                        <Link to={`/missions/${m.mission_id}`}>{m.title}</Link>
                        <p className="links__why muted">{reasonWords(m.reason)}</p>
                        <span className="links__acts">
                          <button
                            type="button"
                            className="btn btn--small"
                            disabled={actions.busy}
                            aria-label={`Link ${title} to ${m.title}`}
                            onClick={() => actions.link(pair)}
                          >
                            Link
                          </button>
                          <button
                            type="button"
                            className="btn btn--small"
                            disabled={actions.busy}
                            aria-label={`Dismiss ${m.title} for ${title}`}
                            onClick={() => actions.dismiss(pair)}
                          >
                            Dismiss
                          </button>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </Panel>
            );
          })}
          {complete ? null : <Loading rows={1} />}
        </div>
      )}
      {complete && more ? (
        <button type="button" className="btn" disabled={loadingMore} onClick={loadMore}>
          {loadingMore ? 'Loading…' : 'Load more'}
        </button>
      ) : null}
    </>
  );
}

/** One quiet line on Home, however many there are. */
export function SuggestionsRow() {
  const household = useHousehold();
  const { items, more } = useSuggestions(household === true);
  if (items.length === 0 && !more) return null;
  const count = `${Math.min(items.length, BOUND.enough)}${
    more || items.length > BOUND.enough ? '+' : ''
  }`;
  return (
    <Link className="suggestrow" to="/suggestions">
      {items.length === 0
        ? 'Look for notes that belong to a mission'
        : count === '1'
          ? '1 note may belong to a mission'
          : `${count} notes may belong to a mission`}
    </Link>
  );
}
