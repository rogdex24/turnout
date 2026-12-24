import { colors } from "@turnout/design-tokens";

const c = colors.dark;

/** The one light (DESIGN.md, Mobile app, Light), from its hot middle to its dark edge. Decoration only, never text or a state. */
export const LIGHT = [c.lightHot, c.lightMid, c.lightDeep] as const;

/** `#rrggbb` as the 0 to 1 numbers a shader takes. */
export function rgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1, 7), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** The same color with an alpha from 0 to 1, for a gradient stop that fades out. */
export function fade(hex: string, alpha: number): string {
  return `${hex.slice(0, 7)}${Math.round(alpha * 255)
    .toString(16)
    .padStart(2, "0")}`;
}
