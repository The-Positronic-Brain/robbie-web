import type { LucideIcon } from 'lucide-react';

/**
 * A node as the map draws it, for use anywhere outside the map.
 *
 * The shared design language gives every kind a shape, an icon and a colour, and every state
 * an outline: a claim is a rounded square with a quote, a note a hexagon, a mission a diamond
 * with a flag, an entity a circle. Using the same glyph in a list row, a heading and a count is
 * what lets a person who learned the map read the rest of the product without a legend, and
 * the other way round. Decorative by default: every place that uses one says the same thing in
 * words beside it.
 */

export type GlyphShape = 'circle' | 'square' | 'hexagon' | 'diamond';
export type GlyphOutline = 'solid' | 'dashed' | 'dotted';
export type GlyphTone =
  'claim' | 'note' | 'mission' | 'entity' | 'warning' | 'danger' | 'accent' | 'muted';

/** Outlines in a 0–24 box, shared with the map's legend so the two can never drift apart. */
export const SHAPE_PATH: Record<GlyphShape, string> = {
  circle: 'M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20Z',
  square: 'M7 2h10a5 5 0 0 1 5 5v10a5 5 0 0 1-5 5H7a5 5 0 0 1-5-5V7a5 5 0 0 1 5-5Z',
  hexagon: 'M12 1.5l9.5 5.5v10L12 22.5 2.5 17V7Z',
  diamond: 'M12 1l11 11-11 11L1 12Z',
};

/** The kind each tone stands for, so a caller can say `kind="mission"` and get the diamond. */
export const KIND_SHAPE = {
  claim: 'square',
  note: 'hexagon',
  mission: 'diamond',
  entity: 'circle',
} as const satisfies Record<string, GlyphShape>;

const DASH: Record<GlyphOutline, string | undefined> = {
  solid: undefined,
  dashed: '3.2 2.2',
  dotted: '0.1 2.4',
};

export function Glyph({
  shape,
  icon: Icon,
  tone,
  outline = 'solid',
  filled = false,
  corrected = false,
  size = 40,
  className,
}: {
  shape: GlyphShape;
  icon: LucideIcon;
  tone: GlyphTone;
  outline?: GlyphOutline;
  /** A solid body: a held claim, a note that is ready. Hollow is the default. */
  filled?: boolean;
  /** A Memory Gold ring: a person confirmed or corrected this. The only gold on most screens. */
  corrected?: boolean;
  size?: number;
  className?: string;
}) {
  const d = SHAPE_PATH[shape];
  return (
    <span
      className={`glyph glyph--${tone}${filled ? ' glyph--filled' : ''}${className ? ` ${className}` : ''}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg
        className="glyph__shape"
        viewBox="-3 -3 30 30"
        width={size}
        height={size}
        focusable="false"
      >
        <path className="glyph__body" d={d} />
        <path
          className="glyph__outline"
          d={d}
          strokeDasharray={DASH[outline]}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {corrected ? (
          <path
            className="glyph__ring"
            d={d}
            transform="translate(12 12) scale(1.2) translate(-12 -12)"
          />
        ) : null}
      </svg>
      <Icon className="glyph__icon" size={Math.round(size * 0.42)} strokeWidth={2.2} />
    </span>
  );
}

/**
 * The product's mark, drawn from the map's own vocabulary: a note (hexagon) supporting a claim
 * (rounded square) about someone (circle). The phone's home screen draws the same three.
 */
export function BrandMark({ size = 40 }: { size?: number }) {
  const at = (cx: number, cy: number, r: number) =>
    `translate(${cx - r} ${cy - r}) scale(${(2 * r) / 24})`;
  return (
    <svg
      className="brandmark"
      viewBox="0 0 48 48"
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
    >
      <path className="brandmark__line" d="M10.5 35.5L25 12.5L39.5 33.5" />
      <path className="brandmark__note" d={SHAPE_PATH.hexagon} transform={at(10.5, 35.5, 8)} />
      <path className="brandmark__claim" d={SHAPE_PATH.square} transform={at(25, 12.5, 8)} />
      <path className="brandmark__entity" d={SHAPE_PATH.circle} transform={at(39.5, 33.5, 8)} />
    </svg>
  );
}
