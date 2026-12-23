import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { BeliefGraphView, ReviewQueueClaim } from '@robbie-brain/sdk';
import { RotateCcw } from 'lucide-react';
import { useNotesChanged } from '../hooks';
import { useClient, useSession } from '../session';
import { OrganizationDot } from '../components/Spaces';
import { ALL, colourSlot, graphScope, orderSpaces } from '../organizations.ts';
import { Empty, ErrorNote, Panel } from '../components/Bits';
import { GraphExplorer } from '../graph/Explorer';
import { Share2 } from 'lucide-react';
import { Glyph } from '../components/Glyph';

function remembered(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * What the brain believes, drawn (§3.4): accepted claims, the notes they rest on, their
 * missions, the people, places and projects they name, and the claims that depend on or
 * contradict one another.
 *
 * Only what is believed now: a withdrawn claim is not drawn, and neither is any line to it.
 * The picture starts small (the busiest points, or the whole graph when it is small) and
 * opens up point by point, so a large memory never arrives as a hairball. Selecting a point
 * lists its neighbours as text, so the picture is never the only way to read the graph.
 */
export function Graph() {
  const { client, spaceIds: everySpace } = useClient();
  const { me } = useSession();
  const spaces = useMemo(() => orderSpaces(me?.spaces ?? []), [me]);
  const key = `robbie.graph.shown.${me?.user.id ?? ''}`;
  const [chosen, setChosen] = useState(() => remembered(key));
  const scope = graphScope(spaces, chosen);
  const spaceIds = useMemo(() => (scope === ALL ? everySpace : [scope]), [scope, everySpace]);
  const show = (next: string) => {
    setChosen(next);
    try {
      localStorage.setItem(key, next);
    } catch {
      /* chosen again next time */
    }
  };
  const groups = useMemo(
    () =>
      scope === ALL
        ? spaces.map(({ id, name }) => ({ id, name, slot: colourSlot(spaces, id) }))
        : undefined,
    [scope, spaces],
  );
  // On a phone the choices are one row that scrolls: the chosen one is kept in it.
  const row = useRef<HTMLDivElement>(null);
  /** The choice during which a person scrolled the row: it is theirs until they choose again. */
  const handled = useRef<string | null>(null);
  useEffect(() => {
    const list = row.current;
    if (!list) return;
    if (handled.current !== scope) handled.current = null;
    // Also after the first time: the web font arriving widens every choice.
    const sizes = new ResizeObserver(() => {
      const pressed = list.querySelector<HTMLElement>('[aria-pressed="true"]');
      if (pressed && handled.current === null) {
        list.scrollLeft = pressed.offsetLeft - (list.clientWidth - pressed.offsetWidth) / 2;
      }
    });
    for (const element of [list, ...list.children]) sizes.observe(element);
    const byHand = () => {
      handled.current = scope;
    };
    const hands = ['pointerdown', 'wheel', 'keydown'] as const;
    for (const type of hands) list.addEventListener(type, byHand, { passive: true });
    return () => {
      sizes.disconnect();
      for (const type of hands) list.removeEventListener(type, byHand);
    };
  }, [scope, spaces]);
  const name = spaces.find((space) => space.id === scope)?.name;
  // An answer is kept with what it was asked for, so one organization is never drawn as another.
  const [answer, setAnswer] = useState<{ scope: string; graph: BeliefGraphView } | null>(null);
  const graph = answer?.scope === scope ? answer.graph : null;
  const [queue, setQueue] = useState<ReviewQueueClaim[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [round, setRound] = useState(0);

  useEffect(() => {
    // Read again every time the view opens, and ignore an answer that arrives after the scope
    // changed or the view was left: a renamed or merged entity must not come back under its old
    // name from a slow earlier request.
    let current = true;
    setError(null);
    client
      .beliefGraph(spaceIds, 200, { entities: true })
      .then((next) => {
        if (current) setAnswer({ scope, graph: next });
      })
      .catch((cause: unknown) => {
        if (current) setError(cause);
      });
    // The review queue says which accepted claims are in doubt. Without it the picture is
    // still right, only less informative, so its failure is not an error of the view.
    client
      .reviewQueue(spaceIds)
      .then((response) => {
        if (current) setQueue(response.items);
      })
      .catch(() => {
        if (current) setQueue([]);
      });
    return () => {
      current = false;
    };
  }, [client, scope, spaceIds, round]);

  const reload = useCallback(() => setRound((n) => n + 1), []);
  useNotesChanged(reload);

  return (
    <>
      <div className="page-head">
        <div className="page-head__title">
          <Glyph shape="circle" tone="entity" icon={Share2} size={44} />
          <div>
            <h1>Belief map</h1>
            <p className="muted measure" style={{ marginTop: 'var(--s2)' }}>
              What is believed now and what it rests on. Withdrawn claims are not drawn. Start from
              the busiest points, open any point to see what it is joined to.
            </p>
          </div>
        </div>
      </div>

      {spaces.length > 1 ? (
        <div className="graph-scope" role="group" aria-label="Organization shown" ref={row}>
          {spaces.map((space) => (
            <button
              key={space.id}
              type="button"
              aria-pressed={scope === space.id}
              onClick={() => show(space.id)}
            >
              <OrganizationDot spaceId={space.id} />
              {space.name}
            </button>
          ))}
          <button type="button" aria-pressed={scope === ALL} onClick={() => show(ALL)}>
            All
          </button>
        </div>
      ) : null}

      {error ? (
        <Panel
          title="The graph could not be read"
          action={
            <button className="btn btn--small" onClick={reload}>
              <RotateCcw size={14} aria-hidden="true" /> Try again
            </button>
          }
        >
          <ErrorNote error={error} />
          <p className="muted">
            Check that the Brain Server is reachable, then try again. Nothing was changed.
          </p>
        </Panel>
      ) : graph === null ? (
        <div className="graph-loading" aria-busy="true" role="status">
          <div className="graph-loading__pulse" aria-hidden="true" />
          <p>Reading what you believe…</p>
        </div>
      ) : graph.nodes.length === 0 ? (
        <Empty
          title={name ? `Nothing believed in ${name} yet` : 'Nothing believed yet'}
          glyph={<Glyph shape="square" tone="claim" outline="dotted" icon={Share2} size={52} />}
        >
          Accept a claim in <Link to="/review">Review</Link> and it appears here, joined to the note
          it came from.
        </Empty>
      ) : (
        <GraphExplorer key={scope} graph={graph} queue={queue} onChanged={reload} groups={groups} />
      )}
    </>
  );
}
