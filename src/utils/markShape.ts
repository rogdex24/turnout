/**
 * The mark's shape on a 1024 grid, with no file access, so the React lockup and the server's favicon share it: one person (the middle head
 * and the body) and someone turning up on each side, which make a T. It is the app's (apps/mobile/src/ui/markShape.ts), which this side may
 * not import; test/brand.test.ts holds the two together.
 */
export const MARK = {
  size: 1024,
  head: { r: 100, y: 368 },
  heads: [296, 512, 728],
  body: { x: 412, y: 488, width: 200, height: 284, r: 100 },
} as const;

/** The mark alone, cropped to a square around it. */
export const MARK_BOX = "184 192 656 656";
