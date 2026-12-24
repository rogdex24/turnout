/**
 * The Turnout mark on a 1024 grid: one person (the middle head and the body), and someone turning up on each side. Together they
 * make a T. The icons in `assets/` are drawn from it by `scripts/build-icons.ts`, and `ui/fx/Mark.tsx` animates it.
 */
export const MARK = {
  size: 1024,
  head: { r: 100, y: 368 },
  /** Left, middle (you), right. */
  heads: [296, 512, 728],
  body: { x: 412, y: 488, width: 200, height: 284, r: 100 },
} as const;
