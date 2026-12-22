import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { MissionListItem, MissionSnapshot } from '@robbie-brain/sdk';
import { Flag, MessageCircleQuestionMark } from 'lucide-react';
import { useClient, useSession } from '../session';
import { useLatest } from '../hooks';
import { SpaceFilter, SpaceTag, useViewScope } from '../components/Spaces';
import { Empty, ErrorNote, Loading } from '../components/Bits';
import { Glyph } from '../components/Glyph';
import { isOpenMission, missionStateLabel } from '../home';
import { OpenLoop } from './Mission';

/**
 * Open questions across every open mission (open loops, §9.5).
 *
 * The server keeps open loops per mission and has no list of its own for them, so this reads
 * the missions that report any and asks each for its snapshot. A mission whose snapshot fails
 * says so in its own group rather than disappearing, so a missing question is never mistaken
 * for an answered one.
 */

interface Group {
  mission: MissionListItem;
  loops: MissionSnapshot['open_loops'] | null;
}

export function Questions() {
  const { client, spaceIds } = useClient();
  const view = useViewScope();
  const latest = useLatest();
  const { subscribe } = useSession();
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(() => {
    const current = latest();
    if (view.ids.length === 0) {
      setGroups([]);
      return;
    }
    setError(null);
    client
      .listMissions(view.ids)
      .then(async ({ items }) => {
        const asking = items.filter((m) => isOpenMission(m.state) && Number(m.open_loop_count) > 0);
        const loaded = await Promise.all(
          asking.map((mission) =>
            client
              .missionSnapshot(mission.id, spaceIds)
              .then((snapshot): Group => ({ mission, loops: snapshot.open_loops ?? null }))
              .catch((): Group => ({ mission, loops: null })),
          ),
        );
        if (current()) setGroups(loaded);
      })
      .catch(setError);
  }, [client, spaceIds.join(','), view.ids.join(','), latest]);

  useEffect(load, [load]);
  useEffect(
    () =>
      subscribe((change) => {
        if (/^(open_loop\.|capture\.deleted$|mission\.moved$)/.test(change.eventType ?? '')) load();
      }),
    [subscribe, load],
  );

  const total = groups?.reduce((sum, g) => sum + (g.loops?.length ?? 0), 0) ?? 0;

  return (
    <>
      <div className="page-head">
        <div className="page-head__title">
          <Glyph shape="diamond" tone="mission" icon={MessageCircleQuestionMark} size={44} />
          <div>
            <h1>Open questions</h1>
            <p className="muted measure">
              What your missions are still waiting to find out. An answer is recorded on its
              mission, with your name on it.
            </p>
          </div>
        </div>
        {groups ? <span className="page-head__count">{total} open</span> : null}
      </div>

      <ErrorNote error={error} />
      <SpaceFilter view={view} />

      {groups === null && !error ? (
        <Loading rows={4} />
      ) : groups && groups.length === 0 ? (
        <Empty
          title="No open questions"
          glyph={
            <Glyph
              shape="diamond"
              tone="mission"
              outline="dotted"
              icon={MessageCircleQuestionMark}
              size={52}
            />
          }
        >
          When a mission is waiting on an answer, a person or a risk, it is listed here so it is not
          lost between visits.
        </Empty>
      ) : (
        <div className="stack">
          {groups?.map(({ mission, loops }) => (
            <section key={mission.id} className="panel qgroup" aria-labelledby={`q-${mission.id}`}>
              <header className="qgroup__head">
                <Glyph
                  shape="diamond"
                  tone={mission.state === 'blocked' ? 'warning' : 'mission'}
                  icon={Flag}
                  size={32}
                  filled={mission.state === 'active'}
                />
                <h2 id={`q-${mission.id}`}>
                  <Link to={`/missions/${mission.id}`}>{mission.title}</Link>
                </h2>
                <span className="chip chip--quiet">{missionStateLabel(mission.state)}</span>
                <SpaceTag spaceId={mission.space_id} />
              </header>
              {loops === null ? (
                <p className="error">
                  This mission’s questions could not be read.{' '}
                  <button type="button" className="btn btn--small" onClick={load}>
                    Try again
                  </button>
                </p>
              ) : loops.length === 0 ? (
                <p className="muted">Answered since this list was loaded.</p>
              ) : (
                <ul className="loops">
                  {loops.map((loop) => (
                    <li key={loop.id}>
                      <OpenLoop loop={loop} onAnswered={load} />
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      )}
    </>
  );
}
