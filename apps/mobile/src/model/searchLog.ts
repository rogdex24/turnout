import type { SearchLog } from "@turnout/contract/app/stats";

/** What a search says it found, for the text it was asked for. `results` counts exact matches, so near misses are 0. */
export type Found = Pick<SearchLog, "text" | "results">;

/** What was typed, as it is searched for and counted. */
export function searchText(typed: string): string {
  return typed.trim().replace(/\s+/g, " ");
}

/** Typing on, or taking letters back, is still the same search: one text begins with the other. */
function sameSearch(a: string, b: string): boolean {
  const [x, y] = [a.toLowerCase(), b.toLowerCase()];
  return x.startsWith(y) || y.startsWith(x);
}

/**
 * Counts what is on screen: the next version of the search going on, under its id, or a new search. It is compared with the text counted
 * last, so "jazz" deleted letter by letter and typed over with "yoga" is two searches. An event opened from it is never lost. The same
 * object comes back when there is nothing new to count.
 */
export function countSearch(
  current: SearchLog | null,
  found: Found,
  newId: () => string,
  openedEventId: string | null = null,
): { search: SearchLog; ended: SearchLog | null } {
  if (current === null || !sameSearch(current.text, found.text))
    return { search: { id: newId(), ...found, openedEventId }, ended: current };
  const next = { ...current, ...found, openedEventId: openedEventId ?? current.openedEventId };
  const same = next.text === current.text && next.results === current.results && next.openedEventId === current.openedEventId;
  return { search: same ? current : next, ended: null };
}
