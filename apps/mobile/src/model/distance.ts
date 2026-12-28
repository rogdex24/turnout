import { haversineMetres, type Point } from "@turnout/contract/geo";

export { haversineMetres, type Point };

/**
 * How far a venue is, as a card shows it: "2.1 km". Null when Near me is off or the server gave no exact point. Never under 0.1,
 * because the person's own point is rounded to about 100 metres.
 */
export function kmTo(from: Point | null, venue: { lat: number | null; lng: number | null }): string | null {
  if (from === null || venue.lat === null || venue.lng === null) return null;
  return `${Math.max(0.1, haversineMetres(from, { lat: venue.lat, lng: venue.lng }) / 1000).toFixed(1)} km`;
}
