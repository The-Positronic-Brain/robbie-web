import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  boundsOf,
  layoutClusters,
  layoutGraph,
  type LayoutEdge,
  type LayoutNode,
} from './layout.ts';

function ring(n: number): { nodes: LayoutNode[]; edges: LayoutEdge[] } {
  const nodes = Array.from({ length: n }, (_, i) => ({ id: `n${i}`, r: 16 }));
  const edges = nodes.map((_, i) => ({ source: `n${i}`, target: `n${(i + 1) % n}` }));
  return { nodes, edges };
}

test('layout is deterministic and finite', () => {
  const { nodes, edges } = ring(40);
  const a = layoutGraph(nodes, edges);
  const b = layoutGraph(nodes, edges);
  assert.deepEqual([...a], [...b]);
  for (const p of a.values()) assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y));
});

test('points do not sit on top of each other', () => {
  const { nodes, edges } = ring(60);
  const positions = [...layoutGraph(nodes, edges).values()];
  let closest = Infinity;
  for (let i = 0; i < positions.length; i++)
    for (let j = i + 1; j < positions.length; j++)
      closest = Math.min(
        closest,
        Math.hypot(positions[i]!.x - positions[j]!.x, positions[i]!.y - positions[j]!.y),
      );
  assert.ok(closest > 20, `closest pair is ${closest.toFixed(1)} apart`);
});

test('adding a point leaves the others where they were, and seats it by its neighbour', () => {
  const { nodes, edges } = ring(30);
  const before = layoutGraph(nodes, edges);
  const grown = [...nodes, { id: 'new', r: 16 }];
  const after = layoutGraph(grown, [...edges, { source: 'n3', target: 'new' }], before);
  let moved = 0;
  for (const [id, p] of before) {
    const q = after.get(id)!;
    moved = Math.max(moved, Math.hypot(p.x - q.x, p.y - q.y));
  }
  assert.ok(moved < 40, `an existing point moved ${moved.toFixed(1)}`);
  const parent = after.get('n3')!;
  const child = after.get('new')!;
  assert.ok(Math.hypot(parent.x - child.x, parent.y - child.y) < 220);
});

test('nothing new means nothing moves', () => {
  const { nodes, edges } = ring(10);
  const before = layoutGraph(nodes, edges);
  assert.deepEqual([...layoutGraph(nodes, edges, before)], [...before]);
});

test('a thousand points and three thousand lines lay out quickly', () => {
  const nodes = Array.from({ length: 1000 }, (_, i) => ({ id: `n${i}`, r: 16 }));
  const edges: LayoutEdge[] = [];
  for (let i = 0; i < 3000; i++)
    edges.push({ source: `n${i % 1000}`, target: `n${(i * 7 + 13) % 1000}` });
  const start = performance.now();
  const out = layoutGraph(nodes, edges);
  const ms = performance.now() - start;
  assert.equal(out.size, 1000);
  assert.ok(ms < 4000, `took ${ms.toFixed(0)} ms`);
});

test('empty input', () => {
  assert.equal(layoutGraph([], []).size, 0);
  assert.equal(boundsOf([]), null);
});

test('clusters sit apart in the order given and keep their own shape', () => {
  const nodes = ['a1', 'a2', 'b1', 'b2'].map((id) => ({ id, r: 16, group: id[0]! }));
  const edges = [
    { source: 'a1', target: 'a2' },
    { source: 'b1', target: 'b2' },
  ];
  const side = layoutClusters(nodes, edges, new Map(), ['a', 'b'], 2);
  const x = (map: ReadonlyMap<string, { x: number }>, id: string) => map.get(id)!.x;
  assert.ok(Math.max(x(side, 'a1'), x(side, 'a2')) < Math.min(x(side, 'b1'), x(side, 'b2')));
  const stacked = layoutClusters(nodes, edges, new Map(), ['a', 'b'], 1);
  const y = (id: string) => stacked.get(id)!.y;
  assert.ok(Math.max(y('a1'), y('a2')) < Math.min(y('b1'), y('b2')));
  // Laid out again from where they are, nothing moves.
  const again = layoutClusters(nodes, edges, side, ['a', 'b'], 2);
  for (const [id, p] of side) assert.ok(Math.abs(p.x - again.get(id)!.x) < 1e-6);
});
