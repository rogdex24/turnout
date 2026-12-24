import type { ApiEvent } from "@turnout/contract/events";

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
