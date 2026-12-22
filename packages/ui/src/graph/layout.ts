/**
 * A force layout that holds still.
 *
 * Deterministic (the same graph lands in the same place on every visit, so a person learns
 * where things are), synchronous, and incremental: points that already have a position keep
 * it, and points that are new appear next to the neighbour that brought them. Opening one
 * point therefore never reshuffles the picture a person was reading.
 *
 * Repulsion uses a uniform grid with a cutoff, so a thousand points cost a few million
 * operations rather than a million pair checks per step.
 */

export interface LayoutNode {
  id: string;
  /** Radius in world units, so big points keep their distance. */
  r: number;
}
export interface LayoutEdge {
  source: string;
  target: string;
}
export interface Point {
  x: number;
  y: number;
}

const GOLDEN_ANGLE = 2.399963229728653;
/** How far apart two connected points like to sit, beyond their own radii. */
const LINK_GAP = 56;
/** Repulsion reaches no further than this; past it points do not notice each other. */
const CUTOFF = 260;
/** A point that was already placed moves this much as freely as a new one. */
const ANCHORED_MOBILITY = 0.03;

export function layoutGraph(
  nodes: readonly LayoutNode[],
  edges: readonly LayoutEdge[],
  previous: ReadonlyMap<string, Point> = new Map(),
  iterations?: number,
): Map<string, Point> {
  const n = nodes.length;
  const out = new Map<string, Point>();
  if (n === 0) return out;

  const index = new Map(nodes.map((node, i) => [node.id, i]));
  const links: [number, number][] = [];
  const adjacent: number[][] = nodes.map(() => []);
  for (const e of edges) {
    const a = index.get(e.source);
    const b = index.get(e.target);
    if (a === undefined || b === undefined || a === b) continue;
    links.push([a, b]);
    adjacent[a]!.push(b);
    adjacent[b]!.push(a);
  }

  const x = new Float64Array(n);
  const y = new Float64Array(n);
  const placed = new Uint8Array(n);
  const anchored = new Uint8Array(n);
  let anyNew = false;
  nodes.forEach((node, i) => {
    const p = previous.get(node.id);
    if (p) {
      x[i] = p.x;
      y[i] = p.y;
      placed[i] = 1;
      anchored[i] = 1;
    } else {
      anyNew = true;
    }
  });

  if (!anyNew) {
    nodes.forEach((node, i) => out.set(node.id, { x: x[i]!, y: y[i]! }));
    return out;
  }

  // Seat each new point beside an already-placed neighbour, a few passes so a chain of new
  // points unrolls outward from the one that is already on screen.
  let cx = 0;
  let cy = 0;
  let count = 0;
  for (let i = 0; i < n; i++) {
    if (placed[i]) {
      cx += x[i]!;
      cy += y[i]!;
      count++;
    }
  }
  if (count > 0) {
    cx /= count;
    cy /= count;
  }
  const children = new Int32Array(n);
  for (let pass = 0; pass < 6; pass++) {
    let progressed = false;
    for (let i = 0; i < n; i++) {
      if (placed[i]) continue;
      const parents = adjacent[i]!.filter((j) => placed[j]);
      if (parents.length === 0) continue;
      let px = 0;
      let py = 0;
      for (const j of parents) {
        px += x[j]!;
        py += y[j]!;
      }
      px /= parents.length;
      py /= parents.length;
      const anchor = parents[0]!;
      const slot = children[anchor]!++;
      // Fan the children out around the parent, away from the centre of the picture, so
      // they do not land on top of what is already there.
      const away = Math.atan2(py - cy, px - cx);
      const spread = (slot % 2 === 0 ? 1 : -1) * Math.ceil(slot / 2) * 0.62;
      const angle = (count > 1 ? away : slot * GOLDEN_ANGLE) + spread;
      const distance = nodes[anchor]!.r + nodes[i]!.r + LINK_GAP;
      x[i] = px + Math.cos(angle) * distance;
      y[i] = py + Math.sin(angle) * distance;
      placed[i] = 1;
      progressed = true;
    }
    if (!progressed) break;
  }
  // Whatever has no placed neighbour (a new component) starts on a spiral round the centre.
  let spiral = 0;
  for (let i = 0; i < n; i++) {
    if (placed[i]) continue;
    const angle = spiral * GOLDEN_ANGLE;
    const radius = 60 * Math.sqrt(spiral + 1) + (count > 0 ? 220 : 0);
    x[i] = cx + Math.cos(angle) * radius;
    y[i] = cy + Math.sin(angle) * radius;
    placed[i] = 1;
    spiral++;
  }

  const steps = iterations ?? (n > 600 ? 110 : n > 250 ? 180 : 300);
  const mobility = new Float64Array(n);
  for (let i = 0; i < n; i++) mobility[i] = anchored[i] ? ANCHORED_MOBILITY : 1;
  const wholeLayout = count === 0;
  const dx = new Float64Array(n);
  const dy = new Float64Array(n);
  const cell = CUTOFF;

  for (let step = 0; step < steps; step++) {
    const heat = 1 - step / steps;
    dx.fill(0);
    dy.fill(0);

    // Bucket the points into the grid for this step.
    const grid = new Map<number, number[]>();
    for (let i = 0; i < n; i++) {
      const key = Math.floor(x[i]! / cell) * 73856093 + Math.floor(y[i]! / cell) * 19349663;
      const bucket = grid.get(key);
      if (bucket) bucket.push(i);
      else grid.set(key, [i]);
    }
    for (let i = 0; i < n; i++) {
      const gx = Math.floor(x[i]! / cell);
      const gy = Math.floor(y[i]! / cell);
      for (let ox = -1; ox <= 1; ox++) {
        for (let oy = -1; oy <= 1; oy++) {
          const bucket = grid.get((gx + ox) * 73856093 + (gy + oy) * 19349663);
          if (!bucket) continue;
          for (const j of bucket) {
            if (j <= i) continue;
            let ux = x[i]! - x[j]!;
            let uy = y[i]! - y[j]!;
            let d2 = ux * ux + uy * uy;
            if (d2 > cell * cell) continue;
            if (d2 < 0.01) {
              ux = 0.3 * ((i % 7) - 3) + 0.1;
              uy = 0.3 * ((j % 5) - 2) + 0.1;
              d2 = ux * ux + uy * uy;
            }
            const d = Math.sqrt(d2);
            const minimum = nodes[i]!.r + nodes[j]!.r + 14;
            // Inverse-distance repulsion, plus a hard shove once two points touch.
            let force = 2600 / d;
            if (d < minimum) force += (minimum - d) * 1.2;
            const fx = (ux / d) * force;
            const fy = (uy / d) * force;
            dx[i]! += fx;
            dy[i]! += fy;
            dx[j]! -= fx;
            dy[j]! -= fy;
          }
        }
      }
    }
    for (const [a, b] of links) {
      const ux = x[b]! - x[a]!;
      const uy = y[b]! - y[a]!;
      const d = Math.sqrt(ux * ux + uy * uy) || 1;
      const ideal = nodes[a]!.r + nodes[b]!.r + LINK_GAP;
      const pull = ((d - ideal) / d) * 0.1;
      dx[a]! += ux * pull;
      dy[a]! += uy * pull;
      dx[b]! -= ux * pull;
      dy[b]! -= uy * pull;
    }
    const cap = 24 * heat + 0.6;
    for (let i = 0; i < n; i++) {
      // Gravity only on a first layout; later it would drag a settled picture inward.
      if (wholeLayout) {
        dx[i]! -= x[i]! * 0.004;
        dy[i]! -= y[i]! * 0.004;
      }
      const m = mobility[i]!;
      const len = Math.sqrt(dx[i]! * dx[i]! + dy[i]! * dy[i]!);
      if (len === 0) continue;
      const move = Math.min(len, cap) * m;
      x[i] = x[i]! + (dx[i]! / len) * move;
      y[i] = y[i]! + (dy[i]! / len) * move;
    }
  }

  nodes.forEach((node, i) => out.set(node.id, { x: x[i]!, y: y[i]! }));
  return out;
}

export interface ClusterNode extends LayoutNode {
  group: string;
}

/** World units kept free round each cluster, the headroom for its name included. */
const CLUSTER_GAP = 170;

/**
 * Several graphs that share no line, side by side: each is laid out on its own and then set in
 * a grid in the order given, so a cluster is a place of its own and can carry its name. A
 * cluster only ever moves as a whole.
 */
export function layoutClusters(
  nodes: readonly ClusterNode[],
  edges: readonly LayoutEdge[],
  previous: ReadonlyMap<string, Point>,
  order: readonly string[],
  columns: number,
): Map<string, Point> {
  const clusters = order
    .map((group) => nodes.filter((node) => node.group === group))
    .filter((members) => members.length > 0)
    .map((members) => {
      const points = layoutGraph(members, edges, previous);
      return { points, bounds: boundsOf(points.values(), CLUSTER_GAP / 2)! };
    });
  const out = new Map<string, Point>();
  let top = 0;
  for (let start = 0; start < clusters.length; start += columns) {
    const row = clusters.slice(start, start + columns);
    let left = 0;
    for (const { points, bounds } of row) {
      for (const [id, p] of points) {
        out.set(id, { x: p.x - bounds.minX + left, y: p.y - bounds.minY + top });
      }
      left += bounds.maxX - bounds.minX;
    }
    top += Math.max(...row.map(({ bounds }) => bounds.maxY - bounds.minY));
  }
  return out;
}

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function boundsOf(points: Iterable<Point>, padding = 0): Bounds | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  if (minX === Infinity) return null;
  return { minX: minX - padding, minY: minY - padding, maxX: maxX + padding, maxY: maxY + padding };
}
