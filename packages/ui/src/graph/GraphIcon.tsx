import {
  Building2,
  FileText,
  FolderKanban,
  Lightbulb,
  MapPin,
  Mic,
  Swords,
  Tag,
  Target,
  TriangleAlert,
  User,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import {
  EDGE_ENCODING,
  KIND_ENCODING,
  STATE_ENCODING,
  type ClaimState,
  type EdgeKind,
  type GNode,
  type IconName,
  type NodeKind,
  type Shape,
} from './model.ts';

const COMPONENTS: Record<IconName, LucideIcon> = {
  lightbulb: Lightbulb,
  'file-text': FileText,
  mic: Mic,
  target: Target,
  user: User,
  'building-2': Building2,
  'folder-kanban': FolderKanban,
  'map-pin': MapPin,
  tag: Tag,
  'triangle-alert': TriangleAlert,
  swords: Swords,
  zap: Zap,
};

export function GraphIcon({ name, size = 16 }: { name: IconName; size?: number }) {
  const Icon = COMPONENTS[name];
  return <Icon size={size} strokeWidth={2} aria-hidden="true" focusable="false" />;
}

/** The outline of a shape in a 0–24 box, for legends and chips. */
function shapeD(shape: Shape): string {
  switch (shape) {
    case 'circle':
      return 'M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20Z';
    case 'square':
      return 'M7 2h10a5 5 0 0 1 5 5v10a5 5 0 0 1-5 5H7a5 5 0 0 1-5-5V7a5 5 0 0 1 5-5Z';
    case 'hexagon':
      return 'M12 1.5l9.5 5.5v10L12 22.5 2.5 17V7Z';
    case 'diamond':
      return 'M12 1l11 11-11 11L1 12Z';
  }
}

/** A node swatch: the shape in its hue with its icon, drawn the way the canvas draws it. */
export function NodeSwatch({
  kind,
  icon,
  state,
  size = 26,
}: {
  kind: NodeKind;
  icon?: IconName;
  state?: ClaimState;
  size?: number;
}) {
  const enc = KIND_ENCODING[kind];
  const outline = state ? STATE_ENCODING[state].outline : 'solid';
  const hollow = outline === 'dashed';
  const colour = `var(--g-${enc.hue})`;
  const Icon = COMPONENTS[icon ?? enc.icon];
  return (
    <span className="graph-swatch" style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox="-4 -4 32 32" width={size} height={size}>
        {outline === 'ring-warning' ? (
          <path
            d={shapeD(enc.shape)}
            transform="translate(12 12) scale(1.25) translate(-12 -12)"
            fill="none"
            stroke="var(--g-warning)"
            strokeWidth="2.4"
          />
        ) : null}
        {outline === 'ring-critical' ? (
          <>
            <path
              d={shapeD(enc.shape)}
              transform="translate(12 12) scale(1.18) translate(-12 -12)"
              fill="none"
              stroke="var(--g-critical)"
              strokeWidth="1.8"
            />
            <path
              d={shapeD(enc.shape)}
              transform="translate(12 12) scale(1.38) translate(-12 -12)"
              fill="none"
              stroke="var(--g-critical)"
              strokeWidth="1.8"
            />
          </>
        ) : null}
        <path
          d={shapeD(enc.shape)}
          fill={hollow ? 'var(--surface)' : colour}
          stroke={hollow ? colour : 'var(--surface)'}
          strokeWidth={hollow ? 2.2 : 1.5}
          strokeDasharray={hollow ? '4 3' : undefined}
          opacity={outline === 'faded' ? 0.5 : 1}
        />
        {outline === 'faded' ? (
          <line x1="3" y1="19" x2="21" y2="5" stroke="var(--ink)" strokeWidth="2" />
        ) : null}
      </svg>
      <span
        className="graph-swatch__icon"
        style={{ color: hollow ? colour : `var(--g-on-${enc.hue})` }}
      >
        <Icon
          size={Math.round(size * 0.55)}
          strokeWidth={2.2}
          aria-hidden="true"
          focusable="false"
        />
      </span>
    </span>
  );
}

export function nodeSwatchFor(node: Pick<GNode, 'kind' | 'icon' | 'state'>, size?: number) {
  return (
    <NodeSwatch kind={node.kind} icon={node.icon} state={node.state ?? undefined} size={size} />
  );
}

/** A line swatch: stroke, dashes and head exactly as the canvas draws that edge kind. */
export function EdgeSwatch({ kind, width = 44 }: { kind: EdgeKind; width?: number }) {
  const enc = EDGE_ENCODING[kind];
  const colour =
    enc.tone === 'critical'
      ? 'var(--g-critical)'
      : enc.tone === 'accent'
        ? 'var(--g-accent)'
        : 'var(--ink-muted)';
  const y = 9;
  const x2 = width - 8;
  const x1 = enc.both ? 8 : 2;
  const s = 6 + enc.width * 1.4;
  const head = (x: number, dir: 1 | -1) => {
    const tip = x;
    const back = x - dir * s;
    switch (enc.head) {
      case 'filled':
        return (
          <path d={`M${tip} ${y}L${back} ${y - s * 0.45}L${back} ${y + s * 0.45}Z`} fill={colour} />
        );
      case 'open':
        return (
          <path
            d={`M${back} ${y - s * 0.55}L${tip} ${y}L${back} ${y + s * 0.55}`}
            fill="none"
            stroke={colour}
            strokeWidth={enc.width}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        );
      case 'bar':
        return (
          <path
            d={`M${tip} ${y - s * 0.7}V${y + s * 0.7}`}
            stroke={colour}
            strokeWidth={enc.width}
            strokeLinecap="round"
          />
        );
      case 'diamond':
        return (
          <path
            d={`M${tip} ${y}L${tip - dir * s * 0.6} ${y - s * 0.4}L${tip - dir * s * 1.2} ${y}L${tip - dir * s * 0.6} ${y + s * 0.4}Z`}
            fill={colour}
          />
        );
      case 'dot':
        return <circle cx={tip - dir * s * 0.35} cy={y} r={s * 0.35} fill={colour} />;
      default:
        return null;
    }
  };
  return (
    <svg
      className="graph-edge-swatch"
      width={width}
      height="18"
      viewBox={`0 0 ${width} 18`}
      aria-hidden="true"
    >
      <line
        x1={x1}
        y1={y}
        x2={x2}
        y2={y}
        stroke={colour}
        strokeWidth={enc.width}
        strokeDasharray={enc.dash.join(' ') || undefined}
        strokeLinecap="round"
      />
      {head(x2 + 4, 1)}
      {enc.both ? head(x1 - 4, -1) : null}
    </svg>
  );
}
