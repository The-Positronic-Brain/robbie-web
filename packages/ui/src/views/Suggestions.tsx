import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { useClient, useSession } from '../session';
import { Empty, ErrorNote, Loading, Panel } from '../components/Bits';
import { useHousehold } from '../components/Household';
import { LinkNotice, useLinkActions, type Pair } from '../components/Links';
import { SpaceTag } from '../components/Spaces';
import { writableSpaces } from '../access';
import { eachSuggestionPage, reasonWords, type SuggestedItem } from '../notes';
import { useLatest } from '../hooks';

/** Every note waiting for a yes or a no, in the spaces where this person may give one. */
export function useSuggestions(enabled: boolean) {
  const { client } = useClient();
  const { me, subscribe } = useSession();
  const ids = writableSpaces(me?.spaces ?? []).map((space) => space.id);
  const key = ids.join(',');
  const latest = useLatest();
  const [items, setItems] = useState<SuggestedItem[]>([]);
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(() => {
    if (!enabled) return;
    const current = latest();
    if (!key) return setComplete(true);
    const found: SuggestedItem[] = [];
    eachSuggestionPage(
      (cursor) => client.missionSuggestions(key.split(','), cursor ? { cursor } : {}),
      (page) => {
        found.push(...page);
        // Shown as they arrive; a shorter list replaces the old one only once it is whole.
        if (page.length > 0) setItems((old) => (old.length > found.length ? old : [...found]));
      },
      current,
    )
      .then(() => {
        if (!current()) return;
        setItems(found);
        setComplete(true);
        setError(null);
      })
      .catch((cause: unknown) => {
        if (current()) setError(cause);
      });
  }, [client, key, enabled, latest]);

  useEffect(load, [load]);
  useEffect(
    () =>
      subscribe((change) => {
        const type = change.eventType ?? '';
        if (type.startsWith('mission.') || type.startsWith('capture.')) load();
      }),
    [subscribe, load],
  );

  /** A pair that was decided leaves the list at once. */
  const decided = useCallback((pair: Pair) => {
    setItems((current) =>
      current.flatMap((item) => {
        if (item.evidence_id !== pair.evidenceId) return [item];
        const missions = item.missions.filter((m) => m.mission_id !== pair.missionId);
        return missions.length > 0 ? [{ ...item, missions }] : [];
      }),
    );
  }, []);

  return { items, complete, error, decided };
}

export function Suggestions() {
  const household = useHousehold();
  const { items, complete, error, decided } = useSuggestions(household === true);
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
          <Empty title="Nothing to decide">New suggestions show up on Home.</Empty>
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
    </>
  );
}

/** One quiet line on Home, however many there are. */
export function SuggestionsRow() {
  const household = useHousehold();
  const { items } = useSuggestions(household === true);
  if (items.length === 0) return null;
  return (
    <Link className="suggestrow" to="/suggestions">
      {items.length === 1
        ? '1 note may belong to a mission'
        : `${items.length} notes may belong to a mission`}
    </Link>
  );
}
