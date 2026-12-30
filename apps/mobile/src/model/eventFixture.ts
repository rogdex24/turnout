import type { ApiEvent } from "@turnout/contract/events";

/** As a club night prints them: the women's price is the lowest, and the men's early ticket is gone. */
export const TICKETS_BY_WHO: NonNullable<ApiEvent["tickets"]> = [
  { name: "Early Bird Female Stag", price: 1999, sold_out: false },
  { name: "Early Bird Male Stag", price: 2999, sold_out: true },
  { name: "Phase 1 Male Stag", price: 3499, sold_out: false },
  { name: "Couple Entry with unlimited food and drinks", price: 4499, sold_out: false },
];

export const TICKETS_IN_A_RANGE: NonNullable<ApiEvent["tickets"]> = [
  { name: "General", price: 799, sold_out: false },
  { name: "Fan pit", price: 1799, sold_out: false },
];

/** Made-up events for tests and stories. Nothing here is a real event, venue or link. */
export function eventFixture(overrides: Partial<ApiEvent> = {}): ApiEvent {
  const local = overrides.starts_at_local ?? "2026-10-30T20:00:00+05:30";
  return {
    id: "monsoon-theory",
    url: "https://go.example.com/e/monsoon-theory",
    title: "The Monsoon Theory",
    is_all_day: false,
    starts_at: local.includes("T") ? new Date(local).toISOString() : null,
    starts_at_local: local,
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
