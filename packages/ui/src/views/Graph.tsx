import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { BeliefGraphView, ReviewQueueClaim } from '@robbie-brain/sdk';
import { RotateCcw } from 'lucide-react';
import { useClient } from '../session';
import { SpaceFilter, useViewScope } from '../components/Spaces';
import { Empty, ErrorNote, Panel } from '../components/Bits';
import { GraphExplorer } from '../graph/Explorer';
import { Share2 } from 'lucide-react';
import { Glyph } from '../components/Glyph';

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
  const { client } = useClient();
  const view = useViewScope();
  const spaceIds = view.ids;
  const [graph, setGraph] = useState<BeliefGraphView | null>(null);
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
        if (current) setGraph(next);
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
  }, [client, spaceIds, round]);

  const reload = useCallback(() => setRound((n) => n + 1), []);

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

      <SpaceFilter view={view} />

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
          title="Nothing believed yet"
          glyph={<Glyph shape="square" tone="claim" outline="dotted" icon={Share2} size={52} />}
        >
          Accept a claim in <Link to="/review">Review</Link> and it appears here, joined to the note
          it came from.
        </Empty>
      ) : (
        <GraphExplorer key={view.scope} graph={graph} queue={queue} onChanged={reload} />
      )}
    </>
  );
}
