import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  NARROW_LABEL,
  fitFootprints,
  footprints,
  groupNameBox,
  groupNameWidth,
  labelBlock,
  placeLabel,
  sizeScale,
  type Box,
  type Size,
} from './labels.ts';
import { layoutClusters, layoutGraph } from './layout.ts';

const measure = (text: string) => text.length * 6.6;
const GROUPS = [
  { id: 'a', name: 'Personal' },
  { id: 'b', name: 'Meridian' },
  { id: 'c', name: 'Halcyon household' },
];
const margins = { left: 8, right: 56, top: 8, bottom: 48 };

function picture(groups: typeof GROUPS, canvas: Size) {
  const nodes = groups.flatMap(({ id }) =>
    Array.from({ length: 7 }, (_, i) => ({ id: `${id}${i}`, r: 17, group: id })),
  );
  const edges = nodes.flatMap((n, i) =>
    i && nodes[i - 1]!.group === n.group ? [{ source: nodes[i - 1]!.id, target: n.id }] : [],
  );
  const columns = canvas.width > canvas.height ? 2 : 1;
  const world =
    groups.length > 1
      ? layoutClusters(
          nodes,
          edges,
          new Map(),
          groups.map((g) => g.id),
          columns,
        )
      : layoutGraph(nodes, edges);
  return nodes.map((n) => ({
    ...n,
    ...world.get(n.id)!,
    label: `Mariana confirmed the delivery for Friday ${n.id}`,
  }));
}

const assertInside = (box: Box, canvas: Size, what: string) =>
  assert.ok(
    box.x >= 0 && box.y >= 0 && box.x + box.w <= canvas.width && box.y + box.h <= canvas.height,
    `${what} leaves the canvas: ${JSON.stringify(box)}`,
  );

for (const canvas of [
  { width: 380, height: 570 },
  { width: 600, height: 460 },
]) {
  for (const groups of [GROUPS.slice(0, 1), GROUPS]) {
    test(`after fit no label leaves ${canvas.width}x${canvas.height}, ${groups.length} shown`, () => {
      const points = picture(groups, canvas);
      const names = groups.length > 1 ? groups : undefined;
      const camera = fitFootprints(footprints(points, names, measure), canvas, margins, {
        min: 0.12,
        max: 1.25,
      });
      const screen = points.map((p) => ({
        ...p,
        x: p.x * camera.k + camera.x,
        y: p.y * camera.k + camera.y,
        r: p.r * sizeScale(camera.k),
      }));
      const taken: Box[] = [];
      for (const group of names ?? []) {
        const box = groupNameBox(
          screen.filter((p) => p.group === group.id),
          groupNameWidth(group.name, measure),
          canvas,
        )!;
        assertInside(box, canvas, group.name);
        taken.push(box);
      }
      let placed = 0;
      for (const p of screen) {
        // The spot the fit made room for.
        const block = labelBlock(p.label, false, measure);
        assertInside(
          { x: p.x - block.w / 2, y: p.y + p.r + 6, w: block.w, h: block.h },
          canvas,
          p.id,
        );
        // And wherever it is in fact put.
        const narrow = labelBlock(p.label, false, measure, NARROW_LABEL.width, NARROW_LABEL.lines);
        const at = placeLabel(p, [block, narrow], canvas, taken, false);
        if (!at) continue;
        assertInside(at.box, canvas, p.id);
        taken.push(at.box);
        placed += 1;
      }
      assert.ok(placed > 0);
    });
  }
}

test('a label at an edge moves or wraps rather than being cut', () => {
  const canvas = { width: 380, height: 570 };
  const text = 'Mariana confirmed the delivery for Friday';
  const blocks = [labelBlock(text, false, measure), labelBlock(text, false, measure, 92, 3)];
  for (const x of [3, 190, 377]) {
    for (const y of [3, 285, 567]) {
      const at = placeLabel({ x, y, r: 12 }, blocks, canvas, [], false)!;
      assertInside(at.box, canvas, `${x},${y}`);
    }
  }
  assert.equal(placeLabel({ x: -40, y: 100, r: 12 }, blocks, canvas, [], true), null);
});
