import type { EventFilters } from "../model/eventList";

export type { EventFilters };

/** Query keys, how long each answer stays fresh, and which ones are written to disk. One place, so a screen cannot invent a key. */
export type QueryKey = readonly unknown[];

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

export const queryKeys = {
  me: () => ["me"] as const,
  config: () => ["config"] as const,
  /** Pages of `/api/events` for these filters: a host's dates. */
  eventsList: (filters: EventFilters) => ["events", "list", filters] as const,
  /** Every event to come, for Home. The filters are applied on the phone, so the person's place is in no key and no request. */
  eventsHome: () => ["events", "home"] as const,
  /** A search (`/api/events?q=`). It has a prefix of its own that is not written to disk, because what was typed is in the key. */
  eventsSearch: (text: string) => ["events", "search", text] as const,
  /** By the id or the slug the page was opened with. */
  eventDetail: (eventId: string) => ["events", "detail", eventId] as const,
  eventDetails: () => ["events", "detail"] as const,
  /** Every page and list of events. */
  events: () => ["events"] as const,
  /** The signed-in member's saved events (GET /saves) and follows (GET /follows). */
  saves: () => ["saves"] as const,
  follows: () => ["follows"] as const,
  /** GET /api/organisers/:id, the host page. */
  organiser: (organiserId: string) => ["organiser", organiserId] as const,
  /** Every cached host page, for invalidation. */
  organisers: () => ["organiser"] as const,
  /** GET /api/editions/current for Home, and one edition by its slug. */
  editionsCurrent: () => ["editions", "current"] as const,
  edition: (slug: string) => ["editions", "one", slug] as const,
  editions: () => ["editions"] as const,
  /** GET /api/places, and one place by its slug. */
  places: () => ["places", "list"] as const,
  place: (slug: string) => ["places", "one", slug] as const,
  placePages: () => ["places", "one"] as const,
  /** GET /events/:id/reviews, the first page. */
  reviews: (eventId: string) => ["reviews", eventId] as const,
  reels: () => ["reels"] as const,
  /** GET /events/:id/going-alone, the caller's own mark. */
  goingAlone: (eventId: string) => ["goingAlone", eventId] as const,
  /** GET /events/:id/booking, whether to ask "Did you book?". */
  booking: (eventId: string) => ["booking", eventId] as const,
  /** GET /events/:id/rsvp, the caller's own "I'm coming". */
  rsvp: (eventId: string) => ["rsvp", eventId] as const,
  /** GET /me/passport. Where the person has been says a lot about them, so it is not written to disk. */
  passport: () => ["passport"] as const,
  /** Not a request: what the phone and the person allow us to read of where they are. */
  locationAccess: () => ["locationAccess"] as const,
};

/** How long an answer is fresh, by key prefix. A screen that polls sets its own interval. */
export const STALE_TIMES: readonly { prefix: QueryKey; staleTime: number }[] = [
  { prefix: ["me"], staleTime: 5 * MINUTE },
  { prefix: ["config"], staleTime: HOUR },
  { prefix: ["events", "list"], staleTime: 5 * MINUTE },
  { prefix: ["events", "home"], staleTime: 5 * MINUTE },
  { prefix: ["events", "search"], staleTime: 5 * MINUTE },
  { prefix: ["events", "detail"], staleTime: MINUTE },
  { prefix: ["saves"], staleTime: 5 * MINUTE },
  { prefix: ["follows"], staleTime: 5 * MINUTE },
  { prefix: ["organiser"], staleTime: 5 * MINUTE },
  { prefix: ["editions"], staleTime: 5 * MINUTE },
  { prefix: ["places", "list"], staleTime: HOUR },
  // It lists the events near the place.
  { prefix: ["places", "one"], staleTime: 5 * MINUTE },
  { prefix: ["reviews"], staleTime: MINUTE },
  { prefix: ["reels"], staleTime: 5 * MINUTE },
  { prefix: ["goingAlone"], staleTime: 5 * MINUTE },
  { prefix: ["booking"], staleTime: 5 * MINUTE },
  { prefix: ["rsvp"], staleTime: MINUTE },
  { prefix: ["passport"], staleTime: 5 * MINUTE },
  // Read again on each return, because the person changes it in the phone's settings.
  { prefix: ["locationAccess"], staleTime: 0 },
];

/**
 * Only these are written to disk, so an offline start shows the events, the pages opened of those to come, the picks, the places, the person's saves and follows, and their own account. The
 * cache is emptied at sign-out. A key that is not listed is never persisted; a new one is added here by the task that builds its screen.
 */
export const PERSISTED_PREFIXES: readonly QueryKey[] = [
  ["me"],
  ["config"],
  ["events", "home"],
  ["events", "list"],
  // How to find the host is read at the door, where there may be no signal. `trimForDisk` keeps only the ones still to come.
  ["events", "detail"],
  ["editions"],
  ["places"],
  ["saves"],
  ["follows"],
];

export function keyStartsWith(key: QueryKey, prefix: QueryKey): boolean {
  return prefix.length <= key.length && prefix.every((part, index) => part === key[index]);
}

export function isPersistedKey(key: QueryKey): boolean {
  return PERSISTED_PREFIXES.some((prefix) => keyStartsWith(key, prefix));
}
