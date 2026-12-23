/**
 * The belief graph as the interface reasons about it: pure data and pure functions, no DOM.
 *
 * Everything the picture decides (what a point looks like, which points are on screen, what
 * a click expands) lives here so it can be tested without a browser. The renderer only
 * paints what this module says.
 */
import { readableStatement } from '../voices.ts';

export type NodeKind = 'claim' | 'evidence' | 'mission' | 'entity';
export type EdgeKind =
  'supports' | 'refutes' | 'depends_on' | 'contradicts' | 'in_mission' | 'mentions';
export type EntityType = 'person' | 'organization' | 'project' | 'place' | 'other';

/**
 * How a claim stands, as far as the picture can tell. The server only draws accepted claims,
 * so `held` is the common case; the others are derived from the lines around a claim and from
 * the review queue, or are carried by the data when the server starts sending them.
 */
export type ClaimState = 'held' | 'in_doubt' | 'contested' | 'proposed' | 'withdrawn';

export interface InputNode {
  id: string;
  kind: NodeKind;
  label: string;
  space_id: string;
  detail: string | null;
  at: string | null;
  /** Optional: a review state the server may attach in future (`proposed`, `retracted`...). */
  review_state?: string;
}
export interface InputEdge {
  source: string;
  target: string;
  kind: EdgeKind;
  detail: string | null;
}
export interface InputGraph {
  nodes: readonly InputNode[];
  edges: readonly InputEdge[];
  truncated?: boolean;
}

export interface GNode {
  id: string;
  kind: NodeKind;
  label: string;
  detail: string | null;
  at: string | null;
  spaceId: string;
  entityType: EntityType | null;
  state: ClaimState | null;
  /** Number of lines touching this point. */
  degree: number;
  /** Lines of the `supports` kind that end at a claim: how much evidence stands behind it. */
  supportCount: number;
  /** The icon name from {@link ICON_NAMES} to draw inside the point. */
  icon: IconName;
}
export interface GEdge {
  id: number;
  source: string;
  target: string;
  kind: EdgeKind;
  detail: string | null;
}
export interface GraphData {
  nodes: GNode[];
  edges: GEdge[];
  byId: Map<string, GNode>;
  /** Every line touching a point, either end. */
  incident: Map<string, GEdge[]>;
  /** The distinct points one line away. */
  neighbours: Map<string, string[]>;
  truncated: boolean;
}

// --- Encoding -----------------------------------------------------------------------------

/** The lucide icons the picture uses, by the name the renderer's icon table knows them. */
export const ICON_NAMES = [
  'quote',
  'file-text',
  'mic',
  'flag',
  'user',
  'building-2',
  'folder-kanban',
  'map-pin',
  'tag',
  'triangle-alert',
  'swords',
  'zap',
] as const;
export type IconName = (typeof ICON_NAMES)[number];

export type Shape = 'circle' | 'square' | 'hexagon' | 'diamond';
/** Which category colour a kind is painted in; resolved per theme by the palette. */
export type Hue = 'claim' | 'evidence' | 'mission' | 'entity';

export interface KindEncoding {
  label: string;
  /** What the point is, in the words the rest of the app uses. */
  help: string;
  shape: Shape;
  hue: Hue;
  icon: IconName;
  /** Radius in world units before the importance bonus. */
  baseRadius: number;
}

export const KIND_ENCODING: Record<NodeKind, KindEncoding> = {
  claim: {
    label: 'Claim',
    help: 'A statement you accepted.',
    shape: 'square',
    hue: 'claim',
    icon: 'quote',
    baseRadius: 15,
  },
  evidence: {
    label: 'Note or file',
    help: 'A note, recording or file a claim rests on.',
    shape: 'hexagon',
    hue: 'evidence',
    icon: 'file-text',
    baseRadius: 14,
  },
  mission: {
    label: 'Mission',
    help: 'A goal that claims belong to.',
    shape: 'diamond',
    hue: 'mission',
    icon: 'flag',
    baseRadius: 18,
  },
  entity: {
    label: 'Person, place or project',
    help: 'Something claims name: a person, company or group, project or place.',
    shape: 'circle',
    hue: 'entity',
    icon: 'tag',
    baseRadius: 17,
  },
};

export const ENTITY_ENCODING: Record<EntityType, { label: string; icon: IconName }> = {
  person: { label: 'Person', icon: 'user' },
  organization: { label: 'Company or group', icon: 'building-2' },
  project: { label: 'Project', icon: 'folder-kanban' },
  place: { label: 'Place', icon: 'map-pin' },
  other: { label: 'Other', icon: 'tag' },
};

export interface StateEncoding {
  label: string;
  help: string;
  /** How the outline is drawn, so the state never depends on colour alone. */
  outline: 'solid' | 'dashed' | 'ring-warning' | 'ring-critical' | 'faded';
  badge: IconName | null;
}

export const STATE_ENCODING: Record<ClaimState, StateEncoding> = {
  held: {
    label: 'Held',
    help: 'Accepted, with nothing outstanding against it. Solid fill.',
    outline: 'solid',
    badge: null,
  },
  in_doubt: {
    label: 'Held, in doubt',
    help: 'Accepted, but a premise beneath it moved. Warning ring and a triangle badge.',
    outline: 'ring-warning',
    badge: 'triangle-alert',
  },
  contested: {
    label: 'Contested',
    help: 'Another held claim or a piece of evidence disagrees. Double ring and crossed swords.',
    outline: 'ring-critical',
    badge: 'swords',
  },
  proposed: {
    label: 'Proposed',
    help: 'Suggested, not accepted yet. Dashed outline, hollow.',
    outline: 'dashed',
    badge: null,
  },
  withdrawn: {
    label: 'Withdrawn',
    help: 'Retracted, rejected or replaced. Faded and struck through.',
    outline: 'faded',
    badge: null,
  },
};

export type Head = 'filled' | 'open' | 'bar' | 'diamond' | 'dot' | 'none';
export type Tone = 'neutral' | 'accent' | 'critical';

export interface EdgeEncoding {
  label: string;
  /** Read from the other end: "<label> this". */
  inbound: string;
  help: string;
  dash: readonly number[];
  width: number;
  head: Head;
  /** Draw the head at both ends. */
  both: boolean;
  tone: Tone;
  /** A badge icon drawn at the midpoint, for the lines that must stand out. */
  mid: IconName | null;
}

export const EDGE_ENCODING: Record<EdgeKind, EdgeEncoding> = {
  supports: {
    label: 'supports',
    inbound: 'supports this',
    help: 'Solid line, filled arrow: evidence behind a claim.',
    dash: [],
    width: 1.6,
    head: 'filled',
    both: false,
    tone: 'neutral',
    mid: null,
  },
  depends_on: {
    label: 'rests on',
    inbound: 'rests on this',
    help: 'Long dashes, open arrow: a claim built on another claim.',
    dash: [9, 4],
    width: 1.8,
    head: 'open',
    both: false,
    tone: 'accent',
    mid: null,
  },
  refutes: {
    label: 'counts against',
    inbound: 'counts against this',
    help: 'Thick solid red line ending in a bar: evidence against a claim.',
    dash: [],
    width: 2.6,
    head: 'bar',
    both: false,
    tone: 'critical',
    mid: null,
  },
  contradicts: {
    label: 'contradicts',
    inbound: 'contradicts this',
    help: 'Thick red dotted line, a diamond at each end and crossed swords: two claims that cannot both hold.',
    dash: [2, 5],
    width: 3,
    head: 'diamond',
    both: true,
    tone: 'critical',
    mid: 'swords',
  },
  in_mission: {
    label: 'belongs to',
    inbound: 'belongs to this',
    help: 'Fine dotted line, no arrow: a claim inside a mission.',
    dash: [1, 5],
    width: 1.4,
    head: 'none',
    both: false,
    tone: 'neutral',
    mid: null,
  },
  mentions: {
    label: 'names',
    inbound: 'names this',
    help: 'Dash-dot line ending in a dot: a claim naming a person, place or project.',
    dash: [6, 3, 1.5, 3],
    width: 1.5,
    head: 'dot',
    both: false,
    tone: 'accent',
    mid: null,
  },
};

export const NODE_KINDS = Object.keys(KIND_ENCODING) as NodeKind[];
export const EDGE_KINDS = Object.keys(EDGE_ENCODING) as EdgeKind[];
export const CLAIM_STATES = Object.keys(STATE_ENCODING) as ClaimState[];

const ENTITY_TYPES: readonly string[] = ['person', 'organization', 'project', 'place'];

export function entityTypeOf(detail: string | null): EntityType {
  return detail !== null && ENTITY_TYPES.includes(detail) ? (detail as EntityType) : 'other';
}

/** The icon a node shows: its kind's, refined by entity type or by a recording. */
export function iconFor(kind: NodeKind, detail: string | null): IconName {
  if (kind === 'entity') return ENTITY_ENCODING[entityTypeOf(detail)].icon;
  if (kind === 'evidence' && detail !== null && /audio|voice|record/i.test(detail)) return 'mic';
  return KIND_ENCODING[kind].icon;
}

/** What a screen reader and a tooltip call a point: "Person: Ines". */
export function describeNode(node: Pick<GNode, 'kind' | 'detail' | 'entityType' | 'label'>) {
  const type =
    node.kind === 'entity'
      ? ENTITY_ENCODING[node.entityType ?? entityTypeOf(node.detail)].label
      : KIND_ENCODING[node.kind].label;
  return `${type}: ${node.label}`;
}

export function claimStateFromReviewState(reviewState: string | undefined): ClaimState | null {
  switch (reviewState) {
    case 'proposed':
    case 'tentative':
      return 'proposed';
    case 'retracted':
    case 'superseded':
    case 'rejected':
      return 'withdrawn';
    default:
      return null;
  }
}

// --- Building -----------------------------------------------------------------------------

export interface BuildOptions {
  /** Claims the review queue says are held but in doubt. */
  inDoubt?: ReadonlySet<string>;
}

/**
 * Index a graph: degree, support counts, adjacency, and each claim's state. Lines whose ends
 * are not both present are dropped, as the server already does, so nothing dangles.
 */
export function buildGraph(input: InputGraph, options: BuildOptions = {}): GraphData {
  const present = new Set(input.nodes.map((n) => n.id));
  const edges: GEdge[] = [];
  for (const edge of input.edges) {
    if (edge.source === edge.target) continue;
    if (!present.has(edge.source) || !present.has(edge.target)) continue;
    edges.push({ id: edges.length, ...edge });
  }
  const incident = new Map<string, GEdge[]>();
  const neighbourSets = new Map<string, Set<string>>();
  const supportCount = new Map<string, number>();
  const contested = new Set<string>();
  for (const node of input.nodes) {
    incident.set(node.id, []);
    neighbourSets.set(node.id, new Set());
  }
  for (const edge of edges) {
    incident.get(edge.source)!.push(edge);
    incident.get(edge.target)!.push(edge);
    neighbourSets.get(edge.source)!.add(edge.target);
    neighbourSets.get(edge.target)!.add(edge.source);
    if (edge.kind === 'supports')
      supportCount.set(edge.target, (supportCount.get(edge.target) ?? 0) + 1);
    if (edge.kind === 'contradicts' || edge.kind === 'refutes') contested.add(edge.target);
    if (edge.kind === 'contradicts') contested.add(edge.source);
  }

  const nodes: GNode[] = input.nodes.map((n) => {
    let state: ClaimState | null = null;
    if (n.kind === 'claim') {
      const declared = claimStateFromReviewState(n.review_state);
      state =
        declared ??
        (contested.has(n.id) ? 'contested' : options.inDoubt?.has(n.id) ? 'in_doubt' : 'held');
    }
    return {
      id: n.id,
      kind: n.kind,
      label: n.kind === 'claim' ? readableStatement(n.label) : n.label,
      detail: n.detail,
      at: n.at,
      spaceId: n.space_id,
      entityType: n.kind === 'entity' ? entityTypeOf(n.detail) : null,
      state,
      degree: incident.get(n.id)!.length,
      supportCount: supportCount.get(n.id) ?? 0,
      icon: iconFor(n.kind, n.detail),
    };
  });
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const neighbours = new Map<string, string[]>();
  for (const [id, set] of neighbourSets) neighbours.set(id, [...set].sort());
  return { nodes, edges, byId, incident, neighbours, truncated: input.truncated ?? false };
}

/**
 * Importance sets the size of a point: more lines or more evidence behind it, bigger. Log
 * scaled so a hub is clearly bigger without swallowing its neighbours.
 */
export function nodeRadius(node: Pick<GNode, 'kind' | 'degree' | 'supportCount'>): number {
  const weight = node.degree + node.supportCount;
  return KIND_ENCODING[node.kind].baseRadius + Math.min(14, Math.log2(1 + weight) * 2.6);
}

// --- Filters ------------------------------------------------------------------------------

export interface Filters {
  kinds: ReadonlySet<NodeKind>;
  states: ReadonlySet<ClaimState>;
  edges: ReadonlySet<EdgeKind>;
}

export function allFilters(): Filters {
  return {
    kinds: new Set(NODE_KINDS),
    states: new Set(CLAIM_STATES),
    edges: new Set(EDGE_KINDS),
  };
}

export function filtersAreDefault(f: Filters): boolean {
  return (
    f.kinds.size === NODE_KINDS.length &&
    f.states.size === CLAIM_STATES.length &&
    f.edges.size === EDGE_KINDS.length
  );
}

export function toggleIn<T>(set: ReadonlySet<T>, value: T): Set<T> {
  const next = new Set(set);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return next;
}

export function nodePasses(node: GNode, f: Filters): boolean {
  if (!f.kinds.has(node.kind)) return false;
  return node.state === null || f.states.has(node.state);
}

export function edgePasses(edge: GEdge, f: Filters): boolean {
  return f.edges.has(edge.kind);
}

/** The neighbours of a point that are allowed through the filters, over allowed lines. */
export function passingNeighbours(data: GraphData, id: string, f: Filters): string[] {
  const out = new Set<string>();
  for (const edge of data.incident.get(id) ?? []) {
    if (!edgePasses(edge, f)) continue;
    const other = edge.source === id ? edge.target : edge.source;
    const node = data.byId.get(other);
    if (node && nodePasses(node, f)) out.add(other);
  }
  return [...out].sort();
}

// --- Progressive disclosure ---------------------------------------------------------------

/**
 * What is on screen is a small recipe, not a list of points: some seeds, plus the
 * neighbourhoods of the points the reader expanded. Collapsing a point only removes it from
 * the recipe, and whatever no longer follows from the recipe disappears with it.
 */
export interface View {
  seeds: readonly string[];
  expanded: readonly string[];
}

/** Below this many points the whole graph is the focused view: there is nothing to hide. */
export const SMALL_GRAPH = 70;
/** The overview grows hub by hub until it would pass this many points. */
export const OVERVIEW_BUDGET = 40;
/** How many of a hub's neighbours the overview brings along with it. */
export const OVERVIEW_PER_HUB = 4;

export function visibleIds(data: GraphData, view: View, f: Filters): Set<string> {
  const visible = new Set<string>();
  for (const id of view.seeds) {
    const node = data.byId.get(id);
    if (node && nodePasses(node, f)) visible.add(id);
  }
  const expanded = new Set(view.expanded);
  const done = new Set<string>();
  let changed = true;
  while (changed) {
    changed = false;
    for (const id of expanded) {
      if (done.has(id) || !visible.has(id)) continue;
      done.add(id);
      for (const n of passingNeighbours(data, id, f)) {
        if (!visible.has(n)) {
          visible.add(n);
          changed = true;
        }
      }
      changed = true;
    }
  }
  return visible;
}

/** How many allowed neighbours of a point are not on screen: the "+N" on its badge. */
export function hiddenCount(
  data: GraphData,
  id: string,
  visible: ReadonlySet<string>,
  f: Filters,
): number {
  let n = 0;
  for (const other of passingNeighbours(data, id, f)) if (!visible.has(other)) n++;
  return n;
}

export function expandNode(view: View, id: string): View {
  return view.expanded.includes(id) ? view : { ...view, expanded: [...view.expanded, id] };
}

/**
 * Collapse a point: drop its expansion, then drop any expansion whose point is no longer
 * reachable, so a collapsed branch does not leave dormant expansions behind.
 */
export function collapseNode(data: GraphData, view: View, id: string, f: Filters): View {
  const next: View = { ...view, expanded: view.expanded.filter((e) => e !== id) };
  const visible = visibleIds(data, next, f);
  return { ...next, expanded: next.expanded.filter((e) => visible.has(e)) };
}

/** The point and its neighbourhood out to `depth` lines. */
export function focusView(data: GraphData, id: string, f: Filters, depth = 1): View {
  const expanded: string[] = [];
  let frontier = [id];
  const seen = new Set([id]);
  for (let d = 0; d < depth && frontier.length > 0; d++) {
    const next: string[] = [];
    for (const current of frontier) {
      expanded.push(current);
      for (const n of passingNeighbours(data, current, f)) {
        if (!seen.has(n)) {
          seen.add(n);
          next.push(n);
        }
      }
    }
    frontier = next;
  }
  return { seeds: [id], expanded };
}

/**
 * Where to start: the whole graph when it is small, otherwise the busiest hubs (missions and
 * entities in turn), each with its
 * best-connected neighbours, until the picture would pass its budget. Hubs show a "+N" for
 * the neighbours they keep back, so the overview reads as a map with doors rather than a
 * crowd. Busiest first, ties broken by id, so the same graph always opens the same way.
 */
export function overviewView(
  data: GraphData,
  f: Filters,
  budget = OVERVIEW_BUDGET,
  perHub = OVERVIEW_PER_HUB,
): View {
  const candidates = data.nodes.filter((n) => nodePasses(n, f));
  if (candidates.length <= SMALL_GRAPH) {
    return { seeds: candidates.map((n) => n.id), expanded: [] };
  }
  const byDegree = (a: GNode, b: GNode) => b.degree - a.degree || a.id.localeCompare(b.id);
  // Missions and entities are the natural hubs; take them in turn so the first screen shows
  // both what is being worked on and who it involves, then anything else by degree.
  const missions = candidates.filter((n) => n.kind === 'mission').sort(byDegree);
  const entities = candidates.filter((n) => n.kind === 'entity').sort(byDegree);
  const others = candidates
    .filter((n) => n.kind !== 'mission' && n.kind !== 'entity')
    .sort(byDegree);
  const order: GNode[] = [];
  for (let i = 0; i < Math.max(missions.length, entities.length); i++) {
    if (missions[i]) order.push(missions[i]!);
    if (entities[i]) order.push(entities[i]!);
  }
  order.push(...others);
  const seeds: string[] = [];
  const shown = new Set<string>();
  for (const hub of order) {
    if (shown.size >= budget) break;
    if (shown.has(hub.id)) continue;
    const room = Math.max(0, Math.min(perHub, budget - shown.size - 1));
    const closest = passingNeighbours(data, hub.id, f)
      .map((id) => data.byId.get(id)!)
      .filter((n) => !shown.has(n.id))
      .sort(byDegree)
      .slice(0, room);
    for (const n of [hub, ...closest]) {
      seeds.push(n.id);
      shown.add(n.id);
    }
  }
  return { seeds, expanded: [] };
}

export function showAllView(data: GraphData, f: Filters): View {
  return { seeds: data.nodes.filter((n) => nodePasses(n, f)).map((n) => n.id), expanded: [] };
}

// --- Search -------------------------------------------------------------------------------

export function normalise(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** Points whose text matches every word of the query: prefix matches first, then busiest. */
export function searchNodes(data: GraphData, query: string, limit = 8): GNode[] {
  const words = normalise(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const scored: { node: GNode; score: number }[] = [];
  for (const node of data.nodes) {
    const text = normalise(node.label);
    if (!words.every((w) => text.includes(w))) continue;
    const first = words[0]!;
    const score = text.startsWith(first)
      ? 0
      : text.split(/[^\p{L}\p{N}]+/u).some((token) => token.startsWith(first))
        ? 1
        : 2;
    scored.push({ node, score });
  }
  scored.sort(
    (a, b) =>
      a.score - b.score || b.node.degree - a.node.degree || a.node.id.localeCompare(b.node.id),
  );
  return scored.slice(0, limit).map((s) => s.node);
}

// --- Labels -------------------------------------------------------------------------------

/** Cut at a word boundary where there is one close enough, and say so with an ellipsis. */
export function truncateLabel(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, Math.max(1, max - 1));
  const space = cut.lastIndexOf(' ');
  const base = space >= max * 0.55 ? cut.slice(0, space) : cut;
  return `${base.replace(/[\s.,;:]+$/, '')}…`;
}

/**
 * Wrap a label into at most `maxLines` lines no wider than `maxWidth`, measured by the
 * caller's own function (canvas text metrics in the app, a fixed width in tests). The last
 * line is shortened with an ellipsis when the text does not fit.
 */
export function wrapLabel(
  text: string,
  maxWidth: number,
  maxLines: number,
  measure: (s: string) => number,
): string[] {
  const words = text.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (let i = 0; i < words.length; i++) {
    const word = words[i]!;
    const candidate = line ? `${line} ${word}` : word;
    if (measure(candidate) <= maxWidth || line === '') {
      line = candidate;
      continue;
    }
    if (lines.length === maxLines - 1) {
      // Out of lines: everything left goes on this one and is cut to fit below.
      line = `${line} ${words.slice(i).join(' ')}`;
      break;
    }
    lines.push(line);
    line = word;
  }
  if (line) lines.push(line);
  return lines.map((l) => {
    if (measure(l) <= maxWidth) return l;
    let out = l;
    while (out.length > 1 && measure(`${out}…`) > maxWidth) out = out.slice(0, -1);
    return `${out.trimEnd()}…`;
  });
}

// --- Keyboard navigation ------------------------------------------------------------------

export type Direction = 'left' | 'right' | 'up' | 'down';
export interface Placed {
  id: string;
  x: number;
  y: number;
}

/**
 * The nearest candidate lying in the direction of an arrow key, within a 45° cone either
 * side of it. Null when nothing lies that way, so the key does nothing rather than jumping.
 */
export function pickInDirection(
  from: { x: number; y: number },
  candidates: readonly Placed[],
  direction: Direction,
): string | null {
  let best: { id: string; cost: number } | null = null;
  for (const c of candidates) {
    const dx = c.x - from.x;
    const dy = c.y - from.y;
    const along =
      direction === 'right' ? dx : direction === 'left' ? -dx : direction === 'down' ? dy : -dy;
    const across = direction === 'left' || direction === 'right' ? Math.abs(dy) : Math.abs(dx);
    if (along <= 0 || across > along) continue;
    const cost = along + across * 1.5;
    if (!best || cost < best.cost) best = { id: c.id, cost };
  }
  return best?.id ?? null;
}

/** Next/previous in a list, wrapping: the keyboard's way round the neighbours of a point. */
export function cycle<T>(items: readonly T[], current: T | null, step: 1 | -1): T | null {
  if (items.length === 0) return null;
  const index = current === null ? -1 : items.indexOf(current);
  if (index === -1) return step === 1 ? items[0]! : items[items.length - 1]!;
  return items[(index + step + items.length) % items.length]!;
}
