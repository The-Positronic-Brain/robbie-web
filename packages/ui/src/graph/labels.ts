/**
 * Where the words of the picture go, and the zoom that keeps them on it. Words are measured in
 * screen pixels and do not shrink with the zoom, so fitting the points alone would cut them off.
 * Pure: the caller measures text.
 */
import { truncateLabel, wrapLabel } from './model.ts';

export type Measure = (text: string) => number;
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Size {
  width: number;
  height: number;
}

/** The screen-space size of a point: grows with zoom, but not as fast as the layout does. */
export const sizeScale = (k: number) => Math.min(1.7, Math.max(0.42, k ** 0.85));

export interface LabelBlock {
  lines: string[];
  w: number;
  h: number;
  lineH: number;
}

export function labelBlock(
  text: string,
  strong: boolean,
  measure: Measure,
  maxWidth = strong ? 230 : 150,
  maxLines = strong ? 3 : 2,
): LabelBlock {
  const lines = wrapLabel(truncateLabel(text, strong ? 160 : 70), maxWidth, maxLines, measure);
  const lineH = strong ? 16 : 14.5;
  return {
    lines,
    lineH,
    w: Math.max(...lines.map(measure)) + 12,
    h: lines.length * lineH + 6,
  };
}

export const NARROW_LABEL = { width: 92, lines: 3 };
const EDGE = 4;

const inside = (box: Box, canvas: Size) =>
  box.x >= EDGE &&
  box.y >= EDGE &&
  box.x + box.w <= canvas.width - EDGE &&
  box.y + box.h <= canvas.height - EDGE;

const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

const clamp = (value: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, value));

/**
 * The spot for the label of a point: below it, above, right or left, whole and on the canvas,
 * and free. A label that finds none is tried wrapped narrower and then slid along the edge.
 * One that must be shown (`strong`) is placed even over something else. Null when the point
 * itself is off the canvas, or there is no free room for an ordinary label.
 */
export function placeLabel(
  point: { x: number; y: number; r: number },
  blocks: readonly LabelBlock[],
  canvas: Size,
  taken: readonly Box[],
  strong: boolean,
): { box: Box; block: LabelBlock } | null {
  const { x, y, r } = point;
  if (x < 0 || y < 0 || x > canvas.width || y > canvas.height) return null;
  const spots = ({ w, h }: LabelBlock): Box[] => [
    { x: x - w / 2, y: y + r + 6, w, h },
    { x: x - w / 2, y: y - r - 6 - h, w, h },
    { x: x + r + 8, y: y - h / 2, w, h },
    { x: x - r - 8 - w, y: y - h / 2, w, h },
  ];
  const slid = (box: Box): Box => ({
    ...box,
    x: clamp(box.x, EDGE, canvas.width - EDGE - box.w),
    y: clamp(box.y, EDGE, canvas.height - EDGE - box.h),
  });
  const free = (box: Box) => !taken.some((other) => overlaps(box, other));
  for (const move of [(box: Box) => box, slid]) {
    for (const block of blocks) {
      // Sliding is for below and above: beside the point it would slide over it.
      const candidates = move === slid ? spots(block).slice(0, 2) : spots(block);
      const box = candidates.map(move).find((b) => inside(b, canvas) && free(b));
      if (box) return { box, block };
    }
  }
  if (!strong) return null;
  const block = blocks[blocks.length - 1]!;
  return { box: slid(spots(block)[0]!), block };
}

export const GROUP_NAME_HEIGHT = 24;
export const groupNameWidth = (name: string, measure: Measure) =>
  measure(truncateLabel(name, 30)) + 34;

/** A cluster's name, centred above its points and kept on the canvas sideways and at the top. */
export function groupNameBox(
  points: readonly { x: number; y: number; r: number }[],
  width: number,
  canvas: Size,
): Box | null {
  const seen = points.some(
    (p) => p.x >= 0 && p.y >= 0 && p.x <= canvas.width && p.y <= canvas.height,
  );
  if (!seen) return null;
  const left = Math.min(...points.map((p) => p.x));
  const right = Math.max(...points.map((p) => p.x));
  const top = Math.min(...points.map((p) => p.y - p.r));
  return {
    x: clamp((left + right) / 2 - width / 2, EDGE, canvas.width - EDGE - width),
    y: Math.max(EDGE, top - GROUP_NAME_HEIGHT - 10),
    w: width,
    h: GROUP_NAME_HEIGHT,
  };
}

/** What has to stay on screen round one place in the world. */
export interface Footprint {
  x: number;
  y: number;
  /** World radius of the point, which the zoom scales. */
  r: number;
  /** Screen pixels of words to either side of the centre, above the point and below it. */
  halfWidth: number;
  above: number;
  below: number;
}

export interface FitPoint {
  x: number;
  y: number;
  r: number;
  label: string;
  group?: string | undefined;
}

/** Every point with its label below it, and each cluster with its name above it. */
export function footprints(
  points: readonly FitPoint[],
  groups: readonly { id: string; name: string }[] | undefined,
  measure: Measure,
  measureName: Measure = measure,
): Footprint[] {
  const out: Footprint[] = points.map((p) => {
    const block = labelBlock(p.label, false, measure);
    return { x: p.x, y: p.y, r: p.r, halfWidth: block.w / 2, above: 0, below: 6 + block.h };
  });
  for (const group of groups ?? []) {
    const members = points.filter((p) => p.group === group.id);
    if (members.length === 0) continue;
    const xs = members.map((p) => p.x);
    const x = (Math.min(...xs) + Math.max(...xs)) / 2;
    const halfWidth = groupNameWidth(group.name, measureName) / 2;
    for (const p of members) {
      out.push({ x, y: p.y, r: p.r, halfWidth, above: GROUP_NAME_HEIGHT + 10, below: 0 });
    }
  }
  return out;
}

export interface Margins {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** The camera that shows every footprint whole inside the margins, as large as `limits` allow. */
export function fitFootprints(
  items: readonly Footprint[],
  viewport: Size,
  margins: Margins,
  limits: { min: number; max: number },
): { x: number; y: number; k: number } {
  const width = viewport.width - margins.left - margins.right;
  const height = viewport.height - margins.top - margins.bottom;
  const span = (k: number) => {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const item of items) {
      const r = item.r * sizeScale(k);
      const half = Math.max(r, item.halfWidth);
      minX = Math.min(minX, item.x * k - half);
      maxX = Math.max(maxX, item.x * k + half);
      minY = Math.min(minY, item.y * k - r - item.above);
      maxY = Math.max(maxY, item.y * k + r + item.below);
    }
    return { minX, minY, w: maxX - minX, h: maxY - minY };
  };
  const fits = (k: number) => {
    const { w, h } = span(k);
    return w <= width && h <= height;
  };
  let k = limits.max;
  if (!fits(k)) {
    let lo = limits.min;
    let hi = limits.max;
    for (let step = 0; step < 30; step++) {
      const middle = (lo + hi) / 2;
      if (fits(middle)) lo = middle;
      else hi = middle;
    }
    k = lo;
  }
  const { minX, minY, w, h } = span(k);
  return {
    k,
    x: margins.left + (width - w) / 2 - minX,
    y: margins.top + (height - h) / 2 - minY,
  };
}
