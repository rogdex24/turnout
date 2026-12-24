import type { EventFilters } from "../model/eventList";

export type { EventFilters };

/** Query keys, how long each answer stays fresh, and which ones are written to disk. One place, so a screen cannot invent a key. */
export type QueryKey = readonly unknown[];

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

export const queryKeys = {
  me: () => ["me"] as const,
  config: () => ["config"] as const,
  areas: () => ["areas"] as const,
  /**
   * Pages of `/api/events` for these filters. Home and the host page both read it, with different filters. A list around the person's own
   * place has a prefix of its own that is not written to disk, because the place is in the key.
   */
  eventsList: (filters: EventFilters) => ["events", filters.lat === undefined ? "list" : "near", filters] as const,
  /** A search (`/api/events?q=`). It has a prefix of its own that is not written to disk, because what was typed is in the key. */
  eventsSearch: (text: string) => ["events", "search", text] as const,
  /** By the id or the slug the page was opened with. */
  eventDetail: (eventId: string) => ["events", "detail", eventId] as const,
  eventDetails: () => ["events", "detail"] as const,
  /** The signed-in member's saved events (GET /saves) and follows (GET /follows). */
  saves: () => ["saves"] as const,
  follows: () => ["follows"] as const,
  /** GET /api/organisers/:id, the host page. */
  organiser: (organiserId: string) => ["organiser", organiserId] as const,
  /** Every cached host page, for invalidation. */
  organisers: () => ["organiser"] as const,
  /** GET /events/:id/reviews, the first page. */
  reviews: (eventId: string) => ["reviews", eventId] as const,
  reels: () => ["reels"] as const,
  /** GET /events/:id/going-alone, the caller's own mark. */
  goingAlone: (eventId: string) => ["goingAlone", eventId] as const,
  /** GET /events/:id/booking, whether to ask "Did you book?". */
  booking: (eventId: string) => ["booking", eventId] as const,
  /** GET /events/:id/rsvp, the caller's own "I'm coming". */
  rsvp: (eventId: string) => ["rsvp", eventId] as const,
  /** Not a request: what the phone and the person allow us to read of where they are. */
  locationAccess: () => ["locationAccess"] as const,
};

/** How long an answer is fresh, by key prefix. A screen that polls sets its own interval. */
export const STALE_TIMES: readonly { prefix: QueryKey; staleTime: number }[] = [
  { prefix: ["me"], staleTime: 5 * MINUTE },
  { prefix: ["config"], staleTime: HOUR },
  { prefix: ["events", "list"], staleTime: 5 * MINUTE },
  { prefix: ["events", "near"], staleTime: 5 * MINUTE },
  { prefix: ["events", "search"], staleTime: 5 * MINUTE },
  { prefix: ["events", "detail"], staleTime: MINUTE },
  { prefix: ["saves"], staleTime: 5 * MINUTE },
  { prefix: ["follows"], staleTime: 5 * MINUTE },
  { prefix: ["organiser"], staleTime: 5 * MINUTE },
  { prefix: ["reviews"], staleTime: MINUTE },
  { prefix: ["areas"], staleTime: 24 * HOUR },
  { prefix: ["reels"], staleTime: 5 * MINUTE },
  { prefix: ["goingAlone"], staleTime: 5 * MINUTE },
  { prefix: ["booking"], staleTime: 5 * MINUTE },
  { prefix: ["rsvp"], staleTime: MINUTE },
  // Read again on each return, because the person changes it in the phone's settings.
  { prefix: ["locationAccess"], staleTime: 0 },
];

/**
 * Only these are written to disk, so an offline start shows the events, the person's saves and follows, and their own account. The
 * cache is emptied at sign-out. A key that is not listed is never persisted; a new one is added here by the task that builds its screen.
 */
export const PERSISTED_PREFIXES: readonly QueryKey[] = [["me"], ["config"], ["areas"], ["events", "list"], ["saves"], ["follows"]];

export function keyStartsWith(key: QueryKey, prefix: QueryKey): boolean {
  return prefix.length <= key.length && prefix.every((part, index) => part === key[index]);
}

export function isPersistedKey(key: QueryKey): boolean {
  return PERSISTED_PREFIXES.some((prefix) => keyStartsWith(key, prefix));
}
