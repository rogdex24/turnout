/** The widths of the black display face's capitals as a share of the size, a little on the wide side. */
const wide = (char: string): number => {
  if ("MW".includes(char)) return 0.86;
  if (char === "N") return 0.62;
  return char === "I" ? 0.27 : 0.54;
};
const widthOf = (word: string) => Array.from(word).reduce((sum, char) => sum + wide(char), 0);

/** Between two words, and from one line to the next, as shares of the size. */
export const WORD_GAP = 0.24;
export const NAME_LINE = 0.92;
const SMALLEST = 14;

/**
 * The largest size, up to `max`, at which a name fits the box: words stay whole and take as many lines as fit. A name with no space that
 * is too long even at the smallest size breaks inside the word, so no letter is ever cut off.
 */
export function fitName(name: string, box: { width: number; height: number }, max: number): number {
  const words = name.toUpperCase().split(/\s+/).filter(Boolean).map(widthOf);
  for (let size = Math.floor(max); size > SMALLEST; size--) {
    let lines = 1;
    let used = 0;
    for (const word of words) {
      if (used > 0 && (used + WORD_GAP + word) * size > box.width) {
        lines += 1;
        used = word;
      } else used += (used > 0 ? WORD_GAP : 0) + word;
    }
    if (words.every((word) => word * size <= box.width) && lines * size * NAME_LINE <= box.height) return size;
  }
  return SMALLEST;
}
