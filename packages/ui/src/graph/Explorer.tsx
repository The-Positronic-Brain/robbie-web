import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { BeliefGraphView, ReviewQueueClaim } from '@robbie-brain/sdk';
import {
  ArrowLeft,
  ChevronRight,
  Info,
  Maximize,
  Minus,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Waypoints,
  X,
} from 'lucide-react';
import {
  CLAIM_STATES,
  EDGE_ENCODING,
  EDGE_KINDS,
  KIND_ENCODING,
  NODE_KINDS,
  STATE_ENCODING,
  allFilters,
  buildGraph,
  collapseNode,
  describeNode,
  edgePasses,
  expandNode,
  filtersAreDefault,
  focusView,
  hiddenCount,
  overviewView,
  searchNodes,
  showAllView,
  toggleIn,
  truncateLabel,
  visibleIds,
  type ClaimState,
  type EdgeKind,
  type Filters,
  type GNode,
  type NodeKind,
  type View,
} from './model.ts';
import { themeFor, type GraphTheme } from './theme.ts';
import { GraphCanvas, type GraphCanvasHandle, type GraphGroup } from './GraphCanvas';
import { colourVariable } from '../organizations.ts';
import { Detail } from './Detail';
import { Legend } from './Legend';
import { EdgeSwatch, GraphIcon, NodeSwatch } from './GraphIcon';

/** Whether the current history entry is one a selection added. */
const marked = () =>
  Boolean((window.history.state as { usr?: { point?: boolean } | null } | null)?.usr?.point);

interface TrailEntry {
  view: View;
  label: string;
  focusId: string | null;
}

function useTheme(): GraphTheme {
  const [theme, setTheme] = useState(() =>
    themeFor(window.matchMedia('(prefers-color-scheme: dark)').matches),
  );
  useEffect(() => {
    const scheme = window.matchMedia('(prefers-color-scheme: dark)');
    const update = () => setTheme(themeFor(scheme.matches));
    scheme.addEventListener('change', update);
    return () => scheme.removeEventListener('change', update);
  }, []);
  return theme;
}

/**
 * The belief graph explorer: a focused picture you can open up point by point, with search,
 * filters, a legend and a side panel. One component for every place a graph is shown.
 */
export function GraphExplorer({
  graph,
  queue,
  onChanged,
  groups,
}: {
  graph: BeliefGraphView;
  queue: ReviewQueueClaim[];
  onChanged(): void;
  /** The organizations, when more than one is drawn. */
  groups?: readonly GraphGroup[] | undefined;
}) {
  const theme = useTheme();
  const canvas = useRef<GraphCanvasHandle>(null);
  const searchBox = useRef<HTMLInputElement>(null);

  const inDoubt = useMemo(
    () => new Set(queue.filter((c) => c.needs_review_since).map((c) => c.id)),
    [queue],
  );
  const queueById = useMemo(() => new Map(queue.map((c) => [c.id, c])), [queue]);
  const data = useMemo(() => buildGraph(graph, { inDoubt }), [graph, inDoubt]);

  const [filters, setFilters] = useState<Filters>(allFilters);
  const [trail, setTrail] = useState<TrailEntry[]>(() => [
    { view: overviewView(data, allFilters()), label: 'Overview', focusId: null },
  ]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [fitSignal, setFitSignal] = useState(0);
  const [legendOpen, setLegendOpen] = useState(false);
  // On a phone the search field and the filters are folded away behind a button each.
  const [searchOpen, setSearchOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const searchToggle = useRef<HTMLButtonElement>(null);
  const filtersToggle = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (searchOpen) searchBox.current?.focus();
  }, [searchOpen]);
  const [query, setQuery] = useState('');
  const [resultIndex, setResultIndex] = useState(0);
  const [announcement, setAnnouncement] = useState('');

  const current = trail[trail.length - 1]!;
  const visible = useMemo(
    () => visibleIds(data, current.view, filters),
    [data, current.view, filters],
  );

  // A reload (after a review action) can remove what the trail pointed at.
  useEffect(() => {
    setTrail((t) => {
      const last = t[t.length - 1]!;
      return visibleIds(data, last.view, allFilters()).size > 0
        ? t
        : [{ view: overviewView(data, allFilters()), label: 'Overview', focusId: null }];
    });
    setSelectedId((id) => (id && data.byId.has(id) ? id : null));
  }, [data]);

  const replaceView = useCallback((view: View) => {
    setTrail((t) => [...t.slice(0, -1), { ...t[t.length - 1]!, view }]);
  }, []);
  const push = useCallback((entry: TrailEntry) => {
    setTrail((t) => [...t, entry]);
    setFitSignal((n) => n + 1);
  }, []);

  // Back clears the highlight, as it closes anything opened on a phone: the first selection
  // leaves an entry in the history, and going back over it lets go.
  const location = useLocation();
  const navigate = useNavigate();
  const router = useRef({ location, navigate });
  router.current = { location, navigate };
  useEffect(() => {
    // Heard from the window, which says so even when React batches the two locations into one.
    const back = () => {
      if (marked()) return;
      setSelectedId(null);
      setAnnouncement('');
    };
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, []);

  const select = useCallback(
    (id: string | null) => {
      setSelectedId(id);
      if (id && !marked()) {
        const { location, navigate } = router.current;
        navigate(
          { pathname: location.pathname, search: location.search },
          { state: { point: true } },
        );
      } else if (!id && marked()) {
        router.current.navigate(-1);
      }
      const node = id ? data.byId.get(id) : undefined;
      const within = node && groups?.find((g) => g.id === node.spaceId)?.name;
      setAnnouncement(
        node
          ? `${describeNode(node)}${within ? `, in ${within}` : ''}. ${node.degree} connection${node.degree === 1 ? '' : 's'}.`
          : '',
      );
    },
    [data, groups],
  );

  const focus = useCallback(
    (id: string) => {
      const node = data.byId.get(id);
      if (!node) return;
      push({
        view: focusView(data, id, filters, 1),
        label: truncateLabel(node.label, 26),
        focusId: id,
      });
      select(id);
    },
    [data, filters, push, select],
  );

  const toggleExpand = useCallback(
    (id: string) => {
      if (hiddenCount(data, id, visible, filters) > 0) replaceView(expandNode(current.view, id));
      else replaceView(collapseNode(data, current.view, id, filters));
    },
    [data, visible, filters, current.view, replaceView],
  );
  const expand = useCallback(
    (id: string) => replaceView(expandNode(current.view, id)),
    [current.view, replaceView],
  );

  /** Select a point; if it is not on screen, bring it in through a neighbour that is. */
  const reveal = useCallback(
    (id: string) => {
      if (!visible.has(id)) {
        const via = (data.neighbours.get(id) ?? []).find((n) => visible.has(n));
        if (via) replaceView(expandNode(current.view, via));
        else {
          focus(id);
          return;
        }
      }
      select(id);
      requestAnimationFrame(() => canvas.current?.centerOn(id));
    },
    [visible, data, current.view, replaceView, focus, select],
  );

  const back = useCallback(() => {
    setTrail((t) => (t.length > 1 ? t.slice(0, -1) : t));
    setFitSignal((n) => n + 1);
  }, []);
  const jumpTo = (index: number) => {
    setTrail((t) => t.slice(0, index + 1));
    setFitSignal((n) => n + 1);
  };
  const toOverview = () => {
    setTrail([{ view: overviewView(data, filters), label: 'Overview', focusId: null }]);
    select(null);
    setFitSignal((n) => n + 1);
  };
  const showAll = () =>
    push({ view: showAllView(data, filters), label: 'All points', focusId: null });

  // --- Numbers for the header and chips --------------------------------------------------
  const counts = useMemo(() => {
    const kinds = new Map<NodeKind, number>();
    const states = new Map<ClaimState, number>();
    const edges = new Map<EdgeKind, number>();
    for (const n of data.nodes) {
      kinds.set(n.kind, (kinds.get(n.kind) ?? 0) + 1);
      if (n.state) states.set(n.state, (states.get(n.state) ?? 0) + 1);
    }
    for (const e of data.edges) edges.set(e.kind, (edges.get(e.kind) ?? 0) + 1);
    return { kinds, states, edges };
  }, [data]);
  const shownEdges = useMemo(
    () =>
      data.edges.filter(
        (e) => visible.has(e.source) && visible.has(e.target) && edgePasses(e, filters),
      ).length,
    [data, visible, filters],
  );
  const passingTotal = useMemo(
    () =>
      data.nodes.filter(
        (n) => filters.kinds.has(n.kind) && (n.state === null || filters.states.has(n.state)),
      ).length,
    [data, filters],
  );

  // --- Search ----------------------------------------------------------------------------
  const results = useMemo(() => searchNodes(data, query, 7), [data, query]);
  useEffect(() => setResultIndex(0), [query]);
  const pick = (node: GNode) => {
    setQuery('');
    if (!filters.kinds.has(node.kind) || (node.state && !filters.states.has(node.state)))
      setFilters(allFilters());
    reveal(node.id);
  };

  const selected = selectedId ? data.byId.get(selectedId) : undefined;
  // Escape from anywhere on the page, not only from the picture.
  useEffect(() => {
    if (!selected) return;
    const clear = (event: KeyboardEvent) => {
      const inField = (event.target as Element).closest?.('input, textarea, select, dialog');
      if (event.key === 'Escape' && !event.defaultPrevented && !inField) select(null);
    };
    document.addEventListener('keydown', clear);
    return () => document.removeEventListener('keydown', clear);
  }, [selected, select]);
  const organizationName = (spaceId: string) => groups?.find((g) => g.id === spaceId)?.name;
  const filtersOff =
    NODE_KINDS.length -
    filters.kinds.size +
    (CLAIM_STATES.length - filters.states.size) +
    (EDGE_KINDS.length - filters.edges.size);
  const hubs = useMemo(
    () =>
      [...data.nodes].sort((a, b) => b.degree - a.degree || a.id.localeCompare(b.id)).slice(0, 6),
    [data],
  );

  // With several organizations colour means which one, so a kind is told by shape and icon.
  const hue = (kind: keyof GraphTheme['hue']) => (groups ? theme.inkMuted : theme.hue[kind]);
  const onHue = (kind: keyof GraphTheme['hue']) => (groups ? theme.surface : theme.onHue[kind]);
  const style = {
    '--g-claim': hue('claim'),
    '--g-evidence': hue('evidence'),
    '--g-mission': hue('mission'),
    '--g-entity': hue('entity'),
    '--g-on-claim': onHue('claim'),
    '--g-on-evidence': onHue('evidence'),
    '--g-on-mission': onHue('mission'),
    '--g-on-entity': onHue('entity'),
    '--g-warning': theme.warning,
    '--g-critical': theme.critical,
    '--g-accent': theme.accent,
  } as CSSProperties;

  const chip = (
    pressed: boolean,
    onClick: () => void,
    label: string,
    count: number,
    icon: React.ReactNode,
    title?: string,
  ) => (
    <button
      type="button"
      className={`graph-chip${pressed ? ' graph-chip--on' : ''}`}
      aria-pressed={pressed}
      onClick={onClick}
      title={title}
    >
      {icon}
      <span>{label}</span>
      <span className="graph-chip__count">{count}</span>
    </button>
  );

  return (
    <div className="graph-explorer" style={style}>
      <div className="graph-toolbar">
        <nav className="graph-crumbs" aria-label="Where you are in the graph">
          <button
            className="graph-iconbtn"
            onClick={back}
            disabled={trail.length < 2}
            aria-label="Back to the previous view"
            title="Back (Backspace)"
          >
            <ArrowLeft size={16} aria-hidden="true" />
          </button>
          <ol>
            {trail.map((entry, i) => (
              <li key={i}>
                {i > 0 ? <ChevronRight size={14} aria-hidden="true" /> : null}
                <button
                  className="graph-crumb"
                  aria-current={i === trail.length - 1 ? 'step' : undefined}
                  onClick={() => jumpTo(i)}
                  disabled={i === trail.length - 1}
                >
                  {entry.label}
                </button>
              </li>
            ))}
          </ol>
        </nav>

        <button
          ref={searchToggle}
          type="button"
          className="graph-iconbtn graph-fold"
          aria-label="Search the graph"
          aria-expanded={searchOpen}
          aria-controls="graph-search"
          onClick={() => {
            if (searchOpen) setQuery('');
            setSearchOpen(!searchOpen);
          }}
        >
          <Search size={18} aria-hidden="true" />
        </button>

        <div className="graph-search" id="graph-search" role="search" data-open={searchOpen}>
          <Search size={16} aria-hidden="true" />
          <input
            ref={searchBox}
            type="search"
            className="graph-search__input"
            placeholder="Find a claim, person, note…"
            aria-label="Find a point in the graph"
            aria-controls="graph-results"
            aria-autocomplete="list"
            aria-expanded={results.length > 0}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setResultIndex((i) => Math.min(i + 1, results.length - 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setResultIndex((i) => Math.max(i - 1, 0));
              } else if (e.key === 'Enter' && results[resultIndex]) {
                e.preventDefault();
                pick(results[resultIndex]!);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                if (!query && searchOpen) {
                  setSearchOpen(false);
                  searchToggle.current?.focus();
                }
                setQuery('');
              }
            }}
          />
          {query ? (
            <button
              className="graph-iconbtn graph-iconbtn--bare"
              onClick={() => setQuery('')}
              aria-label="Clear search"
            >
              <X size={14} aria-hidden="true" />
            </button>
          ) : null}
          {query.trim() ? (
            <ul
              id="graph-results"
              className="graph-results"
              role="listbox"
              aria-label="Search results"
            >
              {results.length === 0 ? (
                <li className="graph-results__none">
                  Nothing in the graph matches “{query.trim()}”.
                </li>
              ) : (
                results.map((node, i) => (
                  <li key={node.id} role="option" aria-selected={i === resultIndex}>
                    <button
                      className={i === resultIndex ? 'is-active' : undefined}
                      onMouseEnter={() => setResultIndex(i)}
                      onClick={() => pick(node)}
                    >
                      <GraphIcon name={node.icon} size={15} />
                      <span>{truncateLabel(node.label, 70)}</span>
                      <small>{describeNode(node).split(':')[0]}</small>
                    </button>
                  </li>
                ))
              )}
            </ul>
          ) : null}
        </div>

        <div className="graph-stats" aria-live="polite">
          <span>
            <strong>{visible.size}</strong> of {passingTotal} points
            <span className="graph-stats__lines"> · {shownEdges} lines</span>
          </span>
          {visible.size < passingTotal ? (
            <button className="btn btn--small" onClick={showAll}>
              Show all
            </button>
          ) : null}
          <button
            className="btn btn--small graph-stats__overview"
            onClick={toOverview}
            aria-label="Overview"
          >
            <Waypoints size={14} aria-hidden="true" /> <span>Overview</span>
          </button>
        </div>

        <button
          ref={filtersToggle}
          type="button"
          className="btn btn--small graph-fold graph-fold--filters"
          aria-expanded={filtersOpen}
          aria-controls="graph-filters"
          onClick={() => setFiltersOpen(!filtersOpen)}
        >
          <SlidersHorizontal size={16} aria-hidden="true" /> Filters
          {filtersOff > 0 ? (
            <span className="graph-fold__count">
              {filtersOff}
              <span className="visually-hidden"> active</span>
            </span>
          ) : null}
        </button>
      </div>

      <div
        className="graph-filters"
        id="graph-filters"
        role="group"
        aria-label="Filters"
        data-open={filtersOpen}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || !filtersOpen) return;
          event.preventDefault();
          setFiltersOpen(false);
          filtersToggle.current?.focus();
        }}
      >
        <span className="graph-filters__label">Show</span>
        {NODE_KINDS.map((kind) =>
          chip(
            filters.kinds.has(kind),
            () => setFilters((f) => ({ ...f, kinds: toggleIn(f.kinds, kind) })),
            KIND_ENCODING[kind].label,
            counts.kinds.get(kind) ?? 0,
            <NodeSwatch kind={kind} size={18} />,
            KIND_ENCODING[kind].help,
          ),
        )}
        <span className="graph-filters__sep" aria-hidden="true" />
        {CLAIM_STATES.filter(
          (s) => (counts.states.get(s) ?? 0) > 0 || s === 'in_doubt' || s === 'contested',
        ).map((state) =>
          chip(
            filters.states.has(state),
            () => setFilters((f) => ({ ...f, states: toggleIn(f.states, state) })),
            STATE_ENCODING[state].label,
            counts.states.get(state) ?? 0,
            <NodeSwatch kind="claim" state={state} size={18} />,
            STATE_ENCODING[state].help,
          ),
        )}
        <span className="graph-filters__sep" aria-hidden="true" />
        {EDGE_KINDS.map((kind) =>
          chip(
            filters.edges.has(kind),
            () => setFilters((f) => ({ ...f, edges: toggleIn(f.edges, kind) })),
            EDGE_ENCODING[kind].label,
            counts.edges.get(kind) ?? 0,
            <EdgeSwatch kind={kind} width={26} />,
            EDGE_ENCODING[kind].help,
          ),
        )}
        {!filtersAreDefault(filters) ? (
          <button className="graph-chip graph-chip--reset" onClick={() => setFilters(allFilters())}>
            <X size={13} aria-hidden="true" /> Clear filters
          </button>
        ) : null}
      </div>

      {graph.truncated ? (
        <p className="muted graph-note">
          Showing the {data.nodes.filter((n) => n.kind === 'claim').length} most recent claims;
          older ones are not drawn.
        </p>
      ) : null}

      {groups ? (
        <ul className="graph-orgs" aria-label="Organizations in this picture">
          {groups.map((group) => (
            <li key={group.id}>
              <span
                className="orgdot"
                aria-hidden="true"
                style={{ background: colourVariable(group.slot) }}
              />
              {group.name}
            </li>
          ))}
        </ul>
      ) : null}

      <div className="graph-stage">
        <div className="graph-viewport">
          <GraphCanvas
            ref={canvas}
            data={data}
            view={current.view}
            filters={filters}
            selectedId={selectedId}
            focusId={current.focusId}
            onSelect={select}
            onFocus={focus}
            onExpand={expand}
            onToggleExpand={toggleExpand}
            onBack={back}
            fitSignal={fitSignal}
            groups={groups}
          />
          {selected ? (
            <button
              type="button"
              className="graph-peek"
              onClick={() => {
                const panel = document.getElementById('graph-detail');
                panel?.scrollIntoView({ block: 'start' });
                panel?.focus({ preventScroll: true });
              }}
            >
              <span>{truncateLabel(selected.label, 60)}</span>
              <strong>Read details</strong>
            </button>
          ) : null}
          <div className="graph-controls" role="group" aria-label="Zoom">
            <button
              className="graph-iconbtn"
              onClick={() => canvas.current?.zoomBy(1.4)}
              aria-label="Zoom in"
              title="Zoom in (+)"
            >
              <Plus size={18} aria-hidden="true" />
            </button>
            <button
              className="graph-iconbtn"
              onClick={() => canvas.current?.zoomBy(1 / 1.4)}
              aria-label="Zoom out"
              title="Zoom out (−)"
            >
              <Minus size={18} aria-hidden="true" />
            </button>
            <button
              className="graph-iconbtn"
              onClick={() => canvas.current?.fit()}
              aria-label="Fit to screen"
              title="Fit to screen (0)"
            >
              <Maximize size={17} aria-hidden="true" />
            </button>
            <button
              className="graph-iconbtn"
              onClick={() => canvas.current?.reset()}
              aria-label="Reset zoom"
              title="Reset zoom to 100%"
            >
              <RotateCcw size={16} aria-hidden="true" />
            </button>
          </div>
          <div className="graph-legend-wrap">
            <button
              className="graph-legend-toggle"
              onClick={() => setLegendOpen((o) => !o)}
              aria-expanded={legendOpen}
              aria-controls="graph-legend"
            >
              <Info size={15} aria-hidden="true" /> Legend &amp; keys
            </button>
            {legendOpen ? (
              <div id="graph-legend">
                <Legend />
              </div>
            ) : null}
          </div>
          {visible.size === 0 ? (
            <div className="graph-empty" role="status">
              <h3>Nothing matches these filters</h3>
              <p className="muted">
                Turn a kind or a line back on, or start again from the overview.
              </p>
              <button
                className="btn btn--small btn--primary"
                onClick={() => setFilters(allFilters())}
              >
                Clear filters
              </button>
            </div>
          ) : null}
        </div>

        {selected ? (
          <Detail
            node={selected}
            data={data}
            visible={visible}
            hiddenNeighbours={hiddenCount(data, selected.id, visible, filters)}
            expanded={current.view.expanded.includes(selected.id)}
            queueItem={queueById.get(selected.id)}
            onSelect={reveal}
            onFocus={focus}
            onToggleExpand={toggleExpand}
            onClose={() => select(null)}
            onChanged={onChanged}
            organization={organizationName(selected.spaceId)}
            organizationSlot={groups?.find((g) => g.id === selected.spaceId)?.slot ?? null}
          />
        ) : (
          <aside className="graph-detail graph-detail--idle" aria-label="Start here">
            <h2>Start anywhere</h2>
            <p className="muted">
              Select a point to read it. Double-click one to focus on it and its neighbours; the
              <strong> +N </strong> badge opens the neighbours it is hiding.
            </p>
            <h3>Busiest points</h3>
            <ul className="graph-connections">
              {hubs.map((node) => (
                <li key={node.id}>
                  <button
                    className="graph-connection"
                    onClick={() => reveal(node.id)}
                    title={describeNode(node)}
                  >
                    <GraphIcon name={node.icon} size={14} />
                    <span>{node.label}</span>
                    <em>{node.degree}</em>
                  </button>
                </li>
              ))}
            </ul>
          </aside>
        )}
      </div>

      <details className="graph-list">
        <summary>Browse the {visible.size} points shown as a list</summary>
        <ul>
          {[...visible]
            .map((id) => data.byId.get(id)!)
            .sort((a, b) => b.degree - a.degree || a.label.localeCompare(b.label))
            .map((node) => (
              <li key={node.id}>
                <button className="graph-connection" onClick={() => select(node.id)}>
                  <GraphIcon name={node.icon} size={14} />
                  <span>
                    {describeNode(node)}
                    {organizationName(node.spaceId) ? `, in ${organizationName(node.spaceId)}` : ''}
                  </span>
                </button>
              </li>
            ))}
        </ul>
      </details>

      <p className="graph-sr" role="status" aria-live="polite">
        {announcement}
      </p>
    </div>
  );
}
