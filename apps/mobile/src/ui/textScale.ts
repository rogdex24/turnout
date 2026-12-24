import { displayFaces, fontScaling, type TypographyToken, typography } from "@turnout/design-tokens";
import { createContext, useContext } from "react";
import { PixelRatio } from "react-native";

/** The text size a story or test pretends the person chose: the largest the system settings give (Android tops out at 2). */
export const LARGEST_TEXT_SCALE = 2;

/** At or above this the layout is in its large-text form (single column, no side-by-side pairs). */
export const LARGE_TEXT_FROM = 1.3;

/**
 * Stories and tests set this to show a screen at a given text size. Null, the app's normal state, follows the system. A number
 * makes `Text` size itself from the tokens times that number, under the same caps the system size would meet.
 */
export const TextScaleContext = createContext<number | null>(null);

export function useFontScale(): number {
  const forced = useContext(TextScaleContext);
  return forced ?? PixelRatio.getFontScale();
}

export function isLargeText(scale: number): boolean {
  return scale >= LARGE_TEXT_FROM;
}

/** The scale a type style actually reaches: the person's scale up to the style's cap, and exactly 1 for fixed styles. */
export function scaleFor(token: TypographyToken, scale: number): number {
  const rule = fontScaling[token];
  if (!rule.allowFontScaling) return 1;
  return rule.maxFontSizeMultiplier === undefined ? scale : Math.min(scale, rule.maxFontSizeMultiplier);
}

export function scaledMetrics(token: TypographyToken, scale: number): { fontSize: number; lineHeight: number } {
  const { fontSize, lineHeight } = typography[token];
  const k = scaleFor(token, scale);
  return { fontSize: fontSize * k, lineHeight: lineHeight * k };
}

/**
 * Width of a Big Shoulders Display glyph as a share of its size, measured on uppercase poster titles at 800 weight. The face is
 * condensed, so this is well under 1. Too small a value says a title fits when it wraps onto an extra line and is cut off.
 */
const GLYPH_WIDTH = 0.58;

/**
 * The size for a display-face string inside a fixed box: the largest size in the face's range for which the text wraps to at most
 * `maxLines` lines and, when `boxHeight` is given, those lines fit in that height. Display text does not follow the system text
 * size, but a label under it does, so the height left for the title shrinks as the text size grows. A word is broken only when it
 * is wider than the box at every size. `minFontSize` lets a small box go under the face's own range.
 */
export function fitDisplaySize(
  text: string,
  boxWidth: number,
  face: keyof typeof displayFaces,
  maxLines: number,
  boxHeight = Number.POSITIVE_INFINITY,
  minFontSize: number = displayFaces[face].minFontSize,
): number {
  const { maxFontSize, lineHeightRatio } = displayFaces[face];
  // A line may also break after a hyphen.
  const words = text
    .trim()
    .split(/\s+|(?<=-)/)
    .filter(Boolean);
  const longest = Math.max(0, ...words.map((word) => word.length));
  const whole = (size: number) => longest * GLYPH_WIDTH * size <= boxWidth;
  for (let size = maxFontSize; size > minFontSize; size -= 2) {
    if (whole(minFontSize) && !whole(size)) continue;
    const lines = linesNeeded(words, boxWidth, size);
    if (lines <= maxLines && lines * size * lineHeightRatio <= boxHeight) return size;
  }
  return minFontSize;
}

/** The style for a display-face string at `size`, kept inside the face's range from DESIGN.md, with the face's line height. */
export function displayFaceStyle(face: keyof typeof displayFaces, size: number): { fontSize: number; lineHeight: number } {
  const { minFontSize, maxFontSize, lineHeightRatio } = displayFaces[face];
  const fontSize = Math.min(maxFontSize, Math.max(minFontSize, size));
  return { fontSize, lineHeight: Math.round(fontSize * lineHeightRatio) };
}

function linesNeeded(words: string[], boxWidth: number, size: number): number {
  const charWidth = GLYPH_WIDTH * size;
  const perLine = Math.max(1, Math.floor(boxWidth / charWidth));
  let lines = 1;
  let used = 0;
  for (const word of words) {
    const needed = used === 0 ? word.length : used + 1 + word.length;
    if (needed <= perLine) used = needed;
    else if (word.length <= perLine) {
      lines += 1;
      used = word.length;
    } else {
      // A word wider than the box breaks across lines, so it costs as many as its length needs.
      lines += used === 0 ? Math.ceil(word.length / perLine) - 1 : Math.ceil(word.length / perLine);
      used = word.length % perLine || perLine;
    }
  }
  return lines;
}
