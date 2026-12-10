/** Query keys, how long each answer stays fresh, and which ones are written to disk. One place, so a screen cannot invent a key. */
export type QueryKey = readonly unknown[];

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

export const queryKeys = {
  me: () => ["me"] as const,
  config: () => ["config"] as const,
  areas: () => ["areas"] as const,
  showsList: (area: string | null) => ["shows", "list", { area }] as const,
  showDetail: (publicId: string) => ["shows", "detail", publicId] as const,
  reels: () => ["reels"] as const,
};

/** How long an answer is fresh, by key prefix. A screen that polls sets its own interval. */
export const STALE_TIMES: readonly { prefix: QueryKey; staleTime: number }[] = [
  { prefix: ["me"], staleTime: 5 * MINUTE },
  { prefix: ["config"], staleTime: HOUR },
  { prefix: ["shows", "list"], staleTime: 5 * MINUTE },
  { prefix: ["shows", "detail"], staleTime: MINUTE },
  { prefix: ["areas"], staleTime: 24 * HOUR },
  { prefix: ["reels"], staleTime: 5 * MINUTE },
];

/**
 * Only these are written to disk, so an offline start shows the shows and the person's own account. The cache is emptied at
 * sign-out. A key that is not listed is never persisted; a new one is added here by the task that builds its screen.
 */
export const PERSISTED_PREFIXES: readonly QueryKey[] = [["me"], ["config"], ["areas"], ["shows", "list"]];

export function keyStartsWith(key: QueryKey, prefix: QueryKey): boolean {
  return prefix.length <= key.length && prefix.every((part, index) => part === key[index]);
}

export function isPersistedKey(key: QueryKey): boolean {
  return PERSISTED_PREFIXES.some((prefix) => keyStartsWith(key, prefix));
}
