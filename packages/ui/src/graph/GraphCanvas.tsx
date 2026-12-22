import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  EDGE_ENCODING,
  KIND_ENCODING,
  STATE_ENCODING,
  describeNode,
  edgePasses,
  hiddenCount,
  nodeRadius,
  pickInDirection,
  cycle,
  truncateLabel,
  type Filters,
  type GEdge,
  type GNode,
  type GraphData,
  type Shape,
  type Tone,
  type View,
  visibleIds,
} from './model.ts';
import {
  GROUP_NAME_HEIGHT,
  NARROW_LABEL,
  fitFootprints,
  footprints,
  groupNameBox,
  groupNameWidth,
  labelBlock,
  placeLabel,
  sizeScale,
  type Box,
  type LabelBlock,
} from './labels.ts';
import { layoutClusters, layoutGraph, type Point } from './layout.ts';
import { onColor, organizationHue, readTheme, type GraphTheme } from './theme.ts';
import { drawIcon } from './icons.ts';

/** One organization of the picture that shows them all. */
export interface GraphGroup {
  /** The space id its points carry. */
  id: string;
  name: string;
  /** Its colour in the palette; null for Personal. */
  slot: number | null;
}

export interface GraphCanvasHandle {
  zoomBy(factor: number): void;
  fit(): void;
  reset(): void;
  centerOn(id: string): void;
}

interface Props {
  data: GraphData;
  view: View;
  filters: Filters;
  selectedId: string | null;
  focusId: string | null;
  onSelect(id: string | null): void;
  onFocus(id: string): void;
  onExpand(id: string): void;
  onToggleExpand(id: string): void;
  onBack(): void;
  /** Given when several organizations are drawn: colour is then the organization's. */
  groups?: readonly GraphGroup[] | undefined;
  /** Bumped by the parent when the picture should be re-fitted (a new focus, a reset). */
  fitSignal: number;
}

interface Camera {
  x: number;
  y: number;
  k: number;
}
interface Drawn {
  id: string;
  x: number;
  y: number;
  r: number;
}
interface BadgeRect {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

const groupOf = (groups: readonly GraphGroup[] | undefined, spaceId: string) =>
  groups?.find((group) => group.id === spaceId);

const FONT = '12px Inter, "Segoe UI", system-ui, sans-serif';
const FONT_STRONG = '600 13px Inter, "Segoe UI", system-ui, sans-serif';
const ANIMATION_MS = 320;
const DOUBLE_TAP_MS = 320;

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const easeOut = (t: number) => 1 - (1 - t) ** 3;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function shapePath(ctx: CanvasRenderingContext2D, shape: Shape, x: number, y: number, r: number) {
  ctx.beginPath();
  switch (shape) {
    case 'circle':
      ctx.arc(x, y, r, 0, Math.PI * 2);
      break;
    case 'square': {
      const h = r * 0.92;
      const c = r * 0.3;
      ctx.moveTo(x - h + c, y - h);
      ctx.arcTo(x + h, y - h, x + h, y + h, c);
      ctx.arcTo(x + h, y + h, x - h, y + h, c);
      ctx.arcTo(x - h, y + h, x - h, y - h, c);
      ctx.arcTo(x - h, y - h, x + h, y - h, c);
      ctx.closePath();
      break;
    }
    case 'hexagon':
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI / 3) * i - Math.PI / 6;
        const px = x + Math.cos(a) * r * 1.08;
        const py = y + Math.sin(a) * r * 1.08;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      break;
    case 'diamond': {
      const d = r * 1.28;
      ctx.moveTo(x, y - d);
      ctx.lineTo(x + d, y);
      ctx.lineTo(x, y + d);
      ctx.lineTo(x - d, y);
      ctx.closePath();
      break;
    }
  }
}

function toneColor(theme: GraphTheme, tone: Tone): string {
  return tone === 'critical' ? theme.critical : tone === 'accent' ? theme.accent : theme.inkMuted;
}

export const GraphCanvas = forwardRef<GraphCanvasHandle, Props>(function GraphCanvas(props, ref) {
  const { data, view, filters, selectedId, focusId, fitSignal } = props;
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [size, setSize] = useState({ width: 800, height: 560 });

  // Everything the draw loop reads lives in refs, so a frame never waits on React.
  const live = useRef({
    props,
    hoverId: null as string | null,
    theme: null as GraphTheme | null,
    cam: { x: 0, y: 0, k: 1 } as Camera,
    camTween: null as null | { from: Camera; to: Camera; start: number },
    target: new Map<string, Point>(),
    display: new Map<string, Point>(),
    posTween: null as null | { from: Map<string, Point>; start: number },
    world: new Map<string, Point>(),
    drawn: [] as Drawn[],
    badges: [] as BadgeRect[],
    raf: 0,
    size: { width: 800, height: 560 },
    dpr: 1,
    labelCache: new Map<string, LabelBlock[]>(),
    dirty: true,
    fitPending: true,
    /** True until the person moves the picture: while it is, a new size is fitted again. */
    autoFit: true,
    lastData: null as GraphData | null,
  });
  live.current.props = props;
  live.current.hoverId = hoverId;

  const visible = useMemo(() => visibleIds(data, view, filters), [data, view, filters]);
  const hidden = useMemo(() => {
    const m = new Map<string, number>();
    for (const id of visible) {
      const n = hiddenCount(data, id, visible, filters);
      if (n > 0) m.set(id, n);
    }
    return m;
  }, [data, visible, filters]);
  const liveVisible = useRef({ visible, hidden });
  liveVisible.current = { visible, hidden };

  const requestDraw = useCallback(() => {
    const s = live.current;
    s.dirty = true;
    if (s.raf) return;
    s.raf = requestAnimationFrame(frame);
  }, []);

  const setCamera = useCallback(
    (to: Camera, animate: boolean) => {
      const s = live.current;
      s.autoFit = false;
      if (animate && !reducedMotion()) {
        s.camTween = { from: { ...s.cam }, to, start: performance.now() };
      } else {
        s.cam = to;
        s.camTween = null;
      }
      requestDraw();
    },
    [requestDraw],
  );

  const fitToVisible = useCallback(
    (animate: boolean) => {
      const s = live.current;
      const ctx = canvasRef.current?.getContext('2d');
      if (!ctx) return;
      const { data, groups } = s.props;
      const points = [...liveVisible.current.visible].flatMap((id) => {
        const node = data.byId.get(id);
        const p = s.target.get(id);
        return node && p
          ? [{ ...p, r: nodeRadius(node), label: node.label, group: node.spaceId }]
          : [];
      });
      if (points.length === 0) return;
      const measureIn = (font: string) => (text: string) => {
        ctx.font = font;
        return ctx.measureText(text).width;
      };
      // Clear of the zoom buttons at the side and the legend button below.
      const margins = { left: 8, right: 56, top: 8, bottom: 48 };
      const camera = fitFootprints(
        footprints(points, groups, measureIn(FONT), measureIn(FONT_STRONG)),
        s.size,
        margins,
        { min: 0.12, max: 1.25 },
      );
      setCamera(camera, animate);
      s.autoFit = true;
    },
    [setCamera],
  );

  // --- Layout, kept between expansions ---------------------------------------------------
  useEffect(() => {
    const s = live.current;
    if (s.lastData !== data) {
      s.lastData = data;
      s.world = new Map();
      s.display = new Map();
      s.target = new Map();
      s.fitPending = true;
    }
    const nodes = [...visible].map((id) => ({ id, r: nodeRadius(data.byId.get(id)!) }));
    const edges = data.edges.filter(
      (e) => visible.has(e.source) && visible.has(e.target) && edgePasses(e, filters),
    );
    const previous = new Map<string, Point>();
    for (const n of nodes) {
      const p = s.world.get(n.id);
      if (p) previous.set(n.id, p);
    }
    // Measured here too: the first picture is fitted before the resize observer has spoken.
    const box = wrapRef.current?.getBoundingClientRect();
    if (box?.width) {
      s.size = { width: Math.max(box.width, 200), height: Math.max(box.height, 200) };
    }
    const groups = live.current.props.groups;
    let laidOut: Map<string, Point>;
    if (groups) {
      // Wide screens put the clusters side by side, narrow ones one under another.
      const aspect = s.size.width / s.size.height;
      const present = new Set(nodes.map((n) => data.byId.get(n.id)!.spaceId));
      const columns = clamp(Math.round(Math.sqrt(present.size * aspect)), 1, present.size || 1);
      laidOut = layoutClusters(
        nodes.map((n) => ({ ...n, group: data.byId.get(n.id)!.spaceId })),
        edges,
        previous,
        groups.map((g) => g.id),
        columns,
      );
    } else {
      laidOut = layoutGraph(nodes, edges, previous);
    }
    const wasEmpty = s.target.size === 0;
    for (const [id, p] of laidOut) s.world.set(id, p);

    // New points start at the neighbour that brought them, so they grow out of it.
    const from = new Map<string, Point>();
    for (const n of nodes) {
      const shown = s.display.get(n.id);
      if (shown) {
        from.set(n.id, { ...shown });
        continue;
      }
      let seed: Point | undefined;
      for (const other of data.neighbours.get(n.id) ?? []) {
        seed = s.display.get(other);
        if (seed) break;
      }
      from.set(n.id, { ...(seed ?? laidOut.get(n.id)!) });
    }
    s.target = laidOut;
    if (reducedMotion() || wasEmpty) {
      s.display = new Map([...laidOut].map(([id, p]) => [id, { ...p }]));
      s.posTween = null;
    } else {
      s.posTween = { from, start: performance.now() };
    }
    s.labelCache.clear();

    if (s.fitPending || wasEmpty) {
      s.fitPending = false;
      fitToVisible(false);
    } else {
      // Keep the camera where it is unless something new landed off screen.
      const { width, height } = s.size;
      const offscreen = [...laidOut].some(([id, p]) => {
        if (previous.has(id)) return false;
        const x = p.x * s.cam.k + s.cam.x;
        const y = p.y * s.cam.k + s.cam.y;
        return x < 30 || y < 30 || x > width - 30 || y > height - 30;
      });
      if (offscreen) fitToVisible(true);
    }
    requestDraw();
  }, [data, visible, filters, fitToVisible, requestDraw]);

  useEffect(() => {
    fitToVisible(true);
  }, [fitSignal, fitToVisible]);

  // --- Size and theme --------------------------------------------------------------------
  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const s = live.current;
      s.size = { width: Math.max(rect.width, 200), height: Math.max(rect.height, 200) };
      s.dpr = dpr;
      canvas.width = Math.round(s.size.width * dpr);
      canvas.height = Math.round(s.size.height * dpr);
      canvas.style.width = `${s.size.width}px`;
      canvas.style.height = `${s.size.height}px`;
      setSize(s.size);
      if (s.autoFit) fitToVisible(false);
      requestDraw();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(wrap);
    resize();
    const scheme = window.matchMedia('(prefers-color-scheme: dark)');
    const retheme = () => {
      live.current.theme = readTheme(wrap);
      requestDraw();
    };
    retheme();
    scheme.addEventListener('change', retheme);
    return () => {
      observer.disconnect();
      scheme.removeEventListener('change', retheme);
      cancelAnimationFrame(live.current.raf);
      live.current.raf = 0;
    };
  }, [requestDraw, fitToVisible]);

  useEffect(() => requestDraw(), [selectedId, hoverId, focusId, requestDraw]);

  // --- Drawing ---------------------------------------------------------------------------
  function frame(now: number) {
    const s = live.current;
    s.raf = 0;
    let animating = false;

    if (s.posTween) {
      const t = clamp((now - s.posTween.start) / ANIMATION_MS, 0, 1);
      const e = easeOut(t);
      const next = new Map<string, Point>();
      for (const [id, to] of s.target) {
        const from = s.posTween.from.get(id) ?? to;
        next.set(id, { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e });
      }
      s.display = next;
      if (t >= 1) s.posTween = null;
      else animating = true;
    }
    if (s.camTween) {
      const t = clamp((now - s.camTween.start) / ANIMATION_MS, 0, 1);
      const e = easeOut(t);
      const { from, to } = s.camTween;
      s.cam = {
        x: from.x + (to.x - from.x) * e,
        y: from.y + (to.y - from.y) * e,
        k: from.k + (to.k - from.k) * e,
      };
      if (t >= 1) s.camTween = null;
      else animating = true;
    }

    draw();
    if (animating) s.raf = requestAnimationFrame(frame);
  }

  function draw() {
    const s = live.current;
    const canvas = canvasRef.current;
    const theme = s.theme;
    if (!canvas || !theme) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { data, selectedId, focusId, filters } = s.props;
    const { visible, hidden } = liveVisible.current;
    const { width, height } = s.size;
    const cam = s.cam;
    const scale = sizeScale(cam.k);

    ctx.setTransform(s.dpr, 0, 0, s.dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = theme.surface;
    ctx.fillRect(0, 0, width, height);
    drawGrid(ctx, theme, cam, width, height);

    const active = s.hoverId ?? selectedId;
    const lit = new Set<string>();
    if (active && visible.has(active)) {
      lit.add(active);
      for (const n of data.neighbours.get(active) ?? []) if (visible.has(n)) lit.add(n);
    }
    const dimming = lit.size > 0;

    const pos = (id: string): Point | undefined => {
      const p = s.display.get(id);
      return p ? { x: p.x * cam.k + cam.x, y: p.y * cam.k + cam.y } : undefined;
    };
    const rOf = (n: GNode) => nodeRadius(n) * scale;

    // Edges, batched by style so three thousand lines are a handful of strokes.
    const groups = new Map<string, { edge: GEdge; a: Point; b: Point; ra: number; rb: number }[]>();
    const mids: {
      x: number;
      y: number;
      icon: NonNullable<(typeof EDGE_ENCODING)['supports']['mid']>;
    }[] = [];
    for (const edge of data.edges) {
      if (!visible.has(edge.source) || !visible.has(edge.target) || !edgePasses(edge, filters))
        continue;
      const a = pos(edge.source);
      const b = pos(edge.target);
      if (!a || !b) continue;
      if (
        (a.x < -40 && b.x < -40) ||
        (a.y < -40 && b.y < -40) ||
        (a.x > width + 40 && b.x > width + 40) ||
        (a.y > height + 40 && b.y > height + 40)
      )
        continue;
      const touches =
        dimming && active !== null && (edge.source === active || edge.target === active);
      const state = !dimming ? 'rest' : touches ? 'lit' : 'dim';
      const key = `${edge.kind}|${state}`;
      let list = groups.get(key);
      if (!list) groups.set(key, (list = []));
      list.push({
        edge,
        a,
        b,
        ra: rOf(data.byId.get(edge.source)!),
        rb: rOf(data.byId.get(edge.target)!),
      });
    }
    const order = ['dim', 'rest', 'lit'];
    const keys = [...groups.keys()].sort(
      (p, q) => order.indexOf(p.split('|')[1]!) - order.indexOf(q.split('|')[1]!),
    );
    for (const key of keys) {
      const [kind, state] = key.split('|') as [GEdge['kind'], string];
      const enc = EDGE_ENCODING[kind];
      const colour = toneColor(theme, enc.tone);
      const critical = enc.tone === 'critical';
      ctx.save();
      ctx.globalAlpha = state === 'dim' ? 0.09 : state === 'lit' ? 1 : critical ? 0.95 : 0.62;
      ctx.strokeStyle = colour;
      ctx.fillStyle = colour;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const w = enc.width * (state === 'lit' ? 1.35 : 1) * clamp(cam.k + 0.35, 0.8, 1.3);
      ctx.lineWidth = w;
      ctx.setLineDash(enc.dash.map((d) => d * (kind === 'in_mission' ? w : 1)));
      ctx.beginPath();
      const heads: { x: number; y: number; ux: number; uy: number }[] = [];
      for (const { a, b, ra, rb } of groups.get(key)!) {
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len = Math.hypot(dx, dy) || 1;
        const ux = dx / len;
        const uy = dy / len;
        const gap = 3;
        const sx = a.x + ux * (ra + (enc.both ? gap : 1));
        const sy = a.y + uy * (ra + (enc.both ? gap : 1));
        const ex = b.x - ux * (rb + gap);
        const ey = b.y - uy * (rb + gap);
        if ((ex - sx) * ux + (ey - sy) * uy <= 2) continue;
        ctx.moveTo(sx, sy);
        ctx.lineTo(ex, ey);
        if (enc.head !== 'none' && len > ra + rb + 18) {
          heads.push({ x: ex, y: ey, ux, uy });
          if (enc.both) heads.push({ x: sx, y: sy, ux: -ux, uy: -uy });
        }
        if (enc.mid && len > ra + rb + 36)
          mids.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, icon: enc.mid });
      }
      ctx.stroke();
      ctx.setLineDash([]);
      const hs = 6 + w * 1.4;
      ctx.beginPath();
      for (const h of heads) drawHead(ctx, enc.head, h.x, h.y, h.ux, h.uy, hs);
      if (enc.head === 'filled' || enc.head === 'diamond' || enc.head === 'dot') ctx.fill();
      else ctx.stroke();
      ctx.restore();
    }
    for (const m of mids) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(m.x, m.y, 10, 0, Math.PI * 2);
      ctx.fillStyle = theme.surface;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = theme.critical;
      ctx.stroke();
      drawIcon(ctx, m.icon, m.x, m.y, 12, theme.critical, 2.2);
      ctx.restore();
    }

    // Points. The ones being read are drawn last so nothing covers them.
    const nodes: { node: GNode; p: Point; r: number }[] = [];
    for (const id of visible) {
      const node = data.byId.get(id)!;
      const p = pos(id);
      if (!p) continue;
      const r = rOf(node);
      if (p.x < -r - 30 || p.y < -r - 30 || p.x > width + r + 30 || p.y > height + r + 30) continue;
      nodes.push({ node, p, r });
    }
    nodes.sort((a, b) => Number(lit.has(a.node.id)) - Number(lit.has(b.node.id)) || a.r - b.r);
    s.drawn = [];
    s.badges = [];
    const { groups: organizations } = s.props;
    for (const { node, p, r } of nodes) {
      const dim = dimming && !lit.has(node.id);
      const group = groupOf(organizations, node.spaceId);
      const fill = group ? organizationHue(theme.dark, group.slot) : undefined;
      drawNode(ctx, theme, node, p.x, p.y, r, {
        fill,
        dim,
        selected: node.id === selectedId,
        hovered: node.id === s.hoverId,
        focus: node.id === focusId,
      });
      s.drawn.push({ id: node.id, x: p.x, y: p.y, r });
      const more = hidden.get(node.id);
      if (more && !dim)
        s.badges.push(drawMore(ctx, theme, node.id, p.x + r * 0.78, p.y + r * 0.78, more));
    }

    drawLabels(
      ctx,
      theme,
      nodes,
      lit,
      dimming,
      selectedId,
      s.hoverId,
      focusId,
      cam.k,
      s.labelCache,
      // A label covers neither a cluster's name nor a point.
      [
        ...controls(),
        ...drawGroupNames(ctx, theme, organizations, pos, rOf),
        ...nodes.map(({ p, r }) => ({ x: p.x - r, y: p.y - r, w: 2 * r, h: 2 * r })),
      ],
    );
  }

  /** Each cluster's name above it, so that colour is never what tells them apart alone. */
  function drawGroupNames(
    ctx: CanvasRenderingContext2D,
    theme: GraphTheme,
    groups: readonly GraphGroup[] | undefined,
    pos: (id: string) => Point | undefined,
    rOf: (node: GNode) => number,
  ): Box[] {
    const placed: Box[] = [];
    const { data } = live.current.props;
    for (const group of groups ?? []) {
      const points = [...liveVisible.current.visible].flatMap((id) => {
        const node = data.byId.get(id)!;
        const p = node.spaceId === group.id ? pos(id) : undefined;
        return p ? [{ ...p, r: rOf(node) }] : [];
      });
      ctx.save();
      ctx.font = FONT_STRONG;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      const width = groupNameWidth(group.name, (t) => ctx.measureText(t).width);
      const box = groupNameBox(points, width, live.current.size);
      if (box) {
        const { x, y, w, h } = box;
        roundedRect(ctx, x, y, w, h, GROUP_NAME_HEIGHT / 2);
        ctx.fillStyle = theme.surface;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = organizationHue(theme.dark, group.slot);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x + 14, y + h / 2, 5, 0, Math.PI * 2);
        ctx.fillStyle = organizationHue(theme.dark, group.slot);
        ctx.fill();
        ctx.fillStyle = theme.ink;
        ctx.fillText(truncateLabel(group.name, 30), x + 24, y + h / 2 + 0.5);
        placed.push(box);
      }
      ctx.restore();
    }
    return placed;
  }

  /** The controls lying over the picture, in its own coordinates. */
  function controls(): Box[] {
    const canvas = canvasRef.current!.getBoundingClientRect();
    const over = wrapRef.current!.parentElement!.querySelectorAll(
      '.graph-controls, .graph-legend-toggle',
    );
    return [...over].map((element) => {
      const rect = element.getBoundingClientRect();
      return { x: rect.x - canvas.x, y: rect.y - canvas.y, w: rect.width, h: rect.height };
    });
  }

  function drawLabels(
    ctx: CanvasRenderingContext2D,
    theme: GraphTheme,
    nodes: { node: GNode; p: Point; r: number }[],
    lit: Set<string>,
    dimming: boolean,
    selectedId: string | null,
    hoverId: string | null,
    focusId: string | null,
    k: number,
    cache: Map<string, LabelBlock[]>,
    placed: Box[],
  ) {
    const rank = (id: string) =>
      id === selectedId ? 0 : id === hoverId ? 1 : id === focusId ? 2 : lit.has(id) ? 3 : 4;
    const candidates = nodes
      .filter(({ node }) => !dimming || lit.has(node.id))
      .sort(
        (a, b) =>
          rank(a.node.id) - rank(b.node.id) ||
          b.node.degree - a.node.degree ||
          a.node.id.localeCompare(b.node.id),
      );
    const budget = dimming ? 40 : k < 0.3 ? 10 : k < 0.5 ? 22 : k < 0.8 ? 40 : 70;
    let shown = 0;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (const { node, p, r } of candidates) {
      const strong = rank(node.id) <= 2;
      if (!strong && shown >= budget) break;
      ctx.font = strong ? FONT_STRONG : FONT;
      const cacheKey = `${node.id}|${strong}`;
      let blocks = cache.get(cacheKey);
      if (!blocks) {
        const measure = (t: string) => ctx.measureText(t).width;
        blocks = [
          labelBlock(node.label, strong, measure),
          labelBlock(node.label, strong, measure, NARROW_LABEL.width, NARROW_LABEL.lines),
        ];
        cache.set(cacheKey, blocks);
      }
      const at = placeLabel({ ...p, r }, blocks, live.current.size, placed, strong);
      if (!at) continue;
      const { x, y, w, h } = at.box;
      const { lines, lineH } = at.block;
      placed.push(at.box);
      shown++;
      ctx.save();
      ctx.globalAlpha = 0.9;
      roundedRect(ctx, x, y, w, h, 6);
      ctx.fillStyle = theme.surface;
      ctx.fill();
      ctx.globalAlpha = 1;
      if (strong) {
        ctx.lineWidth = 1;
        ctx.strokeStyle = theme.lineStrong;
        ctx.stroke();
      }
      ctx.fillStyle = theme.ink;
      lines.forEach((line, i) => ctx.fillText(line, x + w / 2, y + 3 + i * lineH));
      ctx.restore();
    }
  }

  // --- Pointer, wheel, touch -------------------------------------------------------------
  const cycling = useRef<{ origin: string; last: string | null } | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef({
    moved: 0,
    pinch: 0,
    lastTap: { t: 0, id: null as string | null, x: 0, y: 0 },
    downAt: { x: 0, y: 0 },
  });

  const local = (event: { clientX: number; clientY: number }) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  const hit = (x: number, y: number): { kind: 'node' | 'more'; id: string } | null => {
    const s = live.current;
    for (const b of s.badges)
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h)
        return { kind: 'more', id: b.id };
    for (let i = s.drawn.length - 1; i >= 0; i--) {
      const d = s.drawn[i]!;
      const rr = d.r + 4;
      if ((x - d.x) ** 2 + (y - d.y) ** 2 <= rr * rr) return { kind: 'node', id: d.id };
    }
    return null;
  };

  const zoomAt = useCallback(
    (factor: number, ax: number, ay: number, animate = false) => {
      const s = live.current;
      const base = s.camTween ? s.camTween.to : s.cam;
      const k = clamp(base.k * factor, 0.08, 3.2);
      const f = k / base.k;
      setCamera({ k, x: ax - (ax - base.x) * f, y: ay - (ay - base.y) * f }, animate);
    },
    [setCamera],
  );

  useImperativeHandle(
    ref,
    () => ({
      zoomBy: (factor) =>
        zoomAt(factor, live.current.size.width / 2, live.current.size.height / 2, true),
      fit: () => fitToVisible(true),
      reset: () =>
        setCamera({ x: live.current.size.width / 2, y: live.current.size.height / 2, k: 1 }, true),
      centerOn: (id) => {
        const s = live.current;
        const p = s.target.get(id);
        if (!p) return;
        const k = Math.max(s.cam.k, 0.8);
        setCamera({ k, x: s.size.width / 2 - p.x * k, y: s.size.height / 2 - p.y * k }, true);
      },
    }),
    [zoomAt, fitToVisible, setCamera],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // A wheel listener has to be non-passive to stop the page scrolling underneath.
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const { x, y } = local(event);
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1;
      const dy = event.deltaY * unit;
      // A trackpad pinch arrives as ctrl+wheel with small deltas, so it gets more gain.
      const gain = event.ctrlKey ? 0.012 : 0.0016;
      zoomAt(Math.exp(-dy * gain), x, y);
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  const onPointerDown = (event: React.PointerEvent) => {
    canvasRef.current!.setPointerCapture(event.pointerId);
    wrapRef.current?.focus({ preventScroll: true });
    const p = local(event);
    pointers.current.set(event.pointerId, p);
    gesture.current.moved = 0;
    gesture.current.downAt = p;
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      gesture.current.pinch = Math.hypot(a!.x - b!.x, a!.y - b!.y);
    }
  };

  const onPointerMove = (event: React.PointerEvent) => {
    const p = local(event);
    const prev = pointers.current.get(event.pointerId);
    if (prev) {
      const s = live.current;
      if (pointers.current.size === 1) {
        const dx = p.x - prev.x;
        const dy = p.y - prev.y;
        gesture.current.moved += Math.abs(dx) + Math.abs(dy);
        if (gesture.current.moved > 4) {
          s.camTween = null;
          s.autoFit = false;
          s.cam = { ...s.cam, x: s.cam.x + dx, y: s.cam.y + dy };
          requestDraw();
        }
      } else if (pointers.current.size === 2) {
        pointers.current.set(event.pointerId, p);
        const [a, b] = [...pointers.current.values()];
        const dist = Math.hypot(a!.x - b!.x, a!.y - b!.y);
        if (gesture.current.pinch > 0) {
          zoomAt(dist / gesture.current.pinch, (a!.x + b!.x) / 2, (a!.y + b!.y) / 2);
          gesture.current.moved += 10;
        }
        gesture.current.pinch = dist;
      }
      pointers.current.set(event.pointerId, p);
      return;
    }
    // Hover only for a mouse: touch has no hover and would leave a stuck highlight.
    if (event.pointerType === 'touch') return;
    const target = hit(p.x, p.y);
    const id = target?.id ?? null;
    canvasRef.current!.style.cursor = target ? 'pointer' : 'grab';
    if (id !== live.current.hoverId) setHoverId(id);
    const tip = tipRef.current;
    if (tip) {
      tip.style.transform = `translate(${Math.min(p.x + 14, size.width - 280)}px, ${Math.min(p.y + 16, size.height - 90)}px)`;
    }
  };

  const onPointerUp = (event: React.PointerEvent) => {
    const wasOnly = pointers.current.size === 1;
    pointers.current.delete(event.pointerId);
    if (pointers.current.size < 2) gesture.current.pinch = 0;
    if (!wasOnly || gesture.current.moved > 4) return;
    const p = local(event);
    const target = hit(p.x, p.y);
    const { onSelect, onFocus, onExpand } = live.current.props;
    if (!target) {
      onSelect(null);
      return;
    }
    if (target.kind === 'more') {
      onSelect(target.id);
      onExpand(target.id);
      return;
    }
    const now = performance.now();
    const tap = gesture.current.lastTap;
    if (
      tap.id === target.id &&
      now - tap.t < DOUBLE_TAP_MS &&
      Math.hypot(p.x - tap.x, p.y - tap.y) < 24
    ) {
      gesture.current.lastTap = { t: 0, id: null, x: 0, y: 0 };
      onFocus(target.id);
      return;
    }
    gesture.current.lastTap = { t: now, id: target.id, x: p.x, y: p.y };
    onSelect(target.id);
  };

  const onPointerLeave = () => {
    if (live.current.hoverId !== null && pointers.current.size === 0) setHoverId(null);
  };

  // --- Keyboard --------------------------------------------------------------------------
  const onKeyDown = (event: React.KeyboardEvent) => {
    const s = live.current;
    const { data, selectedId, onSelect, onFocus, onToggleExpand, onBack } = s.props;
    const { visible } = liveVisible.current;
    if (event.altKey || event.metaKey || event.ctrlKey) return;
    const neighbours = selectedId
      ? (data.neighbours.get(selectedId) ?? []).filter((id) => visible.has(id))
      : [];
    const select = (id: string | null) => {
      if (!id) return;
      onSelect(id);
      const p = s.target.get(id);
      if (p) {
        const x = p.x * s.cam.k + s.cam.x;
        const y = p.y * s.cam.k + s.cam.y;
        if (x < 60 || y < 60 || x > s.size.width - 60 || y > s.size.height - 60)
          setCamera(
            { ...s.cam, x: s.size.width / 2 - p.x * s.cam.k, y: s.size.height / 2 - p.y * s.cam.k },
            true,
          );
      }
    };
    const arrows: Record<string, 'left' | 'right' | 'up' | 'down'> = {
      ArrowLeft: 'left',
      ArrowRight: 'right',
      ArrowUp: 'up',
      ArrowDown: 'down',
    };
    const direction = arrows[event.key];
    if (direction) {
      event.preventDefault();
      if (!selectedId) {
        const first = [...visible].sort(
          (a, b) => data.byId.get(b)!.degree - data.byId.get(a)!.degree || a.localeCompare(b),
        )[0];
        select(first ?? null);
        return;
      }
      const from = s.target.get(selectedId);
      if (!from) return;
      const placed = (ids: string[]) =>
        ids.flatMap((id) => {
          const p = s.target.get(id);
          return p ? [{ id, x: p.x, y: p.y }] : [];
        });
      select(
        pickInDirection(from, placed(neighbours), direction) ??
          pickInDirection(from, placed([...visible].filter((id) => id !== selectedId)), direction),
      );
      return;
    }
    switch (event.key) {
      case 'n':
      case 'N': {
        event.preventDefault();
        // Repeated presses walk round the neighbours of the point the walk started from,
        // instead of restarting from the first neighbour of whatever was just selected.
        const walk = cycling.current;
        const origin =
          walk && (selectedId === walk.origin || selectedId === walk.last)
            ? walk.origin
            : selectedId;
        if (!origin) break;
        const list = (data.neighbours.get(origin) ?? []).filter((id) => visible.has(id));
        const next = cycle(
          list,
          selectedId === origin ? null : selectedId,
          event.shiftKey ? -1 : 1,
        );
        cycling.current = { origin, last: next };
        select(next);
        break;
      }
      case 'Enter':
        if (selectedId) {
          event.preventDefault();
          onFocus(selectedId);
        }
        break;
      case 'e':
      case 'E':
        if (selectedId) {
          event.preventDefault();
          onToggleExpand(selectedId);
        }
        break;
      case 'Escape':
        onSelect(null);
        setHoverId(null);
        break;
      case 'Backspace':
        event.preventDefault();
        onBack();
        break;
      case '+':
      case '=':
        event.preventDefault();
        zoomAt(1.3, s.size.width / 2, s.size.height / 2, true);
        break;
      case '-':
      case '_':
        event.preventDefault();
        zoomAt(1 / 1.3, s.size.width / 2, s.size.height / 2, true);
        break;
      case '0':
        event.preventDefault();
        fitToVisible(true);
        break;
    }
  };

  const hovered = hoverId ? data.byId.get(hoverId) : undefined;
  const hovState = hovered?.state ? STATE_ENCODING[hovered.state].label : null;

  return (
    <div
      ref={wrapRef}
      className="graph-canvas"
      tabIndex={0}
      role="application"
      aria-roledescription="graph"
      aria-label={`Belief graph, ${visible.size} points shown. Arrow keys move between points, N cycles through the neighbours of the selected point, Enter focuses it, E opens or closes its neighbours, Escape clears, plus and minus zoom, zero fits.`}
      onKeyDown={onKeyDown}
    >
      <canvas
        ref={canvasRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={onPointerLeave}
      />
      <div ref={tipRef} className="graph-tip" hidden={!hovered} aria-hidden="true">
        {hovered ? (
          <>
            <strong>{describeNode(hovered).split(':')[0]}</strong>
            {hovState ? <span className="graph-tip__state"> · {hovState}</span> : null}
            {groupOf(props.groups, hovered.spaceId) ? (
              <span> · {groupOf(props.groups, hovered.spaceId)!.name}</span>
            ) : null}
            <p>{truncateLabel(hovered.label, 220)}</p>
            <small>
              {hovered.degree} connection{hovered.degree === 1 ? '' : 's'}
              {hovered.kind === 'claim' ? ` · ${hovered.supportCount} supporting` : ''}
            </small>
          </>
        ) : null}
      </div>
    </div>
  );
});

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawGrid(
  ctx: CanvasRenderingContext2D,
  theme: GraphTheme,
  cam: Camera,
  w: number,
  h: number,
) {
  // A faint dot grid that moves with the camera: it is what makes panning feel like moving
  // over something, and it gives the eye a scale when everything else is sparse.
  const step = 40 * cam.k;
  if (step < 14) return;
  ctx.save();
  ctx.fillStyle = theme.line;
  const ox = ((cam.x % step) + step) % step;
  const oy = ((cam.y % step) + step) % step;
  for (let x = ox; x < w; x += step)
    for (let y = oy; y < h; y += step) ctx.fillRect(x - 0.75, y - 0.75, 1.5, 1.5);
  ctx.restore();
}

function drawHead(
  ctx: CanvasRenderingContext2D,
  head: string,
  x: number,
  y: number,
  ux: number,
  uy: number,
  s: number,
) {
  const nx = -uy;
  const ny = ux;
  switch (head) {
    case 'filled':
      ctx.moveTo(x, y);
      ctx.lineTo(x - ux * s + nx * s * 0.45, y - uy * s + ny * s * 0.45);
      ctx.lineTo(x - ux * s - nx * s * 0.45, y - uy * s - ny * s * 0.45);
      ctx.closePath();
      break;
    case 'open':
      ctx.moveTo(x - ux * s + nx * s * 0.55, y - uy * s + ny * s * 0.55);
      ctx.lineTo(x, y);
      ctx.lineTo(x - ux * s - nx * s * 0.55, y - uy * s - ny * s * 0.55);
      break;
    case 'bar':
      ctx.moveTo(x + nx * s * 0.7, y + ny * s * 0.7);
      ctx.lineTo(x - nx * s * 0.7, y - ny * s * 0.7);
      break;
    case 'diamond':
      ctx.moveTo(x, y);
      ctx.lineTo(x - ux * s * 0.6 + nx * s * 0.4, y - uy * s * 0.6 + ny * s * 0.4);
      ctx.lineTo(x - ux * s * 1.2, y - uy * s * 1.2);
      ctx.lineTo(x - ux * s * 0.6 - nx * s * 0.4, y - uy * s * 0.6 - ny * s * 0.4);
      ctx.closePath();
      break;
    case 'dot':
      ctx.moveTo(x - ux * s * 0.35 + s * 0.35, y - uy * s * 0.35);
      ctx.arc(x - ux * s * 0.35, y - uy * s * 0.35, s * 0.35, 0, Math.PI * 2);
      break;
  }
}

function drawNode(
  ctx: CanvasRenderingContext2D,
  theme: GraphTheme,
  node: GNode,
  x: number,
  y: number,
  r: number,
  flags: {
    fill: string | undefined;
    dim: boolean;
    selected: boolean;
    hovered: boolean;
    focus: boolean;
  },
) {
  const enc = KIND_ENCODING[node.kind];
  const colour = flags.fill ?? theme.hue[enc.hue];
  const on = flags.fill ? onColor(flags.fill) : theme.onHue[enc.hue];
  const state = node.state ?? 'held';
  const outline = STATE_ENCODING[state].outline;
  ctx.save();
  ctx.globalAlpha = flags.dim ? 0.16 : outline === 'faded' ? 0.5 : 1;

  if (flags.selected || flags.hovered) {
    shapePath(ctx, enc.shape, x, y, r + 8);
    ctx.fillStyle = colour;
    ctx.globalAlpha *= 0.18;
    ctx.fill();
    ctx.globalAlpha = flags.dim ? 0.16 : outline === 'faded' ? 0.5 : 1;
  }

  // Review state rings sit outside the body, so the kind (fill, shape) stays readable.
  if (outline === 'ring-warning') {
    shapePath(ctx, enc.shape, x, y, r + 5);
    ctx.lineWidth = 3;
    ctx.strokeStyle = theme.warning;
    ctx.stroke();
  } else if (outline === 'ring-critical') {
    shapePath(ctx, enc.shape, x, y, r + 4);
    ctx.lineWidth = 2;
    ctx.strokeStyle = theme.critical;
    ctx.stroke();
    shapePath(ctx, enc.shape, x, y, r + 8);
    ctx.stroke();
  }

  shapePath(ctx, enc.shape, x, y, r);
  const hollow = outline === 'dashed';
  ctx.fillStyle = hollow ? theme.surface : colour;
  ctx.fill();
  ctx.lineJoin = 'round';
  if (hollow) {
    ctx.setLineDash([5, 3.5]);
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = colour;
  } else {
    ctx.lineWidth = 2;
    ctx.strokeStyle = theme.surface;
  }
  ctx.stroke();
  ctx.setLineDash([]);

  if (r >= 9) drawIcon(ctx, node.icon, x, y, Math.min(r * 1.15, 30), hollow ? colour : on, 2.1);

  if (outline === 'faded') {
    ctx.beginPath();
    ctx.moveTo(x - r, y + r * 0.7);
    ctx.lineTo(x + r, y - r * 0.7);
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = theme.ink;
    ctx.stroke();
  }

  const badge = STATE_ENCODING[state].badge;
  if (badge && !flags.dim) {
    const br = Math.max(8, r * 0.42);
    const bx = x - r * 0.82;
    const by = y - r * 0.82;
    const fill = state === 'contested' ? theme.critical : theme.warning;
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = theme.surface;
    ctx.stroke();
    drawIcon(ctx, badge, bx, by, br * 1.35, theme.dark ? '#06101f' : '#ffffff', 2.4);
  }

  if (flags.focus || flags.selected) {
    shapePath(
      ctx,
      enc.shape,
      x,
      y,
      r + (outline === 'ring-critical' ? 12 : outline === 'ring-warning' ? 9 : 6),
    );
    ctx.lineWidth = flags.selected ? 3 : 1.75;
    ctx.strokeStyle = theme.ink;
    if (!flags.selected) ctx.setLineDash([2, 4]);
    ctx.stroke();
  }
  ctx.restore();
}

function drawMore(
  ctx: CanvasRenderingContext2D,
  theme: GraphTheme,
  id: string,
  x: number,
  y: number,
  count: number,
): BadgeRect {
  const text = `+${count > 99 ? '99+' : count}`;
  ctx.save();
  ctx.font = '700 11px Inter, "Segoe UI", system-ui, sans-serif';
  const w = ctx.measureText(text).width + 12;
  const h = 18;
  const rx = x - 2;
  const ry = y - 2;
  roundedRect(ctx, rx, ry, w, h, 9);
  ctx.fillStyle = theme.ink;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = theme.surface;
  ctx.stroke();
  ctx.fillStyle = theme.surface;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, rx + w / 2, ry + h / 2 + 0.5);
  ctx.restore();
  return { id, x: rx - 3, y: ry - 3, w: w + 6, h: h + 6 };
}
