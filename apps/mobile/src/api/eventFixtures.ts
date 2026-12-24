import type { ApiEvent, ApiEventDetail, EventListResponse } from "@turnout/contract/events";
import type { AreaList } from "./events";

/** Made-up events for tests and stories. Nothing here is a real event, venue or link. */
export function eventFixture(overrides: Partial<ApiEvent> = {}): ApiEvent {
  return {
    id: "monsoon-theory",
    url: "https://go.example.com/e/monsoon-theory",
    title: "The Monsoon Theory",
    is_all_day: false,
    starts_at: "2026-10-30T14:30:00.000Z",
    starts_at_local: "2026-10-30T20:00:00+05:30",
    ends_at: null,
    category: "music",
    venue: { name: "Phoenix Arena", area: "hitec-city", lat: 17.44, lng: 78.38 },
    is_free: false,
    price_min: 1499,
    price_max: 2999,
    currency: "INR",
    source: { name: "BookMyShow", url: "https://example.com/source/monsoon-theory" },
    ticket_url: "https://example.com/tickets/monsoon-theory",
    image_url: null,
    tags: ["audience:solo-friendly", "skill:beginner"],
    organiser: { id: "org-monsoon", name: "Monsoon Collective" },
    ...overrides,
  };
}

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

export const AREAS: AreaList = {
  areas: [
    { slug: "hitec-city", label: "Hitec City", event_count: 4 },
    { slug: "jubilee-hills", label: "Jubilee Hills", event_count: 3 },
    { slug: "banjara-hills", label: "Banjara Hills", event_count: 5 },
    { slug: "gachibowli", label: "Gachibowli", event_count: 0 },
  ],
};

/** The server's answer for areas, with the fields the app does not read. */
export const areasBody = () => ({
  generated_at: "2026-10-30T12:00:00.000Z",
  timezone: "Asia/Kolkata",
  city: "Hyderabad",
  count: AREAS.areas.length,
  ...AREAS,
});
