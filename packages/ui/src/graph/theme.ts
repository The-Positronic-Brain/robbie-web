import type { Hue } from './model.ts';

/**
 * The picture's colours.
 *
 * Four categorical hues (claim, evidence, mission, entity), one set per theme. Both sets were
 * checked with the dataviz palette validator: lightness band, chroma floor, normal-vision
 * separation and 3:1 against the surface all pass, and colour-vision separation passes in
 * the dark set and sits in the 6–8 ΔE warning band for the light set. That band is only
 * legal with a second cue, and every kind has one: its own shape and its own icon.
 *
 *   light  #0072B2 #2F7A2F #B8860B #C06A99   (surface #ffffff and #f7fafc)
 *   dark   #3D9BE0 #4FB35A #C99412 #D474A8   (surface #0b1638 and #070e20)
 *
 * These are the shared design language's values (the organisation profile's DESIGN.md), so a
 * claim is the same blue rounded square on the phone, the watch and here.
 *
 * The status colours (warning ring, critical red) are not in that set on purpose: they mean
 * "look at this" and nothing else, so a category can never be mistaken for a problem.
 */
export const LIGHT_HUES: Record<Hue, string> = {
  claim: '#0072B2',
  evidence: '#2F7A2F',
  mission: '#B8860B',
  entity: '#C06A99',
};
export const DARK_HUES: Record<Hue, string> = {
  claim: '#3D9BE0',
  evidence: '#4FB35A',
  mission: '#C99412',
  entity: '#D474A8',
};

/**
 * One colour per organization, by its place in the list (`organizations.ts`). Checked with the
 * dataviz palette validator on both surfaces of each theme: every check passes for neighbours in
 * the list, and for all pairs among the first four. The name is always written beside them.
 */
export const LIGHT_ORGANIZATIONS = [
  '#6a4ce2',
  '#a23b72',
  '#7a6a12',
  '#0f9d9a',
  '#7b1fa2',
  '#558b2f',
];
export const DARK_ORGANIZATIONS = [
  '#9887ef',
  '#d55181',
  '#a3a32a',
  '#00a3b5',
  '#ab47bc',
  '#008300',
];
export const PERSONAL_HUES = { light: '#53627a', dark: '#a9b4c7' };

export const organizationHue = (dark: boolean, slot: number | null): string => {
  if (slot === null) return dark ? PERSONAL_HUES.dark : PERSONAL_HUES.light;
  return (dark ? DARK_ORGANIZATIONS : LIGHT_ORGANIZATIONS)[slot]!;
};

export interface GraphTheme {
  dark: boolean;
  hue: Record<Hue, string>;
  /** Icon colour on a solid fill of that hue. */
  onHue: Record<Hue, string>;
  surface: string;
  ink: string;
  inkMuted: string;
  inkFaint: string;
  line: string;
  lineStrong: string;
  accent: string;
  critical: string;
  warning: string;
}

export const WARNING = { light: '#C2410C', dark: '#FB923C' };
const FALLBACK_LIGHT = {
  surface: '#f7fafc',
  ink: '#0b1638',
  inkMuted: '#53627a',
  inkFaint: '#627189',
  line: '#dfe5ee',
  lineStrong: '#c3cddd',
  accent: '#0a6a75',
  critical: '#b3261e',
};
const FALLBACK_DARK = {
  surface: '#070e20',
  ink: '#e3e8f0',
  inkMuted: '#a9b4c7',
  inkFaint: '#8c99ae',
  line: '#2c3757',
  lineStrong: '#3d4a70',
  accent: '#b6eef5',
  critical: '#ff8a8d',
};

function channel(v: number): number {
  const s = v / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}
function luminance(hex: string): number {
  const h = hex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}
export function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
/** White or near-black, whichever reads better on `fill`. */
export function onColor(fill: string): string {
  return contrastRatio(fill, '#ffffff') >= contrastRatio(fill, '#06101f') ? '#ffffff' : '#06101f';
}

function hexOr(value: string, fallback: string): string {
  const v = value.trim();
  if (/^#[0-9a-f]{6}$/i.test(v)) return v;
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(v);
  if (short) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`;
  const rgb = /^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/.exec(v);
  if (rgb)
    return `#${[rgb[1], rgb[2], rgb[3]].map((n) => Number(n).toString(16).padStart(2, '0')).join('')}`;
  return fallback;
}

export function themeFor(dark: boolean, css?: (name: string) => string): GraphTheme {
  const base = dark ? FALLBACK_DARK : FALLBACK_LIGHT;
  const read = (name: string, fallback: string) => (css ? hexOr(css(name), fallback) : fallback);
  const hue = dark ? DARK_HUES : LIGHT_HUES;
  return {
    dark,
    hue,
    onHue: {
      claim: onColor(hue.claim),
      evidence: onColor(hue.evidence),
      mission: onColor(hue.mission),
      entity: onColor(hue.entity),
    },
    surface: read('--surface-sunken', base.surface),
    ink: read('--ink', base.ink),
    inkMuted: read('--ink-muted', base.inkMuted),
    inkFaint: read('--ink-faint', base.inkFaint),
    line: read('--line', base.line),
    lineStrong: read('--line-strong', base.lineStrong),
    accent: read('--cyan-ink', base.accent),
    critical: read('--danger', base.critical),
    warning: dark ? WARNING.dark : WARNING.light,
  };
}

/** Reads the active theme from the page: the system scheme decides, tokens give the rest. */
export function readTheme(element: Element): GraphTheme {
  const dark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const style = getComputedStyle(element);
  return themeFor(dark, (name) => style.getPropertyValue(name));
}
