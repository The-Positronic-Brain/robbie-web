/**
 * A small force layout for the belief graph: no dependency, deterministic (the same graph
 * lands in the same place on every visit, so a person can learn where things are), and
 * synchronous, which is fine at the few hundred nodes the server sends at most.
 */

export interface LayoutNode {
  id: string;
}
export interface LayoutEdge {
  source: string;
  target: string;
}
export interface Point {
  x: number;
  y: number;
}

export function layoutGraph(
  nodes: readonly LayoutNode[],
  edges: readonly LayoutEdge[],
  size: { width: number; height: number },
  iterations = 300,
): Map<string, Point> {
  const n = nodes.length;
  const index = new Map(nodes.map((node, i) => [node.id, i]));
  const cx = size.width / 2;
  const cy = size.height / 2;
  // Start on a spiral: deterministic, and spread enough that repulsion has something to do.
  const x = new Float64Array(n);
  const y = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const angle = i * 2.399963; // golden angle
    const radius = 12 * Math.sqrt(i + 1);
    x[i] = cx + radius * Math.cos(angle);
    y[i] = cy + radius * Math.sin(angle);
  }
  const links = edges.flatMap((e) => {
    const a = index.get(e.source);
    const b = index.get(e.target);
    return a === undefined || b === undefined || a === b ? [] : [[a, b] as const];
  });

  const ideal = Math.max(40, Math.sqrt((size.width * size.height) / Math.max(n, 1)) * 0.6);
  for (let step = 0; step < iterations; step++) {
    const heat = 1 - step / iterations;
    const dx = new Float64Array(n);
    const dy = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let ux = x[i]! - x[j]!;
        let uy = y[i]! - y[j]!;
        let d2 = ux * ux + uy * uy;
        if (d2 < 0.01) {
          ux = 0.1 * (i - j);
          uy = 0.1;
          d2 = ux * ux + uy * uy;
        }
        const force = (ideal * ideal) / d2;
        dx[i]! += ux * force * 0.05;
        dy[i]! += uy * force * 0.05;
        dx[j]! -= ux * force * 0.05;
        dy[j]! -= uy * force * 0.05;
      }
    }
    for (const [a, b] of links) {
      const ux = x[b]! - x[a]!;
      const uy = y[b]! - y[a]!;
      const d = Math.sqrt(ux * ux + uy * uy) || 1;
      const pull = ((d - ideal) / d) * 0.1;
      dx[a]! += ux * pull;
      dy[a]! += uy * pull;
      dx[b]! -= ux * pull;
      dy[b]! -= uy * pull;
    }
    for (let i = 0; i < n; i++) {
      // A gentle pull to the centre keeps unconnected nodes from drifting off the canvas.
      dx[i]! += (cx - x[i]!) * 0.01;
      dy[i]! += (cy - y[i]!) * 0.01;
      const len = Math.sqrt(dx[i]! * dx[i]! + dy[i]! * dy[i]!) || 1;
      const cap = Math.min(len, 20 * heat + 1);
      x[i] = x[i]! + (dx[i]! / len) * cap;
      y[i] = y[i]! + (dy[i]! / len) * cap;
    }
  }

  // Fit into the canvas with a margin.
  const margin = 40;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    minX = Math.min(minX, x[i]!);
    maxX = Math.max(maxX, x[i]!);
    minY = Math.min(minY, y[i]!);
    maxY = Math.max(maxY, y[i]!);
  }
  const scale = Math.min(
    (size.width - 2 * margin) / Math.max(maxX - minX, 1),
    (size.height - 2 * margin) / Math.max(maxY - minY, 1),
    1.5,
  );
  const out = new Map<string, Point>();
  nodes.forEach((node, i) => {
    out.set(node.id, {
      x: cx + (x[i]! - (minX + maxX) / 2) * scale,
      y: cy + (y[i]! - (minY + maxY) / 2) * scale,
    });
  });
  return out;
}
