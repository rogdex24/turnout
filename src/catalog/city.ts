import type { LatLng } from "./area.js";

/**
 * The one city we run, as seeded into the `city` table. A fixed ULID-shaped id, so tests, fixtures and every fresh file agree
 * on it. Areas (area.ts) are this city's areas.
 */
export const HYDERABAD = {
  id: "00000000000000000000000hyd",
  slug: "hyderabad",
  name: "Hyderabad",
  timezone: "Asia/Kolkata",
  /** Greater Hyderabad: ORR, Shamshabad and, at the west edge, Sangareddy (78.09 E), which sources do tag as an area. */
  box: { minLat: 17.2, maxLat: 17.7, minLng: 78.0, maxLng: 78.7 },
  /** The generic "Hyderabad" point sources fall back to. A placeholder, not a location. */
  centre: { lat: 17.385, lng: 78.4867 } satisfies LatLng,
} as const;
