import type { ApiEvent, ApiEventDetail, EventListResponse } from "@turnout/contract/events";
import { eventFixture, TICKETS_BY_WHO, TICKETS_IN_A_RANGE } from "../model/eventFixture";

export { eventFixture, TICKETS_BY_WHO, TICKETS_IN_A_RANGE };

export function eventDetailFixture(overrides: Partial<ApiEventDetail> = {}): ApiEventDetail {
  return {
    ...eventFixture(),
    description: "Eight musicians, one rainy-season set list.",
    alternate_ticket_urls: [],
    organiser: { id: "org-monsoon", slug: "monsoon-collective", name: "Monsoon Collective", instagram: null, website: null },
    series: { id: "series-monsoon", repeats: "Every last Friday, 8 pm" },
    newcomer: {
      note: "Most people come on their own. Find the host at the door.",
      skill_level: "none_needed",
      what_to_bring: "Earplugs if you like it quieter",
      typical_size: "medium",
      languages: ["English", "Telugu"],
    },
    ...overrides,
  };
}

/** The morning of the first of `EVENTS`, a Friday. Home lists only what is to come, so a test of it stands here. */
export const FIXTURE_NOW = Date.parse("2026-10-30T09:00:00+05:30");

/** Five events over three days, the way the list comes back from the server. */
export const EVENTS: ApiEvent[] = [
  eventFixture(),
  eventFixture({
    id: "biryani-wars",
    title: "The Biryani Wars",
    tags: [],
    organiser: null,
    category: "theatre",
    starts_at_local: "2026-10-31T19:30:00+05:30",
    venue: { name: "Ravindra Bharathi", area: "banjara-hills", lat: null, lng: null },
    price_min: 500,
    price_max: null,
  }),
  eventFixture({
    id: "telugu-standup",
    title: "Telugu Stand-up Night",
    category: "comedy",
    starts_at_local: "2026-10-31T21:00:00+05:30",
    venue: { name: "The Moonshine Project", area: "jubilee-hills", lat: null, lng: null },
    price_min: 599,
    price_max: null,
  }),
  eventFixture({
    id: "open-mic",
    title: "Open Mic Evening",
    tags: ["activity:open-mic", "audience:solo-friendly"],
    organiser: { id: "org-lamakaan", name: "Lamakaan Open House" },
    category: "comedy",
    starts_at_local: "2026-11-01T18:00:00+05:30",
    is_free: true,
    price_min: null,
    price_max: null,
    venue: { name: "Lamakaan", area: "banjara-hills", lat: null, lng: null },
  }),
  eventFixture({
    id: "jazz-night",
    title: "Jazz at the Lawn",
    category: "music",
    starts_at_local: "2026-11-01T20:30:00+05:30",
    price_min: 800,
    price_max: 1200,
    venue: { name: null, area: "jubilee-hills", lat: null, lng: null },
  }),
];

/** A morning 12 days before the Sankranti break of 2027, and the same five spread over the break. */
export const BREAK_NOW = Date.parse("2027-01-02T09:00:00+05:30");
export const BREAK_EVENTS = EVENTS.map(({ starts_at, ...event }, index) =>
  eventFixture({ ...event, starts_at_local: `2027-01-${14 + Math.min(index, 3)}${event.starts_at_local.slice(10)}` }),
);

/** The same with one before the break, so that Home's list is more than the break. */
export const BEFORE_BREAK_EVENTS = [eventFixture({ id: "sooner", starts_at_local: "2027-01-05T19:00:00+05:30" }), ...BREAK_EVENTS];

/** The same five a lifetime later, for a test on the real clock: Home shows only what is still to come. */
export const COMING_EVENTS = EVENTS.map(({ starts_at, ...event }) =>
  eventFixture({ ...event, starts_at_local: event.starts_at_local.replace("2026", "2094") }),
);

export function eventPage(events: ApiEvent[], nextCursor: string | null = null): EventListResponse {
  return {
    generated_at: "2026-10-30T12:00:00.000Z",
    timezone: "Asia/Kolkata",
    city: "Hyderabad",
    count: events.length,
    next_cursor: nextCursor,
    events,
  };
}
