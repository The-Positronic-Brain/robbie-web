import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { BeliefGraphView } from '@robbie-brain/sdk';
import { useClient } from '../session';
import { Empty, ErrorNote, Loading, Panel } from '../components/Bits';
import { layoutGraph } from '../graph-layout';
import { ENTITY_KIND } from '../entity-kinds';

type GraphNode = BeliefGraphView['nodes'][number];
type GraphEdge = BeliefGraphView['edges'][number];

const WIDTH = 960;
const HEIGHT = 640;

const NODE_STYLE: Record<GraphNode['kind'], { fill: string; radius: number; name: string }> = {
  claim: { fill: 'var(--cyan)', radius: 7, name: 'Claim you accepted' },
  evidence: { fill: 'var(--gold)', radius: 6, name: 'Note or file it rests on' },
  mission: { fill: 'var(--navy)', radius: 9, name: 'Mission' },
  entity: { fill: 'var(--entity)', radius: 6, name: 'Person, place or project named' },
};

const EDGE_STYLE: Record<GraphEdge['kind'], { stroke: string; dash?: string; name: string }> = {
  supports: { stroke: 'var(--line-strong)', name: 'supports' },
  refutes: { stroke: 'var(--danger)', name: 'counts against' },
  depends_on: { stroke: 'var(--cyan-ink)', name: 'rests on' },
  contradicts: { stroke: 'var(--danger)', dash: '4 3', name: 'contradicts' },
  in_mission: { stroke: 'var(--ink-faint)', dash: '2 3', name: 'belongs to' },
  mentions: { stroke: 'var(--entity)', dash: '1 3', name: 'names' },
};

/**
 * What the brain believes, drawn (§3.4): accepted claims, the notes they rest on, their
 * missions, and the claims that depend on or contradict one another.
 *
 * Only what is believed now: a withdrawn claim is not drawn, and neither is any line to it.
 * Selecting a node lists its neighbours as text, so the picture is never the only way to read
 * the graph. The people, organisations, projects and places that claims name are points too
 * (core ADR 0025), so two notes about the same person meet at that person.
 */
export function Graph() {
  const { client, spaceIds } = useClient();
  const [graph, setGraph] = useState<BeliefGraphView | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    // Read again every time the view opens, and ignore an answer that arrives after the scope
    // changed or the view was left: a renamed or merged entity must not come back under its old
    // name from a slow earlier request.
    let current = true;
    client
      .beliefGraph(spaceIds, 200, { entities: true })
      .then((next) => {
        if (current) setGraph(next);
      })
      .catch((cause: unknown) => {
        if (current) setError(cause);
      });
    return () => {
      current = false;
    };
  }, [client, spaceIds]);

  const positions = useMemo(
    () => (graph ? layoutGraph(graph.nodes, graph.edges, { width: WIDTH, height: HEIGHT }) : null),
    [graph],
  );
  const byId = useMemo(() => new Map(graph?.nodes.map((n) => [n.id, n]) ?? []), [graph]);
  const neighbours = useMemo(() => {
    if (!graph || !selected) return [];
    return graph.edges.flatMap((edge) => {
      if (edge.source === selected) return [{ edge, other: byId.get(edge.target), outgoing: true }];
      if (edge.target === selected)
        return [{ edge, other: byId.get(edge.source), outgoing: false }];
      return [];
    });
  }, [graph, selected, byId]);
  const current = selected ? byId.get(selected) : undefined;

  return (
    <>
      <div className="page-head">
        <div>
          <p className="eyebrow">Memory</p>
          <h1>Graph</h1>
          <p className="muted measure" style={{ marginTop: 'var(--s2)' }}>
            What is believed now and what it rests on. Withdrawn claims are not drawn. Select a
            point to read it and its connections.
          </p>
        </div>
      </div>

      <ErrorNote error={error} />

      {graph === null || positions === null ? (
        error ? null : (
          <Loading rows={6} />
        )
      ) : graph.nodes.length === 0 ? (
        <Empty title="Nothing believed yet">
          Accept a claim in Review and it appears here, joined to the note it came from.
        </Empty>
      ) : (
        <>
          {graph.truncated ? (
            <p className="muted">Showing the 200 most recent claims; older ones are not drawn.</p>
          ) : null}
          <div className="apparatus" style={{ marginBottom: 'var(--s3)' }}>
            {Object.entries(NODE_STYLE).map(([kind, style]) => (
              <span key={kind}>
                <svg width="12" height="12" aria-hidden="true">
                  <circle cx="6" cy="6" r="5" fill={style.fill} />
                </svg>{' '}
                {style.name}
              </span>
            ))}
            {Object.entries(EDGE_STYLE).map(([kind, style]) => (
              <span key={kind}>
                <svg width="20" height="8" aria-hidden="true">
                  <line
                    x1="0"
                    y1="4"
                    x2="20"
                    y2="4"
                    stroke={style.stroke}
                    strokeWidth="2"
                    strokeDasharray={style.dash}
                  />
                </svg>{' '}
                {style.name}
              </span>
            ))}
          </div>
          <svg
            viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
            role="img"
            aria-label={`Belief graph: ${graph.nodes.length} points, ${graph.edges.length} connections`}
            style={{
              width: '100%',
              height: 'auto',
              background: 'var(--surface-sunken)',
              borderRadius: 'var(--radius-lg)',
            }}
            onClick={() => setSelected(null)}
          >
            {graph.edges.map((edge, i) => {
              const a = positions.get(edge.source);
              const b = positions.get(edge.target);
              if (!a || !b) return null;
              const style = EDGE_STYLE[edge.kind];
              const lit =
                selected !== null && (edge.source === selected || edge.target === selected);
              return (
                <line
                  key={i}
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  stroke={style.stroke}
                  strokeWidth={lit ? 2.5 : 1.2}
                  strokeDasharray={style.dash}
                  opacity={selected === null || lit ? 0.9 : 0.25}
                />
              );
            })}
            {graph.nodes.map((node) => {
              const p = positions.get(node.id)!;
              const style = NODE_STYLE[node.kind];
              const isSelected = node.id === selected;
              return (
                <circle
                  key={node.id}
                  cx={p.x}
                  cy={p.y}
                  r={isSelected ? style.radius + 3 : style.radius}
                  fill={style.fill}
                  stroke={isSelected ? 'var(--ink)' : 'var(--surface)'}
                  strokeWidth={isSelected ? 2.5 : 1.5}
                  style={{ cursor: 'pointer' }}
                  tabIndex={0}
                  role="button"
                  aria-label={`${style.name}: ${node.label}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    setSelected(node.id);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') setSelected(node.id);
                  }}
                >
                  <title>{node.label}</title>
                </circle>
              );
            })}
          </svg>

          {current ? (
            <Panel
              title={
                current.kind === 'entity'
                  ? (ENTITY_KIND[current.detail ?? ''] ?? NODE_STYLE.entity.name)
                  : NODE_STYLE[current.kind].name
              }
            >
              <p className="measure">{current.label}</p>
              <div className="apparatus">
                {current.detail && current.kind !== 'entity' ? (
                  <span>{current.detail.replace('_', ' ')}</span>
                ) : null}
                {current.at ? <span>{new Date(current.at).toLocaleString()}</span> : null}
                {current.kind === 'mission' ? (
                  <Link to={`/missions/${current.id}`}>Open mission</Link>
                ) : null}
                {current.kind === 'entity' ? (
                  <Link to={`/entities?entity=${encodeURIComponent(current.id)}`}>
                    Rename, merge or add names
                  </Link>
                ) : null}
              </div>
              {neighbours.length === 0 ? (
                <p className="muted">No connections to anything else drawn here.</p>
              ) : (
                <ul className="stack--tight stack" style={{ marginTop: 'var(--s3)' }}>
                  {neighbours.map(({ edge, other, outgoing }, i) =>
                    other ? (
                      <li key={i}>
                        <span className="muted">
                          {outgoing
                            ? EDGE_STYLE[edge.kind].name
                            : `${EDGE_STYLE[edge.kind].name} this:`}
                        </span>{' '}
                        <button className="btn btn--small" onClick={() => setSelected(other.id)}>
                          {other.label.length > 90 ? `${other.label.slice(0, 90)}…` : other.label}
                        </button>
                      </li>
                    ) : null,
                  )}
                </ul>
              )}
            </Panel>
          ) : null}
        </>
      )}
    </>
  );
}
