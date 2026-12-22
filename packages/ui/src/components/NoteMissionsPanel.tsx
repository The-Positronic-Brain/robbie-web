import { useCallback, useEffect, useId, useState } from 'react';
import { Link } from 'react-router-dom';
import type { NoteMissions } from '@robbie-brain/sdk';
import { useClient } from '../session';
import { ErrorNote, Loading, Panel } from './Bits';
import { LinkNotice, useCanDecide, useLinkActions, type Pair } from './Links';
import { isMissingRoute, reasonWords } from '../notes';

/** The missions of one note: the ones somebody linked, the ones it may belong to, and adding. */
export function NoteMissionsPanel({ noteId, spaceId }: { noteId: string; spaceId: string }) {
  const { client } = useClient();
  const canDecide = useCanDecide(spaceId);
  const [found, setFound] = useState<NoteMissions | null>(null);
  const [missions, setMissions] = useState<{ id: string; title: string }[]>([]);
  const [chosen, setChosen] = useState('');
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const select = useId();

  const load = useCallback(() => {
    client
      .noteMissions(noteId)
      .then(setFound)
      .catch((cause: unknown) => (isMissingRoute(cause) ? setMissing(true) : setError(cause)));
  }, [client, noteId]);
  useEffect(load, [load]);

  useEffect(() => {
    if (!canDecide) return;
    client
      .listMissions([spaceId], ['draft', 'active', 'blocked', 'review'])
      // Only this space: a private note never reaches a shared mission.
      .then(({ items }) => setMissions(items.filter((m) => m.space_id === spaceId)))
      .catch(setError);
  }, [client, spaceId, canDecide]);

  const actions = useLinkActions(() => {
    setChosen('');
    load();
  });

  if (missing) return null;
  if (!found) return error ? <ErrorNote error={error} /> : <Loading rows={2} />;

  const pair = (missionId: string, mission: string): Pair => ({
    missionId,
    mission,
    evidenceId: noteId,
  });
  const offered = missions.filter((m) => !found.confirmed.some((c) => c.mission_id === m.id));

  return (
    <Panel title="Missions">
      <LinkNotice actions={actions} />
      <ErrorNote error={error} />
      {found.confirmed.length === 0 ? (
        <p className="muted">Not linked to any mission.</p>
      ) : (
        <ul className="links">
          {found.confirmed.map((m) => (
            <li key={m.mission_id} className="links__row">
              <span className="chip chip--gold">Linked</span>
              <Link to={`/missions/${m.mission_id}`}>{m.title}</Link>
              {canDecide ? (
                <button
                  type="button"
                  className="btn btn--small links__end"
                  disabled={actions.busy}
                  aria-label={`Remove from ${m.title}`}
                  onClick={() => actions.unlink(pair(m.mission_id, m.title))}
                >
                  Remove
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {found.suggested.length > 0 ? (
        <>
          <h3 className="links__heading">May belong to</h3>
          <ul className="links">
            {found.suggested.map((m) => (
              <li key={m.mission_id} className="links__row">
                <span className="chip chip--quiet">Suggested</span>
                <Link to={`/missions/${m.mission_id}`}>{m.title}</Link>
                <p className="links__why muted">{reasonWords(m.reason)}</p>
                {canDecide ? (
                  <span className="links__acts">
                    <button
                      type="button"
                      className="btn btn--small"
                      disabled={actions.busy}
                      aria-label={`Link to ${m.title}`}
                      onClick={() => actions.link(pair(m.mission_id, m.title))}
                    >
                      Link
                    </button>
                    <button
                      type="button"
                      className="btn btn--small"
                      disabled={actions.busy}
                      aria-label={`Dismiss ${m.title}`}
                      onClick={() => actions.dismiss(pair(m.mission_id, m.title))}
                    >
                      Dismiss
                    </button>
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </>
      ) : null}

      {canDecide && offered.length > 0 ? (
        <form
          className="links__add"
          onSubmit={(event) => {
            event.preventDefault();
            const mission = offered.find((m) => m.id === chosen);
            if (mission) actions.link(pair(mission.id, mission.title));
          }}
        >
          <label htmlFor={select}>Add to a mission</label>
          <select
            id={select}
            className="select destination__select"
            value={chosen}
            onChange={(event) => setChosen(event.target.value)}
          >
            <option value="">Choose a mission…</option>
            {offered.map((m) => (
              <option key={m.id} value={m.id}>
                {m.title}
              </option>
            ))}
          </select>
          <button className="btn" disabled={!chosen || actions.busy}>
            Add
          </button>
        </form>
      ) : null}
    </Panel>
  );
}
