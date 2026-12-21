import * as lightbulb from 'lucide-react/icons/lightbulb';
import * as fileText from 'lucide-react/icons/file-text';
import * as mic from 'lucide-react/icons/mic';
import * as target from 'lucide-react/icons/target';
import * as user from 'lucide-react/icons/user';
import * as building2 from 'lucide-react/icons/building-complex';
import * as folderKanban from 'lucide-react/icons/folder-kanban';
import * as mapPin from 'lucide-react/icons/map-pin';
import * as tag from 'lucide-react/icons/tag';
import * as triangleAlert from 'lucide-react/icons/triangle-exclamation-point';
import * as swords from 'lucide-react/icons/swords';
import * as zap from 'lucide-react/icons/zap';
import type { IconName } from './model.ts';

/**
 * lucide icons for the canvas.
 *
 * The React components are used for every button and chip. A canvas cannot draw a component,
 * but each lucide module also exports the plain shapes it is made of (`__iconData`), which is
 * what the component itself renders from. They are turned into one `Path2D` per icon, once,
 * so a thousand points cost a thousand `stroke()` calls and no parsing.
 *
 * Some icons are aliases in lucide (`building-2` is `building-complex`, `triangle-alert` is
 * `triangle-exclamation-point`) and an alias module re-exports only the component, so the
 * canonical module is imported here.
 *
 * `__iconData` is not part of lucide's typed surface, so its shape is declared here and
 * checked by a test; a lucide upgrade that moves it fails that test rather than drawing blanks.
 */

type Attrs = Record<string, string | number | undefined>;
export type IconShape = [tag: string, attrs: Attrs];
interface IconData {
  size?: number;
  node: IconShape[];
}

const MODULES: Record<IconName, unknown> = {
  lightbulb,
  'file-text': fileText,
  mic,
  target,
  user,
  'building-2': building2,
  'folder-kanban': folderKanban,
  'map-pin': mapPin,
  tag,
  'triangle-alert': triangleAlert,
  swords,
  zap,
};

export function iconData(name: IconName): IconData | null {
  const data = (MODULES[name] as { __iconData?: IconData }).__iconData;
  return data && Array.isArray(data.node) ? data : null;
}

const n = (v: string | number | undefined): number => Number(v ?? 0);

/** One lucide shape as SVG path data, so a single `Path2D` can hold the whole icon. */
export function shapeToPath([tagName, a]: IconShape): string {
  switch (tagName) {
    case 'path':
      return String(a.d ?? '');
    case 'line':
      return `M${n(a.x1)} ${n(a.y1)}L${n(a.x2)} ${n(a.y2)}`;
    case 'polyline':
    case 'polygon': {
      const points = String(a.points ?? '')
        .trim()
        .split(/[\s,]+/)
        .map(Number);
      let d = '';
      for (let i = 0; i + 1 < points.length; i += 2)
        d += `${i === 0 ? 'M' : 'L'}${points[i]} ${points[i + 1]}`;
      return tagName === 'polygon' ? `${d}Z` : d;
    }
    case 'circle': {
      const r = n(a.r);
      return `M${n(a.cx) - r} ${n(a.cy)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
    }
    case 'ellipse': {
      const rx = n(a.rx);
      const ry = n(a.ry);
      return `M${n(a.cx) - rx} ${n(a.cy)}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0`;
    }
    case 'rect': {
      const x = n(a.x);
      const y = n(a.y);
      const w = n(a.width);
      const h = n(a.height);
      const r = Math.min(n(a.rx ?? a.ry), w / 2, h / 2);
      if (r <= 0) return `M${x} ${y}h${w}v${h}h${-w}Z`;
      return `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${-(w - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}v${-(h - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}Z`;
    }
    default:
      return '';
  }
}

export function iconPathData(name: IconName): string {
  const data = iconData(name);
  return data ? data.node.map(shapeToPath).join('') : '';
}

const cache = new Map<IconName, Path2D>();

/** The icon as a `Path2D` in lucide's 24×24 box; stroke it with round caps and joins. */
export function iconPath(name: IconName): Path2D {
  let path = cache.get(name);
  if (!path) {
    path = new Path2D(iconPathData(name));
    cache.set(name, path);
  }
  return path;
}

/** Draw an icon centred on (cx, cy), `size` pixels square, in the current stroke colour. */
export function drawIcon(
  ctx: CanvasRenderingContext2D,
  name: IconName,
  cx: number,
  cy: number,
  size: number,
  color: string,
  weight = 2,
): void {
  ctx.save();
  ctx.translate(cx - size / 2, cy - size / 2);
  ctx.scale(size / 24, size / 24);
  ctx.strokeStyle = color;
  ctx.lineWidth = weight;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke(iconPath(name));
  ctx.restore();
}
